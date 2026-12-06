/**
 * Gemini Live Dialogue Adapter (Mode A — Persistent Full-Duplex Audio + Tools).
 * Maintains a persistent WebSocket connection to Gemini Multimodal Live
 * (`BidiGenerateContent`) per session so continuous WebRTC PCM16 audio frames
 * and multi-turn exchanges stream without per-turn socket teardown overhead.
 * Supports concurrent `apply_board_plan` tool calls and strict ack-before-complete.
 */
import {
  buildContextPack,
<<<<<<< HEAD
  renderLessonBriefing,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  describeBoard,
  detectLessonLanguage,
  languageDirective,
  selectHistory,
  tutorResponseSchema,
  type BoardPlan,
  type DialogueSessionEvent,
  type WhiteboardOpType,
} from "@local-live-tutor/shared";
import { loadEnv } from "../../config/env.js";
import { Errors } from "../../errors.js";
import type { PreferencesRepo } from "../../db/repos/preferences.js";
import type { ProfileRepo } from "../../db/repos/profiles.js";
import type { QuizRepo } from "../../db/repos/quiz.js";
import type { MessageRepo, SessionRepo } from "../../db/repos/session.js";
import type { SrsRepo } from "../../db/repos/srs.js";
import type { StudyStatsRepo } from "../../db/repos/studyStats.js";
import type { WhiteboardRepo } from "../../db/repos/whiteboard.js";
import { ConnectedBoardTool } from "../blackboard/boardTool.js";
import { LatencyRecorder, TurnLatencyTimer } from "../metrics/latency.js";
import { computeAdaptation } from "../tutoring/adaptive.js";
import {
  buildIllustrationOp,
  buildQuizChalkOp,
  buildVerdictOp,
  extractProblemText,
  boardHasProblemHeader,
  buildExplanationChalkOps,
  isConversationalFinish,
  isTutorChalkOp,
  isTutorEchoTurn,
  stripBoardRefusal,
  processTurnQuizEffects,
  shouldOpenNewSection,
  shouldStartNewProblemSection,
  trackStudentPatterns,
  updateSessionFromTurn,
} from "../tutoring/turnEffects.js";
import type { TutoringService } from "../tutoring/tutoring.js";
import type { DialogueAdapter, DialogueTurnInput } from "./types.js";

export interface GeminiSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(event: "open", listener: () => void): void;
  addEventListener(event: "message", listener: (ev: { data: unknown }) => void): void;
  addEventListener(event: "error", listener: (err: unknown) => void): void;
  addEventListener(event: "close", listener: (ev?: { code?: number; reason?: string }) => void): void;
}

export type GeminiWsFactory = (url: string) => GeminiSocketLike;

const APPLY_BOARD_PLAN_DECLARATION = {
  name: "apply_board_plan",
  description:
    "Atomically apply a structured plan of whiteboard operations using stable objectId references (passed in payload.targetObjectId or objectId) instead of raw coordinates. The board is APPEND-ONLY: add new lines below what is already there. Never clear, delete, or erase the entire board.",
  parameters: {
    type: "OBJECT",
    properties: {
      baseRevision: { type: "INTEGER", description: "Expected current board revision." },
      strictVersion: { type: "BOOLEAN", description: "Reject on revision mismatch when true." },
      rationale: { type: "STRING", description: "Short summary of this board update." },
      operations: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            objectId: { type: "STRING" },
            type: {
              type: "STRING",
              enum: [
                "write",
                "draw_equation",
                "highlight",
                "circle",
                "underline",
                "arrow",
                "update_object",
                "delete_object",
                "clear_region",
              ],
            },
            payload: { type: "OBJECT" },
          },
          required: ["type", "payload"],
        },
      },
    },
    required: ["operations"],
  },
};

type ActiveLiveTurn = {
  turnId: string;
  generationId: string;
  emit: (event: DialogueSessionEvent) => void | Promise<void>;
  llmTiming: ReturnType<TurnLatencyTimer["startLlmStream"]>;
  fullText: string;
  sentenceBuffer: string;
  sentenceIndex: number;
  chunkIndex: number;
  sawOutputTranscription: boolean;
  settled: boolean;
  resolve: () => void;
  reject: (err: unknown) => void;
};

const VALID_BOARD_OP_TYPES = new Set<string>([
  "write",
  "draw_equation",
  "highlight",
  "circle",
  "underline",
  "arrow",
  "update_object",
  "delete_object",
  "clear_region",
]);

function normalizeLiveBoardOps(
  rawOps: unknown[],
  existingObjectIds: Set<string>,
): BoardPlan["operations"] {
  const result: BoardPlan["operations"] = [];
  for (const item of rawOps) {
    if (!item || typeof item !== "object") continue;
    const raw = item as { objectId?: unknown; type?: unknown; payload?: Record<string, unknown> };
    const payload: Record<string, unknown> =
      raw.payload && typeof raw.payload === "object" ? { ...raw.payload } : {};
    const rawType = typeof raw.type === "string" ? raw.type.trim() : "";
    let type: string = rawType;
    if (!VALID_BOARD_OP_TYPES.has(type)) {
      const upper = rawType.toUpperCase();
      if (upper === "ADD" || upper === "CREATE" || upper === "TEXT") {
        type =
          payload.kind === "draw_equation" || typeof payload.latex === "string"
            ? "draw_equation"
            : "write";
      } else if (upper === "UPDATE" || upper === "EDIT" || upper === "MODIFY") {
        type = "update_object";
      } else if (upper === "DELETE" || upper === "REMOVE") {
        type = "delete_object";
      } else if (upper === "CLEAR" || upper === "CLEAR_BOARD" || upper === "CLEAR_ALL") {
        type = "clear_region";
      } else {
        type = typeof payload.latex === "string" ? "draw_equation" : "write";
      }
    }

    const candidateTarget =
      typeof payload.targetObjectId === "string"
        ? payload.targetObjectId
        : typeof payload.objectId === "string"
          ? payload.objectId
          : typeof raw.objectId === "string"
            ? raw.objectId
            : undefined;

    if (type === "delete_object") {
      if (
        !candidateTarget ||
        candidateTarget === "all" ||
        candidateTarget === "*" ||
        candidateTarget === "board"
      ) {
        // "Delete everything" is not a valid tutor action: the board is the
        // session's permanent record (user spec: nothing vanishes until a new
        // session). Ignore it instead of turning it into a clear.
        continue;
      }
      if (!existingObjectIds.has(candidateTarget)) {
        // Ignore stale delete references safely instead of spamming error toasts
        continue;
      }
      payload.targetObjectId = candidateTarget;
    } else if (type === "update_object" || type === "highlight" || type === "circle" || type === "underline") {
      if (candidateTarget && typeof payload.targetObjectId !== "string") {
        payload.targetObjectId = candidateTarget;
      }
    } else if (type === "clear_region") {
      // Model-initiated clears are rejected; only the student's Clear action
      // may wipe the board.
      continue;
    }

    if (type === "draw_equation" && typeof payload.latex !== "string" && typeof payload.text === "string") {
      payload.latex = payload.text;
    }
    if ((type === "write" || type === "draw_equation") && typeof payload.kind !== "string") {
      payload.kind = "explanation";
    }
    result.push({
      ...(typeof raw.objectId === "string" ? { objectId: raw.objectId } : {}),
      type: type as BoardPlan["operations"][number]["type"],
      payload,
    });
  }
  return result;
}

async function readSocketMessageText(data: unknown): Promise<string> {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (data && typeof (data as { text?: unknown }).text === "function") {
    return (data as { text: () => Promise<string> }).text();
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data).toString("utf8");
  }
  return String(data ?? "");
}

type PersistentLiveSession = {
  sessionId: string;
  apiKey: string;
  socket: GeminiSocketLike;
  setupSent: boolean;
  readyPromise: Promise<void>;
  activeTurn: ActiveLiveTurn | null;
};

function isGeminiAuthFailure(message: string): boolean {
  return /api[_ ]?key.*(invalid|expired|missing|not valid|not found)|API_KEY_INVALID|API_KEY_EXPIRED|GEMINI_API_KEY|permission[_ ]?denied|unauthorized|unauthenticated/i.test(
    message,
  );
}

export class GeminiLiveAdapter implements DialogueAdapter {
  readonly id = "gemini_live" as const;
  private readonly boardTool: ConnectedBoardTool;
  private readonly sessionsMap = new Map<string, PersistentLiveSession>();
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly turnToSession = new Map<string, string>();

  constructor(
    private readonly deps: {
      sessions: SessionRepo;
      messages: MessageRepo;
      ops: WhiteboardRepo;
      quiz?: QuizRepo;
      studyStats?: StudyStatsRepo;
      srs?: SrsRepo;
      profiles?: ProfileRepo;
      preferences?: PreferencesRepo;
      settings: { get: () => import("@local-live-tutor/shared").AppSettings };
      latency?: LatencyRecorder;
      tutoring?: TutoringService;
<<<<<<< HEAD
      /** Phase 3: the chat path's plan briefing must reach live voice too. */
      lesson?: import("../tutoring/orchestrator.js").LessonOrchestrator;
      documents?: import("../documents/documentCache.js").DocumentCache;
      learner?: import("../../db/repos/learner.js").LearnerRepo;
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
      wsFactory?: GeminiWsFactory;
      apiKey?: string;
      model?: string;
    },
  ) {
    this.boardTool = new ConnectedBoardTool(deps.ops);
  }

  private resolveConfig(): { apiKey: string; model: string } {
    const env = loadEnv();
    return {
      apiKey: this.deps.apiKey ?? env.GEMINI_API_KEY ?? "",
      model: this.deps.model ?? env.GEMINI_LIVE_MODEL,
    };
  }

  private openSocket(url: string): GeminiSocketLike {
    if (this.deps.wsFactory) return this.deps.wsFactory(url);
    return new WebSocket(url) as unknown as GeminiSocketLike;
  }

  private buildSessionInstruction(
    sessionId: string,
    opts: {
      forceDirectAnswer?: boolean;
      returnedAfterAbsence?: boolean;
      /** The student's current message — drives auto language detection. */
      studentContent?: string;
    } = {},
  ): string {
    const session = this.deps.sessions.getById(sessionId);
    if (!session) return "";
    const settings = this.deps.settings.get();
    const profile = session.profileId ? this.deps.profiles?.getById(session.profileId) : undefined;
    const persona = session.persona ?? profile?.defaultPersona ?? settings.tutorPersona;
    const languageAuto = session.languageAuto ?? !session.language;
    const detectedLanguage = detectLessonLanguage(opts.studentContent);
    const language = languageAuto
      ? (detectedLanguage ?? session.language ?? profile?.defaultLanguage ?? settings.lessonLanguage)
      : (session.language ?? profile?.defaultLanguage ?? settings.lessonLanguage);
    const prefs =
      this.deps.preferences?.list(session.profileId).map((p) => p.text).slice(0, 20) ?? [];
    const recentQuiz = this.deps.quiz?.recentBySession(sessionId, 5) ?? [];
    const hintsTaken = this.deps.messages
      .listBySession(sessionId)
      .filter((m) => m.role === "student" && (m.hintLevel ?? 0) > 0).length;
    const adaptation = computeAdaptation(recentQuiz, hintsTaken);

    const boardRules = [
      "You are a warm, natural Socratic thinking partner and tutor collaborating with a student in real time over voice on a shared chalkboard.",
      "SPEAK NATURALLY FOR VOICE: keep each turn concise (1-3 spoken sentences), warm, and conversational. Never output JSON, markdown formatting, asterisks, or internal reasoning headings.",
      "PROACTIVE PRACTICE & BOARD USE: Whenever the student asks to practice a topic (for example: 'I want to practice equations', 'give me quadratic equations', 'quiz me on derivatives', or 'let's practice photosynthesis'), IMMEDIATELY generate a concrete practice problem or equation, write it onto the chalkboard by calling the `apply_board_plan` tool (use type `draw_equation` with `{ latex, text, kind: 'question' }` for math/equations or `write` with `{ text, kind: 'question' }` for other subjects), and ask the student how they want to approach the first step.",
      "REVISIONS & REFERENCES: Use stable `objectId` values from the current board snapshot whenever updating, highlighting, or circling existing board items. Only confirm a board update after `apply_board_plan` succeeds.",
      `Current lesson context: subject=${session.subject}, grade=${session.gradeLevel ?? "auto"}, helpLevel=${session.helpLevel}, mode=${session.mode}, persona=${persona}, language=${language}.`,
      `LANGUAGE: speak, chalk, and phrase quizzes in ${
        language && language !== "auto" ? `the language the student is using (${language})` : "the language the student is using"
      }. Never switch language unless the student does; use that language's standard script (Devanagari for Hindi, no transliteration unless the student uses it).`,
      "VISUALS: when a concept is visual (a process, anatomy, a map, a machine, a graph), call apply_board_plan with an `image` operation using a real https image URL, or a `draw`/`line`/`arrow` diagram that a teacher would sketch. Prefer one clear picture per explanation beat over extra text.",
      languageDirective(language),
      adaptation !== "neutral" ? `Adaptive pacing guidance: student appears ${adaptation}.` : "",
      prefs.length > 0 ? `Student preferences: ${prefs.join("; ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const recentOps = this.deps.ops
      .listBySession(sessionId)
      .slice(-12)
      .map((op) => ({ type: op.type, payload: op.payload }));
    const boardSnapshot = this.deps.ops.getSnapshot(sessionId);
    const boardState = describeBoard(recentOps);
<<<<<<< HEAD
    const lessonSnapshot = this.deps.lesson?.snapshot(sessionId);
    const lessonBriefing = lessonSnapshot
      ? renderLessonBriefing(lessonSnapshot, {
          stage: lessonSnapshot.state.stage,
          strategy: lessonSnapshot.state.strategy,
          taskId: lessonSnapshot.current?.id,
          rung: lessonSnapshot.state.assistanceRung,
          modality: lessonSnapshot.state.modality,
          hintLevel: lessonSnapshot.state.assistanceRung === "contextual_hint" ? 2 : undefined,
          reason: lessonSnapshot.state.lastDecisionReason ?? "current position in the lesson plan",
        })
      : "";
    const documentBrief = this.deps.documents?.brief(session);
    const learnerBrief = this.deps.learner?.brief(
      session.profileId ?? this.deps.profiles?.getCurrent() ?? "local",
    );

=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
    const contextPack = buildContextPack({
      subject: session.subject,
      gradeLevel: session.gradeLevel,
      helpLevel: session.helpLevel,
      mode: session.mode,
      extractedProblem: session.extractedProblem,
      history: [],
      boardState: boardState === "(the board is empty)" ? undefined : boardState,
      boardSnapshot,
      recentOps,
      currentGoal: session.currentGoal,
      returnedAfterAbsence: opts.returnedAfterAbsence,
<<<<<<< HEAD
      documentBrief,
      learnerBrief,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
    });

    const historyRows = this.deps.messages
      .listBySession(sessionId)
      .slice(-10)
      .filter((m) => m.role !== "system");
    const { turns } = selectHistory(
      historyRows.map((m) => ({
        role: m.role === "tutor" ? ("tutor" as const) : ("student" as const),
        content: m.content,
      })),
    );
    const historySnippet =
      turns.length > 0
        ? `\n\nRecent conversation:\n${turns.map((t) => `${t.role === "tutor" ? "Tutor" : "Student"}: ${t.content}`).join("\n")}`
        : "";

<<<<<<< HEAD
    return `${boardRules}\n\n${contextPack}${lessonBriefing ? `\n\n${lessonBriefing}` : ""}${historySnippet}`;
=======
    return `${boardRules}\n\n${contextPack}${historySnippet}`;
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  }

  private getOrCreateConnection(
    sessionId: string,
    instruction: string,
  ): PersistentLiveSession {
    const { apiKey, model } = this.resolveConfig();
    const existing = this.sessionsMap.get(sessionId);
    if (existing && existing.socket.readyState === 1 && existing.apiKey === apiKey) {
      return existing;
    }
    if (existing) {
      try {
        existing.socket.close();
      } catch {
        // ignore
      }
      this.sessionsMap.delete(sessionId);
    }

    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
    const socket = this.openSocket(url);

    let resolveReady!: () => void;
    let rejectReady!: (err: unknown) => void;
    const readyPromise = new Promise<void>((res, rej) => {
      resolveReady = res;
      rejectReady = rej;
    });
    // Prevent unhandled rejection if caller doesn't await when closed early
    void readyPromise.catch(() => undefined);

    const conn: PersistentLiveSession = {
      sessionId,
      apiKey,
      socket,
      setupSent: false,
      readyPromise,
      activeTurn: null,
    };
    this.sessionsMap.set(sessionId, conn);

    socket.addEventListener("open", () => {
      try {
        socket.send(
          JSON.stringify({
            setup: {
              model,
              generationConfig: {
                responseModalities: ["AUDIO"],
              },
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [{ text: instruction }],
              },
              tools: [{ functionDeclarations: [APPLY_BOARD_PLAN_DECLARATION] }],
            },
          }),
        );
        conn.setupSent = true;
        resolveReady();
      } catch (err) {
        rejectReady(err);
      }
    });

    socket.addEventListener("message", async (ev) => {
      const turn = conn.activeTurn;
      if (!turn || turn.settled) return;
      try {
        const rawText = await readSocketMessageText(ev.data);
        const msg = JSON.parse(rawText) as {
          setupComplete?: unknown;
          serverContent?: {
            modelTurn?: {
              parts?: Array<{
                text?: string;
                thought?: boolean;
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
            outputTranscription?: { text?: string };
            turnComplete?: boolean;
            interrupted?: boolean;
          };
          toolCall?: {
            functionCalls?: Array<{
              id?: string;
              name?: string;
              args?: Record<string, unknown>;
            }>;
          };
        };

        const appendTranscriptChunk = async (chunkText: string) => {
          if (!chunkText || turn.settled) return;
          turn.llmTiming.markFirstToken();
          turn.fullText += chunkText;
          turn.sentenceBuffer += chunkText;
          await turn.emit({
            type: "tutor.delta",
            turnId: turn.turnId,
            generationId: turn.generationId,
            text: chunkText,
            timestamp: Date.now(),
          });
          const match = turn.sentenceBuffer.match(/^([\s\S]*?[.!?…।॥。！？])(?:\s+([\s\S]*))?$/);
          if (match && match[1]) {
            const complete = match[1].trim();
            turn.sentenceBuffer = match[2] ?? "";
            if (complete) {
              await turn.emit({
                type: "tutor.sentence",
                turnId: turn.turnId,
                generationId: turn.generationId,
                text: complete,
                sentenceIndex: turn.sentenceIndex++,
                timestamp: Date.now(),
              });
            }
          }
        };

        if (msg.toolCall?.functionCalls) {
          const responses: Array<{ id?: string; name?: string; response: unknown }> = [];
          for (const call of msg.toolCall.functionCalls) {
            if (call.name === "apply_board_plan") {
              const args = call.args ?? {};
              const existingIds = new Set(
                this.deps.ops.getSnapshot(sessionId).objects.map((o) => o.objectId),
              );
              const plan: BoardPlan = {
                planId: call.id ?? `gemini-${crypto.randomUUID().slice(0, 8)}`,
                turnId: turn.turnId,
                baseRevision:
                  typeof args.baseRevision === "number" ? args.baseRevision : undefined,
                strictVersion: Boolean(args.strictVersion),
                rationale: typeof args.rationale === "string" ? args.rationale : undefined,
                operations: Array.isArray(args.operations)
                  ? normalizeLiveBoardOps(args.operations, existingIds)
                  : [],
              };
              const ack = await this.boardTool.dispatchPlan(
                sessionId,
                plan,
                turn.emit,
                { actor: "tutor" },
              );
              responses.push({
                id: call.id,
                name: call.name,
                response: ack.ok
                  ? { ok: true, revision: ack.newRevision, objectIds: ack.objectIds }
                  : {
                      ok: false,
                      errorCode: ack.errorCode,
                      expectedRevision: ack.expectedRevision,
                      actualRevision: ack.actualRevision,
                      clarificationPrompt: ack.clarificationPrompt ?? ack.message,
                    },
              });
            }
          }
          if (responses.length > 0 && socket.readyState === 1) {
            socket.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          }
        }

        const outTx = msg.serverContent?.outputTranscription?.text;
        if (outTx) {
          turn.sawOutputTranscription = true;
          await appendTranscriptChunk(outTx);
        }

        const parts = msg.serverContent?.modelTurn?.parts ?? [];
        for (const part of parts) {
          if (turn.settled) break;
          if (
            part.text &&
            !part.thought &&
            !turn.sawOutputTranscription &&
            !/^\*\*[A-Z][^\n]+\*\*/.test(part.text.trimStart())
          ) {
            await appendTranscriptChunk(part.text);
          }
          if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/")) {
            turn.llmTiming.markFirstToken();
            await turn.emit({
              type: "audio.chunk",
              chunk: {
                turnId: turn.turnId,
                generationId: turn.generationId,
                chunkIndex: turn.chunkIndex++,
                pcm16Base64: part.inlineData.data,
                sampleRate: 24000,
                isFinal: false,
              },
              timestamp: Date.now(),
            });
          }
        }

        if (msg.serverContent?.turnComplete && !turn.settled) {
          if (turn.sentenceBuffer.trim()) {
            await turn.emit({
              type: "tutor.sentence",
              turnId: turn.turnId,
              generationId: turn.generationId,
              text: turn.sentenceBuffer.trim(),
              sentenceIndex: turn.sentenceIndex++,
              timestamp: Date.now(),
            });
          }
          turn.settled = true;
          turn.resolve();
        }
      } catch (parseErr) {
        if (!turn.settled) {
          turn.settled = true;
          turn.reject(parseErr);
        }
      }
    });

    socket.addEventListener("error", (err) => {
      const error = err instanceof Error ? err : new Error("Gemini Live WebSocket error");
      if (!conn.setupSent) rejectReady(error);
      const turn = conn.activeTurn;
      if (turn && !turn.settled) {
        turn.settled = true;
        turn.reject(error);
      }
      if (this.sessionsMap.get(sessionId) === conn) {
        this.sessionsMap.delete(sessionId);
      }
    });

    socket.addEventListener("close", (ev) => {
      const code = ev?.code;
      const reason = ev?.reason;
      const abnormal = typeof code === "number" && code !== 1000 && code !== 1005;
      const closeError = abnormal
        ? Errors.unavailable(
            `Gemini Live connection closed (${code}${reason ? `: ${reason}` : ""})`,
          )
        : null;
      if (!conn.setupSent) {
        rejectReady(
          closeError ?? new Error("Gemini Live connection closed before setup completed."),
        );
      }
      const turn = conn.activeTurn;
      if (turn && !turn.settled) {
        turn.settled = true;
        if (closeError && !turn.fullText.trim() && turn.chunkIndex === 0) {
          turn.reject(closeError);
        } else {
          turn.resolve();
        }
      }
      if (this.sessionsMap.get(sessionId) === conn) {
        this.sessionsMap.delete(sessionId);
      }
    });

    return conn;
  }

  /**
   * Streams continuous microphone PCM16 audio frames directly into the active
   * persistent Gemini Live session WebSocket (Mode A full-duplex path).
   */
  sendRealtimeAudio(sessionId: string, pcm16: Int16Array): boolean {
    const conn = this.sessionsMap.get(sessionId);
    if (!conn || !conn.setupSent || conn.socket.readyState !== 1) return false;
    const bytes = Buffer.from(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    conn.socket.send(
      JSON.stringify({
        realtimeInput: {
          mediaChunks: [
            {
              mimeType: "audio/pcm;rate=16000",
              data: bytes.toString("base64"),
            },
          ],
        },
      }),
    );
    return true;
  }

  async startSession(
    sessionId: string,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void> {
    const { apiKey, model } = this.resolveConfig();
    if (!apiKey && !this.deps.wsFactory) {
      throw Errors.unavailable("GEMINI_API_KEY is not configured on the server.");
    }
    const instruction = this.buildSessionInstruction(sessionId);
    const conn = this.getOrCreateConnection(sessionId, instruction);
    await conn.readyPromise;
    await emit({
      type: "session.started",
      sessionId,
      providerId: this.id,
      model,
      timestamp: Date.now(),
    });
  }

  async sendTurn(
    input: DialogueTurnInput,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void> {
    const { apiKey, model } = this.resolveConfig();
    if (!apiKey && !this.deps.wsFactory) {
      await emit({
        type: "turn.error",
        turnId: input.turnId,
        code: "auth_required",
        message: "GEMINI_API_KEY is not configured on the server. Enter your Gemini API key to continue.",
        recoverable: true,
        timestamp: Date.now(),
      });
      return;
    }

    const session = this.deps.sessions.getById(input.sessionId);
    if (!session) throw Errors.notFound("Session");

    if (session.status === "completed" && (session.title?.includes("· paused") ?? false)) {
      const reopened = this.deps.sessions.update(input.sessionId, {
        status: "active",
        title: (session.title ?? "").replace(/\s*·\s*paused\s*$/, ""),
      });
      if (reopened) {
        session.status = "active";
        session.title = reopened.title ?? session.title;
      }
    } else if (session.status === "completed") {
      throw Errors.validation("This session is already completed. Start a new session.");
    }

    const timer = new TurnLatencyTimer(input.turnId, input.sessionId, "message");
    const controller = new AbortController();
    this.activeControllers.set(input.turnId, controller);
    this.turnToSession.set(input.turnId, input.sessionId);
    const linkedSignal = input.signal
      ? AbortSignal.any([input.signal, controller.signal])
      : controller.signal;

    await emit({
      type: "turn.started",
      sessionId: input.sessionId,
      turnId: input.turnId,
      generationId: input.generationId,
      inputSource: input.inputSource,
      timestamp: Date.now(),
    });

    const studentMessage = timer.measureSync("dbPersistMs", () =>
      this.deps.messages.create({
        id: crypto.randomUUID(),
        sessionId: input.sessionId,
        role: "student",
        content: input.content,
        inputType: input.inputSource === "text" ? "text" : "voice",
      }),
    );

    if (isConversationalFinish(input.content) && this.deps.tutoring) {
      const recap = await this.deps.tutoring.recapLesson(input.sessionId);
      await emit({
        type: "tutor.sentence",
        turnId: input.turnId,
        generationId: input.generationId,
        text: recap.tutorMessage.content,
        sentenceIndex: 0,
        timestamp: Date.now(),
      });
      await emit({
        type: "turn.completed",
        completion: {
          turnId: input.turnId,
          generationId: input.generationId,
          providerId: this.id,
          model,
          studentMessage,
          tutorMessage: recap.tutorMessage,
          whiteboardOps: recap.whiteboardOps,
          fellBackToText: recap.fellBackToText,
          session: recap.session,
          latency: recap.latency,
        },
        timestamp: Date.now(),
      });
      return;
    }

    const instruction = timer.measureSync("contextBuildMs", () =>
      this.buildSessionInstruction(input.sessionId, {
        forceDirectAnswer: input.forceDirectAnswer,
        returnedAfterAbsence: input.returnedAfterAbsence,
        studentContent: input.content,
      }),
    );

    const tutorEcho = isTutorEchoTurn(input.content, this.deps.messages.lastTutorMessage(input.sessionId)?.content);
    const turnLanguage = (session.languageAuto ?? !session.language)
      ? (detectLessonLanguage(input.content) ?? session.language)
      : session.language;
    const startNewProblem =
      !tutorEcho &&
      shouldOpenNewSection(
        input.content,
        session.extractedProblem,
        boardHasProblemHeader(this.deps.ops.listBySession(input.sessionId, 500)),
      );

    const openingOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> = tutorEcho
      ? []
      : [
          {
            type: "write",
            payload: {
              x: 40,
              y: 60,
              text: `You: ${input.content.slice(0, 200)}`,
              color: "student",
              kind: "answer",
            },
          },
        ];
    if (startNewProblem) {
      openingOps.push(
        { type: "write", payload: { x: 40, y: 60, text: "─── New problem ───", kind: "fact" } },
        {
          type: "write",
          payload: {
            x: 40,
            y: 60,
            text: `Problem: ${extractProblemText(input.content)}`,
            kind: "question",
          },
        },
      );
    }

    // Echo student words + new-problem header via ConnectedBoardTool before
    // building the board context snapshot so the live model sees the exact revision.
    await this.boardTool.dispatchPlan(
      input.sessionId,
      {
        planId: `echo-${input.turnId}`,
        turnId: input.turnId,
        rationale: "Echo student message",
        operations: openingOps,
      },
      emit,
      { actor: "student" },
    );

    const conn = this.getOrCreateConnection(input.sessionId, instruction);
    const llmTiming = timer.startLlmStream();

    let activeTurnRef: ActiveLiveTurn | null = null;
    try {
      await new Promise<void>((res, rej) => {
        if (linkedSignal.aborted) {
          rej(new DOMException("Aborted", "AbortError"));
          return;
        }
        const onAbort = () => rej(new DOMException("Aborted", "AbortError"));
        linkedSignal.addEventListener("abort", onAbort, { once: true });
        conn.readyPromise.then(
          () => {
            linkedSignal.removeEventListener("abort", onAbort);
            res();
          },
          (err) => {
            linkedSignal.removeEventListener("abort", onAbort);
            rej(err);
          },
        );
      });
      await new Promise<void>((resolve, reject) => {
        const turnState: ActiveLiveTurn = {
          turnId: input.turnId,
          generationId: input.generationId,
          emit,
          llmTiming,
          fullText: "",
          sentenceBuffer: "",
          sentenceIndex: 0,
          chunkIndex: 0,
          sawOutputTranscription: false,
          settled: false,
          resolve,
          reject,
        };
        activeTurnRef = turnState;
        conn.activeTurn = turnState;

        const abortHandler = () => {
          if (turnState.settled) return;
          turnState.settled = true;
          if (conn.activeTurn === turnState) conn.activeTurn = null;
          // Signal barge-in while keeping the persistent Gemini Live socket warm
          if (conn.socket.readyState === 1 && conn.setupSent) {
            try {
              conn.socket.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
            } catch {
              // ignore socket write races during abort
            }
          }
          reject(new DOMException("Aborted", "AbortError"));
        };
        linkedSignal.addEventListener("abort", abortHandler, { once: true });

        if (linkedSignal.aborted) {
          abortHandler();
          return;
        }

        const boardContextNote = describeBoard(
          this.deps.ops
            .listBySession(input.sessionId)
            .slice(-8)
            .map((o) => ({ type: o.type, payload: o.payload })),
        );
        const userPayload =
          boardContextNote && boardContextNote !== "(the board is empty)"
            ? `${input.content}\n\n[Current board state: ${boardContextNote}]`
            : input.content;

        conn.socket.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text: userPayload }] }],
              turnComplete: true,
            },
          }),
        );
      });

      llmTiming.finish();

      const fullText = activeTurnRef ? (activeTurnRef as ActiveLiveTurn).fullText : "";
      const parsedStructured = tutorResponseSchema.parse({
        message:
          fullText.trim() || "Let's check the board together — what would you like to try next?",
        response_type: "explanation",
        hint_level: 0,
        should_draw: false,
        whiteboard_operations: [],
        answer_revealed: false,
      });
      const structured = { ...parsedStructured, message: stripBoardRefusal(parsedStructured.message) };

      const quizOutcome =
        this.deps.quiz && this.deps.studyStats
          ? processTurnQuizEffects({
              session,
              studentContent: input.content,
              structured,
              messages: this.deps.messages,
              quiz: this.deps.quiz,
              studyStats: this.deps.studyStats,
              srs: this.deps.srs,
            })
          : {
              answeringQuiz: false,
              movedOn: false,
              newBadges: [],
              pendingQuizAfter: undefined,
            };

      const guaranteeOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> = [];
      if (structured.image_request) {
        const requested = await timer.measureAsync("imageResolveMs", () =>
          buildIllustrationOp(
            structured.image_request,
            structured.message,
            turnLanguage,
            session.extractedProblem ?? session.title,
          ),
        );
        if (requested) guaranteeOps.push(requested);
      }
      if (structured.quiz_grading) {
        guaranteeOps.push(buildVerdictOp(structured.quiz_grading));
      }
      if (structured.quiz) {
        const qOp = buildQuizChalkOp(structured.quiz, []);
        if (qOp) guaranteeOps.push(qOp);
      }
      if (!guaranteeOps.some((op) => op.type === "image") && startNewProblem) {
        const illo = await timer.measureAsync("imageResolveMs", () =>
          buildIllustrationOp(
            extractProblemText(input.content),
            structured.message,
            turnLanguage,
            session.extractedProblem ?? extractProblemText(input.content),
          ),
        );
        if (illo) guaranteeOps.push(illo);
      }
      const existingForChalk = [
        ...structured.whiteboard_operations.map((op) => ({
          type: op.type,
          payload: (op.payload ?? {}) as Record<string, unknown>,
        })),
        ...guaranteeOps,
      ];
      if (!existingForChalk.some(isTutorChalkOp)) {
        guaranteeOps.push(...buildExplanationChalkOps(structured.message, existingForChalk));
      }

      if (guaranteeOps.length > 0) {
        await this.boardTool.dispatchPlan(
          input.sessionId,
          {
            planId: `guarantees-${input.turnId}`,
            turnId: input.turnId,
            rationale: "Deterministic quiz/verdict/illustration guarantees",
            operations: guaranteeOps,
          },
          emit,
          { actor: "tutor" },
        );
      }

      // Phase 4: Wait for every board plan acknowledgement before turn completion!
      const boardState = await this.boardTool.awaitTurnCompletion(input.turnId);
      const lastBoardAck = boardState.acks.at(-1);
      const failureNotes =
        lastBoardAck && !lastBoardAck.ok
          ? boardState.failures.map((f) => f.clarificationPrompt ?? f.message).filter(Boolean)
          : [];
      const messageText =
        [structured.message.trim(), ...failureNotes].filter(Boolean).join("\n\n") ||
        "Let's check the board together — what would you like to try next?";

      const tutorMessage = timer.measureSync("dbPersistMs", () =>
        this.deps.messages.create({
          id: crypto.randomUUID(),
          sessionId: input.sessionId,
          role: "tutor",
          content: messageText,
          responseType: structured.response_type,
          hintLevel: structured.hint_level,
          answerRevealed: structured.answer_revealed,
          quiz: quizOutcome.pendingQuizAfter,
          quizGrading: structured.quiz_grading,
          flashcards: structured.flashcards,
          subject: structured.subject,
          xpAwarded: quizOutcome.xpAward,
        }),
      );

      trackStudentPatterns(this.deps.preferences, session, input.content);
      if (quizOutcome.answeringQuiz && structured.quiz_grading && quizOutcome.pendingQuiz) {
        this.deps.quiz?.linkMessage(
          tutorMessage.id,
          input.sessionId,
          quizOutcome.pendingQuiz.question,
        );
      }

      const updatedSession = timer.measureSync("dbPersistMs", () =>
        updateSessionFromTurn({
          sessions: this.deps.sessions,
          session,
          structured,
          quizOutcome,
          problemText: startNewProblem ? extractProblemText(input.content) : undefined,
          language: turnLanguage,
          languageAuto: session.languageAuto ?? !session.language,
        }),
      );

      const latency = timer.finalize({
        provider: this.id,
        model,
        fellBackToText: false,
      });
      this.deps.latency?.record(latency);
      const lastAck = boardState.acks.filter((a) => a.ok).at(-1);

      await emit({
        type: "turn.completed",
        completion: {
          turnId: input.turnId,
          generationId: input.generationId,
          providerId: this.id,
          model,
          studentMessage,
          tutorMessage,
          whiteboardOps: boardState.appliedOps,
          boardAck: lastAck,
          fellBackToText: false,
          xpAwarded: quizOutcome.xpAward,
          session: updatedSession,
          stats: quizOutcome.statsAfter,
          newBadges: quizOutcome.newBadges,
          latency,
        },
        timestamp: Date.now(),
      });
    } catch (err) {
      if (linkedSignal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        await this.boardTool.awaitTurnCompletion(input.turnId).catch(() => undefined);
        await emit({
          type: "turn.cancelled",
          turnId: input.turnId,
          generationId: input.generationId,
          reason: "cancelled",
          timestamp: Date.now(),
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : "Gemini Live turn failed";
      const isAuthErr = isGeminiAuthFailure(errMsg);
      if (isAuthErr) {
        this.sessionsMap.delete(input.sessionId);
      }
      await emit({
        type: "turn.error",
        turnId: input.turnId,
        code: isAuthErr ? "auth_required" : "internal_error",
        message: isAuthErr
          ? "Your Gemini API key expired or was rejected. Please enter a valid Gemini API key."
          : errMsg,
        recoverable: true,
        timestamp: Date.now(),
      });
    } finally {
      if (conn.activeTurn === activeTurnRef) {
        conn.activeTurn = null;
      }
      this.activeControllers.delete(input.turnId);
      this.turnToSession.delete(input.turnId);
    }
  }

  async cancelTurn(turnId: string, _reason: string): Promise<void> {
    const ctrl = this.activeControllers.get(turnId);
    if (ctrl) {
      ctrl.abort();
      this.activeControllers.delete(turnId);
    }
    const sid = this.turnToSession.get(turnId);
    if (sid) {
      const conn = this.sessionsMap.get(sid);
      if (conn?.activeTurn?.turnId === turnId) {
        conn.activeTurn = null;
      }
      this.turnToSession.delete(turnId);
    }
  }

  async closeSession(sessionId: string): Promise<void> {
    const conn = this.sessionsMap.get(sessionId);
    if (conn) {
      try {
        conn.socket.close();
      } catch {
        // ignore
      }
      this.sessionsMap.delete(sessionId);
    }
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; detail?: string }> {
    const { apiKey, model } = this.resolveConfig();
    if (!apiKey) {
      return {
        available: false,
        model,
        detail: "GEMINI_API_KEY is not configured on the server.",
      };
    }
    return { available: true, model };
  }
}
