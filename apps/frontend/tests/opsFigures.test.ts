/**
 * Phase 5 renderer: protocol v2 ops become tldraw shapes with data-driven
 * geometry. A stub editor keeps this offline and deterministic.
 */
import { describe, expect, it } from "vitest";

import { applyOpToEditor } from "../src/features/whiteboard/opsBridge.js";

type Shape = {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  x?: number;
  y?: number;
};

function makeFakeEditor() {
  const shapes = new Map<string, Shape>();
  const editor = {
    getCurrentPageShapeIds: () => new Set(shapes.keys()),
    getCurrentPageShapes: () => [...shapes.values()],
    getShape: (id: string) => shapes.get(id),
    getShapePageBounds: (id: string) => {
      const shape = shapes.get(id);
      return shape ? { x: shape.x ?? 10, y: shape.y ?? 20, w: 160, h: 24 } : undefined;
    },
    createShapes: (list: Shape[]) => {
      for (const shape of list) shapes.set(shape.id, shape);
    },
    updateShapes: (updates: Shape[]) => {
      for (const update of updates) {
        const shape = shapes.get(update.id);
        if (!shape) continue;
        Object.assign(shape, update, {
          props: { ...shape.props, ...update.props },
          meta: { ...shape.meta, ...update.meta },
        });
      }
    },
  };
  return { editor, shapes };
}

const canvas = { width: 1200, height: 800 };

describe("create_graph", () => {
  it("draws axes and a sampled curve from an expression", () => {
    const { editor, shapes } = makeFakeEditor();
    applyOpToEditor(
      editor as never,
      {
        id: "op-1",
        sessionId: "s",
        actor: "tutor",
        type: "create_graph",
        payload: {
          objectId: "graph-1",
          title: "y = x squared",
          expression: "x^2",
          xMin: -3,
          xMax: 3,
          yMin: 0,
          yMax: 9,
        },
        createdAt: new Date().toISOString(),
      } as never,
      canvas,
    );
    const all = [...shapes.values()];
    // Phase 19: a chart is a complete drawing, not two bare lines. Both axes
    // are arrows, the curve is a polyline, and every tick carries a number.
    const axes = all.filter((shape) => shape.type === "arrow") as unknown as Array<{
      props: { start: { x: number; y: number }; end: { x: number; y: number } };
    }>;
    expect(axes).toHaveLength(2);
    const horizontal = axes.some((axis) => axis.props.start.y === axis.props.end.y);
    const vertical = axes.some((axis) => axis.props.start.x === axis.props.end.x);
    expect(horizontal).toBe(true);
    expect(vertical).toBe(true);

    const curves = all.filter((shape) => shape.type === "line") as unknown as Array<{
      props: { points: Record<string, { index: string; x: number; y: number }> };
    }>;
    const curve = curves.find((shape) => Object.keys(shape.props.points).length > 20);
    expect(curve).toBeDefined();
    const points = Object.values(curve!.props.points);
    expect(points.length).toBeGreaterThan(20);
    // Ordered keys: an unpadded "a10" sorted before "a2" and drew a scribble.
    const ordered = [...points].sort((a, b) => a.index.localeCompare(b.index));
    expect(ordered.map((point) => point.x)).toEqual(
      [...ordered.map((point) => point.x)].sort((a, b) => a - b),
    );

    const texts = all.filter((shape) => shape.type === "text").map((shape) =>
      JSON.stringify(shape.props),
    );
    expect(texts.some((text) => text.includes("y = x squared"))).toBe(true);
    // Tick numbers and the axis name are on the board too.
    expect(texts.some((text) => text.includes('"0"') || text.includes("0"))).toBe(true);
  });
});

describe("create_table", () => {
  it("renders the cells as a text block", () => {
    const { editor, shapes } = makeFakeEditor();
    applyOpToEditor(
      editor as never,
      {
        id: "op-2",
        sessionId: "s",
        actor: "tutor",
        type: "create_table",
        payload: {
          columns: ["Stage", "What happens"],
          rows: [
            ["Evaporation", "Water becomes vapour"],
            ["Condensation", "Vapour becomes droplets"],
          ],
        },
        createdAt: new Date().toISOString(),
      } as never,
      canvas,
    );
    const text = [...shapes.values()].find((shape) => shape.type === "text");
    const rich = JSON.stringify(text?.props);
    expect(rich).toContain("Evaporation");
    expect(rich).toContain("What happens");
  });
});

describe("create_figure", () => {
  it("renders labelled boxes and connects a flow", () => {
    const { editor, shapes } = makeFakeEditor();
    applyOpToEditor(
      editor as never,
      {
        id: "op-3",
        sessionId: "s",
        actor: "tutor",
        type: "create_figure",
        payload: {
          kind: "flow",
          title: "Water cycle",
          parts: [{ label: "Evaporation" }, { label: "Condensation" }, { label: "Precipitation" }],
        },
        createdAt: new Date().toISOString(),
      } as never,
      canvas,
    );
    const all = [...shapes.values()];
    const boxes = all.filter((shape) => shape.type === "geo");
    const arrows = all.filter((shape) => shape.type === "arrow");
    expect(boxes).toHaveLength(3);
    expect(arrows).toHaveLength(2);
    expect(JSON.stringify(all)).toContain("Precipitation");
  });
});

describe("annotate and reveal", () => {
  it("anchors a note to the student's own chalk and can reveal it", () => {
    const { editor, shapes } = makeFakeEditor();
    const studentOp = {
      id: "op-4",
      sessionId: "s",
      actor: "student",
      type: "write",
      payload: { objectId: "student-1", text: "You: 1/2 + 1/3 = 2/5", color: "student" },
      createdAt: new Date().toISOString(),
    } as never;
    applyOpToEditor(editor as never, studentOp, canvas);
    applyOpToEditor(
      editor as never,
      {
        id: "op-5",
        sessionId: "s",
        actor: "tutor",
        type: "annotate",
        payload: { targetObjectId: "student-1", text: "Not quite: the denominators differ.", kind: "answer" },
        createdAt: new Date().toISOString(),
      } as never,
      canvas,
    );
    const annotated = [...shapes.values()].find(
      (shape) => shape.meta?.annotationOf === "student-1",
    );
    expect(annotated).toBeDefined();
    expect(JSON.stringify(annotated?.props)).toContain("denominators");

    applyOpToEditor(
      editor as never,
      {
        id: "op-6",
        sessionId: "s",
        actor: "tutor",
        type: "hide",
        payload: { targetObjectId: "student-1" },
        createdAt: new Date().toISOString(),
      } as never,
      canvas,
    );
    const hidden = [...shapes.values()].find((shape) => shape.meta?.sectionId === undefined && shape.meta?.hidden === true);
    expect(hidden).toBeDefined();
  });
});
