import { describe, expect, it } from "vitest";

import {
  SEEDED_CONCEPT_EDGES,
  conceptKey,
  confidenceCalibration,
  diagnoseRootCause,
  isWeakPrerequisite,
  prerequisitesOf,
  retentionEstimate,
  type LearnerConceptView,
} from "../src/knowledgeGraph.js";

const view = (overrides: Partial<LearnerConceptView> = {}): LearnerConceptView => ({
  name: "equivalent fractions",
  level: "practicing",
  evidenceKinds: ["attempt", "correct_answer"],
  correctCount: 1,
  attemptCount: 3,
  ...overrides,
});

describe("seeded prerequisite graph", () => {
  it("is a real graph with no self-loops and normalised names", () => {
    expect(SEEDED_CONCEPT_EDGES.length).toBeGreaterThan(30);
    for (const edge of SEEDED_CONCEPT_EDGES) {
      expect(conceptKey(edge.from)).not.toBe(conceptKey(edge.to));
      expect(edge.strength === "core" || edge.strength === "supporting").toBe(true);
    }
  });

  it("walks prerequisites breadth-first, cycle-safe, nearest first", () => {
    const prereqs = prerequisitesOf("fraction addition");
    const names = prereqs.map((p) => p.concept);
    expect(names).toContain("equivalent fractions");
    expect(names.indexOf("equivalent fractions")).toBeLessThan(names.indexOf("fractions"));
    expect(new Set(names).size).toBe(names.length);
    // Depth is capped, so a malformed seed can never loop forever.
    expect(prerequisitesOf("fraction addition", 1).every((p) => p.depth === 1)).toBe(true);
  });

  it("returns nothing for a concept with no seeded dependencies", () => {
    expect(prerequisitesOf("poetry analysis")).toEqual([]);
  });
});

describe("weak prerequisites need evidence", () => {
  it("never calls an untouched prerequisite weak", () => {
    expect(
      isWeakPrerequisite({
        name: "fractions",
        level: "unseen",
        evidenceKinds: [],
        correctCount: 0,
        attemptCount: 0,
      }),
    ).toBe(false);
    expect(isWeakPrerequisite(undefined)).toBe(false);
  });

  it("calls a prerequisite weak when the work shows it", () => {
    expect(isWeakPrerequisite(view({ correctCount: 0, attemptCount: 2 }))).toBe(true);
    expect(isWeakPrerequisite(view({ activeMisconceptions: 1 }))).toBe(true);
    expect(isWeakPrerequisite(view({ level: "introduced" }))).toBe(true);
    expect(isWeakPrerequisite(view({ level: "mastered", correctCount: 5 }))).toBe(false);
  });
});

describe("root-cause diagnosis", () => {
  it("finds the deepest weak prerequisite and explains why", () => {
    const diagnosis = diagnoseRootCause({
      concept: "fraction addition",
      states: [
        view({ name: "equivalent fractions", level: "practicing", correctCount: 0, attemptCount: 2 }),
        view({ name: "fractions", level: "mastered", correctCount: 6, attemptCount: 6 }),
      ],
    });
    expect(diagnosis).toBeDefined();
    expect(diagnosis!.concept).toBe("equivalent fractions");
    expect(diagnosis!.chain.join(" > ")).toContain("fraction addition");
    expect(diagnosis!.why).toContain("prerequisite");
    expect(diagnosis!.evidence.length).toBeGreaterThan(0);
    expect(diagnosis!.depth).toBeGreaterThan(0);
  });

  it("says nothing when there is no evidence about the prerequisites", () => {
    expect(
      diagnoseRootCause({
        concept: "fraction addition",
        states: [view({ name: "equivalent fractions", level: "unseen", evidenceKinds: [], correctCount: 0, attemptCount: 0 })],
      }),
    ).toBeUndefined();
    expect(diagnoseRootCause({ concept: "poetry analysis", states: [] })).toBeUndefined();
  });

  it("ignores a prerequisite that is already mastered", () => {
    expect(
      diagnoseRootCause({
        concept: "fraction addition",
        states: [view({ name: "equivalent fractions", level: "mastered", correctCount: 4, attemptCount: 4 })],
      }),
    ).toBeUndefined();
  });
});

describe("retention", () => {
  const now = Date.parse("2026-01-20T00:00:00.000Z");

  it("decays with a half-life from the last recall", () => {
    const fresh = retentionEstimate(
      { ...view(), lastRecalledAt: "2026-01-19T00:00:00.000Z" },
      now,
    );
    // Twelve days at a fourteen day half-life is past the review threshold.
    const stale = retentionEstimate(
      { ...view(), lastRecalledAt: "2026-01-08T00:00:00.000Z" },
      now,
    );
    expect(fresh.retained).toBeGreaterThan(stale.retained);
    expect(fresh.dueForReview).toBe(false);
    expect(stale.dueForReview).toBe(true);
    expect(fresh.basedOn).toBe("recalled");
  });

  it("caps retention when a delayed recall failed", () => {
    const downgraded = retentionEstimate(
      {
        ...view(),
        lastRecalledAt: "2026-01-19T00:00:00.000Z",
        downgradedAt: "2026-01-19T00:00:00.000Z",
      },
      now,
    );
    expect(downgraded.retained).toBeLessThanOrEqual(0.3);
  });

  it("reports nothing for a concept with no history", () => {
    const empty = retentionEstimate(undefined, now);
    expect(empty.basedOn).toBe("none");
    expect(empty.retained).toBe(0);
    expect(empty.dueForReview).toBe(false);
  });
});

describe("confidence calibration", () => {
  it("stays silent until there is a pattern", () => {
    expect(confidenceCalibration({}).label).toBe("unknown");
    expect(confidenceCalibration({ claims: 1 }).label).toBe("unknown");
  });

  it("compares claims with what was actually shown", () => {
    const over = confidenceCalibration({ claims: 5, demonstrated: 1 });
    expect(over.label).toBe("overconfident");
    expect(over.detail).toContain("5 times");

    const calibrated = confidenceCalibration({ claims: 4, demonstrated: 3, correctCount: 3, attemptCount: 4 });
    expect(calibrated.label).toBe("calibrated");

    const under = confidenceCalibration({ claims: 3, demonstrated: 3, correctCount: 0, attemptCount: 5 });
    expect(under.label).toBe("underconfident");
  });
});
