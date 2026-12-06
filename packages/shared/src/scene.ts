/**
 * 3D scene description and the actions a teacher may take on it (Phase 21).
 *
 * A scene is DATA. There is no GLSL, no downloaded script, no generated code:
 * a scene is a list of primitive nodes with transforms, materials and stable
 * ids, and the twelve teaching verbs below are the entire vocabulary for
 * changing it. The renderer builds three.js objects from the data and the
 * reducer in this file is the only thing that decides what a scene *is* at a
 * given moment, which is why the behaviour can be tested without a GPU.
 *
 * Rules:
 * - ids are stable and referential: an action naming an unknown node is
 *   refused with a reason, never silently ignored;
 * - every action is validated by shape before it gets here (see
 *   `sceneActionSchema`), so no string from a model is ever executed;
 * - the state is the whole state: replaying the same actions from the initial
 *   state produces the same scene.
 */
import { z } from "zod";
import type { VisualFidelity } from "./visual.js";

export const VEC3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = [number, number, number];

export const PRIMITIVE_KINDS = [
  "box",
  "roundedBox",
  "sphere",
  "ellipsoid",
  "capsule",
  "cylinder",
  "cone",
  "torus",
  "tube",
  "plane",
  "tetrahedron",
  "icosahedron",
  "dodecahedron",
  "text",
] as const;
export type PrimitiveKind = (typeof PRIMITIVE_KINDS)[number];

export interface SceneGeometry {
  kind: PrimitiveKind;
  /** Primitive-specific numbers: see `geometryArgs` for the meaning per kind. */
  args?: number[];
  /** A tube path (world units), for vessels and orbits drawn as ribbons. */
  path?: Vec3[];
  /** For `text` nodes: the words. */
  text?: string;
}

export interface SceneMaterial {
  color: string;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  /** Self-lit colour, for the sun, membranes and highlights. */
  emissive?: string;
  /** Honest wireframe for helper geometry. */
  wireframe?: boolean;
  /** Flat shading reads better on faceted solids. */
  flatShading?: boolean;
}

export interface SceneOrbit {
  radius: number;
  /** Seconds for one revolution. */
  period: number;
  /** Starting angle in degrees. */
  phase?: number;
}

export interface SceneNode {
  /** Stable component id. Actions address this. */
  id: string;
  label: string;
  /** What it does, in one clause. Used by annotations and the legend. */
  detail?: string;
  geometry: SceneGeometry;
  position: Vec3;
  /** Degrees around each axis. */
  rotation?: Vec3;
  scale?: Vec3;
  material: SceneMaterial;
  /** Selecting any member selects the group; the legend lists the group once. */
  group?: string;
  /** Direction and distance this node moves when the model is exploded. */
  explode?: Vec3;
  /** Visible at the initial view. */
  hidden?: boolean;
  /** Not part of the lesson's clickable components (helper lines, stars). */
  decorative?: boolean;
  /** Slow revolution, for planets and electrons. */
  orbit?: SceneOrbit;
}

export interface SceneView {
  id: string;
  label: string;
  position: Vec3;
  target: Vec3;
  /** Only these nodes are shown in this view; omit for all. */
  visible?: string[];
}

export interface SceneSpec {
  id: string;
  title: string;
  subtitle?: string;
  fidelity: VisualFidelity;
  background: string;
  camera: { position: Vec3; target: Vec3; fov: number };
  lighting: "studio" | "daylight" | "lab" | "space";
  nodes: SceneNode[];
  views: SceneView[];
  /** Shown under the canvas as the honest caption. */
  caption: string;
  /** The 2D illustration to fall back to when WebGL is unavailable. */
  fallbackIllustration?: string;
  /**
   * A real glTF/GLB model, when one is available.
   *
   * Standard mesh files give photographic fidelity that primitives cannot; the
   * renderer loads it, fits it, and maps component ids to node names. Nothing in
   * the shipped library bundles one, so every built-in model is honest about
   * being procedural.
   */
  assetUrl?: string;
  /** Numeric parameters an action may change (SET_PARAMETER). */
  parameters?: Array<{ id: string; label: string; min: number; max: number; step: number; value: number; unit?: string }>;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const SCENE_ACTION_TYPES = [
  "LOAD_MODEL",
  "SET_CAMERA",
  "ROTATE_OBJECT",
  "ZOOM_TO",
  "SELECT_COMPONENT",
  "HIGHLIGHT_COMPONENT",
  "HIDE_COMPONENT",
  "SHOW_COMPONENT",
  "EXPLODE_MODEL",
  "ASSEMBLE_MODEL",
  "ANNOTATE_COMPONENT",
  "RESET_VIEW",
  "START_ANIMATION",
  "PAUSE_ANIMATION",
  "SET_PARAMETER",
] as const;
export type SceneActionType = (typeof SCENE_ACTION_TYPES)[number];

const componentId = z.string().min(1).max(64);

export const sceneActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("LOAD_MODEL"), payload: z.object({ sceneId: z.string().min(1).max(64) }) }),
  z.object({
    type: z.literal("SET_CAMERA"),
    payload: z.object({ position: VEC3, target: VEC3, fov: z.number().min(10).max(90).optional() }),
  }),
  z.object({
    type: z.literal("ROTATE_OBJECT"),
    payload: z.object({
      componentId: componentId.optional(),
      degrees: z.number().min(-360).max(360),
      axis: z.enum(["x", "y", "z"]).default("y"),
    }),
  }),
  z.object({
    type: z.literal("ZOOM_TO"),
    payload: z.object({
      componentId: componentId.optional(),
      /** Multiplier on the distance to the target. Below 1 moves closer. */
      distance: z.number().min(0.1).max(10).optional(),
    }),
  }),
  z.object({ type: z.literal("SELECT_COMPONENT"), payload: z.object({ componentId }) }),
  z.object({
    type: z.literal("HIGHLIGHT_COMPONENT"),
    payload: z.object({ componentId, // one at a time reads as "the teacher is pointing at this"
      on: z.boolean().default(true) }),
  }),
  z.object({ type: z.literal("HIDE_COMPONENT"), payload: z.object({ componentId }) }),
  z.object({ type: z.literal("SHOW_COMPONENT"), payload: z.object({ componentId }) }),
  z.object({ type: z.literal("EXPLODE_MODEL"), payload: z.object({ amount: z.number().min(0).max(1).default(0.7) }) }),
  z.object({ type: z.literal("ASSEMBLE_MODEL"), payload: z.object({}) }),
  z.object({
    type: z.literal("ANNOTATE_COMPONENT"),
    payload: z.object({ componentId, text: z.string().min(1).max(160) }),
  }),
  z.object({ type: z.literal("RESET_VIEW"), payload: z.object({}) }),
  z.object({ type: z.literal("START_ANIMATION"), payload: z.object({ phase: z.string().min(1).max(40).optional() }) }),
  z.object({ type: z.literal("PAUSE_ANIMATION"), payload: z.object({}) }),
  z.object({
    type: z.literal("SET_PARAMETER"),
    payload: z.object({ id: z.string().min(1).max(40), value: z.number().finite() }),
  }),
]);

export type SceneAction = z.infer<typeof sceneActionSchema>;

// ---------------------------------------------------------------------------
// State and reducer
// ---------------------------------------------------------------------------

export interface SceneState {
  sceneId: string;
  version: number;
  camera: { position: Vec3; target: Vec3; fov: number };
  hidden: Record<string, boolean>;
  highlighted: string | null;
  selected: string | null;
  /** 0 assembled, 1 fully separated. */
  exploded: number;
  annotations: Record<string, string>;
  animation: { playing: boolean; phase: string | null };
  parameters: Record<string, number>;
  /** What the teacher just did, for the caption and the tutor's context. */
  lastAction: string | null;
}

export function initialSceneState(spec: SceneSpec): SceneState {
  const hidden: Record<string, boolean> = {};
  for (const node of spec.nodes) if (node.hidden) hidden[node.id] = true;
  const parameters: Record<string, number> = {};
  for (const parameter of spec.parameters ?? []) parameters[parameter.id] = parameter.value;
  return {
    sceneId: spec.id,
    version: 0,
    camera: { ...spec.camera },
    hidden,
    highlighted: null,
    selected: null,
    exploded: 0,
    annotations: {},
    animation: { playing: false, phase: null },
    parameters,
    lastAction: null,
  };
}

export interface ActionResult {
  state: SceneState;
  /** Set when the action was refused; the state is then unchanged. */
  rejected?: string;
  /** One line the UI shows as the teacher's move. */
  note: string;
}

const copy = (state: SceneState): SceneState => ({
  ...state,
  hidden: { ...state.hidden },
  annotations: { ...state.annotations },
  animation: { ...state.animation },
  parameters: { ...state.parameters },
  camera: { ...state.camera },
});

function rotate([x, y, z]: Vec3, axis: "x" | "y" | "z", degrees: number): Vec3 {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  if (axis === "x") return [x, y * cos - z * sin, y * sin + z * cos];
  if (axis === "y") return [x * cos + z * sin, y, -x * sin + z * cos];
  return [x * cos - y * sin, x * sin + y * cos, z];
}

function centroid(spec: SceneSpec, ids: string[]): Vec3 {
  const nodes = spec.nodes.filter((node) => ids.includes(node.id));
  if (nodes.length === 0) return [0, 0, 0];
  const sum = nodes.reduce<Vec3>(
    (acc, node) => [acc[0] + node.position[0], acc[1] + node.position[1], acc[2] + node.position[2]],
    [0, 0, 0],
  );
  return [sum[0] / nodes.length, sum[1] / nodes.length, sum[2] / nodes.length];
}

/** Every id an action may name: nodes, plus their groups. */
export function sceneComponentIds(spec: SceneSpec): string[] {
  const ids = new Set<string>();
  for (const node of spec.nodes) {
    if (node.decorative) continue;
    ids.add(node.id);
    if (node.group) ids.add(node.group);
  }
  return [...ids];
}

export function sceneNodeFor(spec: SceneSpec, id: string): SceneNode | undefined {
  return spec.nodes.find((node) => node.id === id) ?? spec.nodes.find((node) => node.group === id);
}

/** The nodes an id actually controls (itself, or its whole group). */
export function sceneNodesFor(spec: SceneSpec, id: string): SceneNode[] {
  const direct = spec.nodes.filter((node) => node.id === id);
  if (direct.length > 0) return direct;
  return spec.nodes.filter((node) => node.group === id);
}

export const SCENE_ACTION_LABELS: Record<SceneActionType, string> = {
  LOAD_MODEL: "loading a model",
  SET_CAMERA: "moving the camera",
  ROTATE_OBJECT: "turning the model",
  ZOOM_TO: "zooming in",
  SELECT_COMPONENT: "selecting a part",
  HIGHLIGHT_COMPONENT: "pointing at a part",
  HIDE_COMPONENT: "hiding a part",
  SHOW_COMPONENT: "showing a part",
  EXPLODE_MODEL: "separating the parts",
  ASSEMBLE_MODEL: "putting the parts back",
  ANNOTATE_COMPONENT: "writing a note on a part",
  RESET_VIEW: "resetting the view",
  START_ANIMATION: "starting the animation",
  PAUSE_ANIMATION: "pausing the animation",
  SET_PARAMETER: "changing a parameter",
};

/**
 * Apply one validated action. This is the only function that changes a scene.
 *
 * Refusals are returned as a reason and leave the state untouched: a teacher
 * naming a part that does not exist is a bug to fix, not something to swallow.
 */
export function applySceneAction(spec: SceneSpec, state: SceneState, action: SceneAction): ActionResult {
  const next = copy(state);
  const refuse = (why: string): ActionResult => ({ state, rejected: why, note: "" });

  if (action.type === "LOAD_MODEL") {
    if (action.payload.sceneId !== spec.id) {
      return refuse(`scene "${action.payload.sceneId}" is not loaded here (this board shows "${spec.id}")`);
    }
    return { state: { ...initialSceneState(spec), version: state.version + 1, lastAction: "LOAD_MODEL" }, note: `loaded ${spec.title}` };
  }

  if (action.type === "RESET_VIEW") {
    const reset: SceneState = {
      ...next,
      camera: { ...spec.camera },
      highlighted: null,
      selected: null,
      exploded: 0,
      hidden: initialSceneState(spec).hidden,
      annotations: {},
      animation: { playing: false, phase: null },
      version: state.version + 1,
      lastAction: "RESET_VIEW",
    };
    return { state: reset, note: "view reset" };
  }

  if (action.type === "SET_CAMERA") {
    if (action.payload.fov !== undefined && (action.payload.fov < 10 || action.payload.fov > 90)) {
      return refuse("field of view must be between 10 and 90 degrees");
    }
    next.camera = {
      position: action.payload.position,
      target: action.payload.target,
      fov: action.payload.fov ?? state.camera.fov,
    };
    next.version += 1;
    next.lastAction = "SET_CAMERA";
    return { state: next, note: "camera moved" };
  }

  if (action.type === "ROTATE_OBJECT") {
    if (action.payload.componentId) {
      const nodes = sceneNodesFor(spec, action.payload.componentId);
      if (nodes.length === 0) return refuse(`unknown component "${action.payload.componentId}"`);
      next.version += 1;
      next.lastAction = "ROTATE_OBJECT";
      const label = nodes[0]!.label;
      return { state: next, note: `turned ${label} ${action.payload.degrees} degrees about ${action.payload.axis}` };
    }
    // No component: the camera orbits the target, which is how "turn it" reads.
    const offset: Vec3 = [
      state.camera.position[0] - state.camera.target[0],
      state.camera.position[1] - state.camera.target[1],
      state.camera.position[2] - state.camera.target[2],
    ];
    const moved = rotate(offset, action.payload.axis, action.payload.degrees);
    next.camera.position = [
      state.camera.target[0] + moved[0],
      state.camera.target[1] + moved[1],
      state.camera.target[2] + moved[2],
    ];
    next.version += 1;
    next.lastAction = "ROTATE_OBJECT";
    return { state: next, note: `turned the model ${action.payload.degrees} degrees` };
  }

  if (action.type === "ZOOM_TO") {
    const distance = action.payload.distance ?? 0.55;
    const target = action.payload.componentId
      ? centroid(spec, sceneNodesFor(spec, action.payload.componentId).map((node) => node.id))
      : state.camera.target;
    if (action.payload.componentId && sceneNodesFor(spec, action.payload.componentId).length === 0) {
      return refuse(`unknown component "${action.payload.componentId}"`);
    }
    const offset: Vec3 = [
      state.camera.position[0] - state.camera.target[0],
      state.camera.position[1] - state.camera.target[1],
      state.camera.position[2] - state.camera.target[2],
    ];
    next.camera = {
      position: [target[0] + offset[0] * distance, target[1] + offset[1] * distance, target[2] + offset[2] * distance],
      target,
      fov: state.camera.fov,
    };
    next.version += 1;
    next.lastAction = "ZOOM_TO";
    return { state: next, note: action.payload.componentId ? `zoomed to ${sceneNodeFor(spec, action.payload.componentId)?.label ?? action.payload.componentId}` : "zoomed in" };
  }

  if (action.type === "SELECT_COMPONENT" || action.type === "HIGHLIGHT_COMPONENT") {
    const nodes = sceneNodesFor(spec, action.payload.componentId);
    if (nodes.length === 0) return refuse(`unknown component "${action.payload.componentId}"`);
    const id = nodes[0]!.id;
    next.version += 1;
    next.lastAction = action.type;
    if (action.type === "SELECT_COMPONENT") {
      next.selected = state.selected === id ? null : id;
      if (next.selected) next.highlighted = id;
      return { state: next, note: next.selected ? `selected ${nodes[0]!.label}` : `selection cleared` };
    }
    const on = action.payload.on !== false;
    next.highlighted = on ? id : null;
    return { state: next, note: on ? `pointed at ${nodes[0]!.label}` : `stopped pointing at ${nodes[0]!.label}` };
  }

  if (action.type === "HIDE_COMPONENT" || action.type === "SHOW_COMPONENT") {
    const nodes = sceneNodesFor(spec, action.payload.componentId);
    if (nodes.length === 0) return refuse(`unknown component "${action.payload.componentId}"`);
    const hide = action.type === "HIDE_COMPONENT";
    for (const node of nodes) {
      if (hide) next.hidden[node.id] = true;
      else delete next.hidden[node.id];
    }
    next.version += 1;
    next.lastAction = action.type;
    const label = nodes[0]!.label;
    return { state: next, note: `${hide ? "hid" : "showed"} ${label}` };
  }

  if (action.type === "EXPLODE_MODEL" || action.type === "ASSEMBLE_MODEL") {
    const amount = action.type === "EXPLODE_MODEL" ? action.payload.amount : 0;
    next.exploded = amount;
    next.version += 1;
    next.lastAction = action.type;
    return { state: next, note: amount > 0 ? "separated the parts" : "put the parts back" };
  }

  if (action.type === "ANNOTATE_COMPONENT") {
    const nodes = sceneNodesFor(spec, action.payload.componentId);
    if (nodes.length === 0) return refuse(`unknown component "${action.payload.componentId}"`);
    next.annotations[nodes[0]!.id] = action.payload.text;
    next.version += 1;
    next.lastAction = "ANNOTATE_COMPONENT";
    return { state: next, note: `noted on ${nodes[0]!.label}: ${action.payload.text}` };
  }

  if (action.type === "START_ANIMATION" || action.type === "PAUSE_ANIMATION") {
    const playing = action.type === "START_ANIMATION";
    const phase = action.type === "START_ANIMATION" ? (action.payload.phase ?? state.animation.phase) : state.animation.phase;
    if (phase && !scenePhases(spec).includes(phase)) {
      return refuse(`unknown animation phase "${phase}" (this scene has ${scenePhases(spec).join(", ") || "none"})`);
    }
    next.animation = { playing, phase: phase ?? null };
    next.version += 1;
    next.lastAction = action.type;
    return { state: next, note: playing ? `playing ${phase ?? "the animation"}` : "paused" };
  }

  if (action.type === "SET_PARAMETER") {
    const parameter = spec.parameters?.find((entry) => entry.id === action.payload.id);
    if (!parameter) return refuse(`unknown parameter "${action.payload.id}"`);
    const value = Math.min(parameter.max, Math.max(parameter.min, action.payload.value));
    next.parameters[parameter.id] = value;
    next.version += 1;
    next.lastAction = "SET_PARAMETER";
    return {
      state: next,
      note: `${parameter.label} set to ${value}${parameter.unit ? ` ${parameter.unit}` : ""}${value === action.payload.value ? "" : " (clamped to the allowed range)"}`,
    };
  }

  return refuse("unsupported action");
}

/** Animation phases a scene declares through its node metadata (`phase:<name>`). */
export function scenePhases(spec: SceneSpec): string[] {
  const phases = new Set<string>();
  for (const node of spec.nodes) {
    const match = /^phase:([a-z0-9-]+)$/i.exec(node.group ?? "");
    if (match) phases.add(match[1]!);
  }
  return [...phases];
}

/** The legend: one row per component, with what it does. */
export function sceneLegend(spec: SceneSpec): Array<{ id: string; label: string; detail?: string; hidden: boolean }> {
  const rows: Array<{ id: string; label: string; detail?: string; hidden: boolean }> = [];
  const seen = new Set<string>();
  for (const node of spec.nodes) {
    if (node.decorative) continue;
    const id = node.group ?? node.id;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push({ id, label: node.label, detail: node.detail, hidden: Boolean(node.hidden) });
  }
  return rows;
}

/** A sentence the tutor can read back: what is on screen right now. */
export function sceneSummary(spec: SceneSpec, state: SceneState): string {
  const shown = sceneLegend(spec).filter((row) => !state.hidden[row.id] && !sceneNodesFor(spec, row.id).every((node) => state.hidden[node.id]));
  const parts = [
    `${spec.title} in 3D`,
    `${shown.length} of ${sceneLegend(spec).length} parts visible`,
  ];
  if (state.selected) parts.push(`selected: ${sceneNodeFor(spec, state.selected)?.label ?? state.selected}`);
  else if (state.highlighted) parts.push(`pointing at: ${sceneNodeFor(spec, state.highlighted)?.label ?? state.highlighted}`);
  if (state.exploded > 0) parts.push("parts separated");
  if (state.animation.playing) parts.push(`animation playing${state.animation.phase ? ` (${state.animation.phase})` : ""}`);
  return `${parts.join("; ")}.`;
}

/** Node positions after explosion, so the renderer and the tests agree. */
export function resolvedNodes(spec: SceneSpec, state: SceneState): Array<SceneNode & { resolvedPosition: Vec3; visible: boolean; highlighted: boolean; selected: boolean }> {
  return spec.nodes.map((node) => {
    const direction = node.explode ?? [0, 0, 0];
    const resolvedPosition: Vec3 = [
      node.position[0] + direction[0] * state.exploded,
      node.position[1] + direction[1] * state.exploded,
      node.position[2] + direction[2] * state.exploded,
    ];
    return {
      ...node,
      resolvedPosition,
      visible: !state.hidden[node.id],
      highlighted: state.highlighted === node.id || (node.group !== undefined && state.highlighted === node.group),
      selected: state.selected === node.id || (node.group !== undefined && state.selected === node.group),
    };
  });
}

export function parseSceneAction(input: unknown): { ok: true; action: SceneAction } | { ok: false; issues: string[] } {
  const parsed = sceneActionSchema.safeParse(input);
  if (parsed.success) return { ok: true, action: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "action"}: ${issue.message}`),
  };
}
