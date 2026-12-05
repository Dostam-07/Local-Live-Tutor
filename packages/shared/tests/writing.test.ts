import { describe, expect, it } from "vitest";

import {
  analyzeWriting,
  compareRevisions,
  findRewriteLeak,
  isWritingAssistanceRequest,
  measureWriting,
  WRITING_COACH_PROMPT,
} from "../src/writing.js";

const DRAFT = `The thing about the water cycle is that it is very important for everyone. The water cycle is a process that is used by the planet to move water around. The water goes up and then it comes down. Water is evaporated by the sun and it is also condensed and then it is precipitated back down to the earth where it is collected in rivers and lakes and oceans and then the whole thing happens again and again forever.`;

describe("measureWriting", () => {
  it("counts words, sentences and paragraphs", () => {
    const metrics = measureWriting("One sentence here.\n\nSecond paragraph now.");
    expect(metrics.words).toBe(6);
    expect(metrics.sentences).toBe(2);
    expect(metrics.paragraphs).toBe(2);
  });

  it("detects passive constructions", () => {
    expect(measureWriting("The ball was thrown by Sam.").passiveHits).toBe(1);
    expect(measureWriting("Sam threw the ball.").passiveHits).toBe(0);
  });

  it("ignores non-adverb -ly words", () => {
    expect(measureWriting("The family went home early.").adverbHits).toBe(0);
    expect(measureWriting("She ran quickly and spoke loudly.").adverbHits).toBe(2);
  });

  it("finds repeated words but not stop words", () => {
    const metrics = measureWriting("Photosynthesis needs light. Photosynthesis also needs water. Photosynthesis is a process.");
    expect(metrics.repeatedWords[0]).toEqual({ word: "photosynthesis", count: 3 });
  });

  it("finds transition signposts", () => {
    const metrics = measureWriting("It rained. However, the ground stayed dry. Therefore the game went on.");
    expect(metrics.transitions).toContain("however");
    expect(metrics.transitions).toContain("therefore");
  });

  it("returns zeroed metrics for an empty draft", () => {
    const metrics = measureWriting("");
    expect(metrics.words).toBe(0);
    expect(metrics.sentences).toBe(0);
    expect(metrics.paragraphs).toBe(0);
  });
});

describe("analyzeWriting", () => {
  it("returns a notice instead of findings for a too-short draft", () => {
    const analysis = analyzeWriting("Too short.");
    expect(analysis.findings).toEqual([]);
    expect(analysis.notice).toContain("not enough text");
  });

  it("opens with strengths before problems", () => {
    const analysis = analyzeWriting(DRAFT);
    expect(analysis.strengths.length).toBeGreaterThan(0);
  });

  it("finds the long sentence, the passive voice and the repetition", () => {
    const analysis = analyzeWriting(DRAFT);
    const ids = analysis.findings.map((f) => f.id);
    expect(ids).toContain("long-sentence");
    expect(ids).toContain("passive-voice");
    expect(ids).toContain("repetition");
  });

  it("every finding explains why and asks a question", () => {
    const analysis = analyzeWriting(DRAFT, { focus: "all" });
    for (const finding of analysis.findings) {
      expect(finding.explanation.length).toBeGreaterThan(25);
      expect(finding.question.endsWith("?")).toBe(true);
      expect(finding.practice.length).toBeGreaterThan(10);
      expect(finding.excerpt.length).toBeGreaterThan(0);
    }
  });

  it("never returns replacement prose", () => {
    const analysis = analyzeWriting(DRAFT);
    const serialized = JSON.stringify(analysis);
    expect(serialized).not.toMatch(/"(rewrite|replacement|suggestedText|revisedText|fixedText)"/i);
    // The excerpt must be a substring of the student's own text (possibly
    // truncated), never a newly written sentence.
    for (const finding of analysis.findings) {
      const bare = finding.excerpt.replace(/\.\.\.$/, "").toLowerCase();
      expect(DRAFT.toLowerCase()).toContain(bare);
    }
  });

  it("honours the focus filter", () => {
    const analysis = analyzeWriting(DRAFT, { focus: "grammar" });
    expect(analysis.findings.every((f) => f.category === "mechanics")).toBe(true);
  });

  it("caps findings", () => {
    const analysis = analyzeWriting(DRAFT, { maxFindings: 2 });
    expect(analysis.findings.length).toBeLessThanOrEqual(2);
  });

  it("always returns at least one next step", () => {
    expect(analyzeWriting(DRAFT).nextSteps.length).toBeGreaterThan(0);
    expect(analyzeWriting("A perfectly fine sentence. Another clear sentence.").nextSteps.length)
      .toBeGreaterThan(0);
  });

  it("returns revision questions and a self-review checklist", () => {
    const analysis = analyzeWriting(DRAFT);
    expect(analysis.revisionQuestions.length).toBeGreaterThanOrEqual(3);
    expect(analysis.checklist.length).toBeGreaterThanOrEqual(5);
  });

  it("reports mechanics without pretending to be a grammar engine", () => {
    const analysis = analyzeWriting(
      "This sentence has  a double space and a a doubled word in it and the sentence keeps going for a while without stopping",
    );
    const mechanics = analysis.findings.find((f) => f.id === "mechanics");
    expect(mechanics).toBeDefined();
    expect(mechanics!.explanation).toContain("double spaces");
  });
});

describe("compareRevisions", () => {
  it("reports an improvement when the revision is measurably clearer", () => {
    const before = "The experiment was conducted by the students and it was very good and it was very interesting and it was very long because it was conducted in a laboratory that was large.";
    const after = "Students ran the experiment in a large laboratory. They found it interesting. The results surprised them.";
    const result = compareRevisions(before, after);
    expect(result.improved.length).toBeGreaterThan(0);
    expect(result.verdict).toContain("moved the draft forward");
  });

  it("reports a regression when the revision is worse", () => {
    const before = "Students ran the experiment. They recorded the results.";
    const after = "The experiment was conducted by the students and the results were recorded by them and the whole thing was very good and it was also very interesting and it was very long.";
    const result = compareRevisions(before, after);
    expect(result.regressed.length).toBeGreaterThan(0);
  });

  it("never produces prose for the student to paste", () => {
    const result = compareRevisions("Short.", "A little longer now.");
    expect(Object.keys(result)).not.toContain("rewritten");
  });
});

describe("findRewriteLeak", () => {
  it("accepts a diagnosis-only payload", () => {
    expect(
      findRewriteLeak({ findings: [{ title: "Long sentence", explanation: "Split it." }] }),
    ).toBeNull();
  });

  it("rejects a rewritten passage under any of the known keys", () => {
    expect(findRewriteLeak({ rewrite: "A better paragraph." })).toContain("rewrite");
    expect(findRewriteLeak({ nested: { suggestedText: "Better." } })).toContain("suggestedText");
    expect(findRewriteLeak([{ correctedText: "Fixed." }])).toContain("correctedText");
  });
});

describe("isWritingAssistanceRequest", () => {
  it("detects the coach requests the panel sends", () => {
    expect(isWritingAssistanceRequest("Review my essay for me")).toBe(true);
    expect(isWritingAssistanceRequest("Give me feedback on my writing.")).toBe(true);
    expect(isWritingAssistanceRequest("How can I improve this paragraph?")).toBe(true);
    expect(isWritingAssistanceRequest("What is wrong with my draft?")).toBe(true);
  });

  it("leaves subject teaching alone", () => {
    expect(isWritingAssistanceRequest("Teach me photosynthesis")).toBe(false);
    expect(isWritingAssistanceRequest("Quiz me on the water cycle")).toBe(false);
    expect(isWritingAssistanceRequest("Improve my fraction skills")).toBe(false);
  });
});

describe("WRITING_COACH_PROMPT", () => {
  it("states the no-rewrite rule explicitly", () => {
    expect(WRITING_COACH_PROMPT).toContain("NEVER produce a rewritten");
    expect(WRITING_COACH_PROMPT).toContain("writing coach, not a ghostwriter");
  });
});
