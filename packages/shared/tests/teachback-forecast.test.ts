import { describe, expect, it } from "vitest";

import {
  TEACH_BACK_AXES,
  TEACH_BACK_LABELS,
  assessTeachBack,
} from "../src/rubric.js";
import { predictNextConcepts } from "../src/knowledgeGraph.js";
import type { LearnerConceptView } from "../src/knowledgeGraph.js";

describe("reverse teaching: six axes", () => {
  it("has six named axes", () => {
    expect(TEACH_BACK_AXES).toHaveLength(6);
    for (const axis of TEACH_BACK_AXES) {
      expect(TEACH_BACK_LABELS[axis].length).toBeGreaterThan(3);
    }
  });

  it("never claims accuracy that was not graded", () => {
    const assessment = assessTeachBack({
      explanation: "Photosynthesis uses sunlight to make glucose from water and carbon dioxide because chlorophyll absorbs light.",
      concept: "photosynthesis",
    });
    const accuracy = assessment.axes.find((axis) => axis.axis === "accuracy")!;
    expect(accuracy.verdict).toBe("unverified");
    expect(accuracy.evidence).toContain("not graded");
  });

  it("scores a full explanation highly and names the parts", () => {
    const assessment = assessTeachBack({
      explanation:
        "Photosynthesis first captures light in chlorophyll, then uses that energy because it splits water and builds glucose, for example in a leaf. It does not work in the dark unless there is stored energy.",
      concept: "photosynthesis",
      answerCorrect: true,
    });
    expect(assessment.shown).toBeGreaterThanOrEqual(4);
    expect(["strong", "developing"]).toContain(assessment.verdict);
    const shownAxes = assessment.axes
      .filter((axis) => axis.verdict === "shown")
      .map((axis) => axis.axis);
    expect(shownAxes).toContain("accuracy");
    expect(assessment.summary).toContain("of 6");
  });

  it("names the weakest missing part and one next step", () => {
    const assessment = assessTeachBack({
      explanation: "It makes food.",
      concept: "photosynthesis",
    });
    expect(assessment.verdict).toBe("needs another pass");
    expect(assessment.nextStep.length).toBeGreaterThan(10);
    expect(assessment.shown).toBeLessThan(2);
  });

  it("rewards order, example and limits separately", () => {
    const ordered = assessTeachBack({
      explanation: "First the light is absorbed, then water is split, finally glucose is built.",
      concept: "photosynthesis",
      answerCorrect: true,
    });
    expect(ordered.axes.find((axis) => axis.axis === "structure")!.verdict).toBe("shown");
    expect(ordered.axes.find((axis) => axis.axis === "example")!.verdict).toBe("missing");

    const withExample = assessTeachBack({
      explanation:
        "For example a leaf makes glucose, and people think it comes from soil but it does not.",
      concept: "photosynthesis",
      answerCorrect: true,
    });
    expect(withExample.axes.find((axis) => axis.axis === "example")!.verdict).toBe("shown");
    expect(withExample.axes.find((axis) => axis.axis === "awareness")!.verdict).toBe("shown");
  });

  it("flags an unreadable single sentence on clarity", () => {
    const long = assessTeachBack({
      explanation:
        "Photosynthesis is the process in which " + "light energy and water and carbon dioxide are used ".repeat(4) + "to make glucose.",
      concept: "photosynthesis",
    });
    expect(long.axes.find((axis) => axis.axis === "clarity")!.verdict).not.toBe("shown");
  });
});

const view = (overrides: Partial<LearnerConceptView>): LearnerConceptView => ({
  name: "concept",
  level: "unseen",
  evidenceKinds: [],
  correctCount: 0,
  attemptCount: 0,
  ...overrides,
});

describe("forecast from the prerequisite graph", () => {
  it("predicts a ready concept when nothing earlier is missing", () => {
    const forecast = predictNextConcepts({
      limit: 100,
      views: [
        view({ name: "equivalent fractions", level: "proficient", evidenceKinds: ["reasoning"] }),
        view({ name: "numerator and denominator", level: "proficient", evidenceKinds: ["reasoning"] }),
        view({ name: "fractions", level: "proficient", evidenceKinds: ["reasoning"] }),
        view({ name: "multiplication", level: "proficient", evidenceKinds: ["reasoning"] }),
        view({ name: "division", level: "proficient", evidenceKinds: ["reasoning"] }),
      ],
    });
    const addition = forecast.entries.find((entry) => entry.concept === "fraction addition");
    expect(addition?.readiness).toBe("ready");
    expect(forecast.next?.readiness).toBe("ready");
    expect(forecast.summary).toContain("next concept");
  });

  it("names the evidenced weak prerequisite as the blocker", () => {
    const forecast = predictNextConcepts({
      limit: 100,
      views: [
        view({
          name: "equivalent fractions",
          level: "introduced",
          evidenceKinds: ["attempt"],
          attemptCount: 2,
        }),
      ],
    });
    const addition = forecast.entries.find((entry) => entry.concept === "fraction addition");
    expect(addition?.readiness).toBe("needs-prerequisite");
    expect(addition?.blockers[0]?.concept).toBe("equivalent fractions");
    expect(addition?.reason).toContain("equivalent fractions");
  });

  it("calls an untouched prerequisite unknown, not weak", () => {
    const forecast = predictNextConcepts({ views: [], limit: 100 });
    const entry = forecast.entries.find((candidate) => candidate.concept === "fraction addition");
    expect(entry?.readiness).toBe("needs-prerequisite");
    expect(entry?.blockers.every((blocker) => blocker.hasEvidence === false)).toBe(true);
    expect(entry?.reason).toContain("has not been practiced");
  });

  it("suggests another pass when the concept itself is half-learned", () => {
    const forecast = predictNextConcepts({
      limit: 100,
      views: [
        view({ name: "fraction addition", level: "practicing", evidenceKinds: ["attempt"], attemptCount: 1 }),
      ],
    });
    const entry = forecast.entries.find((candidate) => candidate.concept === "fraction addition");
    expect(entry?.readiness).toBe("practise");
  });

  it("leaves mastered concepts out and respects the limit", () => {
    const forecast = predictNextConcepts({
      views: [view({ name: "fraction addition", level: "mastered", evidenceKinds: ["reasoning"] })],
      limit: 3,
    });
    expect(forecast.entries.map((entry) => entry.concept)).not.toContain("fraction addition");
    expect(forecast.entries.length).toBeLessThanOrEqual(3);
  });
});
