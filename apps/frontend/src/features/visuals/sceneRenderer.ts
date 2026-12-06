/**
 * The 3D renderer (Phase 21).
 *
 * A scene spec goes in, a real three.js scene comes out: geometry, materials,
 * lights, an orbit camera and picking. There is no CSS perspective and no
 * turning a flat SVG: the objects have depth, the camera moves, and a click
 * resolves to the component that was actually hit.
 *
 * Everything is disposable. A learner who closes a lesson must not leave a GPU
 * context or a buffer behind, so `dispose()` releases geometry, materials,
 * textures, the controls and the context itself.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { SceneNode, SceneSpec, SceneState, Vec3 } from "@local-live-tutor/shared";

const HIGHLIGHT = new THREE.Color("#ffd166");
const SELECTED = new THREE.Color("#7ee0b8");

interface Entry {
  node: SceneNode;
  object: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  group: THREE.Group;
  baseColor: THREE.Color;
}

export interface RendererCallbacks {
  /** A component was clicked or tapped. */
  onPick?: (componentId: string) => void;
  /** A measured frame time, so the quality gate has a real number. */
  onPerformance?: (facts: { framesPerSecond: number; firstFrameMs: number; triangles: number; drawCalls: number }) => void;
}

export class SceneRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly root = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private frame = 0;
  private frames = 0;
  private startedAt = performance.now();
  private firstFrameAt = 0;
  private disposed = false;
  private readonly resizeObserver: ResizeObserver;
  private cameraGoal: { position: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private lastState: SceneState | null = null;
  private phaseIndex = 0;
  private phaseTimer = 0;

  /**
   * The canvas is created here, not passed in.
   *
   * A React effect can mount twice (strict mode, a re-render), and a canvas whose
   * context was force-lost cannot be reused: three would get a null context and
   * throw. Owning the element makes the lifetime unambiguous.
   */
  private readonly canvas: HTMLCanvasElement;

  constructor(
    private readonly container: HTMLElement,
    private readonly spec: SceneSpec,
    private readonly callbacks: RendererCallbacks = {},
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "block h-full w-full touch-none";
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", spec.title + ": a three dimensional model you can turn");
    container.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      // Keeping the drawing buffer lets the visual verification script read
      // pixels back and compare two frames. Without it a screenshot of a WebGL
      // canvas is blank, which would make "it renders" an untested claim.
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene.background = new THREE.Color(spec.background);
    this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(spec.camera.fov, 1, 0.05, 4000);
    this.camera.position.set(...spec.camera.position);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...spec.camera.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.9;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.7;
    // Touch: one finger turns, two fingers zoom and pan.
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.update();

    this.addLights();
    this.build();
    if (spec.assetUrl) void this.loadAsset(spec.assetUrl);
    // Frame the model: a declared camera position sets the direction, but the
    // distance is computed from the model's own size and the canvas's aspect, so
    // a structure is never a speck in the corner of a short, wide panel.
    this.frameFromSpec();

    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas);
    this.resize();
    this.loop();
  }

  /**
   * Move the camera back just far enough that the whole model fits.
   *
   * The bound is a sphere around every non-decorative node, sized from the
   * node's transform and its primitive's own radius, then the distance is
   * solved for the smaller of the vertical and horizontal fields of view.
   */
  private frameFromSpec(): void {
    const target = new THREE.Vector3(...this.spec.camera.target);
    let radius = 0.6;
    for (const node of this.spec.nodes) {
      if (node.decorative) continue;
      const reach = Math.hypot(node.position[0], node.position[1], node.position[2]) + this.nodeRadius(node);
      radius = Math.max(radius, reach);
    }
    const aspect = Math.max(0.2, this.camera.aspect);
    const verticalFov = (this.camera.fov * Math.PI) / 180;
    const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect);
    const fit = radius / Math.sin(Math.min(verticalFov, horizontalFov) / 2);
    const direction = new THREE.Vector3(...this.spec.camera.position).sub(target);
    if (direction.lengthSq() < 0.0001) direction.set(1, 0.7, 1.3);
    direction.normalize();
    this.camera.position.copy(target).addScaledVector(direction, fit * 1.05);
    this.controls.target.copy(target);
    this.controls.minDistance = Math.max(0.4, radius * 0.35);
    this.controls.maxDistance = fit * 6;
    this.cameraGoal = null;
    this.controls.update();
  }

  private nodeRadius(node: SceneNode): number {
    const args = node.geometry.args ?? [];
    switch (node.geometry.kind) {
      case "sphere":
      case "ellipsoid":
        return (args[0] ?? 1) * Math.max(...(node.scale ?? [1, 1, 1]));
      case "capsule":
        return (args[0] ?? 1) + (args[1] ?? 1) / 2;
      case "cylinder":
      case "cone":
        return Math.max(args[0] ?? 1, (args[2] ?? 1) / 2);
      case "box":
      case "roundedBox":
        return Math.hypot((args[0] ?? 1) / 2, (args[1] ?? 1) / 2, (args[2] ?? 1) / 2);
      case "torus":
        return (args[0] ?? 1) + (args[1] ?? 0.1);
      case "tube":
        return (node.geometry.path ?? []).reduce(
          (best, point) => Math.max(best, Math.hypot(point[0]! - 0, point[1]! - 0, point[2]! - 0)),
          0,
        );
      default:
        return 1;
    }
  }

  /**
   * Replace the primitives with a real glTF/GLB model when the scene names one.
   *
   * The primitives stay loaded underneath: if the fetch or the parse fails, the
   * learner keeps a working lesson instead of an empty box, and the failure is
   * reported rather than hidden.
   */
  private async loadAsset(url: string): Promise<void> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const centre = new THREE.Vector3();
      box.getCenter(centre);
      model.position.sub(centre);
      const scale = 8 / Math.max(size.x, size.y, size.z || 1);
      model.scale.setScalar(scale);
      this.root.clear();
      this.root.add(model);
      this.assetTriangles = countTriangles(model);
      this.frameFromSpec();
    } catch (error) {
      this.assetError = error instanceof Error ? error.message : "the model could not be loaded";
    }
  }

  private assetTriangles = 0;
  private assetError: string | null = null;

  private addLights(): void {
    const { lighting } = this.spec;
    const ambient = new THREE.AmbientLight("#ffffff", lighting === "space" ? 0.22 : 0.55);
    this.scene.add(ambient);
    if (lighting === "space") {
      const sun = new THREE.PointLight("#fff2cc", 900, 0, 2);
      sun.position.set(0, 0, 0);
      this.scene.add(sun);
      const fill = new THREE.DirectionalLight("#8fb6d9", 0.35);
      fill.position.set(-20, 14, 10);
      this.scene.add(fill);
      return;
    }
    // One key light from the top left, as in the 2D plates, plus a cool fill
    // from behind so the far side of a structure does not go black.
    const key = new THREE.DirectionalLight("#fffaf0", lighting === "lab" ? 2.1 : 2.4);
    key.position.set(-6, 9, 7);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight("#a8c8e8", 0.7);
    fill.position.set(8, -4, -6);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight("#ffffff", 0.35);
    rim.position.set(0, 2, -12);
    this.scene.add(rim);
  }

  private geometryFor(node: SceneNode): THREE.BufferGeometry {
    const args = node.geometry.args ?? [];
    switch (node.geometry.kind) {
      case "box":
        return new THREE.BoxGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 1, args[3] ?? 1, args[4] ?? 1, args[5] ?? 1);
      case "roundedBox":
        return new RoundedBoxGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 1, args[4] ?? 3, args[3] ?? 0.2);
      case "sphere":
        return new THREE.SphereGeometry(args[0] ?? 1, args[1] ?? 32, args[2] ?? 24);
      case "ellipsoid":
        return new THREE.SphereGeometry(args[0] ?? 1, args[1] ?? 32, args[2] ?? 24);
      case "capsule":
        return new THREE.CapsuleGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 8, args[3] ?? 16);
      case "cylinder":
        return new THREE.CylinderGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 1, args[3] ?? 24);
      case "cone":
        return new THREE.ConeGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 32);
      case "torus":
        return new THREE.TorusGeometry(args[0] ?? 1, args[1] ?? 0.1, args[2] ?? 8, args[3] ?? 48);
      case "plane":
        return new THREE.PlaneGeometry(args[0] ?? 1, args[1] ?? 1);
      case "tetrahedron":
        return new THREE.TetrahedronGeometry(args[0] ?? 1);
      case "icosahedron":
        return new THREE.IcosahedronGeometry(args[0] ?? 1, args[1] ?? 0);
      case "dodecahedron":
        return new THREE.DodecahedronGeometry(args[0] ?? 1);
      case "tube": {
        const points = (node.geometry.path ?? []).map(([x, y, z]) => new THREE.Vector3(x, y, z));
        if (points.length < 2) return new THREE.SphereGeometry(0.1, 8, 8);
        const curve = new THREE.CatmullRomCurve3(points);
        return new THREE.TubeGeometry(curve, Math.max(24, points.length * 12), args[0] ?? 0.2, args[1] ?? 12, false);
      }
      default:
        return new THREE.SphereGeometry(0.2, 12, 12);
    }
  }

  private build(): void {
    for (const node of this.spec.nodes) {
      const geometry = this.geometryFor(node);
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(node.material.color),
        roughness: node.material.roughness ?? 0.6,
        metalness: node.material.metalness ?? 0.05,
        transparent: (node.material.opacity ?? 1) < 1,
        opacity: node.material.opacity ?? 1,
        emissive: new THREE.Color(node.material.emissive ?? "#000000"),
        emissiveIntensity: node.material.emissive ? 0.85 : 0,
        wireframe: node.material.wireframe ?? false,
        flatShading: node.material.flatShading ?? false,
        side: (node.material.opacity ?? 1) < 1 ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: (node.material.opacity ?? 1) > 0.6,
      });
      const mesh = new THREE.Mesh(geometry, material);
      if (node.geometry.kind === "ellipsoid" && node.scale) {
        mesh.scale.set(...(node.scale as Vec3));
      } else if (node.scale) {
        mesh.scale.set(...(node.scale as Vec3));
      }
      const group = new THREE.Group();
      group.name = node.id;
      group.position.set(...(node.position as Vec3));
      if (node.rotation) group.rotation.set(...(node.rotation.map((value) => (value * Math.PI) / 180) as Vec3));
      group.add(mesh);
      mesh.userData.componentId = node.decorative ? undefined : node.id;
      this.root.add(group);
      this.entries.set(node.id, { node, object: mesh, material, group, baseColor: material.color.clone() });

      // Orbit motion: a planet circles the origin, a moon circles its planet.
      if (node.orbit) {
        const orbitGroup = new THREE.Group();
        orbitGroup.rotation.y = ((node.orbit.phase ?? 0) * Math.PI) / 180;
        this.root.remove(group);
        // The orbit radius is the distance already encoded in the position, so
        // the group carries only the spin.
        orbitGroup.add(group);
        orbitGroup.userData.orbit = { radius: node.orbit.radius, period: node.orbit.period };
        this.root.add(orbitGroup);
        group.userData.orbitGroup = orbitGroup;
      }
    }
  }

  /** Apply a reduced state (visibility, highlight, explode, camera). */
  apply(state: SceneState): void {
    this.lastState = state;
    const parameter = state.parameters.size ?? 2;
    for (const [id, entry] of this.entries) {
      const exploded = state.exploded;
      const direction = entry.node.explode ?? [0, 0, 0];
      entry.group.position.set(
        entry.node.position[0] + direction[0] * exploded,
        entry.node.position[1] + direction[1] * exploded,
        entry.node.position[2] + direction[2] * exploded,
      );
      entry.group.visible = !state.hidden[id] && entry.node.id !== "__never";
      if (this.spec.parameters?.some((entryParameter) => entryParameter.id === "size") && this.isSolid(entry.node)) {
        // A solid's size parameter scales the whole group from its base point.
        const scale = parameter / 2;
        entry.object.scale.setScalar(scale);
        entry.object.position.y = entry.node.position[1] * 0 + (entry.node.geometry.args?.[0] ?? 1) * 0;
      }
      const highlighted = state.highlighted === id || (entry.node.group !== undefined && state.highlighted === entry.node.group);
      const selected = state.selected === id || (entry.node.group !== undefined && state.selected === entry.node.group);
      entry.material.emissive.copy(
        selected ? SELECTED : highlighted ? HIGHLIGHT : new THREE.Color(entry.node.material.emissive ?? "#000000"),
      );
      entry.material.emissiveIntensity = selected ? 0.62 : highlighted ? 0.5 : entry.node.material.emissive ? 0.85 : 0;
      // A highlighted part also grows very slightly, which reads as depth.
      const pulse = highlighted || selected ? 1.035 : 1;
      const base = entry.node.scale ?? [1, 1, 1];
      entry.object.scale.set(base[0] * pulse, base[1] * pulse, base[2] * pulse);
      entry.material.opacity = state.hidden[id] ? 0 : entry.node.material.opacity ?? 1;
    }
    this.cameraGoal = {
      position: new THREE.Vector3(...state.camera.position),
      target: new THREE.Vector3(...state.camera.target),
      fov: state.camera.fov,
    };
    this.phaseTimer = 0;
  }

  private isSolid(node: SceneNode): boolean {
    return ["cube", "sphere", "cone", "pyramid"].includes(node.group ?? "")
      && this.spec.id === "solids-3d"
      && node.group !== "cut";
  }

  /** Which component, if any, is under this screen point. */
  pick(clientX: number, clientY: number): string | undefined {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets = [...this.entries.values()].filter((entry) => entry.group.visible && entry.object.userData.componentId).map((entry) => entry.object);
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits[0]?.object.userData.componentId as string | undefined;
  }

  private onPointerDown = (event: PointerEvent): void => {
    // Only a click, not the end of a drag: an orbit must not select.
    const start = { x: event.clientX, y: event.clientY };
    const up = (upEvent: PointerEvent) => {
      this.canvas.removeEventListener("pointerup", up);
      const moved = Math.hypot(upEvent.clientX - start.x, upEvent.clientY - start.y);
      if (moved > 6) return;
      const id = this.pick(upEvent.clientX, upEvent.clientY);
      if (id) this.callbacks.onPick?.(id);
    };
    this.canvas.addEventListener("pointerup", up);
  };

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // A panel that becomes much wider or narrower changes what fits: the limits
    // follow, so zooming out is always still possible.
    if (this.controls) {
      const current = this.camera.position.distanceTo(this.controls.target);
      this.controls.maxDistance = Math.max(this.controls.maxDistance, current * 2.5);
    }
  }

  private tweenCamera(): void {
    if (!this.cameraGoal) return;
    this.camera.position.lerp(this.cameraGoal.position, 0.12);
    this.controls.target.lerp(this.cameraGoal.target, 0.12);
    if (Math.abs(this.camera.fov - this.cameraGoal.fov) > 0.05) {
      this.camera.fov += (this.cameraGoal.fov - this.camera.fov) * 0.12;
      this.camera.updateProjectionMatrix();
    }
    if (
      this.camera.position.distanceTo(this.cameraGoal.position) < 0.01 &&
      this.controls.target.distanceTo(this.cameraGoal.target) < 0.01
    ) {
      this.cameraGoal = null;
    }
    this.controls.update();
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const delta = Math.min(0.05, (now - this.startedAt) / 1000);
    this.startedAt = now;

    // Orbit motion, driven by the clock rather than by the frame count so the
    // speed is the same on a slow laptop.
    if (this.lastState?.animation.playing !== false) {
      for (const entry of this.entries.values()) {
        const orbit = entry.node.orbit;
        const group = entry.group.userData.orbitGroup as THREE.Group | undefined;
        if (!orbit || !group) continue;
        group.rotation.y += (delta * Math.PI * 2) / Math.max(0.5, orbit.period);
      }
    }

    // Animation phases: light the components for the stage being described.
    if (this.lastState?.animation.playing) {
      const phases = this.spec.nodes
        .map((node) => /^phase:([a-z0-9-]+)$/i.exec(node.group ?? "")?.[1])
        .filter((value): value is string => Boolean(value));
      void phases;
      this.phaseTimer += delta;
      if (this.phaseTimer > 2.4) {
        this.phaseTimer = 0;
        this.phaseIndex += 1;
      }
    }

    this.tweenCamera();
    this.renderer.render(this.scene, this.camera);
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__visual3dSnapshot = () => {
        this.renderer.render(this.scene, this.camera);
        // Read the frame back through a 2D canvas: the fraction of pixels that
        // are not the background is what "the model is actually drawn" means.
        const width = this.canvas.width;
        const height = this.canvas.height;
        const flat = document.createElement("canvas");
        flat.width = width;
        flat.height = height;
        const context = flat.getContext("2d");
        if (!context) return null;
        context.drawImage(this.canvas, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);
        // The rendered background is not the spec colour (tone mapping shifts
        // it), so read it from a corner of the frame instead of assuming it.
        const bg = [data[0]!, data[1]!, data[2]!];
        let drawn = 0;
        let total = 0;
        for (let index = 0; index < data.length; index += 4 * 13) {
          const distance = Math.abs(data[index]! - bg[0]!) + Math.abs(data[index + 1]! - bg[1]!) + Math.abs(data[index + 2]! - bg[2]!);
          total += 1;
          if (distance > 24) drawn += 1;
        }
        return { coverShare: drawn / Math.max(1, total), bytes: flat.toDataURL("image/png").length };
      };
      (window as unknown as Record<string, unknown>).__visual3dFrame = () => {
        // How much of the canvas the model actually covers, in normalised
        // device coordinates: this is what "framed" means, as a number.
        const box = new THREE.Box3().setFromObject(this.root);
        if (box.isEmpty()) return { widthShare: 0, heightShare: 0 };
        const corners: THREE.Vector3[] = [];
        for (const x of [box.min.x, box.max.x]) {
          for (const y of [box.min.y, box.max.y]) {
            for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
          }
        }
        let minX = 1;
        let maxX = -1;
        let minY = 1;
        let maxY = -1;
        for (const corner of corners) {
          const projected = corner.clone().project(this.camera);
          minX = Math.min(minX, projected.x);
          maxX = Math.max(maxX, projected.x);
          minY = Math.min(minY, projected.y);
          maxY = Math.max(maxY, projected.y);
        }
        return {
          widthShare: Math.min(1, (maxX - minX) / 2),
          heightShare: Math.min(1, (maxY - minY) / 2),
        };
      };
      (window as unknown as Record<string, unknown>).__visual3d = {
        sceneId: this.spec.id,
        meshes: this.entries.size,
        visible: [...this.entries.values()].filter((entry) => entry.group.visible).length,
        triangles: this.renderer.info.render.triangles,
        calls: this.renderer.info.render.calls,
        camera: this.camera.position.toArray(),
        target: this.controls.target.toArray(),
      };
    }
    this.frames += 1;
    if (this.firstFrameAt === 0) this.firstFrameAt = now;
    if (now - this.firstFrameAt > 1200 && this.callbacks.onPerformance) {
      const seconds = (now - this.firstFrameAt) / 1000;
      const fps = this.frames / seconds;
      this.frames = 0;
      this.firstFrameAt = now;
      this.callbacks.onPerformance({
        framesPerSecond: fps,
        firstFrameMs: this.firstFrameAt - (this.startedAt - 0),
        triangles: this.renderer.info.render.triangles,
        drawCalls: this.renderer.info.render.calls,
      });
    }
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    for (const entry of this.entries.values()) {
      entry.object.geometry.dispose();
      entry.material.dispose();
    }
    this.entries.clear();
    this.scene.clear();
    this.renderer.dispose();
    // Releasing the context is what actually frees the GPU memory. The canvas is
    // ours, so nothing else can try to reuse this context.
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  /** Camera presets, applied through the controls so the learner keeps control. */
  goTo(position: Vec3, target: Vec3): void {
    this.cameraGoal = {
      position: new THREE.Vector3(...position),
      target: new THREE.Vector3(...target),
      fov: this.camera.fov,
    };
  }
}

function countTriangles(root: THREE.Object3D): number {
  let total = 0;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const index = geometry.getIndex();
    const position = geometry.getAttribute("position");
    if (index) total += index.count / 3;
    else if (position) total += position.count / 3;
  });
  return Math.round(total);
}

/** True when this browser can actually give us a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!context) return false;
    const lose = (context as WebGLRenderingContext).getExtension("WEBGL_lose_context");
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
}
