import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DialogueSessionEvent } from "@local-live-tutor/shared";
import { createDb } from "../../src/db/client.js";
import { MessageRepo, SessionRepo } from "../../src/db/repos/session.js";
import { WhiteboardRepo } from "../../src/db/repos/whiteboard.js";
import { QuizRepo } from "../../src/db/repos/quiz.js";
import { StudyStatsRepo } from "../../src/db/repos/studyStats.js";
import { SettingsRepo } from "../../src/db/repos/settings.js";
import { ProviderRegistry } from "../../src/services/llm/registry.js";
import { LocalCascadeAdapter } from "../../src/services/dialogue/localCascadeAdapter.js";
import {
  GeminiLiveAdapter,
  type GeminiSocketLike,
} from "../../src/services/dialogue/geminiLiveAdapter.js";
import { DialogueAdapterRegistry } from "../../src/services/dialogue/registry.js";

function setupTestDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "llt-dialogue-"));
  const db = createDb(path.join(dir, "test.sqlite"));
  const sessions = new SessionRepo(db);
  const messages = new MessageRepo(db);
  const ops = new WhiteboardRepo(db);
  const quiz = new QuizRepo(db);
  const studyStats = new StudyStatsRepo(db);
  const settings = new SettingsRepo(db);
  settings.update({ llmProvider: "mock" });
  const registry = new ProviderRegistry(() => settings.get(), () => false);
  const session = sessions.create({
    subject: "math",
    mode: "homework",
    helpLevel: "socratic",
    provider: "mock",
    model: "mock-socratic-1",
  });
  return { sessions, messages, ops, quiz, studyStats, settings, registry, session };
}

class FakeGeminiSocket extends EventEmitter implements GeminiSocketLike {
  readyState = 1;
  sent: unknown[] = [];

  constructor(private readonly scenario: "tool_and_speech" | "hang_for_cancel") {
    super();
    queueMicrotask(() => this.emit("open"));
  }

  addEventListener(event: string, listener: (...args: any[]) => void): void {
    this.on(event, listener);
  }

  send(data: string): void {
    const parsed = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(parsed);

    if (parsed.clientContent && this.scenario === "tool_and_speech") {
      // 1. Gemini Live emits a toolCall (board plan) AND concurrent speech text
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({
            toolCall: {
              functionCalls: [
                {
                  id: "call-1",
                  name: "apply_board_plan",
                  args: {
                    rationale: "Write problem step",
                    operations: [
                      {
                        objectId: "step_1",
                        type: "write",
                        payload: { text: "3x + 5 = 20", kind: "question" },
                      },
                    ],
                  },
                },
              ],
            },
            serverContent: {
              modelTurn: {
                parts: [{ text: "Look at the equation I wrote on the board. " }],
              },
            },
          }),
        });
      });
    }

    if (parsed.toolResponse && this.scenario === "tool_and_speech") {
      // 2. After receiving board ack via toolResponse, Gemini completes the turn
      queueMicrotask(() => {
        this.emit("message", {
          data: JSON.stringify({
            serverContent: {
              modelTurn: {
                parts: [{ text: "What should we subtract from both sides first?" }],
              },
              turnComplete: true,
            },
          }),
        });
      });
    }
  }

  close(): void {
    this.readyState = 3;
    this.emit("close");
  }
}

describe("Phase 2 provider abstraction: LocalCascadeAdapter & GeminiLiveAdapter", () => {
  it("both adapters emit the same provider-agnostic DialogueSessionEvent contract", async () => {
    const ctx = setupTestDb();

    const local = new LocalCascadeAdapter({
      sessions: ctx.sessions,
      messages: ctx.messages,
      ops: ctx.ops,
      quiz: ctx.quiz,
      studyStats: ctx.studyStats,
      settings: ctx.settings,
      registry: ctx.registry,
    });

    let fakeSock: FakeGeminiSocket | null = null;
    const gemini = new GeminiLiveAdapter({
      sessions: ctx.sessions,
      messages: ctx.messages,
      ops: ctx.ops,
      settings: ctx.settings,
      apiKey: "test-key",
      wsFactory: () => {
        fakeSock = new FakeGeminiSocket("tool_and_speech");
        return fakeSock;
      },
    });

    const registry = new DialogueAdapterRegistry(local, gemini, () => "local_cascade");

    const localEvents: DialogueSessionEvent[] = [];
    await registry.resolve("local_cascade").startSession(ctx.session.id, (e) => {
      localEvents.push(e);
    });
    await registry.resolve("local_cascade").sendTurn(
      {
        sessionId: ctx.session.id,
        turnId: "turn-local-1",
        generationId: "gen-local-1",
        content: "Help me solve 3x + 5 = 20",
        inputSource: "text",
      },
      (e) => {
        localEvents.push(e);
      },
    );

    const geminiEvents: DialogueSessionEvent[] = [];
    await registry.resolve("gemini_live").startSession(ctx.session.id, (e) => {
      geminiEvents.push(e);
    });
    await registry.resolve("gemini_live").sendTurn(
      {
        sessionId: ctx.session.id,
        turnId: "turn-gem-1",
        generationId: "gen-gem-1",
        content: "What next?",
        inputSource: "voice",
      },
      (e) => {
        geminiEvents.push(e);
      },
    );

    for (const evList of [localEvents, geminiEvents]) {
      const types = evList.map((e) => e.type);
      expect(types).toContain("session.started");
      expect(types).toContain("turn.started");
      expect(types).toContain("tutor.delta");
      expect(types).toContain("tutor.sentence");
      expect(types).toContain("board.plan");
      expect(types).toContain("board.ack");
      expect(types).toContain("turn.completed");
      // Completion only happens after board.ack
      expect(types.lastIndexOf("board.ack")).toBeLessThan(types.indexOf("turn.completed"));
    }

    // Verify Gemini Live received toolResponse with the server's new revision
    const toolResp = fakeSock!.sent.find((m: any) => m.toolResponse) as any;
    expect(toolResp.toolResponse.functionResponses[0].response.ok).toBe(true);
    expect(toolResp.toolResponse.functionResponses[0].response.objectIds).toContain("step_1");
  });

  it("GeminiLiveAdapter supports mid-turn cancellation cleanly", async () => {
    const ctx = setupTestDb();
    const gemini = new GeminiLiveAdapter({
      sessions: ctx.sessions,
      messages: ctx.messages,
      ops: ctx.ops,
      settings: ctx.settings,
      apiKey: "test-key",
      wsFactory: () => new FakeGeminiSocket("hang_for_cancel"),
    });

    const events: DialogueSessionEvent[] = [];
    const turnPromise = gemini.sendTurn(
      {
        sessionId: ctx.session.id,
        turnId: "turn-cancel-1",
        generationId: "gen-cancel-1",
        content: "Explain gravity",
        inputSource: "voice",
      },
      (e) => {
        events.push(e);
      },
    );

    await new Promise((r) => setTimeout(r, 20));
    await gemini.cancelTurn("turn-cancel-1", "user_barge_in");
    await turnPromise;

    expect(events.some((e) => e.type === "turn.cancelled")).toBe(true);
    expect(events.some((e) => e.type === "turn.completed")).toBe(false);
  });

  it("reuses one persistent WebSocket across multiple Gemini Live turns and streams PCM audio", async () => {
    const ctx = setupTestDb();
    let socketsOpened = 0;
    let fakeSock: FakeGeminiSocket | null = null;
    const gemini = new GeminiLiveAdapter({
      sessions: ctx.sessions,
      messages: ctx.messages,
      ops: ctx.ops,
      quiz: ctx.quiz,
      studyStats: ctx.studyStats,
      settings: ctx.settings,
      apiKey: "test-key",
      wsFactory: () => {
        socketsOpened += 1;
        fakeSock = new FakeGeminiSocket("tool_and_speech");
        return fakeSock;
      },
    });

    const events1: DialogueSessionEvent[] = [];
    await gemini.startSession(ctx.session.id, (e) => {
      events1.push(e);
    });
    await gemini.sendTurn(
      {
        sessionId: ctx.session.id,
        turnId: "persist-1",
        generationId: "gen-p-1",
        content: "First turn",
        inputSource: "voice",
      },
      (e) => {
        events1.push(e);
      },
    );

    const streamed = gemini.sendRealtimeAudio(ctx.session.id, new Int16Array([100, -100, 250]));
    expect(streamed).toBe(true);

    const events2: DialogueSessionEvent[] = [];
    await gemini.sendTurn(
      {
        sessionId: ctx.session.id,
        turnId: "persist-2",
        generationId: "gen-p-2",
        content: "Second turn",
        inputSource: "voice",
      },
      (e) => {
        events2.push(e);
      },
    );

    expect(socketsOpened).toBe(1);
    expect(fakeSock!.sent.some((m: any) => Boolean(m.realtimeInput))).toBe(true);
    expect(events1.some((e) => e.type === "turn.completed")).toBe(true);
    expect(events2.some((e) => e.type === "turn.completed")).toBe(true);
    expect(events1.some((e) => e.type === "board.ack" && (e.operations?.length ?? 0) > 0)).toBe(true);

    await gemini.closeSession(ctx.session.id);
  });
});
