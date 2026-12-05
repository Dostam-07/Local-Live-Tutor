import { describe, expect, it } from "vitest";
import type { TutorResponse } from "@local-live-tutor/shared";

import {
  parseTutorResponseCandidate,
  runQualityGate,
  safeQualityFallback,
} from "../../src/services/tutoring/qualityGate.js";
import type { ChatRequest, ChatResponse, LLMProvider } from "../../src/services/llm/types.js";

const turn = (overrides: Partial<TutorResponse> = {}): TutorResponse => ({
  message:
    "Look at the two denominators first. They tell you how many equal pieces the whole was cut into. What would both need to be to match?",
  response_type: "question",
  hint_level: 1,
  should_draw: true,
  whiteboard_operations: [
    { type: "write", payload: { x: 40, y: 60, text: "3/4 + 1/2: what do the denominators share?", kind: "question" } },
  ],
  answer_revealed: false,
  ...overrides,
});

function fakeProvider(scripted: string[]): LLMProvider & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    id: "fake",
    model: "fake-1",
    calls,
    async chat(request: ChatRequest): Promise<ChatResponse> {
      calls.push(request);
      const content = scripted.shift() ?? "{}";
      return { content, provider: "fake", model: "fake-1" };
    },
    // eslint-disable-next-line require-yield
    async *streamChat() {
      throw new Error("not used in these tests");
    },
    async healthCheck() {
      return { ok: true } as never;
    },
  };
}

const baseMessages = [
  { role: "system" as const, content: "You are a tutor." },
  { role: "user" as const, content: "Help me add 3/4 and 1/2." },
];

describe("parseTutorResponseCandidate", () => {
  it("accepts a complete turn", () => {
    expect(parseTutorResponseCandidate(turn(), 0)?.response_type).toBe("question");
  });

  it("fills defaults for a partial candidate", () => {
    const parsed = parseTutorResponseCandidate(
      { message: "What do you notice about the denominators?" },
      2,
    );
    expect(parsed).toBeDefined();
    expect(parsed!.hint_level).toBe(2);
    expect(parsed!.answer_revealed).toBe(false);
    expect(parsed!.whiteboard_operations).toEqual([]);
  });

  it("rejects a candidate with no message", () => {
    expect(parseTutorResponseCandidate({ response_type: "hint" }, 0)).toBeUndefined();
  });
});

describe("runQualityGate", () => {
  it("passes a good turn without calling the model", async () => {
    const provider = fakeProvider([]);
    const outcome = await runQualityGate(turn(), {
      provider,
      baseMessages,
      raw: JSON.stringify(turn()),
      previousHintLevel: 0,
      context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
    });
    expect(outcome.report.passed).toBe(true);
    expect(outcome.repairAttempted).toBe(false);
    expect(provider.calls).toHaveLength(0);
  });

  it("does not spend a round trip on advisory failures", async () => {
    const provider = fakeProvider([]);
    // The message has two formal words (an advisory-only plain-language hit)
    // and is otherwise a fine turn.
    const outcome = await runQualityGate(
      turn({
        message:
          "We should utilize the denominator subsequently. What do you notice about the numbers below the line?",
      }),
      {
        provider,
        baseMessages,
        raw: "{}",
        previousHintLevel: 0,
        context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
      },
    );
    expect(outcome.report.passed).toBe(false);
    expect(outcome.repairAttempted).toBe(false);
  });

  it("sends one guided repair naming the failed check", async () => {
    const provider = fakeProvider([JSON.stringify(turn())]);
    const broken = turn({ response_type: "explanation", whiteboard_operations: [] });
    const outcome = await runQualityGate(broken, {
      provider,
      baseMessages,
      raw: JSON.stringify(broken),
      previousHintLevel: 0,
      context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
    });

    expect(outcome.repairAttempted).toBe(true);
    expect(provider.calls).toHaveLength(1);
    const repairPrompt = provider.calls[0]!.messages.at(-1)!.content;
    expect(repairPrompt).toContain("Board carries the lesson");
    expect(repairPrompt).toContain("ONLY the corrected JSON");
    expect(outcome.repaired).toBeDefined();
    expect(outcome.report.passed).toBe(true);
  });

  it("keeps the original when the repair is worse", async () => {
    const worse = turn({
      message: "**Here you go**\n- the answer is 5/4",
      response_type: "explanation",
      whiteboard_operations: [],
      answer_revealed: true,
    });
    const provider = fakeProvider([JSON.stringify(worse)]);
    const broken = turn({ response_type: "explanation", whiteboard_operations: [] });
    const outcome = await runQualityGate(broken, {
      provider,
      baseMessages,
      raw: JSON.stringify(broken),
      previousHintLevel: 0,
      context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
    });
    expect(outcome.repaired).toBeUndefined();
    expect(outcome.report.passed).toBe(false);
  });

  it("survives a provider that throws during repair", async () => {
    const provider = fakeProvider([]);
    provider.chat = async () => {
      throw new Error("network down");
    };
    const broken = turn({ response_type: "explanation", whiteboard_operations: [] });
    const outcome = await runQualityGate(broken, {
      provider,
      baseMessages,
      raw: "{}",
      previousHintLevel: 0,
      context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
    });
    expect(outcome.repairAttempted).toBe(true);
    expect(outcome.repaired).toBeUndefined();
    expect(outcome.report.passed).toBe(false);
  });

  it("evaluates only when asked", async () => {
    const provider = fakeProvider([]);
    const outcome = await runQualityGate(turn({ whiteboard_operations: [] }), {
      provider,
      baseMessages,
      raw: "{}",
      previousHintLevel: 0,
      evaluateOnly: true,
      context: { maxHintLevel: 3, previousHintLevel: 0, boardOps: [] },
    });
    expect(outcome.repairAttempted).toBe(false);
    expect(provider.calls).toHaveLength(0);
  });
});

describe("safeQualityFallback", () => {
  it("keeps the first sentence, strips markup and adds chalk", () => {
    const broken = turn({
      message: "**Bold start.** Second sentence. Third sentence.",
      whiteboard_operations: [],
      answer_revealed: true,
      quiz: { question: "What is 3/4 + 1/2?", answer: "5/4" },
    });
    const report = {
      score: 4,
      total: 9,
      passed: false,
      blocking: true,
      checks: [],
      failed: [],
    };
    const safe = safeQualityFallback(broken, report);
    expect(safe.message).not.toContain("*");
    expect(safe.message.split(".").filter(Boolean).length).toBeLessThanOrEqual(2);
    expect(safe.answer_revealed).toBe(false);
    expect(safe.quiz).toBeUndefined();
    expect(safe.whiteboard_operations.length).toBe(1);
  });

  it("never returns an empty message", () => {
    const safe = safeQualityFallback(turn({ message: "" }), {
      score: 0,
      total: 9,
      passed: false,
      blocking: true,
      checks: [],
      failed: [],
    });
    expect(safe.message.length).toBeGreaterThan(10);
  });
});
