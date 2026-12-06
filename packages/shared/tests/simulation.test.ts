import { describe, expect, it } from "vitest";

import {
  SIMULATIONS,
  SIMULATION_CATALOG,
  SIMULATION_IDS,
  compareRuns,
  judgePrediction,
  normalizeParams,
  runSimulation,
  runToGraphPoints,
  simulationById,
  whatIfContextLine,
} from "../src/simulation.js";

describe("what-if simulation engine", () => {
  it("registers eleven simulations, each with controls, defaults and a prediction", () => {
    // Phase 14 shipped six; Phase 21 added five for the visual lab.
    expect(SIMULATION_IDS).toHaveLength(11);
    expect(SIMULATION_CATALOG).toHaveLength(11);
    for (const id of SIMULATION_IDS) {
      const def = SIMULATIONS[id];
      expect(def.controls.length).toBeGreaterThan(0);
      expect(def.question.length).toBeGreaterThan(10);
      expect(def.prediction.options.length).toBeGreaterThanOrEqual(2);
      for (const control of def.controls) {
        const value = def.defaults[control.property];
        expect(typeof value).toBe("number");
        expect(value).toBeGreaterThanOrEqual(control.min);
        expect(value).toBeLessThanOrEqual(control.max);
      }
    }
  });

  it("runs every simulation deterministically", () => {
    for (const id of SIMULATION_IDS) {
      const first = runSimulation(id);
      const second = runSimulation(id);
      expect(first.ok).toBe(true);
      if (first.ok && second.ok) {
        expect(first.run.points).toEqual(second.run.points);
        expect(first.run.summary.length).toBeGreaterThan(20);
        expect(first.run.readings.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("cools towards room temperature and never below it", () => {
    const result = runSimulation("cooling", { startTemp: 90, roomTemp: 20, k: 0.1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const temps = result.run.points.map((point) => point.y);
    for (let i = 1; i < temps.length; i += 1) {
      expect(temps[i]!).toBeLessThanOrEqual(temps[i - 1]!);
    }
    expect(temps[temps.length - 1]!).toBeGreaterThan(20);
  });

  it("quadruples projectile range when the speed doubles", () => {
    const slow = runSimulation("projectile", { speed: 20, angle: 45 });
    const fast = runSimulation("projectile", { speed: 40, angle: 45 });
    expect(slow.ok && fast.ok).toBe(true);
    if (!slow.ok || !fast.ok) return;
    const ratio =
      Number(fast.run.readings[0]!.value.replace(" m", "")) /
      Number(slow.run.readings[0]!.value.replace(" m", ""));
    expect(ratio).toBeCloseTo(4, 1);
  });

  it("gives a period ratio of root two for double the pendulum length", () => {
    const result = runSimulation("pendulum", { length: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ratio = Number(result.run.readings.find((r) => r.label === "Ratio")!.value);
    expect(ratio).toBeCloseTo(1.41, 1);
  });

  it("keeps the amount of salt constant while the concentration falls", () => {
    const before = runSimulation("dilution", { volume: 100, concentration: 2, added: 0 });
    const after = runSimulation("dilution", { volume: 100, concentration: 2, added: 300 });
    expect(before.ok && after.ok).toBe(true);
    if (!before.ok || !after.ok) return;
    const saltOf = (reading: string) => Number(reading.replace(" mol", ""));
    expect(saltOf(before.run.readings[2]!.value)).toBeCloseTo(
      saltOf(after.run.readings[2]!.value),
      3,
    );
    const concOf = (reading: string) => Number(reading.replace(" mol/L", ""));
    expect(concOf(after.run.readings[1]!.value)).toBeLessThan(concOf(before.run.readings[0]!.value));
  });

  it("needs less effort force on a longer lever arm", () => {
    const near = runSimulation("lever", { mass: 10, loadArm: 0.5, effortArm: 0.5 });
    const far = runSimulation("lever", { mass: 10, loadArm: 0.5, effortArm: 1.5 });
    expect(near.ok && far.ok).toBe(true);
    if (!near.ok || !far.ok) return;
    const forceOf = (reading: string) => Number(reading.replace(" N", ""));
    expect(forceOf(far.run.readings[1]!.value)).toBeLessThan(forceOf(near.run.readings[1]!.value));
    expect(forceOf(far.run.readings[1]!.value) * 3).toBeCloseTo(forceOf(near.run.readings[1]!.value), 0);
  });

  it("refuses an unknown simulation, an unknown control and an out-of-range value", () => {
    expect(runSimulation("teleport").ok).toBe(false);
    expect(runSimulation("cooling", { nonsense: 1 }).ok).toBe(false);
    expect(runSimulation("cooling", { startTemp: 5000 }).ok).toBe(false);
    expect(runSimulation("cooling", { startTemp: Number.NaN }).ok).toBe(false);
  });

  it("judges predictions from the arithmetic, not from a stored key", () => {
    for (const id of SIMULATION_IDS) {
      const def = SIMULATIONS[id];
      const expected = def.prediction.correctOption(def.defaults);
      const right = judgePrediction(id, def.defaults, expected);
      expect(right.ok).toBe(true);
      if (right.ok) {
        expect(right.correct).toBe(true);
        expect(right.because.length).toBeGreaterThan(20);
      }
      const wrongOption = def.prediction.options.find((option) => option.id !== expected);
      if (wrongOption) {
        const wrong = judgePrediction(id, def.defaults, wrongOption.id);
        expect(wrong.ok && wrong.correct === false).toBe(true);
      }
      expect(judgePrediction(id, def.defaults, "not-an-option").ok).toBe(false);
    }
  });

  it("compares two runs row by row", () => {
    const baseline = runSimulation("pendulum", { length: 1 });
    const variant = runSimulation("pendulum", { length: 2 });
    expect(baseline.ok && variant.ok).toBe(true);
    if (!baseline.ok || !variant.ok) return;
    const rows = compareRuns(baseline.run, variant.run);
    expect(rows.map((row) => row.label)).toContain("Period here");
    expect(rows[0]!.baseline).not.toBe(rows[0]!.variant);
  });

  it("hands the tutor a line that forbids invented numbers", () => {
    const def = simulationById("cooling")!;
    const run = runSimulation("cooling")!;
    if (!run.ok) throw new Error("expected a run");
    const line = whatIfContextLine(def, run.run);
    expect(line).toContain("[What-if run]");
    expect(line).toContain("not from you");
  });

  it("caps graph points at the board limit", () => {
    const run = runSimulation("dilution")!;
    if (!run.ok) throw new Error("expected a run");
    expect(runToGraphPoints(run.run).length).toBeLessThanOrEqual(120);
  });

  it("normalizes missing parameters to defaults", () => {
    const def = simulationById("projectile")!;
    expect(normalizeParams(def, undefined)).toEqual(def.defaults);
  });
});
