import { describe, expect, it } from "vitest";

import { computeMastery } from "../src/learner.js";
import { chooseVerification, isUnderstandingClaim, judgeVerification, levelsFromEvidence, nextVerificationLevel, UNDERSTANDING_LEVELS, UNDERSTANDING_LABELS, VERIFIERS, verifierForLevel, verificationDirective } from "../src/verification.js";

describe("understanding levels", () => {
  it("orders six levels from recognition to mastery", () => {
    expect(UNDERSTANDING_LEVELS).toHaveLength(6);
    for (const level of UNDERSTANDING_LEVELS) {
      expect(UNDERSTANDING_LABELS[level].length).toBeGreaterThan(4);
    }
    expect(nextVerificationLevel("recognition")).toBe("recall");
    expect(nextVerificationLevel(undefined)).toBe("comprehension");
    // A verifier never asks for mastery; that is the learner model's rule.
    expect(nextVerificationLevel("transfer")).toBe("transfer");
  });

  it("has a concrete task for every level except mastery", () => {
    for (const level of ["comprehension", "application", "transfer"] as const) {
      const spec = verifierForLevel(level);
      expect(spec).toBeDefined();
      expect(spec!.ask.length).toBeGreaterThan(20);
      expect(["reasoning", "correct_answer", "transfer"]).toContain(spec!.evidence);
    }
    expect(verifierForLevel("mastery")).toBeUndefined();
    expect(VERIFIERS).toHaveLength(6);
  });
});

describe("claims are not evidence", () => {
  it("recognises a claim of understanding", () => {
    for (const text of [
      "I get it",
      "I understand this now",
      "that makes sense",
      "got it!",
      "easy",
      "of course",
      "clear now",
    ]) {
      expect(isUnderstandingClaim(text)).toBe(true);
    }
  });

  it("treats a bare acknowledgement as a claim only right after teaching", () => {
    expect(isUnderstandingClaim("ok", { afterTeaching: true })).toBe(true);
    expect(isUnderstandingClaim("yes", { afterTeaching: true })).toBe(true);
    expect(isUnderstandingClaim("ok")).toBe(false);
    expect(isUnderstandingClaim("yes")).toBe(false);
  });

  it("does not mistake a real explanation for a claim", () => {
    const answer =
      "It works because the denominators have to match, so I converted both fractions first and then added the tops.";
    expect(isUnderstandingClaim(answer)).toBe(false);
    expect(isUnderstandingClaim("")).toBe(false);
  });

  it("answers a claim with a comprehension check, never a confirmation", () => {
    const task = chooseVerification({ concept: "Adding fractions" });
    expect(task.level).toBe("comprehension");
    expect(["explain_own_words", "spot_wrong_explanation", "compare_concepts"]).toContain(
      task.kind,
    );
    expect(task.instruction).toContain("Adding fractions");
    const directive = verificationDirective(task);
    expect(directive).toContain("claim is not evidence");
    expect(directive).toContain("Do NOT accept the claim");
  });

  it("moves up when comprehension is already shown, and back after repeated failures", () => {
    expect(chooseVerification({ shown: "comprehension" }).level).toBe("application");
    expect(chooseVerification({ shown: "application" }).level).toBe("transfer");
    expect(chooseVerification({ failedAttempts: 2 }).level).toBe("application");
  });
});

describe("judging a check", () => {
  const comprehension = chooseVerification({ concept: "Photosynthesis" });

  it("passes an explanation that clears the rubric", () => {
    const outcome = judgeVerification({
      task: comprehension,
      answer:
        "Plants use light energy because chlorophyll captures it, and then they turn water and gas into sugar.",
      reasoningPassed: true,
      supported: true,
    });
    expect(outcome.passed).toBe(true);
    expect(outcome.evidence).toBe("reasoning");
  });

  it("fails a short answer and records only an attempt", () => {
    const outcome = judgeVerification({
      task: comprehension,
      answer: "yes it is about light",
      reasoningPassed: false,
      supported: false,
    });
    expect(outcome.passed).toBe(false);
    expect(outcome.evidence).toBe("attempt");
    expect(outcome.note).toContain("did not show");
  });

  it("requires both the method and the reasoning for a transfer task", () => {
    const transfer = verifierForLevel("transfer")!;
    const weak = judgeVerification({
      task: { ...transfer, concept: "x", instruction: "" },
      answer: "the same idea applies here as before I think",
      reasoningPassed: false,
      supported: true,
    });
    expect(weak.passed).toBe(false);
    const strong = judgeVerification({
      task: { ...transfer, concept: "x", instruction: "" },
      answer:
        "It applies here too because the rate still depends on the limiting factor, so I would double that term first.",
      reasoningPassed: true,
      supported: true,
    });
    expect(strong.passed).toBe(true);
    expect(strong.evidence).toBe("transfer");
  });
});

describe("mastery cannot be reached by recognition alone", () => {
  it("keeps attempt and correct-answer evidence below mastery", () => {
    const mastery = computeMastery({
      evidenceKinds: ["attempt", "correct_answer", "attempt"],
      correctCount: 1,
      attemptCount: 4,
      sessionCount: 5,
    });
    expect(mastery).not.toBe("mastered");
    expect(mastery).not.toBe("proficient");
  });

  it("needs reasoning, a second session and real correctness", () => {
    expect(
      computeMastery({
        evidenceKinds: ["reasoning", "correct_answer", "transfer"],
        correctCount: 2,
        attemptCount: 0,
        sessionCount: 2,
      }),
    ).toBe("mastered");
    expect(
      computeMastery({
        evidenceKinds: ["reasoning", "correct_answer"],
        correctCount: 1,
        attemptCount: 0,
        sessionCount: 1,
      }),
    ).not.toBe("mastered");
  });

  it("maps evidence to the highest level it can honestly support", () => {
    expect(levelsFromEvidence(["attempt"])).toBe("recognition");
    expect(levelsFromEvidence(["correct_answer"])).toBe("recall");
    expect(levelsFromEvidence(["reasoning"])).toBe("comprehension");
    expect(levelsFromEvidence(["transfer"])).toBe("transfer");
  });
});
