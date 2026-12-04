import { describe, expect, it } from "vitest";
import {
  isExplicitNewProblemCue,
  isNewProblemStatement,
  isTutorEchoTurn,
  shouldStartNewProblemSection,
} from "../../src/services/tutoring/turnEffects.js";

describe("new-problem section gating", () => {
  it("opens a section when the board has no problem yet", () => {
    expect(shouldStartNewProblemSection("Let's solve 2x + 4 = 10", undefined)).toBe(true);
  });

  it("does not repeat the section for mid-lesson questions on the same problem", () => {
    expect(shouldStartNewProblemSection("what is the next step?", "2x + 4 = 10")).toBe(false);
    expect(shouldStartNewProblemSection("x equals 3", "2x + 4 = 10")).toBe(false);
  });

  it("opens a new section when the student explicitly asks for one", () => {
    expect(shouldStartNewProblemSection("next problem: 3x - 1 = 8", "2x + 4 = 10")).toBe(true);
    expect(isExplicitNewProblemCue("can you give me another question")).toBe(true);
    expect(isExplicitNewProblemCue("what is the next step?")).toBe(false);
  });

  it("keeps ordinary conversation out of new-problem detection", () => {
    expect(isNewProblemStatement("thanks, that makes sense")).toBe(false);
  });
});

describe("tutor speaker echo detection", () => {
  it("recognises the tutor's own spoken sentence picked up by the mic", () => {
    const tutor = "So three x minus four equals x plus six. What is the first step you would take?";
    expect(isTutorEchoTurn("three x minus four equals x plus six", tutor)).toBe(true);
  });

  it("does not swallow a short genuine answer", () => {
    const tutor = "So three x minus four equals x plus six. What is the first step you would take?";
    expect(isTutorEchoTurn("subtract x from both sides", tutor)).toBe(false);
  });
});
