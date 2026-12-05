import { describe, expect, it } from "vitest";

import {
  boardOutline,
  figureGeometry,
  graphGeometry,
  tableGeometry,
} from "../src/figures.js";
import { whiteboardOpSchema } from "../src/schemas.js";
import type { BoardSnapshot } from "../src/board.js";

describe("graph geometry", () => {
  it("samples an expression into normalized points", () => {
    const geometry = graphGeometry({ expression: "x^2", xMin: -3, xMax: 3, yMin: 0, yMax: 9 }, 30);
    expect(geometry.points).toHaveLength(30);
    expect(geometry.points.every((point) => point.valid)).toBe(true);
    // x = 0 sits at the middle; y = 0 sits at the bottom.
    const middle = geometry.points[15];
    expect(middle?.x).toBeCloseTo(0.5, 1);
    expect(middle?.y).toBeCloseTo(1, 1);
    // Endpoints reach the top of the range.
    expect(geometry.points[0]?.y).toBeCloseTo(0, 1);
    expect(geometry.points.at(-1)?.y).toBeCloseTo(0, 1);
  });

  it("flips y so larger values are higher on the board", () => {
    const geometry = graphGeometry({
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 10 },
      ],
      xMin: 0,
      xMax: 1,
      yMin: 0,
      yMax: 10,
    });
    expect(geometry.points[0]?.y).toBeCloseTo(1, 5);
    expect(geometry.points[1]?.y).toBeCloseTo(0, 5);
  });

  it("draws axes and ticks from the range", () => {
    const geometry = graphGeometry({ expression: "x", xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
    expect(geometry.axes.x0).toBeCloseTo(0.5, 5);
    expect(geometry.axes.y0).toBeCloseTo(0.5, 5);
    expect(geometry.xTicks).toHaveLength(5);
    expect(geometry.xTicks[0]?.value).toBe(-5);
    expect(geometry.yTicks.at(-1)?.value).toBe(5);
  });

  it("marks an expression it cannot evaluate as invalid instead of throwing", () => {
    const geometry = graphGeometry({ expression: "x %%" });
    expect(geometry.points.every((point) => !point.valid)).toBe(true);
  });
});

describe("table geometry", () => {
  it("clamps cells and balances column widths", () => {
    const geometry = tableGeometry({
      columns: ["Fraction", "Decimal", "Percent"],
      rows: [
        ["1/2", "0.5", "50%"],
        ["1/4", "0.25", "25%"],
      ],
    });
    expect(geometry.rows).toHaveLength(2);
    expect(geometry.columnWidths).toHaveLength(3);
    expect(geometry.columnWidths.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    // "Fraction" is the longest column, so it is the widest.
    expect(geometry.columnWidths[0]).toBeGreaterThan(geometry.columnWidths[1] ?? 0);
  });
});

describe("figure geometry", () => {
  it("lays out a flow left to right with equal widths", () => {
    const geometry = figureGeometry({
      kind: "flow",
      parts: [{ label: "Evaporation" }, { label: "Condensation" }, { label: "Precipitation" }],
    });
    expect(geometry.connected).toBe(true);
    expect(geometry.parts[0]?.x).toBe(0);
    expect(geometry.parts[1]?.x).toBeGreaterThan(geometry.parts[0]?.x ?? 0);
    expect(geometry.parts[2]?.x).toBeGreaterThan(geometry.parts[1]?.x ?? 0);
    for (const part of geometry.parts) expect(part.w).toBeGreaterThan(0.2);
  });

  it("lays out a diagram in a grid", () => {
    const geometry = figureGeometry({
      kind: "diagram",
      parts: [{ label: "Leaf" }, { label: "Stem" }, { label: "Root" }, { label: "Flower" }],
    });
    expect(geometry.connected).toBe(false);
    expect(geometry.parts[1]?.y).toBeCloseTo(geometry.parts[0]?.y ?? 0, 5);
    expect(geometry.parts[2]?.y).toBeGreaterThan(geometry.parts[0]?.y ?? 0);
  });
});

describe("protocol v2 ops", () => {
  it("validates the new ops and rejects a graph with no data", () => {
    expect(
      whiteboardOpSchema.safeParse({
        type: "create_graph",
        payload: { expression: "x^2", xMin: -3, xMax: 3 },
      }).success,
    ).toBe(true);
    expect(
      whiteboardOpSchema.safeParse({ type: "create_graph", payload: { title: "empty" } }).success,
    ).toBe(false);
    expect(
      whiteboardOpSchema.safeParse({
        type: "create_figure",
        payload: { kind: "flow", parts: [{ label: "Start" }, { label: "End" }] },
      }).success,
    ).toBe(true);
    expect(
      whiteboardOpSchema.safeParse({
        type: "reveal",
        payload: { targetObjectId: "step-1" },
      }).success,
    ).toBe(true);
    expect(
      whiteboardOpSchema.safeParse({
        type: "annotate",
        payload: { targetObjectId: "student-1", text: "Correct because the denominators match." },
      }).success,
    ).toBe(true);
    expect(
      whiteboardOpSchema.safeParse({
        type: "create_table",
        payload: { columns: ["a"], rows: [["1"]] },
      }).success,
    ).toBe(true);
  });
});

describe("board outline", () => {
  it("groups objects by section and lists figures with ids", () => {
    const snapshot = {
      sessionId: "s1",
      revision: 4,
      updatedAt: "2026-01-01T00:00:00.000Z",
      objects: [
        {
          objectId: "sec-1",
          type: "create_section",
          actor: "tutor",
          text: "The water cycle",
          createdRevision: 1,
          updatedRevision: 1,
        },
        {
          objectId: "fig-1",
          type: "create_figure",
          actor: "tutor",
          sectionId: "sec-1",
          text: "Water cycle diagram",
          role: "figure",
          createdRevision: 2,
          updatedRevision: 2,
        },
        {
          objectId: "note-1",
          type: "write",
          actor: "student",
          sectionId: "sec-1",
          text: "Evaporation uses heat",
          role: "fact",
          createdRevision: 3,
          updatedRevision: 3,
        },
      ],
    } as BoardSnapshot;
    const outline = boardOutline(snapshot);
    expect(outline).toHaveLength(1);
    expect(outline[0]?.title).toBe("The water cycle");
    expect(outline[0]?.objectIds).toEqual(["fig-1", "note-1"]);
    expect(outline[0]?.figures[0]?.id).toBe("fig-1");
  });
});
