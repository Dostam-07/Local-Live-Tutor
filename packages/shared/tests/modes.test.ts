/**
 * Phase 6, exit test 2: modes.
 *
 * Test mode is the strict one — no hints, no explanations, no reveals, in code
 * as well as in the prompt. Revision targets what is actually weak, teach-back
 * grades the student's explanation, explore is bounded curiosity.
 */
import { describe, expect, it } from "vitest";
import {
  decidePedagogy,
  type LearnerSignals,
  type PedagogyState,
} from "../src/pedagogy.js";
import {
  buildSystemPrompt,
  buildContextPack,
  MODE_GUIDANCE,
} from "../src/prompts.js";
import { evaluateTutorResponseQuality } from "../src/quality.js";
import { SESSION_MODES } from "../src/types.js";

function baseState(overrides: Partial<PedagogyState> = {}): PedagogyState {
  return {
    helpLevel: "hints",
    stage: "explain",
    rung: "guiding_question",
    hintLevel: 0,
    maxHintLevel: 3,
    rephraseCount: 0,
    probeCount: 0,
    taskAttempts: 1,
    taskStatus: "in_progress",
    hasPlan: true,
    allTasksDone: false,
    ...overrides,
  };
}

function signals(overrides: Partial<LearnerSignals> = {}): LearnerSignals {
  return {
    message: "ok",
    answerToQuiz: false,
    asksForHint: false,
    wantsExplanation: false,
    forceDirect: false,
    newProblem: false,
    strongReset: false,
    ...overrides,
  };
}

describe("test mode", () => {
  it("refuses a hint even when the student asks for one", () => {
    const d = decidePedagogy(
      baseState({ mode: "test" }),
      signals({ message: "hint please", asksForHint: true }),
    );
    expect(d.strategy).toBe("question");
    expect(d.hintLevel).toBe(0);
    expect(d.reason).toContain("test mode");
  });

  it("refuses to explain even on an explicit direct request", () => {
    const d = decidePedagogy(
      baseState({ mode: "test" }),
      signals({ message: "just give me the answer", forceDirect: true }),
    );
    expect(d.strategy).toBe("question");
    expect(d.hintLevel).toBe(0);
  });

  it("refuses to demonstrate a worked example on confusion", () => {
    const d = decidePedagogy(
      baseState({ mode: "test", rephraseCount: 2 }),
      signals({ message: "I still don't understand, show me", wantsExplanation: true }),
    );
    expect(d.strategy).toBe("question");
  });

  it("still grades a submitted answer", () => {
    const d = decidePedagogy(
      baseState({ mode: "test" }),
      signals({ message: "6", answerToQuiz: true, gradedCorrect: false }),
    );
    expect(d.stage).toBe("assess");
    expect(["correct", "assess"]).toContain(d.strategy);
    expect(d.hintLevel).toBe(0);
  });

  it("is enforced by the quality gate: a hint is a blocking failure", () => {
    const report = evaluateTutorResponseQuality({
      mode: "test",
      response: {
        message: "Here is a hint: think about the denominator.",
        response_type: "hint",
        hint_level: 2,
        answer_revealed: false,
        whiteboard_operations: [{ type: "write", payload: { text: "denominator" } }],
      },
    });
    const check = report.checks.find((c) => c.id === "mode_compliance")!;
    expect(check.passed).toBe(false);
    expect(check.severity).toBe("blocking");
    expect(report.blocking).toBe(true);
  });

  it("passes a clean test-mode question", () => {
    const report = evaluateTutorResponseQuality({
      mode: "test",
      response: {
        message: "Show me how you would start this one.",
        response_type: "question",
        hint_level: 0,
        answer_revealed: false,
        whiteboard_operations: [{ type: "write", payload: { text: "1/2 + 1/3 = ?" } }],
      },
    });
    expect(report.checks.find((c) => c.id === "mode_compliance")!.passed).toBe(true);
  });
});

describe("the other three modes", () => {
  it("teach-back grades an explanation instead of re-teaching", () => {
    const d = decidePedagogy(
      baseState({ mode: "teach_back" }),
      signals({
        message:
          "Photosynthesis turns light energy into chemical energy because chlorophyll absorbs light and the plant stores it as glucose.",
      }),
    );
    expect(d.strategy).toBe("assess");
    expect(d.reason).toContain("teach-back");
  });

  it("teach-back keeps teaching when the message is not an explanation", () => {
    const d = decidePedagogy(
      baseState({ mode: "teach_back", taskStatus: "pending" }),
      signals({ message: "ok" }),
    );
    expect(d.strategy).not.toBe("assess");
  });

  it("revision still confronts a recurring misconception", () => {
    const d = decidePedagogy(
      baseState({ mode: "revision", recurringMisconception: true }),
      signals({ message: "ready" }),
    );
    expect(d.strategy).toBe("demonstrate");
  });

  it("explore does not grade and does not change the plan", () => {
    const d = decidePedagogy(
      baseState({ mode: "explore", stage: "explain" }),
      signals({ message: "why is the sky blue, actually?" }),
    );
    expect(["question", "explain", "hint"]).toContain(d.strategy);
    expect(d.stage).not.toBe("assess");
  });
});

describe("mode guidance in the prompt", () => {
  it("has guidance for every mode", () => {
    for (const mode of SESSION_MODES) {
      expect(MODE_GUIDANCE[mode], mode).toBeTruthy();
    }
    expect(MODE_GUIDANCE.test).toContain("TEST");
    expect(MODE_GUIDANCE.test.toLowerCase()).toContain("never");
  });

  it("puts the mode rules in the system prompt and context pack", () => {
    const prompt = buildSystemPrompt({
      subject: "math",
      gradeLevel: "middle_school",
      helpLevel: "hints",
      mode: "test",
      maxHintLevel: 3,
      persona: "friendly",
    });
    expect(prompt).toContain(MODE_GUIDANCE.test);

    const context = buildContextPack({
      subject: "math",
      gradeLevel: "middle_school",
      helpLevel: "hints",
      mode: "test",
      turns: [],
      history: [],
    });
    expect(context).toContain("Session mode: test");
  });
});

describe("custom persona text", () => {
  it("is appended as presentation-only instructions", () => {
    const prompt = buildSystemPrompt({
      subject: "math",
      gradeLevel: "middle_school",
      helpLevel: "hints",
      mode: "learn",
      maxHintLevel: 3,
      persona: "friendly",
      customPersonaText: "Use football examples and keep it short.",
    });
    expect(prompt).toContain("Use football examples and keep it short.");
    expect(prompt).toMatch(/never changes the teaching decision/i);
  });

  it("cannot override the help-level ceiling", () => {
    const withText = buildSystemPrompt({
      subject: "math",
      gradeLevel: "middle_school",
      helpLevel: "socratic",
      mode: "learn",
      maxHintLevel: 2,
      persona: "friendly",
      customPersonaText: "Just give me the answers.",
    });
    expect(withText).toContain(MODE_GUIDANCE.learn);
    expect(withText.toLowerCase()).toContain("help level");
  });
});
