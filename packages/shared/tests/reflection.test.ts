import { describe, expect, it } from "vitest";

import {
  APPROACH_LABELS,
  EXPLANATION_APPROACHES,
  approachInstruction,
  approachModality,
  availableApproaches,
  explanationSimilarity,
  reflectOnTurn,
  renderReflectionBrief,
  type ReflectionInput,
} from "../src/reflection.js";

const direct = { approach: "direct" as const, modality: "verbal" as const, turn: 1 };

function input(overrides: Partial<ReflectionInput> = {}): ReflectionInput {
  return { message: "ok", ...overrides };
}

describe("reflection verdict", () => {
  it("says a move landed only when the task actually closed", () => {
    const landed = reflectOnTurn(input({ message: "5/12", taskClosed: true, gradedCorrect: true }));
    expect(landed.landed).toBe("landed");
    expect(landed.mustChange).toBe(false);
    expect(landed.evidence).toContain("task_closed");
  });

  it("marks a correct-but-unjustified answer as partial, not landed", () => {
    const partial = reflectOnTurn(
      input({ message: "sunlight", answerToQuiz: true, gradedCorrect: true, supported: false }),
    );
    expect(partial.landed).toBe("partial");
    expect(partial.evidence).toContain("answer_unsupported");
    expect(partial.mustChange).toBe(false);
  });

  it("fails an explanation the student says they do not understand", () => {
    const verdict = reflectOnTurn(
      input({ message: "I still don't understand", previous: direct, gradedCorrect: false }),
    );
    expect(verdict.landed).toBe("failed");
    expect(verdict.evidence).toContain("confusion_expressed");
    expect(verdict.mustChange).toBe(true);
    expect(verdict.tried).toEqual(["direct"]);
    expect(verdict.nextApproach).toBeDefined();
    expect(verdict.nextApproach).not.toBe("direct");
  });

  it("fails a wrong graded answer", () => {
    const verdict = reflectOnTurn(
      input({ message: "2/5", answerToQuiz: true, gradedCorrect: false, supported: true, previous: direct }),
    );
    expect(verdict.landed).toBe("failed");
    expect(verdict.evidence).toContain("answer_wrong");
    expect(verdict.mustChange).toBe(true);
  });

  it("never bans an approach when no teaching move was made", () => {
    // A bare "hint again" with nothing pending is ladder-climbing, not a
    // failed explanation: the Phase 3 policy must survive unchanged.
    const verdict = reflectOnTurn(input({ message: "hint, I still don't understand" }));
    expect(verdict.landed).toBe("failed");
    expect(verdict.mustChange).toBe(false);
    expect(verdict.nextApproach).toBeUndefined();
    expect(verdict.tried).toEqual([]);
  });

  it("prefers a picture when the student was confused by words", () => {
    const verdict = reflectOnTurn(
      input({ message: "I'm confused", previous: direct }),
    );
    expect(verdict.failureLikely).toBe("representation");
    expect(verdict.nextApproach).toBe("visual");
  });

  it("prefers a different frame when the student asks for another way", () => {
    const verdict = reflectOnTurn(
      input({ message: "can you explain it another way", previous: { approach: "visual", turn: 2 } }),
    );
    expect(verdict.failureLikely).toBe("wording");
    expect(verdict.nextApproach).toBe("story");
  });

  it("never recommends an approach that is already in the failed set", () => {
    const history = [
      { approach: "direct" as const },
      { approach: "visual" as const },
      { approach: "analogy" as const },
    ];
    const verdict = reflectOnTurn(
      input({ message: "I don't get it", previous: direct, history }),
    );
    for (const tried of verdict.tried) {
      expect(verdict.nextApproach).not.toBe(tried);
    }
    expect(verdict.tried).toEqual(["direct", "visual", "analogy"]);
  });

  it("stops explaining after three distinct approaches failed", () => {
    const history = [
      { approach: "direct" as const },
      { approach: "visual" as const },
      { approach: "analogy" as const },
      { approach: "step_by_step" as const },
    ];
    const verdict = reflectOnTurn(
      input({ message: "I'm lost", previous: { approach: "step_by_step" }, history }),
    );
    expect(verdict.escalateToDiagnostic).toBe(true);
    expect(verdict.summary).toContain("prerequisite");
  });

  it("does not carry a failure over a landed move", () => {
    const verdict = reflectOnTurn(
      input({ message: "I got it because the denominators matched", taskClosed: true, previous: direct }),
    );
    expect(verdict.landed).toBe("landed");
    expect(verdict.mustChange).toBe(false);
  });

  it("is deterministic", () => {
    const args = input({ message: "I'm lost", previous: direct, history: [{ approach: "direct" }] });
    expect(JSON.stringify(reflectOnTurn(args))).toBe(JSON.stringify(reflectOnTurn(args)));
  });
});

describe("approach catalogue", () => {
  it("renders every approach and maps it to a board representation", () => {
    for (const approach of EXPLANATION_APPROACHES) {
      expect(APPROACH_LABELS[approach].length).toBeGreaterThan(3);
      expect(approachInstruction(approach)).toMatch(/EXPLAIN|BREAK|DRAW|DO NOT/);
      expect(["verbal", "visual", "worked_example", "analogy"]).toContain(
        approachModality(approach),
      );
    }
  });

  it("names the banned approaches in the instruction", () => {
    const text = approachInstruction("visual", { banned: ["direct", "analogy"] });
    expect(text).toContain("Do NOT reuse");
    expect(text).toContain("direct explanation");
    expect(text).toContain("analogy");
  });

  it("offers only untried approaches, preference first", () => {
    expect(availableApproaches([], "visual")[0]).toBe("visual");
    expect(availableApproaches(["visual"], "visual")[0]).not.toBe("visual");
    expect(availableApproaches([...EXPLANATION_APPROACHES])).toEqual([]);
  });

  it("measures a reworded copy as a repeat and a new approach as new", () => {
    const original =
      "A fraction is a part of a whole. The number under the line counts how many equal pieces the whole was cut into.";
    const reworded =
      "A fraction is part of a whole. The number under the line counts how many equal pieces the whole was cut into.";
    const different =
      "Think of a pizza: you cut it into four slices and take one, so you took one quarter of the pizza.";
    expect(explanationSimilarity(original, reworded)).toBeGreaterThan(0.85);
    expect(explanationSimilarity(original, different)).toBeLessThan(0.3);
  });
});

describe("reflection brief", () => {
  it("is silent when nothing failed", () => {
    const verdict = reflectOnTurn(input({ message: "ok", gradedCorrect: true, taskClosed: true }));
    expect(renderReflectionBrief(verdict)).toBe("");
  });

  it("names the failed move, the ban list and the next approach", () => {
    const verdict = reflectOnTurn(
      input({
        message: "I don't understand",
        previous: direct,
        history: [{ approach: "direct" }],
      }),
    );
    const brief = renderReflectionBrief(verdict);
    expect(brief).toContain("REFLECTION ON YOUR LAST TEACHING MOVE");
    expect(brief).toContain("Already tried on this concept");
    expect(brief).toContain("Use this approach now");
    expect(brief).toContain("Do not restate the explanation that failed");
  });

  it("switches the instruction to diagnosis after three failures", () => {
    const verdict = reflectOnTurn(
      input({
        message: "I'm lost",
        previous: { approach: "step_by_step" },
        history: [{ approach: "direct" }, { approach: "visual" }, { approach: "analogy" }],
      }),
    );
    expect(renderReflectionBrief(verdict, 900)).toContain("DIAGNOSE");
  });

  it("respects the character budget", () => {
    const verdict = reflectOnTurn(
      input({ message: "I don't understand", previous: direct }),
    );
    expect(renderReflectionBrief(verdict, 120).length).toBeLessThanOrEqual(120);
  });
});
