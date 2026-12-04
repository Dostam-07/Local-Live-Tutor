import { describe, expect, it } from "vitest";
import {
  boardHasProblemHeader,
  buildExplanationChalkOps,
  isTutorChalkOp,
  illustrationMatchesTitle,
  isExplicitNewProblemCue,
  isNewProblemStatement,
  isTutorEchoTurn,
  shouldOpenNewSection,
  shouldStartNewProblemSection,
  stripBoardRefusal,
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

describe("new-problem gating against the board itself", () => {
  it("detects a section already on the board", () => {
    expect(
      boardHasProblemHeader([
        { type: "write", payload: { text: "Problem: 2x + 3 = 11" } },
      ]),
    ).toBe(true);
    expect(boardHasProblemHeader([{ type: "write", payload: { text: "x = 4" } }])).toBe(false);
  });

  it("does not open a second section for ordinary mid-lesson questions", () => {
    expect(shouldOpenNewSection("what is the base case?", undefined, true)).toBe(false);
    expect(shouldOpenNewSection("why does it stop?", "recursion", true)).toBe(false);
  });

  it("opens one when the student asks for another problem", () => {
    expect(shouldOpenNewSection("next problem please", "recursion", true)).toBe(true);
  });
});

describe("illustration relevance (wrong pictures must be rejected)", () => {
  it("accepts a picture that belongs to the lesson topic", () => {
    expect(illustrationMatchesTitle("Recursion", "explain recursion in programming")).toBe(true);
    expect(illustrationMatchesTitle("Water cycle", "how the water cycle works")).toBe(true);
  });

  it("rejects an unrelated search hit for a recursion lesson", () => {
    expect(illustrationMatchesTitle("Logic gate", "explain recursion in programming")).toBe(false);
    expect(illustrationMatchesTitle("Manchester United F.C.", "recursion base case")).toBe(false);
  });

  it("keeps Hindi topics in the same script relevant", () => {
    expect(illustrationMatchesTitle("जल चक्र", "जल चक्र क्या है")).toBe(true);
  });
});

describe("model-proof explanation chalk", () => {
  it("writes the key teaching lines when the model emitted no ops", () => {
    const ops = buildExplanationChalkOps(
      "Football strategies are really interesting. A common foundational strategy is the 4-3-3 formation. It focuses on attacking width and pressing high. Does that make sense?",
      [],
    );
    expect(ops.length).toBeGreaterThan(0);
    expect(ops[0]?.payload.text).toContain("4-3-3");
    expect(ops.map((op) => op.payload.text).join(" ")).not.toContain("Does that make sense");
  });

  it("does not repeat chalk that is already on the board", () => {
    const existing = [
      {
        type: "write",
        payload: { text: "A common foundational strategy is the 4-3-3 formation." },
      },
    ];
    const ops = buildExplanationChalkOps(
      "A common foundational strategy is the 4-3-3 formation. It focuses on attacking width and pressing high.",
      existing,
    );
    expect(ops.map((op) => op.payload.text)).toEqual([
      "It focuses on attacking width and pressing high.",
    ]);
  });

  it("leaves greetings and pure questions off the board", () => {
    expect(buildExplanationChalkOps("Hey! What do you think we should do next?", [])).toEqual([]);
  });

  it("counts only tutor teaching as chalk, not echoes or headers", () => {
    expect(isTutorChalkOp({ type: "write", payload: { text: "You: hello" } })).toBe(false);
    expect(isTutorChalkOp({ type: "write", payload: { text: "Problem: 2x = 4" } })).toBe(false);
    expect(isTutorChalkOp({ type: "write", payload: { text: "Divide both sides by 2." } })).toBe(true);
  });
});

describe("board refusal cleanup", () => {
  it("removes a false claim that the tutor cannot write", () => {
    expect(
      stripBoardRefusal("I can't write on the board, but photosynthesis turns light into sugar."),
    ).toBe("but photosynthesis turns light into sugar.");
  });

  it("keeps a real explanation intact", () => {
    const message = "Evaporation turns water into vapour. Condensation turns it back.";
    expect(stripBoardRefusal(message)).toBe(message);
  });
});
