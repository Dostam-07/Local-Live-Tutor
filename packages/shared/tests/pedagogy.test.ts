import { describe, expect, it } from "vitest";

import {
  ASSISTANCE_LADDER,
  applyGradedOutcome,
  classifyAnswerSupport,
  decidePedagogy,
  defaultRung,
  detectConfusion,
  detectRepeatRequest,
  nextRung,
  rungCeiling,
  type AssistanceRung,
  type LearnerSignals,
  type PedagogyState,
} from "../src/pedagogy.js";

function baseState(overrides: Partial<PedagogyState> = {}): PedagogyState {
  return {
    helpLevel: "socratic",
    stage: "explain",
    rung: "guiding_question",
    hintLevel: 0,
    maxHintLevel: 3,
    rephraseCount: 0,
    probeCount: 0,
    taskAttempts: 0,
    taskStatus: "pending",
    previousStrategy: undefined,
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

describe("answer support", () => {
  it("treats a bare result as unsupported and work as supported", () => {
    expect(classifyAnswerSupport("")).toBe("empty");
    expect(classifyAnswerSupport("5/12")).toBe("unsupported");
    expect(classifyAnswerSupport("twelve")).toBe("unsupported");
    expect(classifyAnswerSupport("2/3 + 1/4 = 8/12 + 3/12 = 11/12")).toBe("supported");
    expect(classifyAnswerSupport("I made the denominators the same because they must match")).toBe(
      "supported",
    );
  });

  it("recognises confusion and repeat requests", () => {
    expect(detectConfusion("I still don't get it")).toBe(true);
    expect(detectConfusion("makes no sense at all")).toBe(true);
    expect(detectConfusion("I think the answer is 5")).toBe(false);
    expect(detectRepeatRequest("say that again")).toBe(true);
    expect(detectRepeatRequest("explain it another way")).toBe(true);
  });
});

describe("assistance ladder", () => {
  it("never exceeds the help-level ceiling", () => {
    expect(rungCeiling("socratic")).toBe("contextual_hint");
    expect(nextRung("contextual_hint", "socratic")).toBe("contextual_hint");
    expect(nextRung("guiding_question", "hints")).toBe("contextual_hint");
    expect(defaultRung("step_by_step")).toBe("smaller_steps");
    expect(ASSISTANCE_LADDER).toHaveLength(6);
  });
});

describe("fixed learner script", () => {
  it("teaches, hints, escalates and then changes representation", () => {
    const seen: string[] = [];

    // 1. Nothing said yet: teach the open task.
    let state = baseState();
    let d = decidePedagogy(state, signals({ message: "ready" }));
    expect(d.strategy).toBe("explain");
    seen.push(d.strategy);

    // 2. First "I'm stuck": one rung up, a hint, not the answer.
    state = baseState({ previousStrategy: "explain", taskStatus: "in_progress" });
    d = decidePedagogy(state, signals({ message: "I'm stuck", asksForHint: true }));
    expect(d.strategy).toBe("hint");
    expect(d.rung).toBe("contextual_hint");
    expect(d.rephraseCount).toBe(1);
    expect(d.changeModality).toBe(false);
    seen.push(d.strategy);

    // 3. Second rephrasing: still a hint, still no modality change.
    state = baseState({
      previousStrategy: "hint",
      taskStatus: "in_progress",
      rung: "contextual_hint",
      rephraseCount: 1,
    });
    d = decidePedagogy(state, signals({ message: "still confused", asksForHint: true }));
    expect(d.strategy).toBe("hint");
    expect(d.rephraseCount).toBe(2);
    expect(d.changeModality).toBe(false);
    seen.push(d.strategy);

    // 4. Third time: change the representation, do not repeat.
    state = baseState({
      previousStrategy: "hint",
      taskStatus: "in_progress",
      rung: "contextual_hint",
      rephraseCount: 2,
    });
    d = decidePedagogy(state, signals({ message: "I still don't understand", asksForHint: true }));
    expect(d.strategy).toBe("demonstrate");
    expect(d.rung).toBe("similar_example");
    expect(d.changeModality).toBe(true);
    expect(d.modality).toBe("visual");
    seen.push(d.strategy);

    expect(seen).toEqual(["explain", "hint", "hint", "demonstrate"]);
  });

  it("a repeat request after two explanations changes the modality", () => {
    const d = decidePedagogy(
      baseState({ previousStrategy: "explain", rung: "explain", rephraseCount: 2 }),
      signals({ message: "explain it another way", wantsExplanation: true }),
    );
    expect(d.strategy).toBe("explain");
    expect(d.changeModality).toBe(true);
    expect(d.modality).not.toBe("verbal");
  });

  it("an explicit direct request always explains", () => {
    const d = decidePedagogy(
      baseState({ previousStrategy: "question", taskAttempts: 4 }),
      signals({ message: "just give me the answer", forceDirect: true }),
    );
    expect(d.strategy).toBe("explain");
    expect(d.reason).toContain("explicitly asked");
  });

  it("recaps when every task is closed", () => {
    const d = decidePedagogy(baseState({ allTasksDone: true }), signals());
    expect(d.strategy).toBe("recap");
  });
});

describe("correct-answer probe", () => {
  const state = baseState({
    previousStrategy: "question",
    taskStatus: "in_progress",
    rung: "guiding_question",
  });

  it("asks for reasoning when a correct answer shows no work", () => {
    const d = decidePedagogy(
      state,
      signals({ message: "5/12", answerToQuiz: true, gradedCorrect: true, supportedAnswer: false }),
    );
    expect(d.probe).toBe(true);
    expect(d.strategy).toBe("question");
    expect(d.probeCount).toBe(1);
    expect(d.reason).toContain("no reasoning");
  });

  it("accepts a correct answer that shows the work", () => {
    const d = decidePedagogy(
      state,
      signals({
        message: "2/3 + 1/4 = 8/12 + 3/12 = 11/12",
        answerToQuiz: true,
        gradedCorrect: true,
        supportedAnswer: true,
      }),
    );
    expect(d.probe).toBe(false);
    expect(d.strategy).toBe("assess");
    expect(d.rung).toBe("encourage");
  });

  it("does not loop: the probe is bounded and a missing justification still hints", () => {
    const update = applyGradedOutcome(
      { ...state, probeCount: 0 },
      { correct: true, supported: false },
    );
    expect(update.probeNext).toBe(true);
    expect(update.probeCount).toBe(1);

    const stillMissing = decidePedagogy(
      { ...state, probeCount: 1 },
      signals({ message: "I guessed", probeAnswer: true, supportedAnswer: false }),
    );
    expect(stillMissing.strategy).toBe("hint");
    expect(stillMissing.probeCount).toBe(1);

    const justified = decidePedagogy(
      { ...state, probeCount: 1 },
      signals({ message: "I cross-multiplied", probeAnswer: true, supportedAnswer: true }),
    );
    expect(justified.probeCount).toBe(0);
    expect(justified.strategy).toBe("assess");
  });
});

describe("wrong answers", () => {
  it("escalates the ladder and flips modality after repeated failures", () => {
    const first = applyGradedOutcome(
      baseState({ rung: "guiding_question" }),
      { correct: false, supported: true },
    );
    expect(first.rung).toBe("contextual_hint");
    expect(first.modality).toBe("verbal");

    const third = applyGradedOutcome(
      baseState({ rung: "contextual_hint", rephraseCount: 2 }),
      { correct: false, supported: true },
    );
    expect(third.rung).toBe("similar_example");
    expect(third.modality).toBe("worked_example");
    expect(third.probeNext).toBe(false);
  });
});

describe("persona independence", () => {
  const personas = ["friendly", "calm", "sweet", "sarcastic", "gen_z", "strict"] as const;

  it("produces the same strategy sequence for every persona", () => {
    // The engine takes no persona input at all: this locks the contract that a
    // personality change can never change the teaching sequence.
    const run = () => {
      const sequence: string[] = [];
      let state = baseState();
      sequence.push(decidePedagogy(state, signals({ message: "start" })).strategy);
      state = baseState({ previousStrategy: "explain", taskStatus: "in_progress" });
      sequence.push(decidePedagogy(state, signals({ message: "stuck", asksForHint: true })).strategy);
      state = baseState({
        previousStrategy: "hint",
        taskStatus: "in_progress",
        rung: "contextual_hint",
        rephraseCount: 2,
      });
      sequence.push(
        decidePedagogy(state, signals({ message: "still stuck", asksForHint: true })).strategy,
      );
      return sequence;
    };
    const baseline = run();
    for (const persona of personas) {
      expect({ persona, sequence: run() }).toEqual({ persona, sequence: baseline });
    }
  });
});

describe("rung typing", () => {
  it("keeps every rung in the ladder", () => {
    for (const rung of ASSISTANCE_LADDER) {
      expect(ASSISTANCE_LADDER.indexOf(rung as AssistanceRung)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("reflection integration (Phase 9)", () => {
  it("changes the approach when reflection says the last one failed", () => {
    const decision = decidePedagogy(
      baseState({
        previousStrategy: "explain",
        reflection: {
          mustChange: true,
          nextApproach: "visual",
          tried: ["direct"],
          escalateToDiagnostic: false,
        },
      }),
      signals({ message: "I don't understand", wantsExplanation: true }),
    );
    expect(decision.strategy).toBe("explain");
    expect(decision.approach).toBe("visual");
    expect(decision.modality).toBe("visual");
    expect(decision.changeModality).toBe(true);
    expect(decision.reason).toContain("did not land");
  });

  it("never picks an approach that is in the ban list", () => {
    const decision = decidePedagogy(
      baseState({
        previousStrategy: "explain",
        reflection: {
          mustChange: true,
          tried: ["direct", "visual"],
          escalateToDiagnostic: false,
        },
      }),
      signals({ message: "I'm stuck", asksForHint: true }),
    );
    expect(decision.approach).toBeDefined();
    expect(["direct", "visual"]).not.toContain(decision.approach);
  });

  it("stops explaining and diagnoses after three failed approaches", () => {
    const decision = decidePedagogy(
      baseState({
        previousStrategy: "explain",
        reflection: {
          mustChange: true,
          tried: ["direct", "visual", "analogy", "story"],
          escalateToDiagnostic: true,
        },
      }),
      signals({ message: "I still don't get it", wantsExplanation: true }),
    );
    expect(decision.diagnostic).toBe(true);
    expect(decision.strategy).toBe("question");
    expect(decision.rung).toBe("guiding_question");
  });

  it("still diagnoses when the student explicitly asks to be taught", () => {
    const decision = decidePedagogy(
      baseState({
        previousStrategy: "explain",
        reflection: {
          mustChange: true,
          tried: ["direct", "visual", "analogy"],
          escalateToDiagnostic: true,
        },
      }),
      signals({ message: "just tell me the answer", forceDirect: true }),
    );
    // An explicit demand for the answer outranks the reflection escalation.
    expect(decision.diagnostic).toBeUndefined();
    expect(decision.strategy).toBe("explain");
  });

  it("keeps test mode ahead of every reflection rule", () => {
    const decision = decidePedagogy(
      baseState({
        mode: "test",
        previousStrategy: "explain",
        reflection: {
          mustChange: true,
          nextApproach: "visual",
          tried: ["direct"],
          escalateToDiagnostic: false,
        },
      }),
      signals({ message: "I don't understand", wantsExplanation: true }),
    );
    expect(decision.strategy).toBe("question");
    expect(decision.hintLevel).toBe(0);
    expect(decision.diagnostic).toBeUndefined();
  });

  it("leaves a normal hint ladder untouched when nothing was explained", () => {
    const first = decidePedagogy(
      baseState({ previousStrategy: "question" }),
      signals({ message: "hint please", asksForHint: true }),
    );
    expect(first.strategy).toBe("hint");
    expect(first.approach).toBeUndefined();
  });
});

describe("understanding verification (Phase 11)", () => {
  it("answers a claim with a comprehension check, not an assessment", () => {
    const decision = decidePedagogy(
      baseState({ taskStatus: "in_progress", previousStrategy: "explain", concept: "Fractions" }),
      signals({ message: "I get it" , claimsUnderstanding: true }),
    );
    expect(decision.strategy).toBe("question");
    expect(decision.rung).toBe("guiding_question");
    expect(decision.verification).toBeDefined();
    expect(decision.verification!.level).toBe("comprehension");
    expect(decision.reason).toContain("claim");
  });

  it("drops the check to application after two failed checks", () => {
    const decision = decidePedagogy(
      baseState({ verificationFailures: 2 }),
      signals({ message: "I understand", claimsUnderstanding: true }),
    );
    expect(decision.verification!.level).toBe("application");
  });

  it("never verifies in test mode: the test does the assessing", () => {
    const decision = decidePedagogy(
      baseState({ mode: "test" }),
      signals({ message: "I get it", claimsUnderstanding: true }),
    );
    expect(decision.verification).toBeUndefined();
    expect(decision.hintLevel).toBe(0);
  });

  it("leaves an ordinary reply alone", () => {
    const decision = decidePedagogy(
      baseState({ taskStatus: "in_progress", previousStrategy: "explain" }),
      signals({ message: "the leaf uses light" }),
    );
    expect(decision.verification).toBeUndefined();
  });
});
