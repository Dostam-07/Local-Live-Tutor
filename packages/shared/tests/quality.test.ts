import { describe, expect, it } from "vitest";

import {
  buildQualityRepairDirective,
  boardCarriesQuestion,
  evaluateTutorResponseQuality,
  leaksQuizAnswer,
  QUALITY_CHECKLIST,
  QUALITY_CHECK_IDS,
  summarizeQuality,
  type QualityContext,
} from "../src/quality.js";

const good = (overrides: Partial<QualityContext["response"]> = {}): QualityContext["response"] => ({
  message:
    "Think about the denominator first. It tells you how many equal pieces the whole was cut into. What would the pieces need to be for these two fractions to match?",
  response_type: "question",
  hint_level: 1,
  should_draw: true,
  whiteboard_operations: [
    { type: "write", payload: { x: 40, y: 60, text: "3/4 + 1/2: what do the denominators share?", kind: "question" } },
  ],
  answer_revealed: false,
  ...overrides,
});

describe("the 9-point checklist", () => {
  it("defines exactly ten checks with stable ids", () => {
    expect(QUALITY_CHECKLIST).toHaveLength(10);
    expect(QUALITY_CHECK_IDS).toHaveLength(10);
    expect(new Set(QUALITY_CHECKLIST.map((c) => c.id)).size).toBe(10);
  });

  it("keeps the list in evaluation order", () => {
    const report = evaluateTutorResponseQuality({ response: good(), maxHintLevel: 3 });
    expect(report.checks.map((c) => c.id)).toEqual([...QUALITY_CHECK_IDS]);
  });
});

describe("evaluateTutorResponseQuality", () => {
  it("passes a well-formed one-beat teaching turn", () => {
    const report = evaluateTutorResponseQuality({ response: good(), maxHintLevel: 3 });
    expect(report.passed).toBe(true);
    expect(report.score).toBe(10);
    expect(report.blocking).toBe(false);
    expect(report.failed).toEqual([]);
  });

  it("blocks markdown and JSON narration in the spoken message", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ message: '**Here is the plan**\n- "message": step one\n- step two' }),
    });
    expect(report.blocking).toBe(true);
    const speakable = report.checks.find((c) => c.id === "speakable_prose")!;
    expect(speakable.passed).toBe(false);
    expect(speakable.detail).toContain("markdown");
  });

  it("flags a lecture that exceeds one beat", () => {
    const long = Array.from({ length: 9 }, (_, i) => `Sentence number ${i + 1} explains a step.`).join(" ");
    const report = evaluateTutorResponseQuality({ response: good({ message: long }) });
    const beat = report.checks.find((c) => c.id === "one_beat")!;
    expect(beat.passed).toBe(false);
    expect(beat.detail).toContain("sentences");
  });

  it("requires chalk on a teaching turn", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ response_type: "explanation", whiteboard_operations: [] }),
    });
    const board = report.checks.find((c) => c.id === "board_discipline")!;
    expect(board.passed).toBe(false);
    expect(board.detail).toContain("chalked nothing");
  });

  it("does not demand model chalk on a grading turn", () => {
    // The pipeline writes the ✓/✗ verdict line and echoes the attempt itself,
    // so a grading turn with no model ops is still fully chalked.
    const report = evaluateTutorResponseQuality({
      response: good({
        message:
          "Correct! That is exactly right, and here is why it works: the sun delivers the energy that drives every step of the process.",
        response_type: "question",
        whiteboard_operations: [],
        quiz_grading: { correct: true, feedback: "Sunlight provides the energy." },
      }),
      pendingQuizQuestion: "What powers photosynthesis?",
    });
    expect(report.checks.find((c) => c.id === "board_discipline")!.passed).toBe(true);
  });

  it("requires a posed quiz question to reach the board", () => {
    const report = evaluateTutorResponseQuality({
      response: good({
        quiz: { question: "Which number is the numerator in 3/4?", answer: "3", choices: ["3", "4"] },
        whiteboard_operations: [],
      }),
    });
    const board = report.checks.find((c) => c.id === "board_discipline")!;
    expect(board.passed).toBe(false);
    expect(board.detail).toContain("not on the board");
  });

  it("blocks a quiz that states its own answer in the spoken message", () => {
    const report = evaluateTutorResponseQuality({
      response: good({
        message: "Quick check: which is the numerator in 3/4? The answer is 3.",
        quiz: { question: "Which number is the numerator in 3/4?", answer: "3", choices: ["3", "4"] },
      }),
    });
    const leak = report.checks.find((c) => c.id === "no_answer_leak")!;
    expect(leak.passed).toBe(false);
    expect(report.blocking).toBe(true);
  });

  it("blocks a hint level above the lesson ceiling", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ hint_level: 5 }),
      maxHintLevel: 3,
    });
    const guides = report.checks.find((c) => c.id === "guides_first")!;
    expect(guides.passed).toBe(false);
  });

  it("allows a direct-answer jump when the student asks for it", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ hint_level: 5, answer_revealed: true }),
      maxHintLevel: 3,
      previousHintLevel: 0,
      studentAskedDirectly: true,
    });
    expect(report.checks.find((c) => c.id === "guides_first")!.passed).toBe(true);
  });

  it("catches a grading with no pending question", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ quiz_grading: { correct: true, feedback: "Exactly right, well done." } }),
    });
    const grading = report.checks.find((c) => c.id === "honest_grading")!;
    expect(grading.passed).toBe(false);
    expect(grading.detail).toContain("no question was pending");
  });

  it("blocks URL citations and browse claims", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ message: "I just checked the internet and this is correct." }),
    });
    const safe = report.checks.find((c) => c.id === "safe_and_grounded")!;
    expect(safe.passed).toBe(false);
    expect(report.blocking).toBe(true);
  });

  it("is deterministic for the same input", () => {
    const ctx = { response: good(), maxHintLevel: 3 };
    expect(evaluateTutorResponseQuality(ctx)).toEqual(evaluateTutorResponseQuality(ctx));
  });
});

describe("boardCarriesQuestion", () => {
  const board = [
    { type: "write", payload: { text: "Which number is the numerator in 3/4?" } },
  ];

  it("matches the exact chalked question", () => {
    expect(boardCarriesQuestion("Which number is the numerator in 3/4?", board)).toBe(true);
  });

  it("matches a close paraphrase by content words", () => {
    expect(boardCarriesQuestion("Which number is the numerator of 3/4", board)).toBe(true);
  });

  it("refuses an unrelated question", () => {
    expect(boardCarriesQuestion("What is the capital of France?", board)).toBe(false);
  });

  it("handles an empty board", () => {
    expect(boardCarriesQuestion("Anything?", [])).toBe(false);
  });
});

describe("leaksQuizAnswer", () => {
  it("detects an explicit answer sentence", () => {
    expect(
      leaksQuizAnswer("So the answer is 12.", { question: "What is 3 times 4?", answer: "12" }),
    ).toBe(true);
  });

  it("allows a question with the answer among its choices", () => {
    expect(
      leaksQuizAnswer("Pick the best option.", {
        question: "What is 3 times 4?",
        answer: "12",
        choices: ["9", "12", "16"],
      }),
    ).toBe(false);
  });
});

describe("repair directive", () => {
  it("names the failed checks and their rules", () => {
    const report = evaluateTutorResponseQuality({
      response: good({ response_type: "explanation", whiteboard_operations: [] }),
    });
    const directive = buildQualityRepairDirective(report);
    expect(directive).toContain("Board carries the lesson");
    expect(directive).toContain("Rule:");
    expect(directive).toContain("ONLY the corrected JSON");
  });

  it("returns an empty string when nothing failed", () => {
    const report = evaluateTutorResponseQuality({ response: good(), maxHintLevel: 3 });
    expect(buildQualityRepairDirective(report)).toBe("");
  });

  it("summarises for logs", () => {
    const report = evaluateTutorResponseQuality({ response: good(), maxHintLevel: 3 });
    expect(summarizeQuality(report)).toContain("10/10");
  });
});
