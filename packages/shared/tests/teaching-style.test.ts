import { describe, expect, it } from "vitest";

import { decidePedagogy, type LearnerSignals, type PedagogyState } from "../src/pedagogy.js";
import { EXPLANATION_APPROACHES, type ExplanationApproach } from "../src/reflection.js";
import {
  SUGGESTABLE_STYLES,
  STYLE_LABELS,
  STYLE_PARITY_RULE,
  STYLE_PREFERRED_APPROACHES,
  TEACHING_STYLES,
  isTeachingStyle,
  preferredApproaches,
  styleDirective,
  suggestTeachingStyle,
} from "../src/teachingStyle.js";

function state(overrides: Partial<PedagogyState> = {}): PedagogyState {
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
    previousStrategy: "explain",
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

describe("teaching styles", () => {
  it("offers six suggestable styles plus balanced", () => {
    expect(TEACHING_STYLES).toHaveLength(7);
    expect(SUGGESTABLE_STYLES).toHaveLength(6);
    expect(SUGGESTABLE_STYLES).not.toContain("balanced");
    for (const style of TEACHING_STYLES) {
      expect(STYLE_LABELS[style].length).toBeGreaterThan(4);
      expect(isTeachingStyle(style)).toBe(true);
    }
    expect(isTeachingStyle("wizard")).toBe(false);
  });

  it("expresses every style as preferences over existing approaches only", () => {
    for (const style of TEACHING_STYLES) {
      for (const approach of STYLE_PREFERRED_APPROACHES[style]) {
        expect(EXPLANATION_APPROACHES).toContain(approach);
      }
    }
    expect(preferredApproaches("visual_thinker")[0]).toBe("visual");
    expect(preferredApproaches("storyteller")[0]).toBe("story");
    expect(preferredApproaches("balanced")).toEqual([]);
    expect(preferredApproaches(undefined)).toEqual([]);
  });

  it("constrains what a style may change, in its own words", () => {
    for (const style of TEACHING_STYLES) {
      const directive = styleDirective(style);
      expect(directive).toContain("never changes");
      expect(directive).toContain("voice");
    }
    expect(STYLE_PARITY_RULE).toContain("may not change the strategy sequence");
  });

  it("suggests a style only after two failed explanations, and never the current one", () => {
    expect(suggestTeachingStyle({ tried: [] })).toBeUndefined();
    expect(suggestTeachingStyle({ tried: ["direct"] })).toBeUndefined();
    const suggestion = suggestTeachingStyle({ tried: ["direct", "visual"] });
    expect(suggestion).toBeDefined();
    expect(SUGGESTABLE_STYLES).toContain(suggestion!);
    expect(suggestTeachingStyle({ tried: ["story", "analogy"], current: "storyteller" })).not.toBe(
      "storyteller",
    );
  });

  it("goes quiet once the learner has said no", () => {
    expect(suggestTeachingStyle({ tried: ["direct", "visual"], dismissed: true })).toBeUndefined();
  });
});

describe("style parity: the same lesson under every style", () => {
  const script: Array<{ signals: Partial<LearnerSignals>; state?: Partial<PedagogyState> }> = [
    { signals: { message: "I don't understand", wantsExplanation: true } },
    { signals: { message: "still stuck", asksForHint: true } },
    { signals: { message: "I'm still confused" } },
    { signals: { message: "ok" } },
  ];

  function run(style: (typeof TEACHING_STYLES)[number]) {
    const preference = preferredApproaches(style);
    let current: PedagogyState = state({ approachPreference: preference });
    const strategies: string[] = [];
    const approaches: (ExplanationApproach | undefined)[] = [];
    for (const step of script) {
      const decision = decidePedagogy(current, signals(step.signals));
      strategies.push(decision.strategy);
      approaches.push(decision.approach);
      current = {
        ...current,
        ...step.state,
        previousStrategy: decision.strategy,
        rephraseCount: decision.rephraseCount,
        probeCount: decision.probeCount,
        rung: decision.rung,
        reflection: { mustChange: false, tried: [], escalateToDiagnostic: false },
      };
    }
    return { strategies, approaches };
  }

  it("never changes the teaching sequence", () => {
    const baseline = run("balanced");
    for (const style of TEACHING_STYLES) {
      expect({ style, strategies: run(style).strategies }).toEqual({
        style,
        strategies: baseline.strategies,
      });
    }
  });

  it("lets a style choose the analogy before the drawing", () => {
    const storyteller = decidePedagogy(
      state({
        approachPreference: preferredApproaches("storyteller"),
        reflection: { mustChange: true, tried: ["direct"], escalateToDiagnostic: false },
      }),
      signals({ message: "I'm lost" }),
    );
    const visual = decidePedagogy(
      state({
        approachPreference: preferredApproaches("visual_thinker"),
        reflection: { mustChange: true, tried: ["direct"], escalateToDiagnostic: false },
      }),
      signals({ message: "I'm lost" }),
    );
    expect(storyteller.strategy).toBe(visual.strategy);
    expect(storyteller.approach).toBe("story");
    expect(visual.approach).toBe("visual");
  });

  it("never lets a style resurrect an approach that already failed", () => {
    const decision = decidePedagogy(
      state({
        approachPreference: preferredApproaches("visual_thinker"),
        reflection: { mustChange: true, tried: ["direct", "visual"], escalateToDiagnostic: false },
      }),
      signals({ message: "I'm lost" }),
    );
    expect(decision.approach).not.toBe("visual");
  });
});
