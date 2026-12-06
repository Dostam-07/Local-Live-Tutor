import { describe, expect, it } from "vitest";

import {
  EXPLANATION_LEVELS,
  EXPLANATION_TWISTS,
  FACT_INVARIANCE_RULE,
  LEVEL_LABELS,
  LEVEL_ORDER,
  TWIST_LABELS,
  effectiveExplanationLevel,
  levelDirective,
  levelProfile,
  simplerLevel,
} from "../src/levels.js";

describe("explanation levels", () => {
  it("defines five depths, simplest first", () => {
    expect(EXPLANATION_LEVELS).toHaveLength(5);
    expect([...LEVEL_ORDER]).toEqual(["eli5", "beginner", "school", "exam", "advanced"]);
    for (const level of EXPLANATION_LEVELS) {
      expect(LEVEL_LABELS[level].length).toBeGreaterThan(3);
      expect(levelProfile(level).beats).toBeGreaterThanOrEqual(1);
    }
  });

  it("gets more demanding as the level rises", () => {
    const simplicity = LEVEL_ORDER.map((level) => levelProfile(level).beats);
    // Beats never fall as the level rises.
    for (let i = 1; i < simplicity.length; i += 1) {
      expect(simplicity[i]).toBeGreaterThanOrEqual(simplicity[i - 1]!);
    }
    expect(levelProfile("eli5").vocabulary).toMatch(/no subject terms/i);
    expect(levelProfile("exam").vocabulary).toMatch(/subject vocabulary/i);
  });

  it("states the fact-invariance rule in every directive", () => {
    for (const level of EXPLANATION_LEVELS) {
      const directive = levelDirective(level);
      expect(directive).toContain(FACT_INVARIANCE_RULE);
      expect(directive).toContain(LEVEL_LABELS[level]);
    }
  });

  it("renders the level and each twist without changing the level", () => {
    for (const twist of EXPLANATION_TWISTS) {
      const directive = levelDirective("school", twist);
      expect(directive).toContain("School level");
      expect(directive).toContain(FACT_INVARIANCE_RULE);
      if (twist !== "none") expect(directive.length).toBeGreaterThan(levelDirective("school").length);
    }
  });

  it("steps one level simpler and stops at the floor", () => {
    expect(simplerLevel("advanced")).toBe("exam");
    expect(simplerLevel("exam")).toBe("school");
    expect(simplerLevel("school")).toBe("beginner");
    expect(simplerLevel("beginner")).toBe("eli5");
    expect(simplerLevel("eli5")).toBe("eli5");
  });

  it("never overrides a learner's explicit choice", () => {
    const chosen = effectiveExplanationLevel({ explicit: "advanced", failures: 9 });
    expect(chosen.level).toBe("advanced");
    expect(chosen.inferred).toBe(false);
  });

  it("infers a simpler level as explanations fail", () => {
    expect(effectiveExplanationLevel({ failures: 0 }).level).toBe("school");
    const once = effectiveExplanationLevel({ failures: 1 });
    expect(once.level).toBe("beginner");
    expect(once.inferred).toBe(true);
    const twice = effectiveExplanationLevel({ failures: 2 });
    expect(twice.level).toBe("eli5");
    // Bounded: it never invents a level below the floor.
    expect(effectiveExplanationLevel({ failures: 20 }).level).toBe("eli5");
  });

  it("counts from the app's fallback level, not always from school", () => {
    expect(effectiveExplanationLevel({ failures: 1, fallback: "eli5" }).level).toBe("eli5");
    expect(effectiveExplanationLevel({ failures: 1, fallback: "advanced" }).level).toBe("exam");
  });
});
