import { describe, expect, it } from "vitest";

import {
  buildLearnerBrief,
  computeMastery,
  conceptIdFor,
  detectMisconceptions,
  evidenceWeight,
  hasRecurringMisconception,
  mergeDiagnoses,
  type LearnerSnapshot,
} from "../src/learner.js";

describe("concept ids", () => {
  it("are stable and subject-namespaced", () => {
    expect(conceptIdFor("Adding Fractions")).toBe("adding-fractions");
    expect(conceptIdFor("Adding Fractions", "math")).toBe("math.adding-fractions");
    expect(conceptIdFor("  Adding   fractions! ")).toBe("adding-fractions");
  });
});

describe("mastery policy", () => {
  it("never masters a single correct answer", () => {
    expect(
      computeMastery({ evidenceKinds: ["correct_answer"], correctCount: 1, attemptCount: 1, sessionCount: 1 }),
    ).toBe("practicing");
  });

  it("needs three evidence kinds across two sessions", () => {
    const base = { correctCount: 3, attemptCount: 4 };
    expect(
      computeMastery({
        ...base,
        evidenceKinds: ["correct_answer", "reasoning"],
        sessionCount: 2,
      }),
    ).toBe("proficient");
    expect(
      computeMastery({
        ...base,
        evidenceKinds: ["correct_answer", "reasoning", "teach_back"],
        sessionCount: 2,
      }),
    ).toBe("mastered");
    // Three kinds but one session is still not mastery.
    expect(
      computeMastery({
        ...base,
        evidenceKinds: ["correct_answer", "reasoning", "teach_back"],
        sessionCount: 1,
      }),
    ).toBe("proficient");
  });

  it("does not master without reasoning or teach-back", () => {
    expect(
      computeMastery({
        evidenceKinds: ["correct_answer", "transfer", "delayed_recall"],
        correctCount: 4,
        attemptCount: 5,
        sessionCount: 3,
      }),
    ).toBe("proficient");
  });

  it("downgrades a mastered concept after a failed delayed recall", () => {
    expect(
      computeMastery({
        evidenceKinds: ["correct_answer", "reasoning", "teach_back"],
        correctCount: 4,
        attemptCount: 5,
        sessionCount: 2,
        downgradedAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toBe("proficient");
  });

  it("counts a wrong attempt as practice, not mastery evidence", () => {
    expect(
      computeMastery({ evidenceKinds: ["attempt"], correctCount: 0, attemptCount: 3, sessionCount: 1 }),
    ).toBe("introduced");
    expect(
      computeMastery({
        evidenceKinds: ["attempt", "attempt", "attempt"],
        correctCount: 0,
        attemptCount: 3,
        sessionCount: 3,
      }),
    ).toBe("introduced");
  });

  it("treats zero evidence as unseen", () => {
    expect(computeMastery({ evidenceKinds: [], correctCount: 0, attemptCount: 0, sessionCount: 0 })).toBe(
      "unseen",
    );
    expect(evidenceWeight("teach_back")).toBeGreaterThan(evidenceWeight("correct_answer"));
  });
});

describe("deterministic misconception checks", () => {
  it("catches adding fractions across numerators and denominators", () => {
    const hits = detectMisconceptions({ prompt: "1/2 + 1/3", answer: "2/5" });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.concept).toBe("fractions.addition");
    expect(hits[0]?.rule).toContain("common denominator");
  });

  it("does not fire for a correct fraction sum", () => {
    expect(detectMisconceptions({ prompt: "1/2 + 1/3", answer: "5/6" })).toEqual([]);
  });

  it("catches comparing fractions by denominator", () => {
    const hits = detectMisconceptions({ prompt: "Which is bigger?", answer: "1/4 > 1/2" });
    expect(hits[0]?.rule).toContain("denominators");
  });

  it("catches dropped distribution and exponent multiplication", () => {
    expect(
      detectMisconceptions({ prompt: "Expand 2(x + 3)", answer: "2x + 3" })[0]?.concept,
    ).toBe("algebra.distributive");
    expect(
      detectMisconceptions({ prompt: "Simplify x^2 * x^3", answer: "x^6" })[0]?.concept,
    ).toBe("exponents.multiplication");
  });

  it("catches a flipped integer sign", () => {
    const hits = detectMisconceptions({ prompt: "-3 + 5", answer: "-8" });
    expect(hits[0]?.concept).toBe("integers.addition");
  });

  it("stays quiet for a plausible answer", () => {
    expect(detectMisconceptions({ prompt: "-3 + 5", answer: "2" })).toEqual([]);
  });
});

describe("reconciling the model diagnosis", () => {
  it("marks a matching model diagnosis as reconciled", () => {
    const hits = detectMisconceptions({ prompt: "1/2 + 1/3", answer: "2/5" });
    const merged = mergeDiagnoses(
      "The student adds numerators and denominators without a common denominator.",
      hits,
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.source).toBe("reconciled");
  });

  it("keeps a model-only diagnosis as the model's claim", () => {
    const merged = mergeDiagnoses("Confuses mass with weight in the lab report.", []);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.source).toBe("model");
    expect(merged[0]?.concept).toBe("general");
  });

  it("prefers the deterministic rule when the model says nothing", () => {
    const hits = detectMisconceptions({ prompt: "1/2 + 1/3", answer: "2/5" });
    expect(mergeDiagnoses(undefined, hits)[0]?.source).toBe("deterministic");
  });
});

describe("learner brief", () => {
  const snapshot: LearnerSnapshot = {
    profileId: "p1",
    concepts: [
      {
        concept: { id: "fractions.addition", name: "Adding fractions", createdAt: "2026-01-01" },
        state: {
          profileId: "p1",
          conceptId: "fractions.addition",
          level: "practicing",
          evidenceKinds: ["correct_answer"],
          correctCount: 1,
          attemptCount: 3,
          sessionCount: 2,
          updatedAt: "2026-01-02",
        },
        misconceptions: [
          {
            id: "m1",
            profileId: "p1",
            conceptId: "fractions.addition",
            rule: "Adds numerators and denominators",
            source: "reconciled",
            status: "active",
            occurrences: 3,
            sessionIds: ["s1", "s2"],
            firstSeenAt: "2026-01-01",
            lastSeenAt: "2026-01-02",
          },
        ],
      },
    ],
    summary: { tracked: 1, mastered: 0, proficient: 0, practicing: 1, activeMisconceptions: 1 },
  };

  it("states the level, evidence and the active wrong rule", () => {
    const brief = buildLearnerBrief(snapshot);
    expect(brief).toContain("LEARNER MODEL");
    expect(brief).toContain("Adding fractions: practicing");
    expect(brief).toContain("ACTIVE MISCONCEPTION");
    expect(brief).toContain("Adds numerators and denominators");
  });

  it("is empty for a brand-new student and flags recurrence", () => {
    expect(
      buildLearnerBrief({ profileId: "p2", concepts: [], summary: { tracked: 0, mastered: 0, proficient: 0, practicing: 0, activeMisconceptions: 0 } }),
    ).toBe("");
    expect(hasRecurringMisconception(snapshot.concepts[0])).toBe(true);
    expect(hasRecurringMisconception(undefined)).toBe(false);
  });
});
