/**
 * Local Cascade Dialogue Adapter (Phase 2 + Phase 4).
 * Orchestrates local/OpenRouter/mock LLM streaming -> concurrent speech
 * sentence extraction + incremental board planning (`BoardPlanExtractor`) ->
 * atomic `ConnectedBoardTool` execution -> completion only after ack.
 */
import {
  buildContextPack,
  buildSystemPrompt,
  describeBoard,
  detectLessonLanguage,
  inferChalkKind,
  languageDirective,
  selectHistory,
  tutorRepairSchema,
  tutorResponseSchema,
  whiteboardOpSchema,
  type BoardPlan,
  type DialogueSessionEvent,
  type TutorResponse,
  type WhiteboardOpType,
} from "@local-live-tutor/shared";
import type { MessageRepo, SessionRepo } from "../../db/repos/session.js";
import type { WhiteboardRepo } from "../../db/repos/whiteboard.js";
import type { QuizRepo } from "../../db/repos/quiz.js";
import type { StudyStatsRepo } from "../../db/repos/studyStats.js";
import type { ProfileRepo } from "../../db/repos/profiles.js";
import type { PreferencesRepo } from "../../db/repos/preferences.js";
import type { ProviderRegistry } from "../llm/registry.js";
import type { ChatMessage } from "../llm/types.js";
import { tryParseJsonObject } from "../tutoring/json.js";
import { computeAdaptation } from "../tutoring/adaptive.js";
import { LatencyRecorder, TurnLatencyTimer } from "../metrics/latency.js";
import { BoardPlanExtractor } from "../blackboard/boardPlanExtractor.js";
import { ConnectedBoardTool } from "../blackboard/boardTool.js";
import type { SrsRepo } from "../../db/repos/srs.js";
import {
  boardHasProblemHeader,
  buildExplanationChalkOps,
  buildIllustrationOp,
  buildQuizChalkOp,
  buildVerdictOp,
  extractProblemText,
  isConversationalFinish,
  isTutorChalkOp,
  stripBoardRefusal,
  isNewProblemStatement,
  isTutorEchoTurn,
  processTurnQuizEffects,
  shouldOpenNewSection,
  shouldStartNewProblemSection,
  trackStudentPatterns,
  updateSessionFromTurn,
} from "../tutoring/turnEffects.js";
import type { TutoringService } from "../tutoring/tutoring.js";
import type { DialogueAdapter, DialogueTurnInput } from "./types.js";
import { Errors } from "../../errors.js";

/** Lightweight server-side extractor for streaming `"message"` deltas. */
class StreamingMessageTextExtractor {
  private buffer = "";
  private valueStart = -1;
  private seen = 0;
  private pending = "";
  private emittedEnd = 0;
  private closed = false;

  push(delta: string): { newText: string; sentences: string[] } {
    if (this.closed || !delta) return { newText: "", sentences: [] };
    this.buffer += delta;

    if (this.valueStart === -1) {
      const idx = this.findMessageStart(this.buffer);
      if (idx === -1) return { newText: "", sentences: [] };
      this.valueStart = idx;
      this.seen = idx;
    }

    let decoded = "";
    let i = this.seen;
    while (i < this.buffer.length) {
      const ch = this.buffer[i]!;
      if (ch === '"') {
        this.closed = true;
        break;
      }
      if (ch !== "\\") {
        decoded += ch;
        i++;
        continue;
      }
      const next = this.buffer[i + 1];
      if (next === undefined) break;
      if (next === "u") {
        const hex = this.buffer.slice(i + 2, i + 6);
        if (hex.length < 4) break;
        decoded += String.fromCharCode(parseInt(hex, 16));
        i += 6;
        continue;
      }
      decoded += next === "n" ? "\n" : next === "t" ? "\t" : next === "r" ? "\r" : next;
      i += 2;
    }
    this.seen = i;
    this.pending += decoded;

    const sentences: string[] = [];
    const rest = this.pending.slice(this.emittedEnd);
    const matches = rest.matchAll(/[^.!?…।॥。！？]+[.!?…।॥。！？]+(?=\s|$)/g);
    let consumedInRest = 0;
    for (const m of matches) {
      const s = m[0].trim();
      if (s.length > 1) sentences.push(s);
      consumedInRest = (m.index ?? 0) + m[0].length;
    }
    this.emittedEnd += consumedInRest;
    return { newText: decoded, sentences };
  }

  flush(): string | null {
    const rest = this.pending.slice(this.emittedEnd).trim();
    this.closed = true;
    return rest.length > 0 ? rest : null;
  }

  private findMessageStart(raw: string): number {
    const idx = raw.indexOf('"message"');
    if (idx === -1) return -1;
    let i = idx + '"message"'.length;
    while (i < raw.length && /\s/.test(raw[i] ?? "")) i++;
    if (raw[i] !== ":") return -1;
    i++;
    while (i < raw.length && /\s/.test(raw[i] ?? "")) i++;
    return raw[i] === '"' ? i + 1 : -1;
  }
}

export class LocalCascadeAdapter implements DialogueAdapter {
  readonly id = "local_cascade" as const;
  private readonly boardTool: ConnectedBoardTool;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(
    private readonly deps: {
      sessions: SessionRepo;
      messages: MessageRepo;
      ops: WhiteboardRepo;
      quiz: QuizRepo;
      studyStats: StudyStatsRepo;
      srs?: SrsRepo;
      profiles?: ProfileRepo;
      preferences?: PreferencesRepo;
      settings: { get: () => import("@local-live-tutor/shared").AppSettings };
      registry: ProviderRegistry;
      latency?: LatencyRecorder;
      tutoring?: TutoringService;
    },
  ) {
    this.boardTool = new ConnectedBoardTool(deps.ops);
  }

  async startSession(
    sessionId: string,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void> {
    const { provider } = await this.deps.registry.resolve();
    await emit({
      type: "session.started",
      sessionId,
      providerId: this.id,
      model: provider.model,
      timestamp: Date.now(),
    });
  }

  async sendTurn(
    input: DialogueTurnInput,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void> {
    const timer = new TurnLatencyTimer(input.turnId, input.sessionId, "message");
    const session = this.deps.sessions.getById(input.sessionId);
    if (!session) throw Errors.notFound("Session");

    // Reopen idle-paused sessions automatically when the student resumes.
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

    const controller = new AbortController();
    this.activeControllers.set(input.turnId, controller);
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

    try {
      const studentMessage = timer.measureSync("dbPersistMs", () =>
        this.deps.messages.create({
          id: crypto.randomUUID(),
          sessionId: input.sessionId,
          role: "student",
          content: input.content,
          inputType: input.inputSource === "text" ? "text" : "voice",
        }),
      );

      // Conversational finish ("I'm done / wrap up"): run end-of-lesson ritual.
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
            model: recap.model,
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

      const { provider } = await timer.measureAsync("providerResolveMs", () =>
        this.deps.registry.resolve(),
      );
      const settings = this.deps.settings.get();
      const profile = session.profileId ? this.deps.profiles?.getById(session.profileId) : undefined;
      const persona = session.persona ?? profile?.defaultPersona ?? settings.tutorPersona;
      // Follow the student's language when the lesson is in auto mode; a
      // language the student picked for this lesson stays pinned.
      const languageAuto = session.languageAuto ?? !session.language;
      const detectedLanguage = detectLessonLanguage(input.content);
      const language = languageAuto
        ? (detectedLanguage ?? session.language ?? profile?.defaultLanguage ?? settings.lessonLanguage)
        : (session.language ?? profile?.defaultLanguage ?? settings.lessonLanguage);

      const wantsDirectExplanation =
        input.forceDirectAnswer ||
        /\b(explain|explain it|explain this|teach me|walk me through|break it down|i don'?t (get|understand) (it|this)|help me understand)\b/i.test(
          input.content,
        );
      const explainDirective =
        "\n\n(The student EXPLICITLY asked for an explanation — start teaching NOW, no probing, no \"what do you know\". Teach in natural conversational beats and chalk the core idea, then check in.)";
      const lastTutorMessage = this.deps.messages.lastTutorMessage(input.sessionId);
      const tutorEcho = isTutorEchoTurn(input.content, lastTutorMessage?.content);
      const newProblem = !tutorEcho && isNewProblemStatement(input.content);
      const strongReset =
        !tutorEcho &&
        shouldOpenNewSection(
          input.content,
          session.extractedProblem,
          boardHasProblemHeader(this.deps.ops.listBySession(input.sessionId, 500)),
        );
      const problemDirective =
        newProblem && strongReset
          ? "\n\n(A NEW TOPIC JUST STARTED: the problem/request is being chalked on the board — do NOT re-chalk it yourself. Begin teaching it conversationally, one beat at a time.)"
          : "";

      const { messages } = timer.measureSync("contextBuildMs", () => {
        const recentQuiz = this.deps.quiz.recentBySession(input.sessionId, 5);
        const hintsTaken = this.deps.messages
          .listBySession(input.sessionId)
          .filter((m) => m.role === "student" && (m.hintLevel ?? 0) > 0).length;
        const adaptation = computeAdaptation(recentQuiz, hintsTaken);
        const prefs =
          this.deps.preferences?.list(session.profileId).map((p) => p.text).slice(0, 20) ?? [];

        const systemPrompt = buildSystemPrompt({
          subject: session.subject,
          gradeLevel: session.gradeLevel,
          helpLevel: session.helpLevel,
          mode: session.mode,
          maxHintLevel: input.forceDirectAnswer ? 5 : 3,
          persona,
          language,
          adaptation,
          adaptive: settings.adaptivePersona,
          studentPreferences: prefs,
        });

        const recentOps = this.deps.ops
          .listBySession(input.sessionId)
          .slice(-12)
          .map((op) => ({ type: op.type, payload: op.payload }));
        const boardSnapshot = this.deps.ops.getSnapshot(input.sessionId);
        const boardState = describeBoard(recentOps);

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
          returnedAfterAbsence: input.returnedAfterAbsence,
        });

        const historyRows = this.deps.messages
          .listBySession(input.sessionId)
          .filter((m) => m.id !== studentMessage.id && m.role !== "system");
        const { turns } = selectHistory(
          historyRows.map((m) => ({
            role: m.role === "tutor" ? ("tutor" as const) : ("student" as const),
            content:
              m.role === "tutor" && m.quiz
                ? `${m.content}\n[Quiz question you asked: "${m.quiz.question}"${m.quiz.choices?.length ? ` — choices: ${m.quiz.choices.join(" | ")}` : ""}; correct answer: "${m.quiz.answer}"]`
                : m.content,
          })),
        );
        const historyMsgs: ChatMessage[] = turns.map((t) => ({
          role: t.role === "tutor" ? "assistant" : "user",
          content: t.content,
        }));

        const userContent =
          (input.forceDirectAnswer
            ? `${input.content}\n\n(The student explicitly requests a direct explanation with reasoning.)`
            : wantsDirectExplanation
              ? `${input.content}${explainDirective}`
              : input.content) + problemDirective + languageDirective(language);

        return {
          messages: [
            { role: "system", content: systemPrompt },
            { role: "system", content: contextPack },
            ...historyMsgs,
            { role: "user", content: userContent },
          ] as ChatMessage[],
        };
      });

      const msgExtractor = new StreamingMessageTextExtractor();
      const planExtractor = new BoardPlanExtractor();
      let raw = "";
      let sentenceIndex = 0;
      let streamedOpsCount = 0;

      // Echo student's words + new-problem header concurrently via ConnectedBoardTool
      // (never echo the tutor's own speaker output back as "You: …").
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
      if (newProblem && strongReset) {
        const problemText = extractProblemText(input.content);
        openingOps.push(
          {
            type: "write",
            payload: { x: 40, y: 60, text: "─── New problem ───", kind: "fact" },
          },
          {
            type: "write",
            payload: { x: 40, y: 60, text: `Problem: ${problemText}`, kind: "question" },
          },
        );
      }
      const echoPlan: BoardPlan = {
        planId: `echo-${input.turnId}`,
        turnId: input.turnId,
        rationale: "Echo student message",
        operations: openingOps,
      };
      void this.boardTool.dispatchPlan(input.sessionId, echoPlan, emit, { actor: "student" });

      const llmTiming = timer.startLlmStream();
      for await (const delta of provider.streamChat({
        messages,
        forceJson: true,
        temperature: 0.7,
        signal: linkedSignal,
      })) {
        if (linkedSignal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        llmTiming.markFirstToken();
        raw += delta;

        const { newText, sentences } = msgExtractor.push(delta);
        if (newText) {
          await emit({
            type: "tutor.delta",
            turnId: input.turnId,
            generationId: input.generationId,
            text: newText,
            timestamp: Date.now(),
          });
        }
        for (const s of sentences) {
          await emit({
            type: "tutor.sentence",
            turnId: input.turnId,
            generationId: input.generationId,
            text: s,
            sentenceIndex: sentenceIndex++,
            timestamp: Date.now(),
          });
        }

        // Concurrent board planning while speech streams!
        const streamedOps = planExtractor.push(delta);
        if (streamedOps.length > 0) {
          streamedOpsCount += streamedOps.length;
          const plan: BoardPlan = {
            planId: `stream-${input.turnId}-${streamedOpsCount}`,
            turnId: input.turnId,
            rationale: "Concurrent streamed board operations",
            operations: streamedOps,
          };
          void this.boardTool.dispatchPlan(input.sessionId, plan, emit, { actor: "tutor" });
        }
      }
      // Empty stream (free models occasionally return no content, more often
      // on non-English output): one non-streaming retry before the fallback.
      if (!raw.trim()) {
        try {
          const response = await provider.chat({
            messages,
            forceJson: true,
            temperature: 0.5,
            signal: linkedSignal,
          });
          raw = response.content;
          if (raw.trim()) {
            await emit({
              type: "tutor.delta",
              turnId: input.turnId,
              generationId: input.generationId,
              text: raw,
              timestamp: Date.now(),
            });
            const { sentences } = msgExtractor.push(raw);
            for (const s of sentences) {
              await emit({
                type: "tutor.sentence",
                turnId: input.turnId,
                generationId: input.generationId,
                text: s,
                sentenceIndex: sentenceIndex++,
                timestamp: Date.now(),
              });
            }
          }
        } catch {
          // Keep the empty raw — the schema fallback below handles it safely.
        }
      }
      llmTiming.finish();

      const tail = msgExtractor.flush();
      if (tail) {
        await emit({
          type: "tutor.sentence",
          turnId: input.turnId,
          generationId: input.generationId,
          text: tail,
          sentenceIndex: sentenceIndex++,
          timestamp: Date.now(),
        });
      }

      // Validate / repair full JSON response
      let { structured, fellBackToText } = await timer.measureAsync("validationRepairMs", async () => {
        const candidate = tryParseJsonObject(raw) ?? {};
        const strict = tutorResponseSchema.safeParse(candidate);
        if (strict.success) return { structured: strict.data, fellBackToText: false };
        const lenient = tutorRepairSchema.safeParse(candidate);
        if (lenient.success) {
          return {
            structured: tutorResponseSchema.parse({
              response_type: "question",
              hint_level: 0,
              should_draw: false,
              whiteboard_operations: [],
              answer_revealed: false,
              ...lenient.data,
            }),
            fellBackToText: false,
          };
        }
        const parsedMsg = typeof candidate.message === "string" ? candidate.message.trim() : "";
        const fallbackMsg =
          parsedMsg ||
          raw.replace(/```(?:json)?/gi, "").trim().slice(0, 2000) ||
          "I had trouble formatting that response. Could you repeat what you tried?";
        const fallback: TutorResponse = tutorResponseSchema.parse({
          message: fallbackMsg,
          response_type: "hint",
          hint_level: 1,
          should_draw: false,
          whiteboard_operations: [],
          answer_revealed: false,
        });
        return { structured: fallback, fellBackToText: true };
      });
      const sanitized = { ...structured, message: stripBoardRefusal(structured.message) };

      structured = sanitized;

      // If no ops were streamed incrementally (e.g. repair or non-standard key order), dispatch remaining ops now
      if (streamedOpsCount === 0 && structured.whiteboard_operations.length > 0) {
        const validOps = structured.whiteboard_operations
          .filter((op) => op.type !== "clear_region")
          .map((op) => {
            const parsed = whiteboardOpSchema.safeParse(op);
            if (!parsed.success) return null;
            const payload = { ...(parsed.data.payload as Record<string, unknown>) };
            if ((parsed.data.type === "write" || parsed.data.type === "draw_equation") && !payload.kind) {
              payload.kind = inferChalkKind(String(payload.text ?? payload.latex ?? ""));
            }
            return { type: parsed.data.type as WhiteboardOpType, payload };
          })
          .filter((x): x is { type: WhiteboardOpType; payload: Record<string, unknown> } => x !== null);

        if (validOps.length > 0) {
          await this.boardTool.dispatchPlan(
            input.sessionId,
            {
              planId: `final-${input.turnId}`,
              turnId: input.turnId,
              rationale: "Validated turn board operations",
              operations: validOps,
            },
            emit,
            { actor: "tutor" },
          );
        }
      }

      // Evaluate pending quiz grading + XP + SRS + deterministic board guarantees
      const quizOutcome = processTurnQuizEffects({
        session,
        studentContent: input.content,
        structured,
        messages: this.deps.messages,
        quiz: this.deps.quiz,
        studyStats: this.deps.studyStats,
        srs: this.deps.srs,
      });

      const deterministicOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> = [];
      if (structured.quiz) {
        const alreadyOps = structured.whiteboard_operations.map((op) => ({
          type: op.type as WhiteboardOpType,
          payload: (op.payload ?? {}) as Record<string, unknown>,
        }));
        const quizOp = buildQuizChalkOp(structured.quiz, alreadyOps);
        if (quizOp) deterministicOps.push(quizOp);
      }
      if (structured.quiz_grading) {
        deterministicOps.push(buildVerdictOp(structured.quiz_grading));
      }
      // Teacher-style visuals: the model's own image_request is honoured first
      // (it knows which diagram the current explanation needs).
      if (structured.image_request) {
        const requested = await timer.measureAsync("imageResolveMs", () =>
          buildIllustrationOp(
            structured.image_request,
            structured.message,
            language,
            session.extractedProblem ?? session.title,
          ),
        );
        if (requested) deterministicOps.push(requested);
      }
      const hasImage = deterministicOps.some((op) => op.type === "image");
      if (!hasImage && newProblem && strongReset) {
        const illo = await timer.measureAsync("imageResolveMs", () =>
          buildIllustrationOp(
            extractProblemText(input.content),
            structured.message,
            language,
            session.extractedProblem ?? extractProblemText(input.content),
          ),
        );
        if (illo) deterministicOps.push(illo);
      } else if (
        !hasImage &&
        streamedOpsCount === 0 &&
        structured.whiteboard_operations.length === 0 &&
        structured.response_type === "explanation"
      ) {
        const illo = await timer.measureAsync("imageResolveMs", () =>
          buildIllustrationOp(
            session.extractedProblem ?? session.title,
            structured.message,
            language,
            session.extractedProblem ?? session.title,
          ),
        );
        if (illo) deterministicOps.push(illo);
      }

      // The tutor explained something real but wrote nothing: chalk the key
      // sentences ourselves so speech and board never drift apart.
      const existingForChalk = [
        ...structured.whiteboard_operations.map((op) => ({
          type: op.type,
          payload: (op.payload ?? {}) as Record<string, unknown>,
        })),
        ...deterministicOps,
      ];
      if (!existingForChalk.some(isTutorChalkOp)) {
        deterministicOps.push(...buildExplanationChalkOps(structured.message, existingForChalk));
      }

      if (deterministicOps.length > 0) {
        await this.boardTool.dispatchPlan(
          input.sessionId,
          {
            planId: `guarantees-${input.turnId}`,
            turnId: input.turnId,
            rationale: "Deterministic quiz/verdict/illustration guarantees",
            operations: deterministicOps,
          },
          emit,
          { actor: "tutor" },
        );
      }

      // Phase 4: Completion only after all board plans receive acknowledgement!
      const boardState = await this.boardTool.awaitTurnCompletion(input.turnId);
      const failureNotes = boardState.failures
        .map((f) => f.clarificationPrompt ?? f.message)
        .filter(Boolean);
      const finalTutorContent =
        failureNotes.length > 0
          ? `${structured.message}\n\n${failureNotes.join(" ")}`
          : structured.message;

      const tutorMessage = timer.measureSync("dbPersistMs", () =>
        this.deps.messages.create({
          id: crypto.randomUUID(),
          sessionId: input.sessionId,
          role: "tutor",
          content: finalTutorContent,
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
      if (structured.flashcards && structured.flashcards.length > 0) {
        this.deps.srs?.upsertMany(session.profileId, structured.flashcards);
      }
      if (quizOutcome.answeringQuiz && structured.quiz_grading && quizOutcome.pendingQuiz) {
        this.deps.quiz.linkMessage(tutorMessage.id, input.sessionId, quizOutcome.pendingQuiz.question);
      }

      const updatedSession = timer.measureSync("dbPersistMs", () =>
        updateSessionFromTurn({
          sessions: this.deps.sessions,
          session,
          structured,
          quizOutcome,
          problemText: newProblem && strongReset ? extractProblemText(input.content) : undefined,
          language,
          languageAuto,
        }),
      );

      const latency = timer.finalize({
        provider: provider.id,
        model: provider.model,
        fellBackToText,
      });
      this.deps.latency?.record(latency);

      const lastAck = boardState.acks.filter((a) => a.ok).at(-1);
      await emit({
        type: "turn.completed",
        completion: {
          turnId: input.turnId,
          generationId: input.generationId,
          providerId: this.id,
          model: provider.model,
          studentMessage,
          tutorMessage,
          whiteboardOps: boardState.appliedOps,
          boardAck: lastAck,
          fellBackToText,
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
      await emit({
        type: "turn.error",
        turnId: input.turnId,
        code: "internal_error",
        message: err instanceof Error ? err.message : "Dialogue turn failed",
        recoverable: true,
        timestamp: Date.now(),
      });
    } finally {
      this.activeControllers.delete(input.turnId);
    }
  }

  async cancelTurn(turnId: string, _reason: string): Promise<void> {
    const ctrl = this.activeControllers.get(turnId);
    if (ctrl) {
      ctrl.abort();
      this.activeControllers.delete(turnId);
    }
  }

  async closeSession(_sessionId: string): Promise<void> {
    // Stateless per-turn HTTP/SSE cascade
  }

  async healthCheck(): Promise<{ available: boolean; model?: string; detail?: string }> {
    const health = await this.deps.registry.health();
    return {
      available: health.available,
      model: health.models?.[0]?.name,
      detail: health.detail,
    };
  }
}
