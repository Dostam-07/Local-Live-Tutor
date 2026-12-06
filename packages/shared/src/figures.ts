/**
 * Blackboard figures v2 (Phase 5).
 *
 * The tutor describes a table, a graph, a labelled figure or a timeline as
 * DATA. This module converts that data into geometry: sampled graph points,
 * table cells, figure part positions. The frontend renders the geometry with
 * tldraw primitives; the tests assert the geometry, so a graph that "renders"
 * is a measured fact rather than a cast.
 *
 * No arbitrary code is executed: graph expressions go through the same safe
 * parser the exercises use, and unsupported syntax yields no points.
 */
import { sampleGraph } from "./exercises.js";
import type { BoardSnapshot } from "./board.js";

export type FigureKind = "diagram" | "flow" | "timeline" | "map";

export interface TableData {
  title?: string;
  columns: string[];
  rows: string[][];
}

export interface GraphData {
  title?: string;
  /** Safe arithmetic expression in x, e.g. "x^2 - 2". */
  expression?: string;
  /** Explicit points, used when there is no expression. */
  points?: Array<{ x: number; y: number }>;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  xLabel?: string;
  yLabel?: string;
}

export interface FigurePart {
  id?: string;
  label: string;
  detail?: string;
}

export interface FigureData {
  title?: string;
  kind: FigureKind;
  parts: FigurePart[];
}

export interface SectionData {
  title: string;
  subtitle?: string;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface TableGeometry {
  title?: string;
  columns: string[];
  rows: string[][];
  /** Relative column width (0..1), derived from content length. */
  columnWidths: number[];
  /** Tallest cell in characters, used to size the rows. */
  rowChars: number;
}

const MAX_CELL = 80;

/** Normalize a table: trim cells, clamp length, balance column widths. */
export function tableGeometry(data: TableData): TableGeometry {
  const columns = data.columns.map((column) => String(column).trim().slice(0, MAX_CELL));
  const rows = data.rows.map((row) =>
    columns.map((_, index) => String(row[index] ?? "").trim().slice(0, MAX_CELL)),
  );
  const widths = columns.map((column, index) => {
    const cellLengths = rows.map((row) => (row[index] ?? "").length);
    return Math.max(column.length, ...cellLengths, 3);
  });
  const total = widths.reduce((sum, width) => sum + width, 0) || 1;
  return {
    title: data.title,
    columns,
    rows,
    columnWidths: widths.map((width) => width / total),
    rowChars: Math.max(0, ...rows.map((row) => Math.max(0, ...row.map((cell) => cell.length)))),
  };
}

// ---------------------------------------------------------------------------
// Graphs
// ---------------------------------------------------------------------------

export interface GraphPoint {
  /** Normalized board position, 0..1 from the left. */
  x: number;
  /** Normalized board position, 0..1 from the TOP (SVG-like). */
  y: number;
  valid: boolean;
}

export interface GraphGeometry {
  title?: string;
  points: GraphPoint[];
  /** Normalized axes origin and extents. */
  axes: { x0: number; y0: number; w: number; h: number };
  xTicks: Array<{ value: number; position: number }>;
  yTicks: Array<{ value: number; position: number }>;
  xRange: { min: number; max: number };
  yRange: { min: number; max: number };
  xLabel?: string;
  yLabel?: string;
}

const DEFAULT_RANGE = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [];
  const step = (max - min) / (count - 1);
  return Array.from({ length: count }, (_, index) =>
    Number((min + step * index).toFixed(4)),
  );
}

/**
 * Graph geometry in normalized coordinates. `y` is flipped so larger values
 * are higher on the board, matching how a student reads an axis.
 */
export function graphGeometry(data: GraphData, samples = 80): GraphGeometry {
  const xMin = data.xMin ?? DEFAULT_RANGE.xMin;
  const xMax = data.xMax ?? DEFAULT_RANGE.xMax;
  const requestedYMin = data.yMin;
  const yMax = data.yMax ?? DEFAULT_RANGE.yMax;

  let raw: Array<{ x: number; y: number; valid: boolean }> = [];
  if (data.expression) {
    // Sampled against a provisional range only to discover the values; the
    // shape of the curve below is the same either way.
    raw = sampleGraph(
      data.expression,
      {},
      { xMin, xMax, yMin: requestedYMin ?? DEFAULT_RANGE.yMin, yMax },
      samples,
    );
  } else if (data.points?.length) {
    raw = data.points.map((point) => ({
      x: point.x,
      y: point.y,
      valid: Number.isFinite(point.x) && Number.isFinite(point.y),
    }));
  }

  /**
   * A chart of a quantity that cannot be negative (a rate, a price, a count)
   * gets a zero baseline unless the caller asked otherwise. The default range
   * started at -5, which spent half the plot on values the lesson never has and
   * left the axes in the middle of the frame.
   */
  const values = raw.filter((point) => point.valid).map((point) => point.y);
  const nonNegative = values.length > 0 && values.every((value) => value >= 0);
  const yMin = requestedYMin ?? (nonNegative ? 0 : DEFAULT_RANGE.yMin);
  const width = xMax - xMin || 1;
  const height = yMax - yMin || 1;

  const points: GraphPoint[] = raw.map((point) => ({
    x: (point.x - xMin) / width,
    // Clamp off-scale values so a steep curve does not fly off the frame.
    y: 1 - Math.min(1, Math.max(0, (point.y - yMin) / height)),
    valid: point.valid && Number.isFinite(point.x) && Number.isFinite(point.y),
  }));

  const zeroX = (0 - xMin) / width;
  const zeroY = 1 - (0 - yMin) / height;
  const axes = {
    x0: Math.min(1, Math.max(0, zeroX)),
    y0: Math.min(1, Math.max(0, zeroY)),
    w: 1,
    h: 1,
  };

  return {
    title: data.title,
    points,
    axes,
    xTicks: niceTicks(xMin, xMax).map((value) => ({
      value,
      position: (value - xMin) / width,
    })),
    yTicks: niceTicks(yMin, yMax).map((value) => ({
      value,
      position: 1 - (value - yMin) / height,
    })),
    xRange: { min: xMin, max: xMax },
    yRange: { min: yMin, max: yMax },
    xLabel: data.xLabel,
    yLabel: data.yLabel,
  };
}

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------

export interface FigurePartGeometry extends FigurePart {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FigureGeometry {
  title?: string;
  kind: FigureKind;
  parts: FigurePartGeometry[];
  /** True when parts are connected in order (flow and timeline). */
  connected: boolean;
}

/**
 * Part layout per figure kind, normalized 0..1:
 *  - flow: a left-to-right chain with arrows;
 *  - timeline: an evenly spaced line with parts above it;
 *  - diagram: a two-column grid of labelled boxes;
 *  - map: a grid of region labels.
 */
export function figureGeometry(data: FigureData): FigureGeometry {
  const parts = data.parts.filter((part) => part.label.trim().length > 0).slice(0, 9);
  if (parts.length === 0) {
    return { title: data.title, kind: data.kind, parts: [], connected: false };
  }
  const gap = 0.04;
  const width = (1 - gap * (parts.length - 1)) / parts.length;

  if (data.kind === "flow" || data.kind === "timeline") {
    const y = data.kind === "flow" ? 0.32 : 0.5;
    const h = data.kind === "flow" ? 0.28 : 0.2;
    return {
      title: data.title,
      kind: data.kind,
      connected: true,
      parts: parts.map((part, index) => ({
        ...part,
        x: index * (width + gap),
        y,
        w: width,
        h,
      })),
    };
  }

  // diagram / map: two columns, flow top to bottom.
  const columns = parts.length > 4 ? 3 : 2;
  const rows = Math.ceil(parts.length / columns);
  const cellW = (1 - gap * (columns - 1)) / columns;
  const cellH = (1 - gap * (rows - 1)) / rows;
  return {
    title: data.title,
    kind: data.kind,
    connected: false,
    parts: parts.map((part, index) => ({
      ...part,
      x: (index % columns) * (cellW + gap),
      y: Math.floor(index / columns) * (cellH + gap),
      w: cellW,
      h: Math.min(cellH, 0.3),
    })),
  };
}

// ---------------------------------------------------------------------------
// Snapshot outline
// ---------------------------------------------------------------------------

export interface BoardOutlineSection {
  id: string;
  title: string;
  subtitle?: string;
  objectIds: string[];
  roles: string[];
  figures: Array<{ id: string; label: string; kind?: string }>;
}

/**
 * A compact, id-bearing outline of the board for the tutor context: sections,
 * their objects and figure titles, so "the diagram from page 2" can resolve to
 * a real object id instead of a guess.
 */
export function boardOutline(snapshot: BoardSnapshot, limit = 12): BoardOutlineSection[] {
  const bySection = new Map<string, BoardOutlineSection>();
  const root: BoardOutlineSection = {
    id: "root",
    title: "Unsectioned",
    objectIds: [],
    roles: [],
    figures: [],
  };
  for (const object of snapshot.objects.slice(-80)) {
    const sectionId =
      object.type === "create_section" ? object.objectId : (object.sectionId ?? "root");
    let section = bySection.get(sectionId);
    if (!section) {
      const sectionObject = object.type === "create_section" ? object : undefined;
      section = {
        id: sectionId,
        title: sectionObject?.text ?? sectionId,
        subtitle: sectionObject?.label,
        objectIds: [],
        roles: [],
        figures: [],
      };
      bySection.set(sectionId, section);
    }
    if (object.type === "create_section") continue;
    section.objectIds.push(object.objectId);
    if (object.role) section.roles.push(object.role);
    if (object.type === "create_figure" || object.type === "create_graph") {
      section.figures.push({
        id: object.objectId,
        label: object.text ?? object.objectId,
        kind: object.role,
      });
    }
  }
  const sections = [...bySection.values()].filter(
    (section) => section.id !== "root" || section.objectIds.length > 0,
  );
  const result = sections.slice(0, limit);
  if (root.objectIds.length > 0 && !bySection.has("root")) result.push(root);
  return result;
}
