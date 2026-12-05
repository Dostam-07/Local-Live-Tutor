import { describe, expect, it } from "vitest";
import { shouldDropAsrEcho } from "../src/features/session/useVoiceConversation";

const tutor = "So three x minus four equals x plus six. What is the first step you would take?";
const base = {
  recentTutorText: tutor,
  tutorSpeaking: false,
  msSinceTutorSpoke: 500,
  echoLockRemainingMs: 0,
  bargedIn: false,
};

describe("ASR speaker-echo gate (user-reported 'You:' on the tutor's words)", () => {
  it("drops the tutor's own sentence right after it is spoken", () => {
    expect(
      shouldDropAsrEcho({ ...base, candidate: "three x minus four equals x plus six" }),
    ).toBe(true);
  });

  it("drops any input while the tutor is actively speaking", () => {
    expect(
      shouldDropAsrEcho({ ...base, candidate: "subtract x from both sides", tutorSpeaking: true }),
    ).toBe(true);
  });

  it("does not drop a genuine barge-in answer", () => {
    expect(
      shouldDropAsrEcho({
        ...base,
        candidate: "subtract x from both sides",
        tutorSpeaking: true,
        bargedIn: true,
      }),
    ).toBe(false);
  });

  it("keeps a genuine one-word answer even if the tutor said the word", () => {
    expect(shouldDropAsrEcho({ ...base, candidate: "six" })).toBe(false);
  });

  it("drops a verbatim tutor sentence even after the timing window", () => {
    expect(
      shouldDropAsrEcho({
        ...base,
        candidate: "three x minus four equals x plus six",
        msSinceTutorSpoke: 15000,
      }),
    ).toBe(true);
  });

  it("drops a truncated copy of a long tutor turn (real session case)", () => {
    const longTutor =
      "That's a great topic! Basically, recursion is when a function calls itself to solve a problem. You can think of it like a set of Russian nesting dolls, where each doll contains a smaller version of itself.";
    expect(
      shouldDropAsrEcho({
        ...base,
        recentTutorText: longTutor,
        candidate:
          "That's a great topic. Basically, recursion is when a function calls itself to solve a problem. You can think of it like a set of Russian nesting dolls, where each doll contains a smaller version of it",
        msSinceTutorSpoke: 12000,
      }),
    ).toBe(true);
  });

  it("keeps a real answer that only shares a word or two", () => {
    expect(
      shouldDropAsrEcho({
        ...base,
        candidate: "I would subtract x from both sides",
        msSinceTutorSpoke: 15000,
      }),
    ).toBe(false);
  });
});
