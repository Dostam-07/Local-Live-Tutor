/**
 * The vector illustration grammar (Phase 21).
 *
 * A diagram used to be a row of boxes with a word inside. This module replaces
 * that with an illustration *scene*: layered paths with gradients and shading,
 * real anatomy (grana stacks, cristae, valve cusps, contour bands), and labels
 * that are laid out by arithmetic rather than by hand, so no label ever lands on
 * the drawing or on another label.
 *
 * Everything here is pure: the paths are computed, the label positions are
 * computed, and the same scene is produced every time. The frontend renders the
 * result into SVG; the tests read the same numbers.
 */

export const ILLUSTRATION_IDS = [
  "plant-cell",
  "animal-cell",
  "heart-anatomy",
  "leaf-cross-section",
  "water-cycle",
  "water-cycle-animated",
  "world-map",
  "skin-layers",
  "earth-layers",
  "solar-system",
  "solids",
  "geometry-construction",
  "molecule-water",
] as const;
export type IllustrationId = (typeof ILLUSTRATION_IDS)[number];

export interface IllustrationShape {
  id: string;
  /** SVG path data in scene units. */
  d?: string;
  /** A circle instead of a path, for pores and ribosomes. */
  circle?: [number, number, number];
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  /** Gradient id declared by the scene. */
  gradient?: string;
  /** Shown dimmed unless the component is selected or highlighted. */
  dimOpacity?: number;
  /** Which component this belongs to (for selecting and highlighting). */
  component?: string;
}

export interface IllustrationLayer {
  id: string;
  shapes: IllustrationShape[];
}

export interface IllustrationLabel {
  id: string;
  text: string;
  detail?: string;
  /** The point on the drawing the leader line points at. */
  at: [number, number];
  /** The component the label belongs to. */
  component?: string;
}

export interface IllustrationStage {
  id: string;
  label: string;
  detail: string;
  /** Components that light up in this stage. */
  components: string[];
}

export interface IllustrationScene {
  id: string;
  title: string;
  subtitle?: string;
  width: number;
  height: number;
  palette: Record<string, string>;
  gradients: Array<{ id: string; from: string; to: string; angle?: number }>;
  layers: IllustrationLayer[];
  labels: IllustrationLabel[];
  stages?: IllustrationStage[];
  /** Honest one-line note shown under the drawing. */
  caption: string;
  /**
   * Where the drawing sits on the plate, so labels get real margins instead of
   * being laid over the artwork. The layers are translated by this offset; the
   * label layout treats `content` as the area it must stay out of.
   */
  drawOffset?: [number, number];
  /** The drawing's own bounding box in plate coordinates. */
  content?: [number, number, number, number];
  /** Text set inside the drawing (axis names, era labels). */
  annotations?: Array<{ id: string; text: string; x: number; y: number; size?: number; weight?: number; anchor?: "start" | "middle" | "end" }>;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** A small deterministic generator, so wobble is art rather than noise. */
export function seeded(seed: number): () => number {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

const n = (value: number) => Math.round(value * 100) / 100;

/** Catmull-Rom through the points, as one closed cubic path. */
export function smoothClosedPath(points: Array<[number, number]>): string {
  if (points.length < 3) return "";
  const at = (index: number) => points[(index + points.length) % points.length]!;
  let d = `M${n(points[0]![0])} ${n(points[0]![1])}`;
  for (let index = 0; index < points.length; index += 1) {
    const p0 = at(index - 1);
    const p1 = at(index);
    const p2 = at(index + 1);
    const p3 = at(index + 2);
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}Z`;
}

/** An organic closed shape: an ellipse with a per-point radius wobble. */
export function blobPath(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options: { wobble?: number; seed?: number; points?: number; rotation?: number; squash?: number } = {},
): string {
  const { wobble = 0.08, seed = 7, points = 14, rotation = 0, squash = 1 } = options;
  const random = seeded(seed);
  const radians = (rotation * Math.PI) / 180;
  const keyPoints: Array<[number, number]> = [];
  for (let index = 0; index < points; index += 1) {
    const angle = (index / points) * Math.PI * 2 + radians;
    const scale = 1 + (random() - 0.5) * 2 * wobble;
    const x = Math.cos(angle) * rx * scale;
    const y = Math.sin(angle) * ry * scale * squash;
    keyPoints.push([cx + x * Math.cos(radians) - y * Math.sin(radians), cy + x * Math.sin(radians) + y * Math.cos(radians)]);
  }
  return smoothClosedPath(keyPoints);
}

/** A rotated ellipse as four cubic segments. */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number, rotation = 0): string {
  const k = 0.5522847498;
  const radians = (rotation * Math.PI) / 180;
  const point = (x: number, y: number): [number, number] => [
    cx + x * Math.cos(radians) - y * Math.sin(radians),
    cy + x * Math.sin(radians) + y * Math.cos(radians),
  ];
  const [ax, ay] = point(rx, 0);
  const [bx, by] = point(0, ry);
  const [cx2, cy2] = point(-rx, 0);
  const [dx, dy] = point(0, -ry);
  const [c1x, c1y] = point(rx, ry * k);
  const [c2x, c2y] = point(rx * k, ry);
  const [c3x, c3y] = point(-rx * k, ry);
  const [c4x, c4y] = point(-rx, ry * k);
  const [c5x, c5y] = point(-rx, -ry * k);
  const [c6x, c6y] = point(-rx * k, -ry);
  const [c7x, c7y] = point(rx * k, -ry);
  const [c8x, c8y] = point(rx, -ry * k);
  return [
    `M${n(ax)} ${n(ay)}`,
    `C${n(c1x)} ${n(c1y)} ${n(c2x)} ${n(c2y)} ${n(bx)} ${n(by)}`,
    `C${n(c3x)} ${n(c3y)} ${n(c4x)} ${n(c4y)} ${n(cx2)} ${n(cy2)}`,
    `C${n(c5x)} ${n(c5y)} ${n(c6x)} ${n(c6y)} ${n(dx)} ${n(dy)}`,
    `C${n(c7x)} ${n(c7y)} ${n(c8x)} ${n(c8y)} ${n(ax)} ${n(ay)}`,
    "Z",
  ].join("");
}

export function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.min(r, w / 2, h / 2);
  const k = radius * (1 - 0.5522847498);
  return [
    `M${n(x + radius)} ${n(y)}`,
    `H${n(x + w - radius)}`,
    `C${n(x + w - k)} ${n(y)} ${n(x + w)} ${n(y + k)} ${n(x + w)} ${n(y + radius)}`,
    `V${n(y + h - radius)}`,
    `C${n(x + w)} ${n(y + h - k)} ${n(x + w - k)} ${n(y + h)} ${n(x + w - radius)} ${n(y + h)}`,
    `H${n(x + radius)}`,
    `C${n(x + k)} ${n(y + h)} ${n(x)} ${n(y + h - k)} ${n(x)} ${n(y + h - radius)}`,
    `V${n(y + radius)}`,
    `C${n(x)} ${n(y + k)} ${n(x + k)} ${n(y)} ${n(x + radius)} ${n(y)}`,
    "Z",
  ].join("");
}

/** A closed polygon, used for landmasses and crystal faces. */
export function polygonPath(points: Array<[number, number]>, smooth = true): string {
  return smooth ? smoothClosedPath(points) : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
}

/** A band across the scene with a wobbled top edge: a tissue layer, a terrain. */
export function bandPath(
  x: number,
  y: number,
  width: number,
  height: number,
  options: { seed?: number; amplitude?: number } = {},
): string {
  const { seed = 3, amplitude = 6 } = options;
  const random = seeded(seed);
  const steps = 8;
  const top: Array<[number, number]> = [];
  for (let index = 0; index <= steps; index += 1) {
    top.push([x + (width * index) / steps, y + (random() - 0.5) * amplitude]);
  }
  const bottom: Array<[number, number]> = [];
  for (let index = steps; index >= 0; index -= 1) {
    bottom.push([x + (width * index) / steps, y + height + (random() - 0.5) * amplitude]);
  }
  return polygonPath([...top, ...bottom]);
}

// ---------------------------------------------------------------------------
// Label layout
// ---------------------------------------------------------------------------

export interface ListedLabel {
  id: string;
  text: string;
  detail?: string;
  side: "left" | "right";
  /** Where the label chip sits. */
  x: number;
  y: number;
  anchor: "start" | "end";
  /** Leader line from the chip to the point on the drawing. */
  leader: Array<[number, number]>;
  component?: string;
}

export interface LabelLayout {
  labels: ListedLabel[];
  /** The margins reserved on each side, so the drawing can be inset. */
  margins: { left: number; right: number };
  /** True when every label has a gap to its neighbours. */
  clean: boolean;
}

const LABEL_HEIGHT = 42;
const LABEL_GAP = 8;

/**
 * Lay labels out in two columns, either side of the drawing, with leader lines.
 *
 * Deterministic: labels are ordered by their anchor's vertical position, then
 * pushed apart top to bottom. A label that would collide is moved down, and if
 * the column overflows it is moved up from the bottom. `clean` reports whether
 * that push succeeded without one landing on another.
 */
export function layoutIllustrationLabels(
  scene: Pick<IllustrationScene, "width" | "height" | "labels" | "content" | "drawOffset">,
  options: { margin?: number; chipWidth?: number } = {},
): LabelLayout {
  const margin = options.margin ?? 14;
  const offset = scene.drawOffset ?? [0, 0];
  // The drawing's own box decides where chips can live. Without a declared box
  // the plate is assumed to be all drawing, and the chips get a thin margin.
  const content = scene.content ?? [60 + offset[0], 24 + offset[1], scene.width - 60 + offset[0], scene.height - 24 + offset[1]];
  const bandLeft = Math.max(0, content[0] - margin);
  const bandRight = Math.max(0, scene.width - content[2] - margin);
  // Chips never spill into the artwork: the narrower side sets the width.
  const chipWidth = options.chipWidth ?? Math.floor(Math.max(96, Math.min(196, Math.min(bandLeft, bandRight) - 6)));
  const usableTop = margin + 4;
  const usableBottom = scene.height - margin - LABEL_HEIGHT;
  const centre = (content[0] + content[2]) / 2;

  const bySide = { left: [] as IllustrationLabel[], right: [] as IllustrationLabel[] };
  for (const label of scene.labels) {
    bySide[label.at[0] + offset[0] <= centre ? "left" : "right"].push(label);
  }
  // Balance the columns. A plate with six anchors on one side would stack six
  // chips there and cross six leader lines; the ones furthest from the column
  // move to the other side, which shortens every line instead of lengthening it.
  const capacity = Math.max(1, Math.floor((usableBottom - usableTop) / (LABEL_HEIGHT + LABEL_GAP)) + 1);
  for (const from of ["left", "right"] as const) {
    const to = from === "left" ? "right" : "left";
    while (bySide[from].length > capacity && bySide[to].length < capacity) {
      const sorted = bySide[from].slice().sort((a, b) => a.at[0] - b.at[0]);
      const moved = from === "left" ? sorted[sorted.length - 1]! : sorted[0]!;
      bySide[from] = bySide[from].filter((label) => label !== moved);
      bySide[to].push(moved);
    }
  }

  const labels: ListedLabel[] = [];
  let clean = true;
  for (const side of ["left", "right"] as const) {
    const column = bySide[side].slice().sort((a, b) => a.at[1] - b.at[1]);
    const placed: number[] = [];
    let previous = -Infinity;
    column.forEach((label, index) => {
      let y = label.at[1] - LABEL_HEIGHT / 2;
      if (y < usableTop) y = usableTop;
      if (y < previous + LABEL_HEIGHT + LABEL_GAP) y = previous + LABEL_HEIGHT + LABEL_GAP;
      // Overflow: push the whole column back up, evenly.
      if (y > usableBottom) {
        const overflow = y - usableBottom;
        y -= overflow;
        if (placed.length > 0) {
          for (let back = placed.length - 1; back >= 0; back -= 1) {
            if (placed[back]! > y - LABEL_HEIGHT - LABEL_GAP) {
              placed[back] = y - LABEL_HEIGHT - LABEL_GAP;
              y = placed[back]!;
            } else break;
          }
        }
      }
      for (const other of placed) {
        if (Math.abs(other - y) < LABEL_HEIGHT) clean = false;
      }
      placed.push(y);
      previous = y;
      const x = side === "left" ? margin : scene.width - margin - chipWidth;
      const chipCentreY = y + LABEL_HEIGHT / 2;
      const chipInner = side === "left" ? margin + chipWidth : scene.width - margin - chipWidth;
      const elbowX = side === "left" ? chipInner + 12 : chipInner - 12;
      const targetX = label.at[0] + offset[0];
      const targetY = label.at[1] + offset[1];
      labels.push({
        id: label.id,
        text: label.text,
        detail: label.detail,
        side,
        x,
        y,
        anchor: side === "left" ? "start" : "end",
        leader: [
          [side === "left" ? chipInner : chipInner, chipCentreY],
          [elbowX, chipCentreY],
          [targetX + (side === "left" ? -8 : 8), targetY],
        ],
        component: label.component,
      });
      void index;
    });
  }

  return {
    labels,
    margins: {
      left: bandLeft,
      right: bandRight,
    },
    clean,
  };
}

/** Highlight state for one component, so the renderer and tests agree. */
export function illustrationComponentState(
  scene: IllustrationScene,
  active: { highlighted?: string | null; selected?: string | null; hidden?: string[] },
): { dimmed: Set<string>; active: Set<string>; visible: Set<string> } {
  const dimmed = new Set<string>();
  const hot = new Set<string>();
  if (active.highlighted) hot.add(active.highlighted);
  if (active.selected) hot.add(active.selected);
  const components = new Set<string>();
  for (const layer of scene.layers) {
    for (const shape of layer.shapes) if (shape.component) components.add(shape.component);
  }
  if (hot.size > 0) {
    for (const component of components) if (!hot.has(component)) dimmed.add(component);
  }
  const hidden = new Set(active.hidden ?? []);
  return { dimmed, active: hot, visible: new Set([...components].filter((component) => !hidden.has(component))) };
}

// The builders themselves live in illustrations.ts, which imports this file for
// the grammar only, so there is no cycle at start-up.
