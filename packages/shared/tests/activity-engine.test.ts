/**
 * Phase 7: exercises are generated from what the document actually contains,
 * and nothing is invented when the shape is missing.
 */
import { describe, expect, it } from "vitest";
import {
  fillBlankFromDefinition,
  generateExerciseForActivity,
  generateExercisesForDocument,
  matchingFromTable,
  numericStepsFromArithmetic,
  orderingFromList,
  shortAnswerFromObjectives,
} from "../src/activityEngine.js";
import type { DocumentActivity } from "../src/activities.js";
import type { DocumentBlock, StructuredDocument } from "../src/documents.js";
import { scoreExercise } from "../src/exercises.js";

function doc(overrides: Partial<StructuredDocument> = {}): StructuredDocument {
  return {
    id: "doc-1",
    fileType: "pdf",
    title: "Photosynthesis study guide",
    topics: ["photosynthesis"],
    pageCount: 2,
    wordCount: 200,
    sections: [],
    blocks: [],
    activities: [],
    figures: [],
    warnings: [],
    extractedAt: new Date("2026-01-01T00:00:00Z").toISOString(),
    ...overrides,
  };
}

function block(overrides: Partial<DocumentBlock>): DocumentBlock {
  return {
    id: "b1",
    kind: "paragraph",
    text: "",
    confidence: 1,
    ...overrides,
  };
}

function activity(overrides: Partial<DocumentActivity> = {}): DocumentActivity {
  return {
    id: "act-1",
    type: "question",
    title: "Practice",
    description: "",
    content: "",
    order: 1,
    completed: false,
    attempts: [],
    ...overrides,
  };
}

describe("matching from a table", () => {
  it("turns a two-column term table into pairs", () => {
    const generated = matchingFromTable(
      doc(),
      block({
        kind: "table",
        rows: [
          ["Term", "Meaning"],
          ["Nucleus", "Stores the DNA"],
          ["Chloroplast", "Absorbs light"],
          ["Mitochondrion", "Releases energy"],
        ],
      }),
    );
    expect(generated?.exercise.kind).toBe("matching");
    if (generated?.exercise.kind !== "matching") return;
    expect(generated.exercise.pairs).toHaveLength(3);
    const placements = Object.fromEntries(
      generated.exercise.pairs.map((pair) => [pair.id, pair.id]),
    );
    expect(scoreExercise(generated.exercise, { placements }).passed).toBe(true);
  });

  it("refuses a numeric table that is not a matching", () => {
    expect(
      matchingFromTable(
        doc(),
        block({
          kind: "table",
          rows: [
            ["1", "2"],
            ["3", "4"],
            ["5", "6"],
          ],
        }),
      ),
    ).toBeUndefined();
  });
});

describe("ordering from a list", () => {
  it("keeps the document order as the correct order", () => {
    const generated = orderingFromList(
      doc(),
      block({
        kind: "list",
        text: "1. Heat the water.\n2. Add the salt.\n3. Stir until it dissolves.",
      }),
    );
    expect(generated?.exercise.kind).toBe("ordering");
    if (generated?.exercise.kind !== "ordering") return;
    expect(generated.exercise.items.map((item) => item.text)).toEqual([
      "Heat the water.",
      "Add the salt.",
      "Stir until it dissolves.",
    ]);
  });

  it("refuses a list of single words", () => {
    expect(
      orderingFromList(doc(), block({ kind: "list", text: "cells\ntissue\norgans" })),
    ).toBeUndefined();
  });
});

describe("fill in the blank from a definition", () => {
  it("blanks the term, keeps the definition", () => {
    const generated = fillBlankFromDefinition(
      doc(),
      block({
        kind: "paragraph",
        text: "Photosynthesis is the process plants use to turn light into sugar. It happens in the leaf.",
      }),
    );
    expect(generated?.exercise.kind).toBe("fill_blank");
    if (generated?.exercise.kind !== "fill_blank") return;
    expect(generated.exercise.template).toContain("{{b1}}");
    expect(generated.exercise.blanks[0]!.accepts[0]).toBe("Photosynthesis");
    expect(
      scoreExercise(generated.exercise, { blanks: { b1: "photosynthesis" } }).passed,
    ).toBe(true);
  });
});

describe("numeric steps from arithmetic", () => {
  it("builds the four fraction steps and scores the last one", () => {
    const generated = numericStepsFromArithmetic(
      doc(),
      activity({ content: "Calculate 1/2 + 1/3 and show your working." }),
    );
    expect(generated?.exercise.kind).toBe("numeric_steps");
    if (generated?.exercise.kind !== "numeric_steps") return;
    expect(generated.exercise.steps.map((step) => step.answer)).toEqual([6, 3, 2, 5]);
    const answers = { s1: 6, s2: 3, s3: 2, s4: 5 };
    expect(scoreExercise(generated.exercise, { taskAnswers: answers }).passed).toBe(true);
  });

  it("solves a linear equation in two answerable steps", () => {
    const generated = numericStepsFromArithmetic(
      doc(),
      activity({ content: "Solve 3x + 4 = 19." }),
    );
    expect(generated?.exercise.kind).toBe("numeric_steps");
    if (generated?.exercise.kind !== "numeric_steps") return;
    expect(generated.exercise.steps.map((step) => step.answer)).toEqual([15, 5]);
  });

  it("returns nothing when there is no arithmetic", () => {
    expect(
      numericStepsFromArithmetic(doc(), activity({ content: "Label the parts of a cell." })),
    ).toBeUndefined();
  });
});

describe("short answer from objectives", () => {
  it("derives rubric criteria from stated objectives", () => {
    const generated = shortAnswerFromObjectives(
      doc(),
      activity({
        type: "short_answer",
        title: "Explain photosynthesis",
        content: "Why does a plant need light? Explain your answer.",
        learningObjectives: [
          "Name sunlight as the energy source for photosynthesis",
          "Describe how carbon dioxide and water become glucose",
        ],
      }),
    );
    expect(generated?.exercise.kind).toBe("short_answer");
    if (generated?.exercise.kind !== "short_answer") return;
    expect(generated.exercise.criteria.length).toBe(2);
    expect(generated.exercise.criteria[0]!.keywords).toContain("sunlight");
  });

  it("does not invent a rubric for a closed question", () => {
    expect(
      shortAnswerFromObjectives(
        doc(),
        activity({ content: "Calculate 2 + 2.", learningObjectives: [] }),
      ),
    ).toBeUndefined();
  });
});

describe("aggregation", () => {
  const full = doc({
    blocks: [
      block({ id: "t", kind: "table", rows: [["A", "1"], ["B", "2"], ["C", "3"]] }),
      block({ id: "l", kind: "list", text: "1. First step.\n2. Second step.\n3. Third step." }),
      block({ id: "p", kind: "paragraph", text: "Evaporation is water turning into vapour." }),
    ],
    activities: [
      activity({ id: "a1", content: "Calculate 2/3 + 1/4." }),
      activity({
        id: "a2",
        type: "short_answer",
        title: "Explain the water cycle",
        content: "Explain the water cycle in your own words.",
        learningObjectives: [
          "Name evaporation as the first stage",
          "Describe condensation and precipitation",
        ],
      }),
    ],
  });

  it("generates one exercise per available shape, each labelled with its source", () => {
    const generated = generateExercisesForDocument(full);
    expect(generated.map((entry) => entry.source)).toEqual([
      "table",
      "list",
      "definition",
      "arithmetic",
      "rubric",
    ]);
    for (const entry of generated) {
      expect(entry.rationale.length).toBeGreaterThan(10);
      expect(entry.exercise.id.startsWith("gen-")).toBe(true);
    }
    // Deterministic: the same document yields the same ids.
    expect(generateExercisesForDocument(full)).toEqual(generated);
  });

  it("links an activity to its own exercise", () => {
    const second = full.activities[1]!;
    expect(generateExerciseForActivity(full, second)?.kind).toBe("short_answer");
  });

  it("generates nothing from an empty document", () => {
    expect(generateExercisesForDocument(doc())).toEqual([]);
  });
});
