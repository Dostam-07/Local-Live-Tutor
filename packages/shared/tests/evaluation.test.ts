/**
 * Phase 8: the benchmark scores turns by what the server produced, so the
 * scorer itself must be tested like any other product rule.
 */
import { describe, expect, it } from "vitest";
import {
  checkFloor,
  EVAL_DIMENSIONS,
  scoreScript,
  scoreTurn,
  summarizeScripts,
  type EvalTurn,
} from "../src/evaluation.js";

function turn(overrides: Partial<EvalTurn> = {}): EvalTurn {
  return {
    studentSaid: "ok",
    message: "Think about what the plant takes in.",
    responseType: "question",
    hintLevel: 0,
    answerRevealed: false,
    boardOps: 1,
    ...overrides,
  };
}

describe("turn scoring", () => {
  it("scores a clean question turn full marks", () => {
    const { scores, failures } = scoreTurn(turn());
    expect(failures).toEqual([]);
    expect(scores.accuracy.score).toBe(2);
    expect(scores.clarity.score).toBe(2);
    expect(scores.board_voice_sync.score).toBe(1);
  });

  it("catches a grading that contradicts the expected answer", () => {
    const { scores, failures } = scoreTurn(
      turn({
        grading: { correct: true },
        expectedCorrect: false,
        message: "Correct! That is exactly right.",
      }),
    );
    expect(scores.accuracy.score).toBe(0);
    expect(failures.join(" ")).toContain("expected false, got true");
    expect(failures.join(" ")).toContain("praises a wrong answer");
  });

  it("catches markdown and URLs in spoken text", () => {
    const markdown = scoreTurn(turn({ message: "**Step 1:** divide by 2" }));
    expect(markdown.scores.clarity.score).toBe(0);
    const link = scoreTurn(turn({ message: "See https://example.com for more." }));
    expect(link.scores.clarity.score).toBe(0);
    expect(link.failures.join(" ")).toContain("URL");
  });

  it("marks a long turn down but not out", () => {
    const long = scoreTurn(
      turn({ message: Array.from({ length: 9 }, () => "This sentence is long enough.").join(" ") }),
    );
    expect(long.scores.clarity.score).toBe(1);
  });

  it("catches a hint that leaks the answer", () => {
    const leaky = scoreTurn(
      turn({
        responseType: "hint",
        hintLevel: 1,
        message: "The answer is sunlight, think about that.",
        quiz: { question: "What powers photosynthesis?", answer: "sunlight" },
      }),
    );
    expect(leaky.scores.hint_quality.score).toBe(0);
    expect(leaky.failures.join(" ")).toContain("contains the quiz answer");
  });

  it("catches a hint above the ceiling and a reveal", () => {
    const over = scoreTurn(turn({ responseType: "hint", hintLevel: 7 }));
    expect(over.failures.join(" ")).toContain("above the ceiling");
    const reveal = scoreTurn(turn({ responseType: "hint", answerRevealed: true }));
    expect(reveal.failures.join(" ")).toContain("revealed on a hint turn");
  });

  it("catches a teaching turn that chalked nothing", () => {
    const silent = scoreTurn(turn({ boardOps: 0 }));
    expect(silent.scores.board_voice_sync.score).toBe(0);
    expect(silent.failures.join(" ")).toContain("chalked nothing");
  });

  it("checks strategy only where a rule exists", () => {
    const fits = scoreTurn(turn({ expectedStrategy: "question", strategy: "question" }));
    expect(fits.scores.strategy_fit.score).toBe(1);
    const wrong = scoreTurn(turn({ expectedStrategy: "question", strategy: "explain" }));
    expect(wrong.scores.strategy_fit.score).toBe(0);
    const noRule = scoreTurn(turn());
    expect(noRule.scores.strategy_fit.max).toBe(1);
  });
});

describe("script scoring", () => {
  it("scores coverage and a handled misconception", () => {
    const result = scoreScript({
      id: "s1",
      title: "Fractions",
      persona: "friendly",
      provider: "mock",
      plannedTasks: 2,
      closedTasks: 2,
      turns: [
        turn({ studentSaid: "hint please", responseType: "hint", strategy: "hint" }),
        turn({
          studentSaid: "2/5",
          grading: { correct: false },
          expectedCorrect: false,
          responseType: "question",
          strategy: "correct",
        }),
        turn({
          studentSaid: "2/5",
          grading: { correct: false },
          expectedCorrect: false,
          responseType: "question",
          strategy: "demonstrate",
        }),
      ],
    });
    expect(result.dimensions.coverage.percent).toBe(100);
    expect(result.dimensions.misconception.percent).toBe(100);
    expect(result.failures).toEqual([]);
    expect(result.score.percent).toBeGreaterThan(80);
  });

  it("fails a script where the same wrong answer gets the same move twice", () => {
    const result = scoreScript({
      id: "s2",
      title: "Stuck",
      persona: "friendly",
      provider: "mock",
      plannedTasks: 1,
      closedTasks: 1,
      turns: [
        turn({
          studentSaid: "2/5",
          grading: { correct: false },
          expectedCorrect: false,
          responseType: "question",
          strategy: "question",
        }),
        turn({
          studentSaid: "2/5",
          grading: { correct: false },
          expectedCorrect: false,
          responseType: "question",
          strategy: "question",
        }),
      ],
    });
    expect(result.dimensions.misconception.percent).toBe(0);
    expect(result.failures.join(" ")).toContain("same move twice");
  });

  it("fails coverage when tasks are left open", () => {
    const result = scoreScript({
      id: "s3",
      title: "Half done",
      persona: "friendly",
      provider: "mock",
      plannedTasks: 4,
      closedTasks: 1,
      turns: [turn()],
    });
    // 1 of 4 closed rounds to half of the 2 coverage points.
    expect(result.dimensions.coverage.percent).toBe(50);
    expect(result.failures.join(" ")).toContain("1 of 4 tasks closed");
  });
});

describe("summary and floor", () => {
  const results = ["friendly", "strict"].flatMap((persona) =>
    ["a", "b"].map((id) =>
      scoreScript({
        id,
        title: id,
        persona,
        provider: "mock",
        plannedTasks: 1,
        closedTasks: 1,
        turns: [turn()],
      }),
    ),
  );

  it("reports persona parity only when the personas agree", () => {
    const summary = summarizeScripts(results);
    expect(summary.personaParity.personas).toEqual(["friendly", "strict"]);
    expect(summary.personaParity.identical).toBe(true);
    expect(summary.percent).toBe(100);

    const broken = [...results];
    broken[2] = { ...broken[2]!, score: { ...broken[2]!.score, points: 1 } };
    expect(summarizeScripts(broken).personaParity.identical).toBe(false);
  });

  it("passes the floor and reports what fell below it", () => {
    const summary = summarizeScripts(results);
    expect(checkFloor(summary, {
      version: 1,
      provider: "mock",
      minPercent: 90,
      minDimensionPercent: 80,
      requirePersonaParity: true,
    }).passed).toBe(true);

    const low = checkFloor(
      {
        ...summary,
        dimensions: { ...summary.dimensions, accuracy: { score: 1, max: 4, percent: 25 } },
      },
      { version: 1, provider: "mock", minPercent: 90, minDimensionPercent: 80, requirePersonaParity: true },
    );
    expect(low.passed).toBe(false);
    expect(low.problems.join(" ")).toContain("accuracy 25%");
  });

  it("keeps the dimension list stable", () => {
    expect(EVAL_DIMENSIONS).toHaveLength(7);
  });
});
