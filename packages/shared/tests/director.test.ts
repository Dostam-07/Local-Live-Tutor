import { describe, expect, it } from "vitest";

import {
  ADVANCED_STRATEGIES,
  MAX_TRAIL_ENTRIES,
  STRATEGY_PURPOSE,
  controlAction,
  directAction,
  endTrail,
  initialControl,
  pauseLesson,
  renderControlBriefing,
  resumeLesson,
  startTrail,
  trailSplit,
  type DirectorInput,
} from "../src/director.js";
import { LESSON_STRATEGIES } from "../src/lesson.js";
import { strategyInstruction } from "../src/lesson.js";

const baseInput = (overrides: Partial<DirectorInput> = {}): DirectorInput => ({
  base: "question",
  control: initialControl(),
  tasksCompleted: 0,
  tasksRemaining: 2,
  remainingInSection: 2,
  taskAttempts: 0,
  rungExhausted: false,
  stuck: false,
  misconceptionSurvivedCounterExample: false,
  testMode: false,
  verificationPending: false,
  prerequisitePending: false,
  ...overrides,
});

describe("the expanded action space", () => {
  it("has fourteen strategies, each with a purpose and an instruction", () => {
    expect(LESSON_STRATEGIES).toHaveLength(14);
    expect(ADVANCED_STRATEGIES).toHaveLength(6);
    for (const strategy of LESSON_STRATEGIES) {
      expect(STRATEGY_PURPOSE[strategy].length).toBeGreaterThan(10);
      expect(strategyInstruction(strategy).length).toBeGreaterThan(20);
    }
    // The six new ones are not aliases of the old ones.
    const purposes = new Set(LESSON_STRATEGIES.map((strategy) => STRATEGY_PURPOSE[strategy]));
    expect(purposes.size).toBe(14);
  });
});

describe("learner control", () => {
  it("starts running, pauses, resumes and never loses the plan", () => {
    const running = initialControl();
    expect(controlAction(running)).toBe("teach");

    const paused = pauseLesson(running, 4);
    expect(paused.status).toBe("paused");
    expect(controlAction(paused)).toBe("hold");

    const resumed = resumeLesson(paused, 5);
    expect(resumed.status).toBe("running");
    expect(controlAction(resumed)).toBe("teach");
  });

  it("records a detour, closes it on return, and keeps both lists", () => {
    const exploring = startTrail(initialControl(), "why is the sky blue", 3);
    expect(exploring.status).toBe("exploring");
    expect(exploring.topic).toBe("why is the sky blue");
    expect(trailSplit(exploring).open).toEqual(["why is the sky blue"]);

    const exploring2 = startTrail(exploring, "and at sunset?", 4);
    expect(trailSplit(exploring2).open).toEqual(["and at sunset?"]);
    // The previous detour is not erased: it becomes a closed trail entry.
    expect(trailSplit(exploring2).explored).toEqual(["why is the sky blue"]);

    const returned = endTrail(exploring2, 5);
    expect(returned.status).toBe("running");
    expect(trailSplit(returned).open).toEqual([]);
    expect(trailSplit(returned).explored).toEqual([
      "why is the sky blue",
      "and at sunset?",
    ]);
  });

  it("ignores an empty detour and caps the trail", () => {
    const control = startTrail(initialControl(), "   ", 1);
    expect(control.status).toBe("running");
    let capped = initialControl();
    for (let i = 0; i < MAX_TRAIL_ENTRIES + 5; i += 1) {
      capped = endTrail(startTrail(capped, `topic ${i}`, i), i);
    }
    expect(capped.trail.length).toBe(MAX_TRAIL_ENTRIES);
  });

  it("briefs the model differently for hold, detour and return", () => {
    expect(renderControlBriefing(pauseLesson(initialControl(), 2))).toContain("PAUSED");
    expect(renderControlBriefing(startTrail(initialControl(), "magnets", 2))).toContain(
      'DETOUR on "magnets"',
    );
    const returned = endTrail(startTrail(initialControl(), "magnets", 2), 3);
    expect(renderControlBriefing(returned)).toContain("back on the plan");
    // A clean running lesson carries no instruction at all.
    expect(renderControlBriefing(initialControl())).toBe("");
  });

  it("a paused lesson holds even when the engine wanted to teach", () => {
    const decision = directAction(
      baseInput({ base: "explain", control: pauseLesson(initialControl(), 2) }),
    );
    expect(decision.strategy).toBe("pause");
    expect(decision.reason).toContain("paused");
  });

  it("a detour explains the tangent and records the trail", () => {
    const decision = directAction(
      baseInput({ base: "question", control: startTrail(initialControl(), "magnets", 2) }),
    );
    expect(decision.strategy).toBe("explain");
    expect(decision.trail).toEqual({ action: "open", topic: "magnets" });
  });
});

describe("the director's rules", () => {
  it("passes the engine's choice through when nothing applies", () => {
    const decision = directAction(baseInput({ base: "hint", taskAttempts: 1 }));
    expect(decision.strategy).toBe("hint");
    expect(decision.refined).toBe(false);
  });

  it("never touches test mode, a pending check or a prerequisite redirect", () => {
    expect(directAction(baseInput({ testMode: true, taskAttempts: 3 })).strategy).toBe("question");
    expect(
      directAction(baseInput({ verificationPending: true, taskAttempts: 3 })).strategy,
    ).toBe("question");
    expect(
      directAction(baseInput({ prerequisitePending: true, taskAttempts: 3 })).strategy,
    ).toBe("question");
  });

  it("diagnoses a wrong rule that survived a counter-example", () => {
    const decision = directAction(
      baseInput({
        base: "correct",
        misconceptionSurvivedCounterExample: true,
        taskAttempts: 2,
      }),
    );
    expect(decision.strategy).toBe("diagnose");
    expect(decision.refined).toBe(true);
  });

  it("compares after three attempts on a hint", () => {
    expect(directAction(baseInput({ base: "hint", taskAttempts: 2 })).strategy).toBe("hint");
    expect(directAction(baseInput({ base: "hint", taskAttempts: 3 })).strategy).toBe("compare");
  });

  it("uses one complete worked example when the ladder is spent", () => {
    const decision = directAction(
      baseInput({ base: "hint", stuck: true, rungExhausted: true, taskAttempts: 2 }),
    );
    expect(decision.strategy).toBe("worked_example");
    // A single stuck turn is not enough, and a demonstration is never replaced.
    expect(
      directAction(baseInput({ base: "hint", stuck: true, rungExhausted: true, taskAttempts: 1 }))
        .strategy,
    ).toBe("hint");
    expect(
      directAction(baseInput({ base: "demonstrate", stuck: true, rungExhausted: true, taskAttempts: 3 }))
        .strategy,
    ).toBe("demonstrate");
  });

  it("summarizes at a section boundary, not mid-section", () => {
    const atBoundary = directAction(
      baseInput({
        base: "question",
        tasksCompleted: 3,
        tasksRemaining: 4,
        remainingInSection: 0,
      }),
    );
    expect(atBoundary.strategy).toBe("summarize");
    const midSection = directAction(
      baseInput({
        base: "question",
        tasksCompleted: 3,
        tasksRemaining: 4,
        remainingInSection: 2,
      }),
    );
    expect(midSection.strategy).toBe("question");
  });

  it("transfers the idea once the plan is covered", () => {
    const decision = directAction(
      baseInput({ base: "question", tasksCompleted: 2, tasksRemaining: 0 }),
    );
    expect(decision.strategy).toBe("transfer");
    // An assessment is never turned into a tangent.
    expect(
      directAction(baseInput({ base: "assess", tasksCompleted: 2, tasksRemaining: 0 })).strategy,
    ).toBe("assess");
  });
});
