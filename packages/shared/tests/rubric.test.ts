/**
 * Phase 7: the oral reasoning rubric decides whether an answer is evidence of
 * reasoning or only a correct answer.
 */
import { describe, expect, it } from "vitest";
import { assessReasoning, REASONING_RUBRIC, reasoningRubricBrief } from "../src/rubric.js";

describe("oral reasoning rubric", () => {
  it("rejects a bare result", () => {
    for (const answer of ["5/6", "12", "because", ""]) {
      const result = assessReasoning({ answer, question: "What is 1/2 + 1/3?" });
      expect(result.passed, answer).toBe(false);
      expect(result.evidenceKind).toBe("correct_answer");
    }
  });

  it("accepts a real explanation", () => {
    const result = assessReasoning({
      answer:
        "I made the denominators the same, 3/6 plus 2/6, because you can only add pieces of the same size.",
      question: "What is 1/2 + 1/3?",
    });
    expect(result.passed).toBe(true);
    expect(result.evidenceKind).toBe("reasoning");
    expect(result.met).toContain("gives-why");
    expect(result.met).toContain("shows-method");
  });

  it("asks for the first missing criterion by name", () => {
    const result = assessReasoning({
      answer: "The plant uses sunlight and water and carbon dioxide to make glucose for energy.",
      question: "Why does a plant need light?",
    });
    expect(result.missing).toContain("gives-why");
    expect(result.note).toMatch(/also/i);
  });

  it("does not credit a restatement of the question", () => {
    const result = assessReasoning({
      answer: "What is 1/2 + 1/3? Is one half plus one third.",
      question: "What is 1/2 + 1/3?",
    });
    expect(result.met).not.toContain("not-restatement");
  });

  it("keeps the rubric itself stable and prompt-safe", () => {
    expect(REASONING_RUBRIC.map((c) => c.id)).toEqual([
      "names-idea",
      "gives-why",
      "shows-method",
      "not-restatement",
    ]);
    const brief = reasoningRubricBrief();
    expect(brief).toContain("A bare result is not reasoning.");
    expect(brief.split("\n").length).toBeGreaterThan(4);
  });
});
