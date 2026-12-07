/**
 * Visual Intelligence Engine (Phase 21).
 *
 * The board could show data (a table, a graph, a labelled figure) and objects
 * the learner could change. What it could not do is *choose* how to teach
 * something visually. Every "diagram" was the same set of boxes, because the
 * only visual vocabulary was boxes.
 *
 * This module is the decision layer. Given what is being taught, it answers:
 * which medium actually teaches this, why that one, what the learner needs to
 * do with it, and what it must not pretend to be. The answer is produced from
 * declared capabilities by plain arithmetic, so it is the same every time and
 * can be argued with.
 *
 * Honesty rules encoded here:
 * - a medium is only offered if a real asset for it exists (`available`);
 * - every piece carries a `fidelity` label, so a schematic is never presented
 *   as a measurement and a still image is never presented as a simulation;
 * - a concept with no authored visual says so rather than falling back to a
 *   generic illustration.
 */
import type { ExplanationLevel } from "./levels.js";

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

export const VISUAL_MEDIA = [
  "photograph",
  "illustration",
  "diagram",
  "vector",
  "infographic",
  "flowchart",
  "animation",
  "chart",
  "model3d",
  "scene3d",
  "simulation",
  "lab",
] as const;
export type VisualMedium = (typeof VISUAL_MEDIA)[number];

export const MEDIUM_LABELS: Record<VisualMedium, string> = {
  photograph: "Photograph",
  illustration: "Illustration",
  diagram: "Detailed diagram",
  vector: "Vector drawing",
  infographic: "Infographic",
  flowchart: "Flowchart",
  animation: "Animated process",
  chart: "Interactive chart",
  model3d: "3D model",
  scene3d: "3D scene",
  simulation: "Simulation",
  lab: "Virtual lab",
};

/** One line saying what a medium is for, shown in the "why this" note. */
export const MEDIUM_PURPOSE: Record<VisualMedium, string> = {
  photograph: "what the thing really looks like",
  illustration: "recognisable structure with depth and layers",
  diagram: "every part named and pointed at",
  vector: "precision that survives any zoom",
  infographic: "relationships and comparisons at a glance",
  flowchart: "a sequence or a decision, step by step",
  animation: "change over time",
  chart: "numbers read as a shape",
  model3d: "real spatial structure you can turn over",
  scene3d: "places, orbits and scale",
  simulation: "what happens when a variable changes",
  lab: "a controlled experiment with measured readouts",
};

/**
 * How much a visual can be trusted as evidence. This is a label on the artefact,
 * not decoration: a learner (and the tutor) must be able to tell a measured
 * readout from a drawing of one.
 */
export const VISUAL_FIDELITIES = ["measured", "model", "schematic", "conceptual", "photographic"] as const;
export type VisualFidelity = (typeof VISUAL_FIDELITIES)[number];

export const FIDELITY_LABELS: Record<VisualFidelity, string> = {
  measured: "measured: values come from a computed model",
  model: "scale model: shape is accurate, not photographed",
  schematic: "schematic: parts and positions are illustrative",
  conceptual: "conceptual: shows the idea, not real numbers",
  photographic: "photograph: what it really looks like",
};

// ---------------------------------------------------------------------------
// What a concept needs
// ---------------------------------------------------------------------------

/** The capabilities a concept can ask a visual to provide. */
export interface VisualCapabilities {
  /** Real-world appearance matters (an insect, a rock, a city). */
  realWorld?: boolean;
  /** Structure you must turn over in your hands. */
  spatial3d?: boolean;
  /** Layered, recognisable anatomy rather than a box. */
  layeredShape?: boolean;
  /** A process with stages. */
  process?: boolean;
  /** Numbers worth plotting. */
  data?: boolean;
  /** Variables a learner can push and watch. */
  variables?: boolean;
  /** A branch or a decision. */
  sequence?: boolean;
  /** Side-by-side comparison or a summary. */
  comparison?: boolean;
  /** Geography: a place, a boundary, terrain. */
  geography?: boolean;
  /** Scale that is impossible to draw at one size (orbits, atoms). */
  scale?: boolean;
}

/** A real, renderable asset. `id` is stable and resolvable by the renderer. */
export interface VisualAssetRef {
  medium: VisualMedium;
  /** Which library this id belongs to: illustration | model | simulation | chart. */
  library: "illustration" | "model" | "simulation" | "chart" | "map";
  id: string;
  label: string;
  fidelity: VisualFidelity;
  /** What the learner does with it, in words. */
  interaction: string;
}

export interface VisualPack {
  concept: string;
  aliases: string[];
  subject: "math" | "science" | "language" | "history" | "geography";
  capabilities: VisualCapabilities;
  assets: VisualAssetRef[];
  /** One datum worth saying out loud with this visual. */
  teachingPoint: string;
  /** The order the pieces should be taught in, when there is more than one. */
  sequence?: readonly VisualMedium[];
}

/**
 * Curated content packs. A pack exists only where a real asset exists; nothing
 * here names a medium the renderer cannot draw.
 */
export const VISUAL_PACKS: readonly VisualPack[] = [
  {
    concept: "plant cell",
    aliases: ["plant cell", "cell", "organelle", "organelles", "chloroplast", "photosynthesis cell"],
    subject: "science",
    capabilities: { spatial3d: true, layeredShape: true, comparison: true, variables: true },
    teachingPoint: "the wall and the vacuole keep the cell firm, and the chloroplast carries the light reaction",
    sequence: ["illustration", "model3d", "lab"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "plant-cell",
        label: "Plant cell, labelled",
        fidelity: "schematic",
        interaction: "point at a part, the leader line and its job are named",
      },
      {
        medium: "model3d",
        library: "model",
        id: "plant-cell-3d",
        label: "Plant cell in 3D",
        fidelity: "model",
        interaction: "turn it, hide the wall, select an organelle",
      },
      {
        medium: "lab",
        library: "simulation",
        id: "photosynthesis",
        label: "Photosynthesis lab",
        fidelity: "measured",
        interaction: "change light and carbon dioxide, read the rate",
      },
    ],
  },
  {
    concept: "animal cell",
    aliases: ["animal cell", "human cell", "mitochondrion", "cell membrane"],
    subject: "science",
    capabilities: { spatial3d: true, layeredShape: true, comparison: true },
    teachingPoint: "no wall and no chloroplast: an animal cell relies on its membrane and mitochondria",
    sequence: ["illustration", "model3d"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "animal-cell",
        label: "Animal cell, labelled",
        fidelity: "schematic",
        interaction: "point at a part, the leader line and its job are named",
      },
      {
        medium: "model3d",
        library: "model",
        id: "animal-cell-3d",
        label: "Animal cell in 3D",
        fidelity: "model",
        interaction: "turn it, separate the organelles, select one",
      },
    ],
  },
  {
    concept: "human heart",
    aliases: ["heart", "circulation", "blood", "cardiac", "artery", "ventricle", "double circulation"],
    subject: "science",
    capabilities: { spatial3d: true, layeredShape: true, process: true },
    teachingPoint: "the right side pumps to the lungs and the left side pumps to the body, which is why the left wall is thicker",
    sequence: ["illustration", "model3d"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "heart-anatomy",
        label: "Heart, four chambers labelled",
        fidelity: "schematic",
        interaction: "point at a chamber, the blood path is named",
      },
      {
        medium: "model3d",
        library: "model",
        id: "heart-3d",
        label: "Heart in 3D",
        fidelity: "model",
        interaction: "turn it, hide the front wall, select a chamber",
      },
    ],
  },
  {
    concept: "molecule",
    aliases: ["molecule", "water molecule", "methane", "co2", "carbon dioxide", "bond", "bonding", "molecular geometry"],
    subject: "science",
    capabilities: { spatial3d: true, scale: true, comparison: true },
    teachingPoint: "the shape comes from the bond angles, so a molecule is a 3D object and not a formula",
    sequence: ["model3d"],
    assets: [
      {
        medium: "model3d",
        library: "model",
        id: "molecules-3d",
        label: "Molecules you can turn",
        fidelity: "model",
        interaction: "rotate, then pick a molecule: water, methane, ammonia, carbon dioxide",
      },
    ],
  },
  {
    concept: "solar system",
    aliases: ["solar system", "planet", "planets", "orbit", "astronomy", "earth orbit", "moon", "satellite"],
    subject: "science",
    capabilities: { spatial3d: true, scale: true, geography: true },
    teachingPoint: "a year is one orbit, and the further out you go the slower it is",
    sequence: ["scene3d"],
    assets: [
      {
        medium: "scene3d",
        library: "model",
        id: "solar-system-3d",
        label: "Solar system in 3D",
        fidelity: "model",
        interaction: "orbit the system, select a planet, run its orbit",
      },
    ],
  },
  {
    concept: "earth structure",
    aliases: ["earth layers", "earth structure", "core", "mantle", "crust", "plate tectonic", "tectonic plates", "volcano"],
    subject: "geography",
    capabilities: { spatial3d: true, layeredShape: true, geography: true },
    teachingPoint: "the crust is thinner than the skin of an apple over a 20 cm sphere",
    sequence: ["model3d"],
    assets: [
      {
        medium: "model3d",
        library: "model",
        id: "earth-layers-3d",
        label: "Earth's layers in 3D",
        fidelity: "model",
        interaction: "turn the globe, separate the layers, select a shell",
      },
    ],
  },
  {
    concept: "world map",
    aliases: ["map", "continent", "continents", "country", "countries", "ocean", "geography", "river", "mountain"],
    subject: "geography",
    capabilities: { geography: true, comparison: true },
    teachingPoint: "position and neighbours are the things a map answers",
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "world-map",
        label: "World map with terrain",
        fidelity: "schematic",
        interaction: "point at a landmass, its name and its neighbours are shown",
      },
    ],
  },
  {
    concept: "water cycle",
    aliases: ["water cycle", "evaporation", "condensation", "rain", "precipitation", "water"],
    subject: "science",
    capabilities: { process: true, sequence: true, layeredShape: true },
    teachingPoint: "the same water moves; nothing is created and nothing is destroyed",
    sequence: ["illustration", "animation"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "water-cycle",
        label: "The water cycle, staged",
        fidelity: "schematic",
        interaction: "point at a stage, the change of state is named",
      },
      {
        medium: "animation",
        library: "illustration",
        id: "water-cycle-animated",
        label: "The water cycle, animated",
        fidelity: "conceptual",
        interaction: "play the stages in order",
      },
    ],
  },
  {
    concept: "inclined plane",
    aliases: ["inclined plane", "ramp", "force", "friction", "slope", "acceleration", "newton", "gravity"],
    subject: "science",
    capabilities: { variables: true, spatial3d: true, data: true },
    teachingPoint: "the steeper the slope, the larger the component of weight along it",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "incline",
        label: "Inclined plane lab",
        fidelity: "measured",
        interaction: "change angle and mass, read the component and the acceleration",
      },
    ],
  },
  {
    concept: "pendulum",
    aliases: ["pendulum", "oscillation", "swing", "period", "shm"],
    subject: "science",
    capabilities: { variables: true, data: true, process: true },
    teachingPoint: "the period depends on length, not on how heavy the bob is",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "pendulum",
        label: "Pendulum lab",
        fidelity: "measured",
        interaction: "change length and amplitude, time the swing",
      },
    ],
  },
  {
    concept: "cooling curve",
    aliases: ["cooling", "temperature", "heat", "thermal", "newton cooling"],
    subject: "science",
    capabilities: { variables: true, data: true, process: true },
    teachingPoint: "the rate of cooling falls as the gap to the room falls",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "cooling",
        label: "Cooling curve lab",
        fidelity: "measured",
        interaction: "change the starting temperature, read the curve",
      },
    ],
  },
  {
    concept: "projectile",
    aliases: ["projectile", "trajectory", "throw", "launch", "parabola motion"],
    subject: "science",
    capabilities: { variables: true, data: true, spatial3d: true },
    teachingPoint: "the horizontal speed is constant and only the vertical speed changes",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "projectile",
        label: "Projectile lab",
        fidelity: "measured",
        interaction: "change speed and angle, read the range",
      },
    ],
  },
  {
    concept: "light intensity",
    aliases: ["light intensity", "inverse square", "luminosity", "distance light", "irradiance"],
    subject: "science",
    capabilities: { variables: true, data: true },
    teachingPoint: "twice the distance is a quarter of the intensity",
    sequence: ["lab"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "optics",
        label: "Light and distance lab",
        fidelity: "measured",
        interaction: "move the lamp, read the intensity",
      },
    ],
  },
  {
    concept: "reaction rate",
    aliases: ["reaction rate", "enzyme", "temperature enzyme", "catalyst", "denature", "rate of reaction"],
    subject: "science",
    capabilities: { variables: true, data: true, process: true },
    teachingPoint: "rate rises with temperature until the enzyme denatures, so the curve has a peak",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "enzyme",
        label: "Enzyme rate lab",
        fidelity: "measured",
        interaction: "change temperature and pH, read the rate",
      },
    ],
  },
  {
    concept: "graph shape",
    aliases: ["parabola", "quadratic", "graph", "curve", "function", "gradient", "slope of curve", "transformation"],
    subject: "math",
    capabilities: { data: true, variables: true },
    teachingPoint: "a, b and c each move the same curve in a different way",
    sequence: ["chart"],
    assets: [
      {
        medium: "chart",
        library: "chart",
        id: "parabola",
        label: "Quadratic explorer",
        fidelity: "measured",
        interaction: "change a, b and c, read the vertex and the roots",
      },
    ],
  },
  {
    concept: "solid geometry",
    aliases: ["solid", "3d shape", "cube", "cone", "sphere", "pyramid", "volume", "surface area", "cross section"],
    subject: "math",
    capabilities: { spatial3d: true, data: true, scale: true },
    teachingPoint: "volume scales with the cube of the size, surface area with the square",
    sequence: ["model3d", "chart"],
    assets: [
      {
        medium: "model3d",
        library: "model",
        id: "solids-3d",
        label: "Solids you can turn",
        fidelity: "model",
        interaction: "turn a solid, cut a cross-section, read volume and surface area",
      },
    ],
  },
  {
    concept: "area and perimeter",
    aliases: ["area", "perimeter", "triangle", "circle", "rectangle", "angle"],
    subject: "math",
    capabilities: { variables: true, layeredShape: true },
    teachingPoint: "the number changes when the shape changes, and the label says which number it is",
    sequence: ["illustration"],
    assets: [
      {
        medium: "vector",
        library: "illustration",
        id: "geometry-construction",
        label: "Geometric construction",
        fidelity: "measured",
        interaction: "move a vertex, read the angle and the sides",
      },
    ],
  },
  {
    concept: "skin layers",
    aliases: ["skin", "epidermis", "dermis", "hair follicle", "sweat gland", "integumentary"],
    subject: "science",
    capabilities: { spatial3d: true, layeredShape: true },
    teachingPoint: "the epidermis is a thin shield and the dermis holds the glands and the nerves",
    sequence: ["illustration"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "skin-layers",
        label: "Layers of the skin",
        fidelity: "schematic",
        interaction: "point at a layer, its job is named",
      },
    ],
  },
  {
    concept: "photosynthesis",
    aliases: ["photosynthesis", "leaf", "chlorophyll", "stomata", "light reaction"],
    subject: "science",
    capabilities: { process: true, layeredShape: true, variables: true, comparison: true },
    teachingPoint: "light and carbon dioxide are the two inputs that limit the rate, and oxygen is the output",
    sequence: ["illustration", "lab"],
    assets: [
      {
        medium: "illustration",
        library: "illustration",
        id: "leaf-cross-section",
        label: "Leaf cross-section",
        fidelity: "schematic",
        interaction: "point at a tissue, its role in the reaction is named",
      },
      {
        medium: "lab",
        library: "simulation",
        id: "photosynthesis",
        label: "Photosynthesis lab",
        fidelity: "measured",
        interaction: "change light and carbon dioxide, read the rate",
      },
    ],
  },
  {
    concept: "population",
    aliases: ["population", "growth", "bacteria", "doubling", "exponential"],
    subject: "science",
    capabilities: { variables: true, data: true, process: true },
    teachingPoint: "doubling time is what turns a small number into a huge one",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "population",
        label: "Population lab",
        fidelity: "measured",
        interaction: "change growth rate, read the doubling time",
      },
    ],
  },
  {
    concept: "dilution",
    aliases: ["dilution", "concentration", "molarity", "solution", "mole"],
    subject: "science",
    capabilities: { variables: true, data: true },
    teachingPoint: "adding water lowers the concentration without changing the amount of solute",
    sequence: ["lab"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "dilution",
        label: "Dilution lab",
        fidelity: "measured",
        interaction: "add water, read the new concentration",
      },
    ],
  },
  {
    concept: "lever",
    aliases: ["lever", "moment", "torque", "fulcrum", "balance"],
    subject: "science",
    capabilities: { variables: true, data: true, spatial3d: true },
    teachingPoint: "the moment is force times distance from the pivot",
    sequence: ["lab", "chart"],
    assets: [
      {
        medium: "lab",
        library: "simulation",
        id: "lever",
        label: "Lever lab",
        fidelity: "measured",
        interaction: "move the load and the effort, read the moments",
      },
    ],
  },
];

/** Concept lookup that survives "photosynthesis in a leaf" style input. */
export function visualPackFor(concept: string): VisualPack | undefined {
  const text = concept.toLowerCase();
  let best: { pack: VisualPack; score: number } | undefined;
  for (const pack of VISUAL_PACKS) {
    for (const alias of [pack.concept, ...pack.aliases]) {
      if (!text.includes(alias)) continue;
      // Longest alias wins, so "plant cell" is not answered by "cell".
      const score = alias.length;
      if (!best || score > best.score) best = { pack, score };
    }
  }
  return best?.pack;
}

export function knownVisualConcepts(): string[] {
  return VISUAL_PACKS.map((pack) => pack.concept);
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

/** What the learner should be able to do after seeing the visual. */
export const VISUAL_GOALS = ["recognise", "understand", "practise", "explore", "compare"] as const;
export type VisualGoal = (typeof VISUAL_GOALS)[number];

export interface VisualRequest {
  concept: string;
  subject?: VisualPack["subject"];
  level?: ExplanationLevel;
  goal?: VisualGoal;
  /** The learner asked to poke at something. */
  wantsInteraction?: boolean;
  /** The learner is on a phone: prefer fewer, lighter pieces. */
  compact?: boolean;
  /** WebGL is unavailable on this device, so 3D cannot be the only piece. */
  no3d?: boolean;
}

export interface PlannedVisual extends VisualAssetRef {
  /** Why this medium, in one clause the UI can show. */
  why: string;
  /** What the tutor says while it appears. */
  narration: string;
}

export interface SkippedMedium {
  medium: VisualMedium;
  why: string;
}

export interface VisualPlan {
  concept: string;
  pack: string;
  subject: VisualPack["subject"];
  level: ExplanationLevel;
  goal: VisualGoal;
  pieces: PlannedVisual[];
  skipped: SkippedMedium[];
  teachingPoint: string;
  /** True when nothing authored exists for this concept. */
  missing: boolean;
}

/**
 * Capability weights: how much each capability argues for each medium. These are
 * the whole decision. A capability nobody asked for contributes nothing.
 */
const WEIGHTS: Record<keyof VisualCapabilities, Partial<Record<VisualMedium, number>>> = {
  realWorld: { photograph: 6, illustration: 2, scene3d: 2 },
  spatial3d: { model3d: 8, scene3d: 6, simulation: 2, illustration: 2 },
  layeredShape: { illustration: 6, diagram: 4, vector: 3, model3d: 3 },
  process: { animation: 6, flowchart: 4, lab: 3, illustration: 1 },
  data: { chart: 6, lab: 3, infographic: 2 },
  variables: { lab: 7, simulation: 6, chart: 3 },
  sequence: { flowchart: 6, animation: 3, diagram: 2 },
  comparison: { infographic: 4, diagram: 3, chart: 2, illustration: 2 },
  geography: { scene3d: 4, illustration: 5, diagram: 3 },
  scale: { scene3d: 5, model3d: 3, infographic: 2 },
};

const LEVEL_ORDER: Record<ExplanationLevel, number> = {
  eli5: 0,
  beginner: 1,
  school: 2,
  exam: 3,
  advanced: 4,
};

/**
 * Choose the visual for a teaching moment.
 *
 * Deterministic: capability weights + availability + the lesson's goal decide
 * the order; ties break on the medium's position in `VISUAL_MEDIA`, so the same
 * request always produces the same plan.
 */
export function planVisual(request: VisualRequest): VisualPlan {
  const level = request.level ?? "school";
  const goal = request.goal ?? (request.wantsInteraction ? "explore" : "understand");
  const pack = visualPackFor(request.concept);
  if (!pack) {
    return {
      concept: request.concept,
      pack: "",
      subject: request.subject ?? "science",
      level,
      goal,
      pieces: [],
      skipped: [],
      teachingPoint: "no visual has been authored for this concept yet",
      missing: true,
    };
  }

  const wants3d = !request.no3d;
  const available = pack.assets.filter((asset) => !(asset.medium === "model3d" || asset.medium === "scene3d") || wants3d);

  const score = (asset: VisualAssetRef): number => {
    let total = 0;
    for (const capability of Object.keys(pack.capabilities) as Array<keyof VisualCapabilities>) {
      if (!pack.capabilities[capability]) continue;
      total += WEIGHTS[capability][asset.medium] ?? 0;
    }
    // Goals nudge, they do not decide.
    if (goal === "explore" && (asset.medium === "lab" || asset.medium === "model3d")) total += 3;
    if (goal === "practise" && asset.medium === "lab") total += 2;
    if (goal === "recognise" && (asset.medium === "illustration" || asset.medium === "photograph")) total += 3;
    if (goal === "compare" && asset.medium === "infographic") total += 3;
    // Young learners get the labelled picture first; advanced learners the machine.
    if (LEVEL_ORDER[level] <= 1 && (asset.medium === "illustration" || asset.medium === "photograph")) total += 2;
    if (LEVEL_ORDER[level] >= 3 && (asset.medium === "lab" || asset.medium === "chart")) total += 2;
    // A phone gets fewer pieces, so the heaviest one is not penalised but the
    // lightest extra is dropped later.
    return total;
  };

  const ranked = available
    .map((asset) => ({ asset, value: score(asset) }))
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      const order = pack.sequence ?? [];
      const ai = order.indexOf(a.asset.medium);
      const bi = order.indexOf(b.asset.medium);
      if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      return VISUAL_MEDIA.indexOf(a.asset.medium) - VISUAL_MEDIA.indexOf(b.asset.medium);
    });

  // Teaching order: the whole first, then the detail, then the thing you push.
  const sequence = pack.sequence ?? [];
  let chosen = ranked.filter((entry) => entry.value > 0).map((entry) => entry.asset);
  if (sequence.length > 0) {
    chosen = [...chosen].sort((a, b) => {
      const ai = sequence.indexOf(a.medium);
      const bi = sequence.indexOf(b.medium);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }
  if (request.compact) {
    // One piece on a phone, two at most: the first and the one you can touch.
    const interactive = chosen.find((asset) => asset.medium === "lab" || asset.medium === "model3d");
    chosen = interactive && interactive !== chosen[0] ? [chosen[0]!, interactive] : chosen.slice(0, 1);
  }

  const skipped: SkippedMedium[] = [];
  for (const medium of pack.assets.map((asset) => asset.medium)) {
    if (chosen.some((asset) => asset.medium === medium)) continue;
    skipped.push({ medium, why: "another piece for this concept teaches it better at this level" });
  }
  if (!wants3d && pack.capabilities.spatial3d) {
    skipped.push({ medium: "model3d", why: "3D is unavailable on this device, so the labelled illustration carries it" });
  }

  const pieces: PlannedVisual[] = chosen.map((asset) => ({
    ...asset,
    why: whyMedium(asset, pack, level, goal),
    narration: narrationFor(asset, pack),
  }));

  return {
    concept: pack.concept,
    pack: pack.concept,
    subject: pack.subject,
    level,
    goal,
    pieces,
    skipped,
    teachingPoint: pack.teachingPoint,
    missing: pieces.length === 0,
  };
}

function whyMedium(
  asset: VisualAssetRef,
  pack: VisualPack,
  level: ExplanationLevel,
  goal: VisualGoal,
): string {
  const capability = (Object.keys(pack.capabilities) as Array<keyof VisualCapabilities>).find(
    (key) => pack.capabilities[key] && (WEIGHTS[key][asset.medium] ?? 0) > 0,
  );
  const because = capability
    ? {
        spatial3d: "the structure only makes sense once you can turn it",
        layeredShape: "the parts are layered, so they have to be drawn as real shapes",
        process: "the change over time is the point",
        data: "the numbers are easier to read as a shape",
        variables: "the relationships only land when a variable moves",
        sequence: "the order is the thing being learned",
        comparison: "the difference between them is the lesson",
        geography: "position and neighbours are what the picture answers",
        scale: "the sizes cannot be shown at one scale",
        realWorld: "the learner needs to recognise the real thing",
      }[capability]
    : "it is the clearest way to show this";
  const goalNote =
    goal === "explore" && (asset.medium === "lab" || asset.medium === "model3d")
      ? " and you can explore it"
      : goal === "recognise" && (asset.medium === "illustration" || asset.medium === "photograph")
        ? " and it is what you should be able to name"
        : "";
  const levelNote = LEVEL_ORDER[level] <= 1 ? " at a first look" : "";
  return `${MEDIUM_LABELS[asset.medium]}: ${because}${goalNote}${levelNote}.`;
}

function narrationFor(asset: VisualAssetRef, pack: VisualPack): string {
  if (asset.medium === "model3d" || asset.medium === "scene3d") {
    return `Here it is in three dimensions. Turn it, then tell me which part you want to open.`;
  }
  if (asset.medium === "lab") {
    return `Before I tell you, predict: what happens when the variable goes up?`;
  }
  if (asset.medium === "chart") {
    return `Watch the shape rather than the numbers: what does the curve do as it moves right?`;
  }
  return `Look at the diagram. ${pack.teachingPoint}.`;
}

/**
 * Does a visual belong to the lesson the learner is actually in?
 *
 * The failure this prevents: a lesson on photosynthesis answered with a
 * quadratic graph. A visual is allowed when the lesson's own words appear in the
 * pack that owns the asset, or when the asset's own concepts appear in the
 * lesson. Anything else is refused, and the tutor is told to teach without it.
 */
export function visualFitsLesson(assetId: string, lessonText: string): { fits: boolean; why: string } {
  const lesson = lessonText.toLowerCase();
  if (lesson.trim().length === 0) return { fits: true, why: "no lesson topic recorded yet" };
  const pack = VISUAL_PACKS.find((entry) => entry.assets.some((asset) => asset.id === assetId));
  if (!pack) return { fits: false, why: `there is no authored visual called ${assetId}` };
  const names = [pack.concept, ...pack.aliases].filter((name) => name.length > 3);
  const matched = names.find((name) => lesson.includes(name));
  if (matched) return { fits: true, why: `the lesson mentions ${matched}` };
  // The other direction: the lesson names something the pack teaches about.
  const lessonWords = lesson.split(/[^a-z0-9]+/).filter((word) => word.length > 3);
  const packWords = new Set(
    [pack.concept, ...pack.aliases, pack.teachingPoint]
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3),
  );
  const overlap = lessonWords.find((word) => packWords.has(word));
  if (overlap) return { fits: true, why: `the lesson and the visual both concern ${overlap}` };
  return {
    fits: false,
    why: `"${assetId}" is about ${pack.concept}, and this lesson is not: showing it would teach the wrong thing`,
  };
}

export function validateVisualPlan(plan: VisualPlan): string[] {
  const issues: string[] = [];
  if (!plan.missing && plan.pieces.length === 0) issues.push("a plan with a pack must offer at least one piece");
  const seen = new Set<string>();
  for (const piece of plan.pieces) {
    if (seen.has(piece.id)) issues.push(`duplicate asset id: ${piece.id}`);
    seen.add(piece.id);
    if (!piece.why.trim()) issues.push(`piece ${piece.id} does not say why it is here`);
    if (!piece.interaction.trim()) issues.push(`piece ${piece.id} does not say what the learner does`);
  }
  if (plan.missing && plan.pieces.length > 0) issues.push("a missing concept cannot have pieces");
  return issues;
}

export function planVisualFor(concept: string, level: ExplanationLevel = "school"): VisualPlan {
  return planVisual({ concept, level });
}
