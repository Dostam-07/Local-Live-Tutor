import { describe, expect, it } from "vitest";

import {
  INTERACTIVE_CONTROLS,
  INTERACTIVE_KINDS,
  applyInteraction,
  createInteractive,
  interactionContextLine,
  interactiveSummary,
  recompute,
} from "../src/interactive.js";

describe("interactive board objects", () => {
  it("builds every kind with computed values and a summary", () => {
    for (const kind of INTERACTIVE_KINDS) {
      const spec = createInteractive(kind);
      expect(spec.kind).toBe(kind);
      expect(Object.keys(spec.computed).length).toBeGreaterThan(0);
      expect(spec.summary.length).toBeGreaterThan(10);
      expect(INTERACTIVE_CONTROLS[kind].length).toBeGreaterThan(0);
    }
  });

  it("computes geometry from the vertices, not from the model", () => {
    const triangle = createInteractive("triangle", { ax: 0, ay: 60, bx: 0, by: 0, cx: 80, cy: 0 });
    expect(triangle.computed.sideA).toBeCloseTo(80, 0); // B to C
    expect(triangle.computed.sideB).toBeCloseTo(100, 0); // A to C (3-4-5 style)
    expect(triangle.computed.angleB).toBeCloseTo(90, 0);
    expect(triangle.computed.area).toBeCloseTo(2400, 0);
  });

  it("recomputes the fraction model as parts change", () => {
    const half = createInteractive("fraction_model", { parts: 4, shaded: 2 });
    expect(half.computed.simplifiedNumerator).toBe(1);
    expect(half.computed.simplifiedDenominator).toBe(2);
    expect(half.computed.percent).toBe(50);

    const applied = applyInteraction(half, "shaded", 3);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.spec.computed.percent).toBe(75);
      expect(applied.summary).toContain("changed");
    }
  });

  it("computes acceleration and circuit behaviour deterministically", () => {
    const force = createInteractive("force_diagram", { mass: 5, force: 20 });
    expect(force.computed.acceleration).toBe(4);
    expect(force.computed.weight).toBe(49);

    const series = createInteractive("circuit", { r1: 10, r2: 10, series: 1, volts: 12 });
    expect(series.computed.equivalent).toBe(20);
    expect(series.computed.current).toBe(0.6);

    const parallel = createInteractive("circuit", { r1: 10, r2: 10, series: 0, volts: 12 });
    expect(parallel.computed.equivalent).toBe(5);
    expect(parallel.computed.current).toBe(2.4);
  });

  it("refuses an unknown property or an out-of-range value", () => {
    const spec = createInteractive("force_diagram");
    const unknown = applyInteraction(spec, "colour", 3);
    expect(unknown.ok).toBe(false);
    const outOfRange = applyInteraction(spec, "mass", 5000);
    expect(outOfRange.ok).toBe(false);
    const notANumber = applyInteraction(spec, "mass", "heavy");
    expect(notANumber.ok).toBe(false);
  });

  it("refuses constraining contradictions instead of snapping them", () => {
    const model = createInteractive("fraction_model", { parts: 4, shaded: 1 });
    expect(applyInteraction(model, "shaded", 6).ok).toBe(false);
    const line = createInteractive("number_line", { min: 0, max: 10, value: 4 });
    expect(applyInteraction(line, "value", 20).ok).toBe(false);
  });

  it("is deterministic and never mutates the previous state", () => {
    const spec = createInteractive("triangle");
    const before = JSON.stringify(spec);
    const applied = applyInteraction(spec, "bx", 70);
    expect(applied.ok).toBe(true);
    expect(JSON.stringify(spec)).toBe(before);
    expect(JSON.stringify(recompute("triangle", spec.params))).toBe(
      JSON.stringify(spec.computed),
    );
  });

  it("gives the tutor a line that forbids inventing a result", () => {
    const spec = createInteractive("force_diagram", { mass: 4, force: 12 });
    const line = interactionContextLine(spec);
    expect(line).toContain("3");
    expect(line).toContain("do not recompute it yourself");
  });

  it("describes the current state in words for every kind", () => {
    for (const kind of INTERACTIVE_KINDS) {
      const spec = createInteractive(kind);
      expect(interactiveSummary(spec)).toBe(spec.summary);
    }
  });
});
