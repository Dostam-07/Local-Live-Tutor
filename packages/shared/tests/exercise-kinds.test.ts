/**
 * Phase 7: the five new exercise kinds score deterministically.
 */
import { describe, expect, it } from "vitest";
import {
  BUILT_IN_EXERCISES,
  deterministicShuffle,
  getBuiltInExercise,
  isExercise,
  normalizeAnswer,
  rubricHits,
  scoreExercise,
  type MatchingExercise,
  type ShortAnswerExercise,
} from "../src/exercises.js";

const matching = getBuiltInExercise("cell-parts-match") as MatchingExercise;
const shortAnswer = getBuiltInExercise("photosynthesis-explain") as ShortAnswerExercise;

describe("matching", () => {
  it("scores a whole set of correct pairs", () => {
    const placements = Object.fromEntries(matching.pairs.map((pair) => [pair.id, pair.id]));
    const score = scoreExercise(matching, { placements });
    expect(score.passed).toBe(true);
    expect(score.points).toBe(matching.pairs.length);
  });

  it("names the right partner for a wrong pair", () => {
    const score = scoreExercise(matching, { placements: { "p-nucleus": "p-mito" } });
    expect(score.passed).toBe(false);
    const feedback = score.items.map((item) => item.feedback).join(" ");
    expect(feedback).toContain("Nucleus");
    expect(feedback).toContain("Stores the DNA");
  });
});

describe("ordering", () => {
  const exercise = getBuiltInExercise("water-cycle-order")!;
  it("passes only in the stored order", () => {
    const correct = exercise.kind === "ordering" ? exercise.items.map((item) => item.id) : [];
    expect(scoreExercise(exercise, { order: correct }).passed).toBe(true);
    expect(scoreExercise(exercise, { order: [...correct].reverse() }).passed).toBe(false);
    expect(scoreExercise(exercise, { order: [] }).points).toBe(0);
  });

  it("keeps the display order stable across renders", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    expect(deterministicShuffle(ids, "seed-1")).toEqual(deterministicShuffle(ids, "seed-1"));
    expect(deterministicShuffle(ids, "seed-1")).not.toEqual(ids);
  });
});

describe("fill in the blank", () => {
  const exercise = getBuiltInExercise("photosynthesis-fill")!;
  it("accepts synonyms and ignores case and punctuation", () => {
    const score = scoreExercise(exercise, {
      blanks: { light: "Sunlight.", gas: "CO2", sugar: "glucose" },
    });
    expect(score.passed).toBe(true);
    expect(normalizeAnswer("  Carbon   Dioxide ")).toBe("carbon dioxide");
  });

  it("shows what was expected for an empty blank", () => {
    const score = scoreExercise(exercise, { blanks: {} });
    expect(score.passed).toBe(false);
    expect(score.items.some((item) => item.feedback === "This blank is empty.")).toBe(true);
  });
});

describe("multi-step numeric", () => {
  const exercise = getBuiltInExercise("fraction-steps")!;
  it("requires every step, not just the last answer", () => {
    const all = { "s-den": 6, "s-first": 3, "s-second": 2, "s-sum": 5 };
    expect(scoreExercise(exercise, { taskAnswers: all }).passed).toBe(true);

    const lastOnly = { "s-sum": 5 };
    const partial = scoreExercise(exercise, { taskAnswers: lastOnly });
    expect(partial.passed).toBe(false);
    expect(partial.points).toBe(1);
  });
});

describe("rubric-scored short answer", () => {
  it("passes an answer that covers every criterion", () => {
    const answer =
      "A plant uses sunlight to turn carbon dioxide and water into glucose, which it stores as food and uses to grow. Oxygen is released too.";
    const score = scoreExercise(shortAnswer, { response: answer });
    expect(score.passed).toBe(true);
  });

  it("rejects a bare result, however confident", () => {
    const score = scoreExercise(shortAnswer, { response: "Because of the sun." });
    expect(score.passed).toBe(false);
    expect(score.summary).toMatch(/words/);
  });

  it("names the criteria that are missing", () => {
    const answer =
      "The plant uses sunlight to make its own food, which it needs every single day to stay alive and keep growing.";
    const hits = rubricHits(shortAnswer, answer);
    expect(hits.find((entry) => entry.id === "c-light")?.hit).toBe(true);
    const score = scoreExercise(shortAnswer, { response: answer });
    expect(score.items.some((item) => item.feedback.startsWith("Missing:"))).toBe(true);
  });
});

describe("the catalog", () => {
  it("has at least one exercise for every kind and they are all valid", () => {
    const kinds = new Set(BUILT_IN_EXERCISES.map((exercise) => exercise.kind));
    for (const kind of [
      "label_diagram",
      "manipulate_math",
      "scenario",
      "matching",
      "ordering",
      "fill_blank",
      "numeric_steps",
      "short_answer",
    ]) {
      expect(kinds, kind).toContain(kind);
    }
    for (const exercise of BUILT_IN_EXERCISES) expect(isExercise(exercise)).toBe(true);
  });

  it("gives every exercise a unique id", () => {
    const ids = BUILT_IN_EXERCISES.map((exercise) => exercise.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
