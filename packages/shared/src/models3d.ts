/**
 * The 3D model library (Phase 21).
 *
 * Real scenes, described as data: a plant cell whose wall can be lifted off, a
 * heart whose chambers can be selected, molecules with true bond angles, the
 * solar system, the Earth's layers, and solids you can cut.
 *
 * Every model here is built from primitives with named components. That is a
 * deliberate limit: nothing is a photograph of a mesh we do not have, nothing
 * claims to be a scanned specimen, and the caption says what it is. The shapes
 * are proportions taken from the real object, which is what makes them teach.
 *
 * Scale notes are in the scene subtitle so a learner is never misled about
 * size: a cell is 10 µm across, a heart 12 cm, water 1 Å.
 */
import type { SceneNode, SceneSpec, Vec3 } from "./scene.js";

const deg = Math.PI / 180;

type NodeInit = Partial<SceneNode> & Pick<SceneNode, "id" | "label" | "geometry" | "position" | "material">;

function node(init: NodeInit): SceneNode {
  return { detail: undefined, rotation: undefined, ...init } as SceneNode;
}

function sphere(
  id: string,
  label: string,
  position: Vec3,
  radius: number,
  color: string,
  extra: Partial<SceneNode> = {},
): SceneNode {
  return node({
    id,
    label,
    position,
    geometry: { kind: "sphere", args: [radius, 32, 24] },
    material: { color, roughness: 0.55 },
    ...extra,
  });
}

function ellipsoid(
  id: string,
  label: string,
  position: Vec3,
  radius: number,
  scale: Vec3,
  color: string,
  extra: Partial<SceneNode> = {},
): SceneNode {
  return node({
    id,
    label,
    position,
    geometry: { kind: "ellipsoid", args: [radius, 32, 24] },
    scale,
    material: { color, roughness: 0.6 },
    ...extra,
  });
}

function capsule(
  id: string,
  label: string,
  position: Vec3,
  radius: number,
  length: number,
  color: string,
  extra: Partial<SceneNode> = {},
): SceneNode {
  return node({
    id,
    label,
    position,
    geometry: { kind: "capsule", args: [radius, length, 8, 20] },
    material: { color, roughness: 0.5 },
    ...extra,
  });
}

/** A cylinder that spans two points, which is how every bond and vessel is drawn. */
export function bondNode(
  id: string,
  label: string,
  from: Vec3,
  to: Vec3,
  radius: number,
  color: string,
  extra: Partial<SceneNode> = {},
): SceneNode {
  const midpoint: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  const delta: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...delta);
  // Three's cylinder runs along +Y; rotate +Y onto the bond direction.
  const yaw = Math.atan2(delta[0], delta[2]);
  const pitch = Math.acos(Math.max(-1, Math.min(1, delta[1] / (length || 1))));
  return node({
    id,
    label,
    position: midpoint,
    rotation: [pitch / deg, yaw / deg, 0],
    geometry: { kind: "cylinder", args: [radius, radius, length, 16] },
    material: { color, roughness: 0.4, metalness: 0.1 },
    ...extra,
  });
}

/** A flat ring, for orbits. */
function ring(id: string, label: string, radius: number, color: string, extra: Partial<SceneNode> = {}): SceneNode {
  return node({
    id,
    label,
    position: [0, 0, 0],
    rotation: [90, 0, 0],
    geometry: { kind: "torus", args: [radius, 0.012, 8, 128] },
    material: { color, opacity: 0.5, roughness: 1, emissive: color },
    decorative: true,
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// Plant cell
// ---------------------------------------------------------------------------

export function plantCellScene(): SceneSpec {
  const organelles: SceneNode[] = [
    // The wall is a box in a plant cell, not a bag: that shape is the lesson.
    node({
      id: "wall",
      label: "Cell wall",
      detail: "cellulose, rigid, keeps the cell shape",
      group: "wall",
      position: [0, 0, 0],
      geometry: { kind: "roundedBox", args: [11, 8, 9, 0.45, 4] },
      material: { color: "#cbb98a", opacity: 0.42, roughness: 0.9 },
      explode: [0, 0, 0],
    }),
    node({
      id: "membrane",
      label: "Cell membrane",
      detail: "controls what enters and leaves",
      group: "membrane",
      position: [0, 0, 0],
      geometry: { kind: "roundedBox", args: [10.6, 7.6, 8.6, 0.5, 4] },
      material: { color: "#8fd0a8", opacity: 0.24, roughness: 0.4 },
      explode: [0, 0, 0],
    }),
    ellipsoid("vacuole", "Vacuole", [2.6, -0.2, -0.6], 1, [2.3, 2.0, 2.0], "#7fc4e8", {
      detail: "stores water and salts; the turgor that keeps the cell firm",
      material: { color: "#7fc4e8", opacity: 0.45, roughness: 0.25 },
      explode: [2.6, -0.6, -1.6],
    }),
    sphere("nucleus", "Nucleus", [-2.3, 0.7, 1.0], 1.55, "#7c86d8", {
      detail: "holds the DNA, the instructions for everything the cell builds",
      group: "nucleus",
      explode: [-2.4, 1.0, 1.4],
    }),
    sphere("nucleolus", "Nucleolus", [-2.0, 0.9, 1.2], 0.55, "#4d3f8f", {
      group: "nucleus",
      explode: [-2.4, 1.0, 1.4],
    }),
    // Chloroplasts: lenticular, with grana stacked inside, as they are.
    capsule("chloroplast-a", "Chloroplast", [-2.6, -2.0, -1.6], 0.62, 1.5, "#3f8f46", {
      detail: "holds chlorophyll; light is captured here",
      group: "chloroplast",
      rotation: [24, 0, 32],
      explode: [-2.6, -2.4, -2.0],
    }),
    capsule("chloroplast-b", "Chloroplast", [2.0, 2.0, 1.8], 0.62, 1.5, "#4a9c50", {
      detail: "holds chlorophyll; light is captured here",
      group: "chloroplast",
      rotation: [-18, 40, 12],
      explode: [2.2, 2.6, 2.2],
    }),
    capsule("chloroplast-c", "Chloroplast", [-0.4, 2.6, -1.0], 0.55, 1.3, "#57a75c", {
      detail: "holds chlorophyll; light is captured here",
      group: "chloroplast",
      rotation: [10, -30, 60],
      explode: [-0.4, 3.0, -1.6],
    }),
    // Mitochondria: capsules with inner cristae folds.
    capsule("mitochondrion-a", "Mitochondrion", [1.0, -2.6, 1.4], 0.48, 1.15, "#b4563f", {
      detail: "releases energy from glucose by respiration",
      group: "mitochondrion",
      rotation: [12, 20, 64],
      explode: [1.4, -2.8, 1.8],
    }),
    capsule("mitochondrion-b", "Mitochondrion", [-3.2, 1.4, -1.4], 0.4, 0.95, "#c26850", {
      detail: "releases energy from glucose by respiration",
      group: "mitochondrion",
      rotation: [-20, -10, 70],
      explode: [-3.4, 1.6, -1.8],
    }),
  ];

  // Cristae: thin rings inside the mitochondria, so the fold is visible.
  for (let index = 0; index < 3; index += 1) {
    organelles.push(
      node({
        id: `crista-${index}`,
        label: "Cristae",
        group: "mitochondrion",
        position: [1.0 + index * 0.28, -2.6 + index * 0.1, 1.4 - index * 0.16],
        rotation: [12, 20, 64],
        geometry: { kind: "torus", args: [0.34, 0.05, 6, 20] },
        material: { color: "#e39a86", roughness: 0.6 },
        decorative: true,
      }),
    );
  }

  // Grana: the stacked discs that give a chloroplast its stripes.
  for (let stack = 0; stack < 4; stack += 1) {
    organelles.push(
      node({
        id: `granum-${stack}`,
        label: "Granum",
        group: "chloroplast",
        position: [-2.6 + stack * 0.16, -2.0 + stack * 0.22, -1.6 - stack * 0.1],
        rotation: [24, 0, 32],
        geometry: { kind: "cylinder", args: [0.3, 0.3, 0.08, 16] },
        material: { color: "#2e6b35", roughness: 0.7 },
        decorative: true,
      }),
    );
  }

  // Cytoplasm as a faint volume, so "inside" reads as a space.
  organelles.push(
    node({
      id: "cytoplasm",
      label: "Cytoplasm",
      detail: "the jelly where the reactions happen",
      group: "cytoplasm",
      position: [0, 0, 0],
      geometry: { kind: "roundedBox", args: [10.1, 7.1, 8.1, 0.5, 4] },
      material: { color: "#bfe3cb", opacity: 0.12, roughness: 1 },
      explode: [0, 0, 0],
    }),
  );

  for (let index = 0; index < 14; index += 1) {
    const angle = (index / 14) * Math.PI * 2;
    const radius = 2.4 + ((index * 7) % 5) * 0.45;
    organelles.push(
      sphere(
        `ribosome-${index}`,
        "Ribosome",
        [Math.cos(angle) * radius, Math.sin(angle * 1.3) * 1.9, Math.sin(angle) * radius * 0.7],
        0.13,
        "#e6d27a",
        { group: "ribosome", detail: "builds proteins", decorative: index > 5 },
      ),
    );
  }

  return {
    id: "plant-cell-3d",
    title: "Plant cell in 3D",
    subtitle: "about 50 µm across; organelles are enlarged so they can be seen",
    fidelity: "model",
    background: "#0d1b24",
    camera: { position: [10, 8, 15], target: [0, 0, 0], fov: 42 },
    lighting: "studio",
    nodes: organelles,
    views: [
      { id: "whole", label: "Whole cell", position: [10, 8, 15], target: [0, 0, 0] },
      { id: "inside", label: "Inside (wall off)", position: [9, 6, 13], target: [0, 0, 0], visible: ["nucleus", "chloroplast", "mitochondrion", "vacuole", "ribosome", "cytoplasm"] },
      { id: "nucleus", label: "The nucleus", position: [-1.2, 2.2, 6.4], target: [-2.3, 0.7, 1.0] },
      { id: "chloroplast", label: "A chloroplast", position: [-0.8, 0.4, 4.2], target: [-2.6, -2.0, -1.6] },
    ],
    caption: "scale model: the shapes follow the organelle's real form, and the sizes are enlarged to stay visible",
    fallbackIllustration: "plant-cell",
  };
}

// ---------------------------------------------------------------------------
// Animal cell
// ---------------------------------------------------------------------------

export function animalCellScene(): SceneSpec {
  return {
    id: "animal-cell-3d",
    title: "Animal cell in 3D",
    subtitle: "about 20 µm across; no wall, no chloroplast, no large vacuole",
    fidelity: "model",
    background: "#0d1b24",
    camera: { position: [8, 6, 12], target: [0, 0, 0], fov: 42 },
    lighting: "studio",
    nodes: [
      node({
        id: "membrane",
        label: "Cell membrane",
        detail: "the only boundary an animal cell has",
        group: "membrane",
        position: [0, 0, 0],
        geometry: { kind: "sphere", args: [5.4, 48, 32] },
        material: { color: "#8fd0a8", opacity: 0.18, roughness: 0.35 },
      }),
      ellipsoid("nucleus", "Nucleus", [-1.0, 0.6, 0.4], 1, [1.5, 1.4, 1.4], "#7c86d8", {
        detail: "holds the DNA",
        group: "nucleus",
        explode: [-1.4, 1.0, 0.8],
      }),
      sphere("nucleolus", "Nucleolus", [-0.7, 0.8, 0.6], 0.5, "#4d3f8f", { group: "nucleus", explode: [-1.4, 1.0, 0.8] }),
      capsule("mitochondrion-a", "Mitochondrion", [2.0, -1.4, 0.8], 0.45, 1.1, "#b4563f", {
        detail: "aerobic respiration: glucose to ATP",
        group: "mitochondrion",
        rotation: [16, 30, 58],
        explode: [2.4, -1.8, 1.2],
      }),
      capsule("mitochondrion-b", "Mitochondrion", [-0.4, -2.2, -1.6], 0.38, 0.9, "#c26850", {
        detail: "aerobic respiration: glucose to ATP",
        group: "mitochondrion",
        rotation: [-10, 50, 40],
        explode: [-0.4, -2.6, -2.0],
      }),
      node({
        id: "er",
        label: "Endoplasmic reticulum",
        detail: "folds proteins and moves them on",
        group: "er",
        position: [0.6, 1.8, -1.2],
        geometry: { kind: "torus", args: [0.85, 0.09, 8, 40] },
        rotation: [68, 12, 0],
        material: { color: "#c8b06b", roughness: 0.7 },
        explode: [0.8, 2.2, -1.6],
      }),
      sphere("golgi", "Golgi apparatus", [2.4, 1.4, -1.4], 0.5, "#d9a3c4", {
        detail: "packages and ships proteins",
        group: "golgi",
        explode: [2.6, 1.8, -1.8],
      }),
    ],
    views: [
      { id: "whole", label: "Whole cell", position: [8, 6, 12], target: [0, 0, 0] },
      { id: "inside", label: "Inside", position: [5, 4, 8], target: [0, 0, 0], visible: ["nucleus", "mitochondrion", "er", "golgi"] },
    ],
    caption: "scale model: an animal cell has no wall and no chloroplast, which is the difference worth seeing",
    fallbackIllustration: "animal-cell",
  };
}

// ---------------------------------------------------------------------------
// Human heart
// ---------------------------------------------------------------------------

export function heartScene(): SceneSpec {
  return {
    id: "heart-3d",
    title: "Human heart in 3D",
    subtitle: "about 12 cm; the muscle walls are shown thinner than life so the chambers can be seen",
    fidelity: "model",
    background: "#150d12",
    camera: { position: [9, 4, 13], target: [0, 0, 0], fov: 40 },
    lighting: "studio",
    nodes: [
      // The ventricular mass tapers to the apex, which is what makes the shape
      // read as a heart rather than as two balloons.
      node({
        id: "apex",
        label: "Apex",
        detail: "the pointed bottom, where the two ventricles meet",
        group: "apex",
        position: [0.2, -3.9, 0.1],
        geometry: { kind: "cone", args: [1.5, 2.4, 32] },
        material: { color: "#a03a44", roughness: 0.6 },
        explode: [0, -1.6, 0],
      }),
      ellipsoid("left-ventricle", "Left ventricle", [0.9, -1.6, 0.2], 1, [1.9, 2.7, 1.9], "#b8424a", {
        detail: "pumps oxygenated blood to the whole body; the thickest wall",
        group: "left-ventricle",
        explode: [1.6, -1.4, 0.4],
      }),
      ellipsoid("right-ventricle", "Right ventricle", [-1.5, -1.3, 0.1], 1, [1.6, 2.2, 1.7], "#8e4a6d", {
        detail: "pumps deoxygenated blood to the lungs",
        group: "right-ventricle",
        explode: [-2.0, -1.2, 0.2],
      }),
      sphere("left-atrium", "Left atrium", [1.2, 1.9, 0.3], 1.05, "#c95a63", {
        detail: "receives oxygenated blood from the lungs",
        group: "left-atrium",
        explode: [1.6, 2.2, 0.4],
      }),
      sphere("right-atrium", "Right atrium", [-1.7, 1.7, 0.2], 1.0, "#a25c80", {
        detail: "receives deoxygenated blood from the body",
        group: "right-atrium",
        explode: [-2.2, 2.0, 0.2],
      }),
      node({
        id: "aorta",
        label: "Aorta",
        detail: "the body's main artery, leaving the left ventricle",
        group: "aorta",
        position: [0.6, 3.4, -0.4],
        geometry: {
          kind: "tube",
          args: [0.42, 20, 12],
          path: [
            [0.9, 0.4, 0],
            [1.3, 2.0, -0.2],
            [0.9, 3.4, -0.5],
            [-0.4, 4.2, -0.7],
            [-1.8, 4.4, -0.6],
          ],
        },
        material: { color: "#d9695f", roughness: 0.5 },
        explode: [0.4, 1.4, -0.4],
      }),
      node({
        id: "pulmonary-artery",
        label: "Pulmonary artery",
        detail: "carries deoxygenated blood to the lungs",
        group: "pulmonary-artery",
        position: [-0.6, 2.8, 0.6],
        geometry: {
          kind: "tube",
          args: [0.3, 20, 12],
          path: [
            [-1.2, 0.6, 0.2],
            [-1.4, 1.8, 0.5],
            [-1.2, 2.8, 0.8],
            [-0.2, 3.4, 0.9],
            [0.8, 3.2, 0.6],
          ],
        },
        material: { color: "#5b6fb5", roughness: 0.5 },
        explode: [-0.8, 1.2, 0.8],
      }),
      node({
        id: "vena-cava",
        label: "Vena cava",
        detail: "returns deoxygenated blood from the body",
        group: "vena-cava",
        position: [-2.4, 2.6, -0.2],
        geometry: {
          kind: "tube",
          args: [0.34, 16, 10],
          path: [
            [-2.4, 4.2, -0.2],
            [-2.5, 3.0, -0.2],
            [-2.2, 2.0, -0.1],
            [-1.8, 1.6, 0],
          ],
        },
        material: { color: "#4b5ea3", roughness: 0.55 },
        explode: [-1.6, 1.6, -0.4],
      }),
      node({
        id: "aortic-valve",
        label: "Aortic valve",
        detail: "one-way, so blood cannot fall back into the ventricle",
        group: "valve",
        position: [0.9, 0.2, 0.1],
        rotation: [80, 0, 0],
        geometry: { kind: "torus", args: [0.62, 0.1, 8, 32] },
        material: { color: "#f0e6d2", roughness: 0.45 },
        explode: [0.9, 0.4, 0.4],
      }),
      // The coronary groove runs between the ventricles: one line that makes the
      // front of the heart legible.
      node({
        id: "coronary-groove",
        label: "Coronary groove",
        detail: "where the coronary arteries run, between the ventricles",
        group: "coronary",
        position: [0.2, -1.2, 1.4],
        rotation: [10, 0, 0],
        geometry: { kind: "torus", args: [1.55, 0.09, 8, 40] },
        material: { color: "#e7c07a", roughness: 0.5 },
        explode: [0, 0, 1.6],
      }),
      node({
        id: "septum",
        label: "Septum",
        detail: "the wall that keeps the two sides apart",
        group: "septum",
        position: [-0.3, -0.6, 0],
        geometry: { kind: "box", args: [0.16, 4.2, 2.2, 4, 4, 4] },
        material: { color: "#8f3b49", roughness: 0.7 },
        explode: [-0.3, 0, 1.4],
      }),
    ],
    views: [
      { id: "whole", label: "Whole heart", position: [9, 4, 13], target: [0, 0, 0] },
      { id: "front", label: "Front view", position: [0, 1, 16], target: [0, 0, 0] },
      { id: "vessels", label: "Great vessels", position: [2, 10, 9], target: [0, 3, 0], visible: ["aorta", "pulmonary-artery", "vena-cava"] },
      { id: "chambers", label: "Four chambers", position: [6, 5, 10], target: [0, 0, 0], visible: ["left-ventricle", "right-ventricle", "left-atrium", "right-atrium", "septum"] },
    ],
    caption: "anatomical model: chamber and vessel layout follows the real heart; the muscle is thinned so the inside can be seen",
    fallbackIllustration: "heart-anatomy",
  };
}

// ---------------------------------------------------------------------------
// Molecules
// ---------------------------------------------------------------------------

interface Atom {
  element: "H" | "C" | "N" | "O";
  position: Vec3;
}

const ATOM_STYLE: Record<Atom["element"], { color: string; radius: number }> = {
  H: { color: "#e8eef2", radius: 0.22 },
  C: { color: "#3b4046", radius: 0.4 },
  N: { color: "#4a6fd4", radius: 0.38 },
  O: { color: "#d4453f", radius: 0.36 },
};

function moleculeNodes(prefix: string, label: string, atoms: Atom[], bonds: Array<[number, number]>, extra: Partial<SceneNode> = {}): SceneNode[] {
  const nodes: SceneNode[] = [];
  atoms.forEach((atom, index) => {
    const style = ATOM_STYLE[atom.element];
    nodes.push(
      sphere(`${prefix}-${atom.element}${index}`, `${label}: ${atom.element}`, atom.position, style.radius, style.color, {
        group: prefix,
        detail: atom.element === "O" ? "oxygen" : atom.element === "H" ? "hydrogen" : atom.element === "C" ? "carbon" : "nitrogen",
        // Atoms separate radially, so "separate the parts" is meaningful on a
        // molecule: the bonds are what hold the shape together.
        explode: [atom.position[0] * 1.6, atom.position[1] * 1.6, atom.position[2] * 1.6],
        ...extra,
      }),
    );
  });
  for (const [a, b] of bonds) {
    nodes.push(
      bondNode(`${prefix}-bond-${a}-${b}`, `${label}: bond`, atoms[a]!.position, atoms[b]!.position, 0.07, "#b8c3cc", {
        group: prefix,
        decorative: true,
        ...extra,
      }),
    );
  }
  return nodes;
}

/** Water at its real 104.45 degree angle and 0.96 Å bond length. */
const WATER: Atom[] = [
  { element: "O", position: [0, 0, 0] },
  { element: "H", position: [0.757, 0.586, 0] },
  { element: "H", position: [-0.757, 0.586, 0] },
];

/** Methane: a tetrahedron, 109.5 degree H-C-H. */
const METHANE: Atom[] = [
  { element: "C", position: [0, 0, 0] },
  { element: "H", position: [0.629, 0.629, 0.629] },
  { element: "H", position: [-0.629, -0.629, 0.629] },
  { element: "H", position: [-0.629, 0.629, -0.629] },
  { element: "H", position: [0.629, -0.629, -0.629] },
];

/** Ammonia: a shallow pyramid, 107 degree H-N-H. */
const AMMONIA: Atom[] = [
  { element: "N", position: [0, 0.15, 0] },
  { element: "H", position: [0.94, -0.24, 0] },
  { element: "H", position: [-0.47, -0.24, 0.81] },
  { element: "H", position: [-0.47, -0.24, -0.81] },
];

/** Carbon dioxide: linear, which is why it has no dipole. */
const CARBON_DIOXIDE: Atom[] = [
  { element: "C", position: [0, 0, 0] },
  { element: "O", position: [1.16, 0, 0] },
  { element: "O", position: [-1.16, 0, 0] },
];

export function moleculesScene(): SceneSpec {
  const nodes: SceneNode[] = [
    ...moleculeNodes("water", "Water", WATER, [[0, 1], [0, 2]]),
    ...moleculeNodes("methane", "Methane", METHANE, [[0, 1], [0, 2], [0, 3], [0, 4]], { hidden: true }),
    ...moleculeNodes("ammonia", "Ammonia", AMMONIA, [[0, 1], [0, 2], [0, 3]], { hidden: true }),
    ...moleculeNodes("co2", "Carbon dioxide", CARBON_DIOXIDE, [[0, 1], [0, 2]], { hidden: true }),
  ];
  return {
    id: "molecules-3d",
    title: "Molecules in 3D",
    subtitle: "bond lengths and angles at true scale (Angstroms); atoms are drawn larger so bonds are visible",
    fidelity: "model",
    background: "#0a1116",
    camera: { position: [0, 1.2, 4.2], target: [0, 0, 0], fov: 40 },
    lighting: "lab",
    nodes,
    views: [
      { id: "water", label: "Water", position: [0, 1.2, 4.2], target: [0, 0, 0] },
      { id: "methane", label: "Methane", position: [1.8, 1.6, 3.6], target: [0, 0, 0] },
      { id: "ammonia", label: "Ammonia", position: [0, 0.6, 4.2], target: [0, 0, 0] },
      { id: "co2", label: "Carbon dioxide", position: [0, 0.2, 4.2], target: [0, 0, 0] },
    ],
    caption: "structural model: atoms placed at measured bond lengths and angles; radii are not to scale",
    fallbackIllustration: "molecule-water",
  };
}

/** The angle whose value is the point of the molecule. */
export const MOLECULE_FACTS: Record<string, { bondAngle: number; shape: string; why: string }> = {
  water: { bondAngle: 104.45, shape: "bent", why: "the bend makes water polar, so it dissolves salts and holds heat" },
  methane: { bondAngle: 109.47, shape: "tetrahedral", why: "four equal bonds at the tetrahedral angle: no dipole" },
  ammonia: { bondAngle: 107.3, shape: "trigonal pyramid", why: "the lone pair squeezes the angle below tetrahedral" },
  co2: { bondAngle: 180, shape: "linear", why: "two opposed dipoles cancel, so carbon dioxide is non-polar" },
};

// ---------------------------------------------------------------------------
// Solar system
// ---------------------------------------------------------------------------

interface PlanetSpec {
  id: string;
  label: string;
  radius: number;
  orbit: number;
  period: number;
  color: string;
  detail: string;
}

/** Distances are compressed: Neptune at 30 AU cannot share a screen with Mercury at 0.39. */
const PLANETS: PlanetSpec[] = [
  { id: "mercury", label: "Mercury", radius: 0.22, orbit: 3.2, period: 0.24, color: "#a9a29b", detail: "88 days per orbit, no atmosphere worth speaking of" },
  { id: "venus", label: "Venus", radius: 0.34, orbit: 4.4, period: 0.62, color: "#e0c17a", detail: "225 days; a runaway greenhouse" },
  { id: "earth", label: "Earth", radius: 0.36, orbit: 5.8, period: 1, color: "#4a86c8", detail: "365 days; the only one with liquid water on the surface" },
  { id: "mars", label: "Mars", radius: 0.28, orbit: 7.4, period: 1.88, color: "#c1683f", detail: "687 days; thin atmosphere, polar ice" },
  { id: "jupiter", label: "Jupiter", radius: 0.95, orbit: 10.6, period: 11.86, color: "#cbb18f", detail: "11.9 years; more massive than everything else combined" },
  { id: "saturn", label: "Saturn", radius: 0.82, orbit: 13.6, period: 29.46, color: "#dbcb9c", detail: "29.5 years; the rings are ice, not solid" },
  { id: "uranus", label: "Uranus", radius: 0.55, orbit: 16.2, period: 84, color: "#96cfd8", detail: "84 years; tipped on its side" },
  { id: "neptune", label: "Neptune", radius: 0.53, orbit: 18.6, period: 164.8, color: "#5a76c4", detail: "165 years; the furthest planet" },
];

export function solarSystemScene(): SceneSpec {
  const nodes: SceneNode[] = [
    sphere("sun", "Sun", [0, 0, 0], 1.5, "#f7d67a", {
      detail: "99.8 percent of the mass of the solar system",
      material: { color: "#f7d67a", emissive: "#f2b53c", roughness: 0.9 },
    }),
  ];
  for (const planet of PLANETS) {
    const phase = (planet.orbit * 1.7) % 360;
    const angle = (phase * Math.PI) / 180;
    nodes.push(
      sphere(planet.id, planet.label, [Math.cos(angle) * planet.orbit, 0, Math.sin(angle) * planet.orbit], planet.radius, planet.color, {
        detail: planet.detail,
        group: planet.id,
        orbit: { radius: planet.orbit, period: planet.period * 6, phase },
        explode: [0, 0, 0],
      }),
    );
    nodes.push(ring(`orbit-${planet.id}`, `${planet.label} orbit`, planet.orbit, "#4b5b6b"));
  }
  // Earth's moon: the reason we see phases.
  nodes.push(
    sphere("moon", "Moon", [6.6, 0.1, 0.4], 0.12, "#cfd4d8", {
      detail: "orbits Earth every 27.3 days; that orbit is why we see phases",
      group: "moon",
      orbit: { radius: 0.85, period: 1.6, phase: 0 },
      explode: [0, 0, 0],
    }),
  );
  // Star field: decorative points, so the scene reads as space.
  for (let index = 0; index < 60; index += 1) {
    const theta = index * 2.399;
    const radius = 24 + (index % 7) * 3;
    nodes.push(
      sphere(
        `star-${index}`,
        "Star",
        [Math.cos(theta) * radius, Math.sin(theta * 1.7) * radius * 0.6, Math.sin(theta) * radius],
        0.045,
        "#dfe8f0",
        { decorative: true, material: { color: "#dfe8f0", emissive: "#9fb6c9", roughness: 1 } },
      ),
    );
  }
  return {
    id: "solar-system-3d",
    title: "The solar system in 3D",
    subtitle: "distances compressed and planet sizes exaggerated; orbit periods are real ratios",
    fidelity: "model",
    background: "#04070d",
    camera: { position: [0, 22, 30], target: [0, 0, 0], fov: 45 },
    lighting: "space",
    nodes,
    views: [
      { id: "system", label: "Whole system", position: [0, 22, 30], target: [0, 0, 0] },
      { id: "inner", label: "Inner planets", position: [0, 9, 12], target: [0, 0, 0] },
      { id: "earth", label: "Earth and Moon", position: [7.6, 2.4, 4.2], target: [5.8, 0, 0] },
      { id: "edge", label: "From the edge", position: [26, 6, 26], target: [0, 0, 0] },
    ],
    caption: "scale model: orbit periods are in true ratio; distances and sizes are not, or nothing would be visible",
    fallbackIllustration: "solar-system",
  };
}

// ---------------------------------------------------------------------------
// Earth's layers
// ---------------------------------------------------------------------------

export function earthLayersScene(): SceneSpec {
  return {
    id: "earth-layers-3d",
    title: "Earth's layers in 3D",
    subtitle: "radius 6,371 km; each shell keeps its real proportion",
    fidelity: "model",
    background: "#05080d",
    camera: { position: [12, 7, 16], target: [0, 0, 0], fov: 40 },
    lighting: "space",
    nodes: [
      sphere("crust", "Crust", [0, 0, 0], 6.37, "#4e8a5e", {
        detail: "5 to 70 km thick: thinner, proportionally, than an apple's skin",
        group: "crust",
        material: { color: "#4e8a5e", roughness: 0.95 },
        explode: [0, 6.2, 0],
      }),
      sphere("mantle", "Mantle", [0, 0, 0], 6.0, "#b4653a", {
        detail: "2,900 km of slowly flowing rock; the plates ride on it",
        group: "mantle",
        material: { color: "#b4653a", roughness: 0.9 },
        explode: [0, 2.0, 0],
      }),
      sphere("outer-core", "Outer core", [0, 0, 0], 3.4, "#e0913a", {
        detail: "liquid iron and nickel; its motion makes the magnetic field",
        group: "outer-core",
        material: { color: "#e0913a", emissive: "#8a4208", roughness: 0.6 },
        explode: [0, -2.4, 0],
      }),
      sphere("inner-core", "Inner core", [0, 0, 0], 1.22, "#f5e2a8", {
        detail: "solid iron, about 5,400 degrees Celsius, kept solid by the pressure",
        group: "inner-core",
        material: { color: "#f5e2a8", emissive: "#c98b18", roughness: 0.5 },
        explode: [0, -6.0, 0],
      }),
    ],
    views: [
      { id: "whole", label: "The globe", position: [12, 7, 16], target: [0, 0, 0] },
      { id: "cut", label: "Layers separated", position: [14, 4, 18], target: [0, 0, 0] },
      { id: "core", label: "The core", position: [4, 2, 6], target: [0, -4, 0], visible: ["outer-core", "inner-core"] },
    ],
    caption: "scale model: the shells are in true proportion to each other",
    fallbackIllustration: "earth-layers",
  };
}

// ---------------------------------------------------------------------------
// Solids (mathematics)
// ---------------------------------------------------------------------------

export const SOLID_IDS = ["cube", "sphere", "cone", "pyramid"] as const;
export type SolidId = (typeof SOLID_IDS)[number];
export type SolidParams = Record<string, number>;

export interface SolidMetrics {
  volume: number;
  surfaceArea: number;
  /** The formula, printed as written, so the number can be checked. */
  formula: string;
}

const SOLIDS: Record<
  SolidId,
  { vertices: number; faces: number; edges: number; metrics: (size: number) => SolidMetrics }
> = {
  cube: {
    vertices: 8,
    faces: 6,
    edges: 12,
    metrics: (size) => ({
      volume: size ** 3,
      surfaceArea: 6 * size ** 2,
      formula: "V = s³, A = 6s²",
    }),
  },
  sphere: {
    vertices: 0,
    faces: 1,
    edges: 0,
    metrics: (size) => ({
      volume: (4 / 3) * Math.PI * size ** 3,
      surfaceArea: 4 * Math.PI * size ** 2,
      formula: "V = 4/3 πr³, A = 4πr²",
    }),
  },
  cone: {
    vertices: 1,
    faces: 2,
    edges: 1,
    metrics: (size) => {
      const slant = Math.hypot(size, size * 1.8);
      return {
        volume: (Math.PI * size ** 2 * (size * 1.8)) / 3,
        surfaceArea: Math.PI * size * (size + slant),
        formula: "V = πr²h/3, A = πr(r + l)",
      };
    },
  },
  pyramid: {
    vertices: 5,
    faces: 5,
    edges: 8,
    metrics: (size) => {
      const slant = Math.hypot(size * 1.1, size * 1.6);
      return {
        volume: (size * 2) ** 2 * (size * 1.6) / 3,
        surfaceArea: (size * 2) ** 2 + 2 * (size * 2) * slant,
        formula: "V = a²h/3, A = a² + 2al",
      };
    },
  },
};

export function solidMetrics(id: string, size: number): SolidMetrics | undefined {
  const solid = SOLIDS[id as SolidId];
  return solid ? solid.metrics(size) : undefined;
}

export function solidTopology(id: string): { vertices: number; faces: number; edges: number } | undefined {
  const solid = SOLIDS[id as SolidId];
  return solid ? { vertices: solid.vertices, faces: solid.faces, edges: solid.edges } : undefined;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function solidsScene(): SceneSpec {
  const solidNode = (id: string, label: string, geometry: SceneNode["geometry"], position: Vec3, color: string, detail: string): SceneNode =>
    node({
      id,
      label,
      detail,
      group: id,
      position,
      geometry,
      material: { color, roughness: 0.35, metalness: 0.1, flatShading: true },
      explode: [0, 0, 0],
    });
  return {
    id: "solids-3d",
    title: "Solids in 3D",
    subtitle: "size 2 units; turn it, then read the volume and the surface area",
    fidelity: "model",
    background: "#0b1116",
    camera: { position: [4.5, 3.4, 6.4], target: [0, 0.2, 0], fov: 42 },
    lighting: "lab",
    nodes: [
      solidNode("cube", "Cube", { kind: "box", args: [2, 2, 2, 2, 2, 2] }, [0, 1, 0], "#6d9dc5", "6 square faces, so A = 6s²"),
      solidNode("sphere", "Sphere", { kind: "sphere", args: [1.15, 48, 32] }, [3, 1.15, 0], "#c58a6d", "no flat faces; A = 4πr²"),
      solidNode("cone", "Cone", { kind: "cone", args: [1.05, 2.1, 48] }, [-3, 1.05, 0], "#8c6dc5", "one third of the cylinder around it"),
      solidNode("pyramid", "Pyramid", { kind: "cone", args: [1.5, 2.1, 4] }, [0, 1.05, 4.2], "#7dc58a", "a square base and four triangles"),
      solidNode("cut", "Cross-section", { kind: "plane", args: [3.2, 3.2] }, [0, 1, 0], "#f2e6c4", "a plane through the cube shows a square section"),
    ],
    views: [
      { id: "all", label: "All four", position: [4.5, 3.4, 8.4], target: [0, 1, 1.6] },
      { id: "cube", label: "The cube", position: [3.2, 2.6, 4.6], target: [0, 1, 0], visible: ["cube", "cut"] },
      { id: "sphere", label: "The sphere", position: [4.6, 2.4, 3.4], target: [3, 1.15, 0], visible: ["sphere"] },
      { id: "cone", label: "The cone", position: [0.6, 2.4, 3.4], target: [-3, 1.05, 0], visible: ["cone"] },
    ],
    caption: "scale model: volume and surface area are computed, not drawn",
    fallbackIllustration: "solids",
    parameters: [
      { id: "size", label: "Edge / radius", min: 0.5, max: 4, step: 0.1, value: 2, unit: "units" },
    ],
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const SCENE_BUILDERS: Record<string, () => SceneSpec> = {
  "plant-cell-3d": plantCellScene,
  "animal-cell-3d": animalCellScene,
  "heart-3d": heartScene,
  "molecules-3d": moleculesScene,
  "solar-system-3d": solarSystemScene,
  "earth-layers-3d": earthLayersScene,
  "solids-3d": solidsScene,
};

export function sceneById(id: string): SceneSpec | undefined {
  const builder = SCENE_BUILDERS[id];
  return builder ? builder() : undefined;
}

export function knownSceneIds(): string[] {
  return Object.keys(SCENE_BUILDERS);
}

/** A short line for the tutor's context: the parts worth naming. */
export function sceneBriefing(spec: SceneSpec): string {
  const parts = spec.nodes
    .filter((entry) => !entry.decorative)
    .slice(0, 8)
    .map((entry) => `${entry.label}${entry.detail ? ` (${entry.detail})` : ""}`);
  return `${spec.title}: ${parts.join("; ")}.`;
}
