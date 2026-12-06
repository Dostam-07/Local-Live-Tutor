import { describe, expect, it } from "vitest";

import { evaluateExpression, sampleGraph } from "../src/exercises.js";
import { graphGeometry } from "../src/figures.js";

describe("expression parsing for charts", () => {
  it("reads the multiplication a person writes", () => {
    // A tutor writes "12x/(x+3)", not "12*x/(x+3)". Rejecting it produced a
    // chart with axes and no curve.
    expect(evaluateExpression("12x/(x+3)", { x: 3 })).toBeCloseTo(6, 6);
    expect(evaluateExpression("3(x+1)", { x: 2 })).toBeCloseTo(9, 6);
    expect(evaluateExpression("(x+1)(x-1)", { x: 3 })).toBeCloseTo(8, 6);
    expect(evaluateExpression("2 x", { x: 4 })).toBeCloseTo(8, 6);
  });

  it("still treats a function name followed by a bracket as a call", () => {
    expect(evaluateExpression("sin(0)")).toBeCloseTo(0, 9);
    expect(evaluateExpression("2sin(0)+1")).toBeCloseTo(1, 9);
  });

  it("does not change explicit arithmetic", () => {
    expect(evaluateExpression("2*3+4")).toBeCloseTo(10, 9);
    expect(evaluateExpression("10/2")).toBeCloseTo(5, 9);
    expect(evaluateExpression("2^3")).toBeCloseTo(8, 9);
  });

  it("samples a real curve for a tutor-style expression", () => {
    const points = sampleGraph("12x/(x+3)", {}, { xMin: 0, xMax: 10, yMin: 0, yMax: 20 }, 20);
    expect(points.every((point) => point.valid)).toBe(true);
    expect(points[0]!.y).toBeCloseTo(0, 6);
    expect(points[points.length - 1]!.y).toBeGreaterThan(8);
  });
});

describe("graph geometry baseline", () => {
  it("gives a non-negative quantity a zero baseline instead of -5", () => {
    const geometry = graphGeometry({ expression: "12x/(x+3)", xMin: 0, xMax: 10 });
    expect(geometry.yRange.min).toBe(0);
    // The x-axis now sits on the bottom edge of the plot.
    expect(geometry.axes.y0).toBeCloseTo(1, 6);
  });

  it("keeps a negative series in a range that spans it", () => {
    const geometry = graphGeometry({
      points: [
        { x: -2, y: -4 },
        { x: 0, y: 0 },
        { x: 2, y: 4 },
      ],
      xMin: -3,
      xMax: 3,
      yMax: 5,
    });
    expect(geometry.yRange.min).toBeLessThan(0);
    expect(geometry.axes.y0).toBeLessThan(1);
  });

  it("honours an explicit range", () => {
    const geometry = graphGeometry({ expression: "x", yMin: -2, yMax: 8 });
    expect(geometry.yRange).toEqual({ min: -2, max: 8 });
  });

  it("gives every tick a position inside the plot", () => {
    const geometry = graphGeometry({ expression: "12x/(x+3)", xMin: 0, xMax: 10 });
    for (const tick of [...geometry.xTicks, ...geometry.yTicks]) {
      expect(tick.position).toBeGreaterThanOrEqual(-1e-9);
      expect(tick.position).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});
