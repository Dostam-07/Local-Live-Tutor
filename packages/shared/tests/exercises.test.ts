import { describe, expect, it } from "vitest";

import {
  BUILT_IN_EXERCISES,
  evaluateExpression,
  getBuiltInExercise,
  isExercise,
  renderFormula,
  sampleGraph,
  scoreExercise,
  valuesFrom,
  type LabelDiagramExercise,
  type ManipulateMathExercise,
  type ScenarioExercise,
} from "../src/exercises.js";

describe("evaluateExpression", () => {
  it("does arithmetic with precedence", () => {
    expect(evaluateExpression("2 + 3 * 4")).toBe(14);
    expect(evaluateExpression("(2 + 3) * 4")).toBe(20);
    expect(evaluateExpression("2 ^ 3 ^ 2")).toBe(512);
    expect(evaluateExpression("-4 + 1")).toBe(-3);
  });

  it("substitutes variables", () => {
    expect(evaluateExpression("m * x + b", { m: 2, x: 3, b: -1 })).toBe(5);
    expect(evaluateExpression("pi", {})).toBeCloseTo(Math.PI);
  });

  it("supports a fixed function list", () => {
    expect(evaluateExpression("sqrt(16)")).toBe(4);
    expect(evaluateExpression("abs(-7)")).toBe(7);
  });

  it("rejects unknown names instead of guessing", () => {
    expect(() => evaluateExpression("a + b", { a: 1 })).toThrow(/Unknown variable/);
    expect(() => evaluateExpression("danger(1)")).toThrow(/Unknown function/);
    expect(() => evaluateExpression("2 +")).toThrow();
    expect(() => evaluateExpression("alert(1)")).toThrow();
  });
});

describe("renderFormula", () => {
  it("replaces placeholders with formatted values", () => {
    expect(renderFormula("y = {{m}}x + {{b}}", { m: 2, b: -1 })).toBe("y = 2x + -1");
    expect(renderFormula("r = {{r}}", { r: 1.5 })).toBe("r = 1.5");
  });

  it("marks an unset variable rather than printing NaN", () => {
    expect(renderFormula("y = {{m}}x", {})).toContain("?");
  });
});

describe("sampleGraph", () => {
  it("samples a line across the range", () => {
    const points = sampleGraph("m * x + b", { m: 1, b: 0 }, { xMin: -2, xMax: 2, yMin: -4, yMax: 4 }, 5);
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual({ x: -2, y: -2, valid: true });
    expect(points[4]).toEqual({ x: 2, y: 2, valid: true });
  });

  it("marks a broken expression invalid instead of throwing", () => {
    const points = sampleGraph("unknown * x", {}, { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }, 3);
    expect(points.every((p) => p.valid === false)).toBe(true);
  });
});

describe("scoreExercise: label_diagram", () => {
  const exercise = getBuiltInExercise("water-cycle") as LabelDiagramExercise;

  it("scores a perfect placement", () => {
    const placements = Object.fromEntries(exercise.regions.map((r) => [r.accepts, r.id]));
    const score = scoreExercise(exercise, { placements });
    expect(score.passed).toBe(true);
    expect(score.percent).toBe(100);
    expect(score.points).toBe(exercise.labels.length);
  });

  it("gives per-label feedback for a missed placement", () => {
    const placements = { "l-evaporation": "r-collect" };
    const score = scoreExercise(exercise, { placements });
    expect(score.passed).toBe(false);
    expect(score.items.find((i) => i.id === "l-evaporation")!.correct).toBe(false);
    expect(score.items.find((i) => i.id === "l-condensation")!.feedback).toContain("not been placed");
  });

  it("is a valid exercise shape", () => {
    expect(isExercise(exercise)).toBe(true);
  });
});

describe("scoreExercise: manipulate_math", () => {
  const exercise = getBuiltInExercise("slope-intercept") as ManipulateMathExercise;

  it("scores a correct predicted value from the student's own variable setting", () => {
    const score = scoreExercise(exercise, {
      values: { m: 0, b: 3 },
      taskAnswers: { "t-intercept": 3, "t-negative": 0 },
    });
    expect(score.passed).toBe(true);
    expect(score.percent).toBe(100);
  });

  it("evaluates a hypothetical task with its fixed scope, not the sliders", () => {
    const now = scoreExercise(exercise, {
      values: { m: 4, b: 4 },
      taskAnswers: { "t-negative": 0 },
    });
    expect(now.items.find((i) => i.id === "t-negative")!.correct).toBe(true);
  });

  it("accepts an answer inside tolerance only", () => {
    const near = scoreExercise(exercise, {
      values: { m: 0, b: 3 },
      taskAnswers: { "t-intercept": 3.005 },
    });
    const far = scoreExercise(exercise, {
      values: { m: 0, b: 3 },
      taskAnswers: { "t-intercept": 4 },
    });
    expect(near.items[0].correct).toBe(true);
    expect(far.items[0].correct).toBe(false);
  });

  it("uses the exercise defaults when no values are sent", () => {
    expect(valuesFrom(exercise)).toEqual({ m: 1, b: 0 });
  });
});

describe("scoreExercise: scenario", () => {
  const exercise = getBuiltInExercise("photosynthesis-limits") as ScenarioExercise;

  it("scores a correct path", () => {
    const choices = Object.fromEntries(exercise.stages.map((s) => [s.id, s.choices.find((c) => c.correct)!.id]));
    const score = scoreExercise(exercise, { choices });
    expect(score.passed).toBe(true);
  });

  it("uses the chosen branch's feedback", () => {
    const choice = exercise.stages[0].choices.find((c) => !c.correct)!;
    const score = scoreExercise(exercise, { choices: { s1: choice.id } });
    expect(score.items[0].feedback).toBe(choice.feedback);
  });

  it("reports unanswered stages without throwing", () => {
    const score = scoreExercise(exercise, { choices: {} });
    expect(score.points).toBe(0);
    expect(score.items).toHaveLength(exercise.stages.length);
  });
});

describe("built-in catalog", () => {
  it("covers every exercise kind and has unique ids", () => {
    // Phase 7 added five kinds; the catalog covers all eight.
    expect(new Set(BUILT_IN_EXERCISES.map((e) => e.kind)).size).toBe(8);
    expect(new Set(BUILT_IN_EXERCISES.map((e) => e.id)).size).toBe(BUILT_IN_EXERCISES.length);
  });

  it("every diagram region accepts one of its labels", () => {
    for (const exercise of BUILT_IN_EXERCISES) {
      if (exercise.kind !== "label_diagram") continue;
      const labelIds = new Set(exercise.labels.map((l) => l.id));
      for (const region of exercise.regions) {
        expect(labelIds.has(region.accepts)).toBe(true);
      }
    }
  });

  it("every math task expression is evaluable", () => {
    for (const exercise of BUILT_IN_EXERCISES) {
      if (exercise.kind !== "manipulate_math") continue;
      const values = valuesFrom(exercise);
      for (const task of exercise.tasks) {
        expect(Number.isFinite(evaluateExpression(task.answerExpression, values))).toBe(true);
      }
    }
  });

  it("every scenario stage has exactly one correct choice", () => {
    for (const exercise of BUILT_IN_EXERCISES) {
      if (exercise.kind !== "scenario") continue;
      for (const stage of exercise.stages) {
        expect(stage.choices.filter((c) => c.correct)).toHaveLength(1);
      }
    }
  });
});
