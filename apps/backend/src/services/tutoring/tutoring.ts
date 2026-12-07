/**
 * Tutoring orchestration (PRD §5.3, §8, §9).
 *
 * Pipeline per student message:
 *   build context → stream response (forwarding deltas) → validate against the
 *   strict schema → one structured repair attempt → plain-text fallback →
 *   persist message + validated whiteboard ops → update session goal.
 * The session never crashes on invalid model output.
 */
import {
  warmupRequest,
  buildContextPack,
  buildSystemPrompt,
  describeBoard,
  detectLessonLanguage,
  inferChalkKind,
  languageDirective,
  RECAP_REQUEST,
  selectHistory,
  studentMessageSchema,
  tutorRepairSchema,
  tutorResponseSchema,
  isWritingAssistanceRequest,
  analyzeWriting,
  WRITING_COACH_PROMPT,
  assessReasoning,
  assessTeachBack,
  type TeachBackAssessment,
  classifyAnswerSupport,
  effectiveExplanationLevel,
  interactionContextLine,
  isUnderstandingClaim,
  judgeVerification,
  type InteractiveSpec,
  verifierForLevel,
  type UnderstandingLevel,
  conceptIdFor,
  detectMisconceptions,
  hasRecurringMisconception,
  mergeDiagnoses,
  whiteboardOpSchema,
  type BadgeId,
  type ExtractionResult,
  type LessonDecision,
  type LessonLanguage,
  type ReasoningAssessment,
  type LessonPlanSnapshot,
  type Message,
  type PersonaAdaptation,
  type QualityReport,
  type StudyStats,
  type TurnLatencyMetrics,
  type UpdateSessionInput,
  type Session,
  type StudentMessageInput,
  type TutorPersona,
  type TutorResponse,
  type TutorVoice,
  type WhiteboardOpType,
  type WhiteboardOperation,
  type Subject,
  type GradeLevel,
  type HelpLevel,
  type SessionMode,
  type ResponseType,
  visualFitsLesson,
} from "@local-live-tutor/shared";
import { getSubjectAdapter, type SubjectContext } from "./subjectAdapters.js";
import { isDelayedRecall } from "../../db/repos/learner.js";

import { Errors } from "../../errors.js";
import type { MessageRepo, SessionRepo } from "../../db/repos/session.js";
import type { ProfileRepo } from "../../db/repos/profiles.js";
import type { QuizRepo } from "../../db/repos/quiz.js";
import type { StudyStatsRepo } from "../../db/repos/studyStats.js";
import type { SrsRepo } from "../../db/repos/srs.js";
import type { WhiteboardRepo } from "../../db/repos/whiteboard.js";
import type { ProviderRegistry } from "../llm/registry.js";
import type { ChatMessage, LLMProvider } from "../llm/types.js";
import { tryParseJsonObject } from "./json.js";
import {
  parseTutorResponseCandidate,
  runQualityGate,
  safeQualityFallback,
} from "./qualityGate.js";
import type { LessonOrchestrator } from "./orchestrator.js";
import type { DocumentCache } from "../documents/documentCache.js";
import type { LearnerRepo } from "../../db/repos/learner.js";
import { computeAdaptation } from "./adaptive.js";
import { LatencyRecorder, TurnLatencyTimer } from "../metrics/latency.js";
import {
  boardHasProblemHeader,
  buildExplanationChalkOps,
  buildIllustrationOp as buildIllustrationOpShared,
  isTutorChalkOp,
  isTutorEchoTurn,
  stripBoardRefusal,
  shouldOpenNewSection,
  shouldStartNewProblemSection,
} from "./turnEffects.js";

/** XP awards (ADR-0006 gamification). */
const XP_CORRECT_QUIZ = 10;
const XP_PARTICIPATION = 2;

/**
 * Deterministic fallback grader: when the model omits "quiz_grading" for a
 * pending quiz, compare the student's answer with the quiz answer directly.
 * Token-overlap match so close variants ("sunlight energy", "the Sun's light")
 * count as correct; participation XP otherwise.
 */
function fallbackGrade(
  quiz: { question: string; answer: string },
  studentAnswer: string,
): { correct: boolean; feedback: string } | undefined {
  const expected = quiz.answer.toLowerCase().trim();
  const given = studentAnswer.toLowerCase().trim();
  if (!expected || !given) return undefined;
  const expectedTokens = new Set(expected.split(/\W+/).filter((t) => t.length > 2));
  const givenTokens = new Set(given.split(/\W+/));
  const hits = [...expectedTokens].filter((t) => givenTokens.has(t)).length;
  const correct = expectedTokens.size > 0 && hits / expectedTokens.size >= 0.5;
  return {
    correct,
    feedback: correct
      ? `Matched the expected answer ("${quiz.answer}").`
      : `The expected answer was "${quiz.answer}".`,
  };
}

/**
 * True when the student's message is a new request (hint, explanation,
 * flashcards, next question…) rather than the quiz answer — those must not
 * consume the pending quiz.
 */
function answerIsNewRequest(quiz: { question: string }, content: string): boolean {
  const c = content.toLowerCase();
  return /\b(hint|explain|flashcard|summar|recap|next question|another question|i don't know|skip)\b/.test(c);
}

/**
 * New-problem detection (user bug: "I don't see the question appear on the
 * blackboard when I say let's solve (the question)", and "the previous
 * explanation comes along"). When the student names a NEW thing to work on,
 * the board is cleared deterministically and the problem is chalked verbatim —
 * this must never be trusted to the model.
 */
const NEW_PROBLEM_PATTERNS: RegExp[] = [
  /\b(let'?s|let us)\s+(solve|do|learn|study|work on|tackle|practice|go over|review|start|try)\b/i,
  /\b(help me (with|solve|understand)|teach me|explain (to )?me|i want to learn|i need help with|can you (solve|explain|teach|help))\b/i,
  /\b(solve|simplify|calculate|evaluate|factor(?:i[sz]e)?|derive|prove|convert|translate|conjugate)\b/i,
  /\b(what is|what'?s|what are|why (does|do|is|are)|how (does|do|can)|define|describe)\b/i,
];

export function isNewProblemStatement(content: string): boolean {
  const c = content.trim();
  if (c.length < 3 || c.length > 500) return false;
  // Continuation / social speech is never a new problem.
  if (
    /^(yes|no|ok(ay)?|sure|go on|continue|next|i don'?t know|idk|i'?m done|i am done|done|thanks|thank you|that'?s all)\b/i.test(
      c,
    )
  ) {
    return false;
  }
  return NEW_PROBLEM_PATTERNS.some((re) => re.test(c));
}

/**
 * Strips conversational scaffolding ("let's solve", "teach me", "can you…")
 * so the chalked question is the problem itself, not the command around it.
 */
function extractProblemText(content: string): string {
  const stripped = content
    .replace(/^\s*(ok(ay)?[,\s]*)?(hey|hi|hello)[,\s]*/i, "")
    .replace(
      /^\s*(can you|could you|please|i want to|i would like to|let'?s|let us|help me (with|to)?|teach me|explain (to me)?|i need help with)\s+/i,
      "",
    )
    .replace(
      /^\s*(solve|do|learn|study|work on|tackle|practice|go over|review|start with|about|on)\s+/i,
      "",
    )
    .replace(/\s*(please|now)[\s.!?]*$/i, "")
    .trim();
  return (stripped.length >= 2 ? stripped : content.trim()).slice(0, 300);
}

/**
 * Async illustration for the CURRENT topic (user spec §6–§11): a REAL
 * educational image from Wikipedia/Wikimedia Commons when one exists, a
 * generated illustration otherwise. The image is part of the explanation,
 * not decoration — it is fetched from the internet, carries its source
 * credit, and is large enough to actually study.
 */
async function buildIllustrationOp(
  topic: string | undefined,
  message: string,
  language?: string,
  expectedTopic?: string,
): Promise<{ type: "image"; payload: { url: string; x: number; y: number; w: number; label: string; credit?: string } } | null> {
  return buildIllustrationOpShared(topic, message, language, expectedTopic);
}

/**
 * Deterministic verdict chalk (user spec: incorrect answers must STAY on the
 * board, clearly marked, with both attempts visible). Injects a ✓/✗ line
 * under the student's echoed attempt — right/wrong is a server-side fact
 * (grading), never trusted to the model's chalk.
 */
function buildVerdictOp(
  grading: { correct: boolean; feedback: string },
): { type: "write"; payload: { x: number; y: number; text: string; kind: "answer" } } {
  const feedback = grading.feedback.replace(/\s+/g, " ").trim().slice(0, 180);
  return {
    type: "write",
    payload: {
      x: 40,
      y: 60,
      kind: "answer",
      text: grading.correct
        ? `✓ Correct — ${feedback}`
        : `✗ Not quite — try again. ${feedback}`,
    },
  };
}

/**
 * Deterministic question chalk (user bug: quiz questions were sometimes only
 * spoken, never on the board). Injects a write op when the model failed to
 * chalk the quiz question it just posed.
 */
function buildQuizChalkOp(
  quiz: { question: string },
  existingOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }>,
): { type: "write"; payload: { x: number; y: number; text: string; kind: "question" } } | null {
  const probe = quiz.question.replace(/\s+/g, " ").trim().slice(0, 40).toLowerCase();
  if (probe.length < 4) return null;
  const alreadyChalked = existingOps.some(
    (op) =>
      (op.type === "write" || op.type === "draw_equation") &&
      String(op.payload.text ?? op.payload.latex ?? "")
        .toLowerCase()
        .includes(probe),
  );
  if (alreadyChalked) return null;
  return {
    type: "write",
    payload: { x: 40, y: 60, text: `Quiz: ${quiz.question.slice(0, 280)}`, kind: "question" },
  };
}

const MAX_HINT_LEVELS: Record<Session["helpLevel"], number> = {
  socratic: 3,
  hints: 3,
  step_by_step: 4,
  direct: 5,
};

export type TutorTurnResult = {
  studentMessage: Message;
  tutorMessage: Message;
  whiteboardOps: WhiteboardOperation[];
  /** Phase 16: the six-axis assessment of the student's own explanation. */
  teachBack?: TeachBackAssessment;
  provider: string;
  model: string;
  fellBackToText: boolean;
  /** XP awarded this turn (gamification, ADR-0006). */
  xpAwarded?: number;
  /** Fresh session state after XP/quiz updates. */
  session?: Session;
  /** Cumulative study stats after this turn (ADR-0007), when stats moved. */
  stats?: StudyStats;
  /** Badges newly unlocked by this turn (ADR-0007). */
  newBadges?: BadgeId[];
  /** Stage-level server latency measurements (Phase 0). */
  latency?: TurnLatencyMetrics;
  /** Ten-point pre-response quality report for this turn. */
  quality?: QualityReport;
  /** Lesson plan position after this turn (Phase 1 orchestration). */
  lesson?: LessonPlanSnapshot;
  /** The action the orchestrator chose for this turn. */
  decision?: LessonDecision;
  /** Phase 7: how the student's answer scored on the oral reasoning rubric. */
  reasoning?: ReasoningAssessment;
};

export class TutoringService {
  /** Stashed result of the most recent recapLesson() (conversational finish). */
  private lastRecapResult: TutorTurnResult | null = null;

  constructor(
    private readonly deps: {
      sessions: SessionRepo;
      messages: MessageRepo;
      ops: WhiteboardRepo;
      quiz: QuizRepo;
      studyStats: StudyStatsRepo;
      registry: ProviderRegistry;
      allowFallback: () => boolean;
      /** App settings (persona + voice live here, user spec). */
      settings: { get: () => import("@local-live-tutor/shared").AppSettings };
      /** Student profiles (roadmap): per-profile defaults + ownership. */
      profiles?: ProfileRepo;
      /** Spaced repetition (roadmap): flashcard scheduling per profile. */
      srs?: SrsRepo;
      /** Engagement events (parent view): quiet/resume pattern records. */
      engagement?: {
        record: (input: import("@local-live-tutor/shared").EngagementEventInput) => unknown;
      };
      /** Student Tutoring Profile (self-improving personalization). */
      preferences?: import("../../db/repos/preferences.js").PreferencesRepo;
      /** Stage-level latency recorder (Phase 0). */
      latency?: LatencyRecorder;
      /** Teaching orchestrator + plan (Phase 1). */
      lesson: LessonOrchestrator;
      /** Structured-document cache for the prompt brief (Phase 2). */
      documentCache?: DocumentCache;
      /** Learner model: evidence, misconceptions, mastery (Phase 4). */
      learner?: LearnerRepo;
    },
  ) {}

  /**
   * Effective persona/voice/language for a session (roadmap: per-session
   * memory + profiles). Precedence: what the board pill saved onto the
   * session → the owning profile's defaults → the app-wide settings.
   */
  private effectiveLessonStyle(session: Session): {
    persona: TutorPersona;
    voice: TutorVoice;
    language: LessonLanguage;
  } {
    const app = this.deps.settings.get();
    const profile = session.profileId ? this.deps.profiles?.getById(session.profileId) : undefined;
    return {
      persona:
        session.persona ?? profile?.defaultPersona ?? app.tutorPersona,
      voice: session.voice ?? profile?.defaultVoice ?? app.tutorVoice,
      language: session.language ?? profile?.defaultLanguage ?? app.lessonLanguage,
    };
  }

  /** The adaptive overlay state for the session's very next turn. */
  private currentAdaptation(sessionId: string): PersonaAdaptation {
    const hintsTaken = this.deps.messages
      .listBySession(sessionId)
      .filter((m) => m.role === "student" && (m.hintLevel ?? 0) > 0).length;
    const quiz = this.deps.quiz.recentBySession(sessionId, 5);
    return computeAdaptation(quiz, hintsTaken);
  }

  /**
   * Student Tutoring Profile (self-improving personalization): the saved
   * preference lines for the session's owning profile, injected into every
   * system prompt so the tutor teaches THIS student's way across sessions
   * (spec §9, §12). Core instructions are untouched — this only adds the
   * personalization block.
   */
  private studentPreferences(session: Session): string[] {
    const repo = this.deps.preferences;
    if (!repo) return [];
    try {
      return repo
        .list(session.profileId)
        .map((p) => p.text)
        .slice(0, 20);
    } catch {
      return []; // personalization must never break a lesson
    }
  }

  /**
   * Repeated-behavior signals (spec §8): count the student's recurring asks.
   * Patterns NEVER change behavior by themselves — crossing the threshold
   * only makes them confirmable in the UI, and the student decides.
   */
  private trackPatterns(session: Session, content: string): void {
    const repo = this.deps.preferences;
    if (!repo) return;
    try {
      if (/\b(hint|give me a hint|help me|stuck)\b/i.test(content)) {
        repo.bumpPattern(session.profileId, "hints");
      }
      if (/\b(simpler|simplify|don'?t understand|too (hard|complex)|easier|explain that (again|differently))\b/i.test(content)) {
        repo.bumpPattern(session.profileId, "simplify");
      }
    } catch {
      // Pattern tracking is best-effort telemetry.
    }
  }

  private async requireSession(sessionId: string): Promise<Session> {
    const session = this.deps.sessions.getById(sessionId);
    if (!session) throw Errors.notFound("Session");
    return session;
  }

  private historyTurns(sessionId: string, excludeMessageId?: string): ChatMessage[] {
    const history = this.deps.messages.listBySession(sessionId);
    return history
      .filter((m) => m.id !== excludeMessageId && m.role !== "system")
      .map((m) => ({
        role: m.role === "tutor" ? ("assistant" as const) : ("user" as const),
        // Quiz questions ride along in the history so the model can grade the
        // student's reply against the exact question it asked.
        content:
          m.role === "tutor" && m.quiz
            ? `${m.content}\n[Quiz question you asked: "${m.quiz.question}"${m.quiz.choices?.length ? ` — choices: ${m.quiz.choices.join(" | ")}` : ""}; correct answer: "${m.quiz.answer}"]`
            : m.content,
      }));
  }

  private sessionContextPack(
    session: Session,
    recentOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }>,
    returnedAfterAbsence = false,
  ): string {
    // Board-awareness (ADR-0009 + Phase 4): provide both human-readable chalk
    // summary AND the current structured board snapshot with stable objectIds.
    const boardState = describeBoard(recentOps);
    const boardSnapshot = this.deps.ops.getSnapshot(session.id);
    return buildContextPack({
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
      // Phase 2: what the uploaded document contains and where.
      documentBrief: this.deps.documentCache?.brief(session),
      // Phase 4: what this student already understands and keeps getting wrong.
      learnerBrief:
        this.deps.learner &&
        this.deps.learner.brief(
          session.profileId ?? this.deps.profiles?.getCurrent() ?? "local",
        ),
      // Warm re-entry (user spec): after an absence the tutor's FIRST
      // sentence recaps the last board step so the student re-enters oriented.
      returnedAfterAbsence,
    });
  }

  private maxHintLevel(session: Session, forceDirect: boolean): number {
    return forceDirect ? 5 : MAX_HINT_LEVELS[session.helpLevel];
  }

  /**
   * Validates raw model output; on failure attempts one structured repair;
   * on repeated failure returns a safe text-only response (PRD §9).
   */
  private async validateOrRepair(
    provider: LLMProvider,
    baseMessages: ChatMessage[],
    raw: string,
    previousHintLevel: number,
  ): Promise<{ structured: TutorResponse; raw: string; fellBackToText: boolean }> {
    const attempt = (candidate: Record<string, unknown>) =>
      parseTutorResponseCandidate(candidate, previousHintLevel);

    const parsed = attempt(tryParseJsonObject(raw) ?? {});
    if (parsed) return { structured: parsed, raw, fellBackToText: false };

    // One structured repair request (PRD §9 step 1).
    try {
      const repair = await provider.chat({
        forceJson: true,
        temperature: 0,
        messages: [
          ...baseMessages,
          { role: "assistant", content: raw.slice(0, 4000) },
          {
            role: "user",
            content:
              "Your previous reply was not valid JSON matching the required schema. Respond again with ONLY the corrected JSON object.",
          },
        ],
      });
      const repaired = attempt(tryParseJsonObject(repair.content) ?? {});
      if (repaired) return { structured: repaired, raw: repair.content, fellBackToText: false };
    } catch {
      // Repair failed; fall through to text fallback.
    }

    // Fallback: display the text response without whiteboard operations
    // (PRD §9 step 2). Never crash the session (step 4).
    const parsedMsg = tryParseJsonObject(raw)?.message;
    const text =
      typeof parsedMsg === "string" && parsedMsg.trim().length > 0
        ? parsedMsg.trim()
        : raw.replace(/```(?:json)?/gi, "").trim();
    const structured = tutorResponseSchema.parse({
      message: text.length > 0
        ? text.slice(0, 2000)
        : "I had trouble formatting my last response. Could you rephrase what you tried?",
      response_type: "hint",
      hint_level: Math.min(previousHintLevel + 1, 5),
      should_draw: false,
      whiteboard_operations: [],
      answer_revealed: false,
    });
    return { structured, raw: text, fellBackToText: true };
  }

  /** Validates and filters tutor whiteboard ops; invalid ops are dropped (logged).
   *  Also stamps the chalk content kind (user spec: color-coded board): the
   *  model's own "kind" wins; otherwise it is inferred deterministically from
   *  the text so colors stay correct even when free models omit the field. */
  private extractValidOps(
    ops: Array<{ type: string; payload: Record<string, unknown> }>,
    session?: { id?: string; title?: string | null },
  ): Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> {
    // What this turn is actually about: the lesson's own words. A visual that
    // does not belong to them is dropped, and the tutor teaches without it.
    let lessonText = session?.title ?? "";
    if (session?.id) {
      try {
        const snapshot = this.deps.lesson.snapshot(session.id);
        lessonText = [snapshot.current?.concept, snapshot.current?.title, lessonText]
          .filter((value): value is string => Boolean(value))
          .join(" ");
      } catch {
        // No lesson state yet: the title is what we know.
      }
    }
    const valid: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> = [];
    for (const op of ops) {
      // Append-only board (user spec): the model must never be able to erase
      // the session record — clear_region is reserved for the explicit Clear
      // orb and the end-of-lesson ritual, both constructed server-side.
      if (op.type === "clear_region") continue;
      const result = whiteboardOpSchema.safeParse(op);
      if (result.success && result.data.type === "create_visual") {
        const assetId = String((result.data.payload as Record<string, unknown>).id ?? "");
        const fit = visualFitsLesson(assetId, lessonText);
        if (!fit.fits) continue;
      }
      if (result.success) {
        const payload = { ...(result.data.payload as Record<string, unknown>) };
        if (
          (result.data.type === "write" || result.data.type === "draw_equation") &&
          !payload.kind
        ) {
          payload.kind = inferChalkKind(
            String(payload.text ?? payload.latex ?? ""),
          );
        }
        valid.push({ type: result.data.type, payload });
      }
    }
    return valid;
  }

  async handleStudentMessage(
    sessionId: string,
    input: StudentMessageInput,
    onToken?: (delta: string) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<TutorTurnResult> {
    const turnId = crypto.randomUUID();
    const timer = new TurnLatencyTimer(turnId, sessionId, "message");
    const parsedInput = studentMessageSchema.parse(input);
    const session = await this.requireSession(sessionId);
    // Idle auto-save (user spec): a "· paused" lesson REOPENS on the next
    // message — the auto-save closed it only for tidiness, and nothing was
    // lost. (Ritual-finished lessons have no "· paused" suffix and stay
    // completed: the student said goodbye.)
    if (session.status === "completed" && !(session.title?.includes("· paused") ?? false)) {
      throw Errors.validation("This session is already completed. Start a new session.");
    }
    if (session.status === "completed" && (session.title?.includes("· paused") ?? false)) {
      const reopened = this.deps.sessions.update(sessionId, {
        status: "active",
        // Drop the "· paused" suffix — the lesson is live again.
        title: (session.title ?? "").replace(/\s*·\s*paused\s*$/, ""),
      });
      if (reopened) {
        session.status = "active";
        session.title = reopened.title ?? session.title;
      }
    }

    const studentMessage = timer.measureSync("dbPersistMs", () =>
      this.deps.messages.create({
        id: crypto.randomUUID(),
        sessionId,
        role: "student",
        content: parsedInput.content,
        inputType: parsedInput.inputType,
      }),
    );

    // Conversational finish (user spec: "there is no need for a Finish button
    // — it should be straightforward when to finish"): the student saying
    // they're done IS the finish command — run the full end-of-lesson ritual
    // (erase → recap card → spoken sign-off → download CTA) as the turn.
    if (
      /\b(i'?m done|i am done|that'?s all (for )?today|i'?m finished|i am finished|finish the lesson|let'?s (wrap|call it)|wrap (it )?up|end (the )?(lesson|session)|that'?s it for today)\b/i.test(
        parsedInput.content,
      )
    ) {
      await this.recapLesson(sessionId);
      const recapResult = this.lastRecapResult;
      this.lastRecapResult = null;
      if (recapResult) {
        return { ...recapResult, studentMessage };
      }
    }

    const { provider } = await timer.measureAsync("providerResolveMs", () =>
      this.deps.registry.resolve(),
    );
    const style = this.effectiveLessonStyle(session);
    // Auto lessons follow the student's language per turn (English, Hindi, …
    // and every language added to detectLessonLanguage later). An explicit
    // pick on the lesson pill keeps its pin.
    const languageAuto = session.languageAuto ?? !session.language;
    const detectedLanguage = detectLessonLanguage(parsedInput.content);
    if (languageAuto && detectedLanguage) {
      style.language = detectedLanguage;
    }

    // Phase 10: explanation depth. An explicit choice is never overridden; with
    // none, the level steps down as explanations fail on this concept.
    const effectiveLevel = effectiveExplanationLevel({
      explicit: session.explanationLevel,
      failures: this.deps.lesson.triedApproaches(
        sessionId,
        session.profileId ?? this.deps.profiles?.getCurrent() ?? "local",
      ).length,
    });

    let writingMode = false;
    const { systemPrompt, contextPack, history } = timer.measureSync("contextBuildMs", () => {
      const sp = buildSystemPrompt({
        subject: session.subject,
        gradeLevel: session.gradeLevel,
        helpLevel: session.helpLevel,
        mode: session.mode,
        maxHintLevel: this.maxHintLevel(session, parsedInput.forceDirectAnswer),
        persona: style.persona,
        language: style.language,
        adaptation: this.currentAdaptation(sessionId),
        adaptive: this.deps.settings.get().adaptivePersona,
        studentPreferences: this.studentPreferences(session),
        customPersonaText: this.deps.settings.get().customPersonaText,
        // Phase 10: wording only; facts, plan and grading stay fixed.
        explanationLevel: effectiveLevel.level,
        explanationTwist: session.explanationTwist,
        teachingStyle: session.teachingStyle,
      });
      const rOps = this.deps.ops
        .listBySession(sessionId)
        .slice(-12)
        .map((op) => ({ type: op.type, payload: op.payload }));
      const cp = this.sessionContextPack(
        session,
        rOps,
        parsedInput.returnedAfterAbsence === true,
      );
      const h = this.historyTurns(sessionId, studentMessage.id);

      // Enhance with subject-specific teaching guidance
      const subjectContext: SubjectContext = {
        subject: session.subject,
        gradeLevel: session.gradeLevel,
        helpLevel: session.helpLevel,
        mode: session.mode,
        extractedProblem: session.extractedProblem,
        currentGoal: session.currentGoal,
        persona: style.persona,
        language: style.language,
        adaptation: this.currentAdaptation(sessionId),
        studentPreferences: this.studentPreferences(session),
      };
      const adapter = getSubjectAdapter(session.subject);
      const enhancedSystemPrompt = adapter.enhanceSystemPrompt(sp, subjectContext);
      const enhancedContextPack = adapter.enhanceContextPack(cp, subjectContext);

      // Writing Assistance Mode (user spec): when the student asks for help
      // with their own writing, the tutor becomes a coach that explains
      // improvements. It never produces rewritten prose for them to paste.
      writingMode = isWritingAssistanceRequest(parsedInput.content);
      const finalSystemPrompt = writingMode
        ? `${enhancedSystemPrompt}\n\n${WRITING_COACH_PROMPT}`
        : enhancedSystemPrompt;

      return {
        systemPrompt: finalSystemPrompt,
        contextPack: enhancedContextPack,
        history: h,
      };
    });

    // Phase 13: if the student just changed an interactive object, its new
    // values are in the context. The server computed them; the model only
    // explains them.
    let contextWithBoard = contextPack;
    const newestOp = this.deps.ops.listBySession(sessionId, 12).at(-1);
    if (newestOp?.type === "interact") {
      const target = String(
        (newestOp.payload as { targetObjectId?: unknown }).targetObjectId ?? "",
      );
      const object = this.deps.ops
        .getSnapshot(sessionId)
        .objects.find((entry) => entry.objectId === target);
      const spec = (object?.data as { interactive?: InteractiveSpec } | undefined)?.interactive;
      if (spec) contextWithBoard = `${contextPack}\n\n${interactionContextLine(spec)}`;
    }

    // Explain intent (user spec: "when it is explain, you don't have to ask me
    // what I know because I have asked to explain"): the student (or the
    // Explain orb) explicitly asking for an explanation must get the full
    // explanation NOW — never a diagnostic "what do you already know?"
    // round-trip first.
    const wantsDirectExplanation =
      parsedInput.forceDirectAnswer ||
      /\b(explain|explain it|explain this|teach me|walk me through|break it down|i don'?t (get|understand) (it|this)|help me understand)\b/i.test(
        parsedInput.content,
      );
    const explainDirective =
      "\n\n(The student EXPLICITLY asked for an explanation — start teaching NOW, no probing, no \"what do you know\". But teach like a REAL tutor: this turn covers only the FIRST beat — the core idea in plain everyday words plus one example, chalked on the board — then check in (\"does that make sense?\"). The lesson continues beat by beat over the next turns.)";

    // New-problem start (user spec: "when I say lets solve (the question)" the
    // question must appear on the blackboard). The backend chalks the problem
    // itself; the model is told so it starts teaching instead of re-chalking.
    const tutorEcho = isTutorEchoTurn(
      parsedInput.content,
      this.deps.messages.lastTutorMessage(sessionId)?.content,
    );
    const newProblem = !tutorEcho && isNewProblemStatement(parsedInput.content);
    // A bare "what is…" question mid-lesson is a question, not a board wipe —
    // only start a new section when the session has no problem yet or the
    // student explicitly asks for another one. A header already on the board
    // counts even when the topic was never persisted.
    const strongReset =
      !tutorEcho &&
      shouldOpenNewSection(
        parsedInput.content,
        session.extractedProblem,
        boardHasProblemHeader(this.deps.ops.listBySession(sessionId, 500)),
      );
    const problemDirective = newProblem
      ? "\n\n(A NEW TOPIC JUST STARTED: the problem/request has already been chalked on the board for you — do NOT re-chalk it yourself. Begin teaching THIS, one small beat at a time, plain everyday language.)"
      : "";

    // ---- Phase 1: the orchestrator decides this turn ---------------------
    // Read the conversation state needed for the decision BEFORE generation:
    // pending quiz, whether this message is an answer, and whether the student
    // asked to be taught. The decision is persisted and rendered as an
    // authoritative system message, so the model cannot re-plan the lesson.
    const previousTurn = this.deps.messages.lastTutorMessage(sessionId);
    const pendingQuiz = previousTurn?.quiz;
    const previousHintLevel = previousTurn?.hintLevel ?? 0;
    const movedOn = newProblem && strongReset;
    const answeringQuiz =
      pendingQuiz != null && !movedOn && !answerIsNewRequest(pendingQuiz, parsedInput.content);
    const asksForHint =
      /\b(hint|stuck|help me|i don'?t (get|understand)|confused|lost)\b/i.test(
        parsedInput.content,
      );
    const preTurnSnapshot = this.deps.lesson.snapshot(sessionId);
    const probeAtStart = (preTurnSnapshot.state.probeCount ?? 0) > 0;
    const learnerProfileId =
      session.profileId ?? this.deps.profiles?.getCurrent() ?? "local";
    const openTask = preTurnSnapshot.current;
    const learnerConceptKey = openTask?.concept?.trim() || openTask?.title;
    const learnerEntry =
      this.deps.learner && learnerConceptKey
        ? this.deps.learner.entry(
            learnerProfileId,
            conceptIdFor(learnerConceptKey, session.subject),
          )
        : undefined;
    const recurringMisconception = hasRecurringMisconception(learnerEntry);
    // Phase 11: "I get it" is a claim, not evidence. It is only a claim when the
    // previous turn actually taught something and this is not a quiz answer.
    const claimsUnderstanding =
      !answeringQuiz &&
      isUnderstandingClaim(parsedInput.content, {
        afterTeaching:
          previousTurn?.responseType === "explanation" ||
          previousTurn?.responseType === "partial_step" ||
          previousTurn?.responseType === "diagnostic",
      });
    // Phase 12: a claim is counted (never as evidence) so confidence can be
    // compared with what the learner can actually show.
    if (claimsUnderstanding && this.deps.learner && learnerConceptKey) {
      const concept = this.deps.learner.ensureConcept(learnerConceptKey, session.subject);
      this.deps.learner.recordClaim(learnerProfileId, concept.id);
    }
    const lessonTurn = this.deps.lesson.prepareForTurn(
      session,
      {
        message: parsedInput.content,
        wantsExplanation: wantsDirectExplanation,
        asksForHint,
        forceDirect: parsedInput.forceDirectAnswer === true,
        newProblem,
        strongReset,
        answeringQuiz,
        // Phase 3: the ladder and the reasoning probe are state, not prompt.
        helpLevel: session.helpLevel,
        probeAnswer: probeAtStart,
        claimsUnderstanding,
        concept: openTask?.concept ?? openTask?.title,
        recurringMisconception,
        mode: session.mode,
        // A stated new problem in a worksheet-free lesson becomes the concept
        // goal; worksheet plans are never replaced by a single message.
        topic: newProblem ? extractProblemText(parsedInput.content).slice(0, 300) : undefined,
      },
      {
        maxHintLevel: this.maxHintLevel(session, parsedInput.forceDirectAnswer),
        previousHintLevel,
      },
    );
    const baseMessages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "system", content: contextWithBoard },
      { role: "system", content: lessonTurn.briefing },
      ...history,
      {
        role: "user",
        content:
          parsedInput.forceDirectAnswer
            ? `${parsedInput.content}\n\n(The student explicitly requests a direct explanation. Provide the answer WITH reasoning, labeled as an explanation — but in beats: the key idea + the reasoning in plain words, then check in before going further.)`
            : wantsDirectExplanation
              ? `${parsedInput.content}${explainDirective}`
              : parsedInput.content,
      },
    ];
    // The new-topic directive rides on the LAST user message (some free
    // models weigh the final message far more than the system prompt).
    if (problemDirective) {
      const lastUser = [...baseMessages].reverse().find((m) => m.role === "user");
      if (lastUser) lastUser.content += problemDirective;
    }
    const langDirective = languageDirective(style.language);
    if (langDirective) {
      const lastUser = [...baseMessages].reverse().find((m) => m.role === "user");
      if (lastUser) lastUser.content += langDirective;
    }
    if (writingMode) {
      const lastUser = [...baseMessages].reverse().find((m) => m.role === "user");
      if (lastUser) {
        lastUser.content +=
          "\n\n(WRITING MODE: diagnose the student's writing. Explain what weakens it and ask guiding questions. Never output a rewritten version of their text.)";
      }
    }

    // Stream, forwarding deltas and accumulating the raw output. If the
    // stream aborts mid-generation (timeout, hiccup), retry once without
    // streaming — local models are slow and this recovers gracefully instead
    // of surfacing an error after the student already waited (PRD §14).
    let raw = "";
    const llmTiming = timer.startLlmStream();
    try {
      for await (const delta of provider.streamChat({
        messages: baseMessages,
        forceJson: true,
        temperature: 0.7,
        signal,
      })) {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        llmTiming.markFirstToken();
        raw += delta;
        if (onToken) await onToken(delta);
      }
    } catch (streamError) {
      if (signal?.aborted) {
        llmTiming.finish();
        throw streamError;
      }
      try {
        const response = await provider.chat({
          messages: baseMessages,
          forceJson: true,
          temperature: 0.7,
          signal,
        });
        raw = response.content;
      } catch {
        llmTiming.finish();
        throw streamError;
      }
    }
    // An empty stream (free models occasionally finish with no content, more
    // often on non-English output) gets one non-streaming retry before we
    // give up and show the safe fallback.
    if (!raw.trim()) {
      try {
        const response = await provider.chat({
          messages: baseMessages,
          forceJson: true,
          temperature: 0.5,
          signal,
        });
        raw = response.content;
      } catch {
        // Keep the empty raw — validateOrRepair shows the safe fallback.
      }
    }
    llmTiming.finish();

    let { structured, raw: finalRaw, fellBackToText } = await timer.measureAsync(
      "validationRepairMs",
      () => this.validateOrRepair(provider, baseMessages, raw, previousHintLevel),
    );
    structured.message = stripBoardRefusal(structured.message);

    // The orchestrator's action and task are authoritative. Free models
    // occasionally invent a plan step; correct it here instead of letting the
    // lesson drift to a task that is not open.
    // The engine owns the action; a model that names a different strategy does
    // not get to re-plan the lesson.
    structured.strategy = lessonTurn.decision.strategy;
    if (
      lessonTurn.decision.taskId &&
      structured.plan_step_id !== lessonTurn.decision.taskId
    ) {
      structured.plan_step_id = lessonTurn.decision.taskId;
    }

    // Gamification (ADR-0006): if the previous tutor turn posed a quiz, this
    // student message IS the answer — grade it, award XP, persist the result.
    // (pendingQuiz / previousTurn / answeringQuiz were resolved before the
    // model call so the orchestrator could plan the turn.)

    // ---- Pre-response quality validation (11-point checklist) --------------
    // Schema validation has already passed; this gate checks the PEDAGOGY:
    // speakable prose, one beat, chalk on teaching turns, no answer leak, an
    // honest grading, and no fabricated sources. One guided repair names the
    // failed checks; a blocking failure that survives is replaced by a safe
    // teaching turn so a broken response never reaches the student.
    const qualityGate = await timer.measureAsync("validationRepairMs", () =>
      runQualityGate(structured, {
        provider,
        baseMessages,
        raw,
        previousHintLevel,
        context: {
          maxHintLevel: this.maxHintLevel(session, parsedInput.forceDirectAnswer),
          previousHintLevel,
          pendingQuizQuestion: pendingQuiz?.question,
          studentAskedDirectly:
            parsedInput.forceDirectAnswer || wantsDirectExplanation,
          studentMessage: parsedInput.content,
          mode: session.mode,
          // Phase 9: give the gate the explanation the student already
          // rejected, so a reworded copy of it is caught and repaired.
          previousFailedExplanation:
            lessonTurn.reflection.mustChange && previousTurn?.responseType === "explanation"
              ? previousTurn.content
              : undefined,
          mustChangeApproach: lessonTurn.reflection.mustChange,
          boardOps: this.deps.ops
            .listBySession(sessionId, 12)
            .map((op) => ({ type: op.type, payload: op.payload })),
        },
      }),
    );
    const qualityReport = qualityGate.report;
    if (qualityGate.repaired) {
      structured = qualityGate.repaired;
      structured.message = stripBoardRefusal(structured.message);
    } else if (qualityReport.blocking) {
      structured = safeQualityFallback(structured, qualityReport);
    }
    // Test mode is a hard product rule: a graded answer may stand, but no turn
    // may carry a hint or a reveal. A repair can still slip one through, so the
    // final gate is here, after repairs.
    if (
      session.mode === "test" &&
      (structured.response_type === "hint" ||
        structured.hint_level > 0 ||
        structured.answer_revealed)
    ) {
      // Clamp, never discard: a posed quiz or a staged board must survive, and
      // feedback on a graded answer stays. Only the hint and the reveal go.
      const wasHint = structured.response_type === "hint";
      structured = {
        ...structured,
        response_type: wasHint && !structured.quiz ? "question" : structured.response_type,
        hint_level: 0,
        answer_revealed: false,
        message: wasHint
          ? "Show me your own next step first, and I'll tell you how it went."
          : structured.message,
      };
    }
    // Free models sometimes attach a STALE grading — one from an earlier
    // question — to the answer of the CURRENT one (user-reported bug: the
    // Bastille answer got graded against an old tax-system question). Any
    // grading produced for a message that is not the pending quiz's answer
    // is discarded here; the pending quiz is graded fresh below.
    if (structured.quiz_grading && !answeringQuiz) {
      structured.quiz_grading = undefined;
    }
    // Free models sometimes omit "quiz_grading" even when a quiz is pending.
    // Grade deterministically server-side as a fallback: a quiz answer may
    // never go ungraded, or the student loses their marks (ADR-0006).
    if (answeringQuiz && !structured.quiz_grading) {
      structured.quiz_grading = fallbackGrade(pendingQuiz!, parsedInput.content);
      if (structured.quiz_grading) {
        // Natural spoken sentence, not a meta annotation (user spec: the
        // speech layer must never read labels like "(Marked: …)").
        structured.message = `${structured.message}\n\n${structured.quiz_grading.correct ? "That's right" : "Not quite"} — ${structured.quiz_grading.feedback}`;
      }
    }
    let xpAward: number | undefined;
    let quizCorrectDelta: number | undefined;
    let statsAfter: import("@local-live-tutor/shared").StudyStats | undefined;
    let newBadges: import("@local-live-tutor/shared").BadgeId[] = [];
    if (answeringQuiz && structured.quiz_grading) {
      // Gamification stats (ADR-0007): streaks, totals, badge unlocks.
      const recorded = this.deps.studyStats.recordAnswer(
        structured.quiz_grading.correct,
        structured.quiz_grading.correct ? XP_CORRECT_QUIZ : XP_PARTICIPATION,
      );
      statsAfter = recorded.stats;
      newBadges = recorded.newBadges;
      this.deps.quiz.create({
        sessionId,
        question: pendingQuiz.question,
        correct: structured.quiz_grading.correct,
        feedback: structured.quiz_grading.feedback,
      });
      if (structured.quiz_grading.correct) {
        xpAward = XP_CORRECT_QUIZ;
        quizCorrectDelta = 1;
      } else {
        xpAward = XP_PARTICIPATION;
      }
      // Spaced repetition (roadmap): if the graded quiz was a warm-up card,
      // the review outcome moves its schedule (good → interval grows,
      // forgot → back to learning).
      if (pendingQuiz) {
        const card = this.deps.srs?.matchFront(session.profileId, pendingQuiz.question);
        if (card) {
          this.deps.srs?.grade(
            session.profileId,
            card.front,
            structured.quiz_grading.correct ? 2 : 0,
          );
        }
      }
    }

    // ---- Phase 4: record what this turn says about the student -----------
    /** Phase 11: the judged understanding check, if one was pending. */
    let verificationOutcome: { passed: boolean; level: UnderstandingLevel } | undefined;
    // Evidence is appended before the plan moves on, so a page reload or a
    // crash after this point cannot lose the attempt.
    if (this.deps.learner) {
      const conceptName =
        openTask?.concept?.trim() ||
        openTask?.title ||
        session.extractedProblem ||
        session.title ||
        "Lesson concept";
      const concept = this.deps.learner.ensureConcept(conceptName, session.subject);
      const support = classifyAnswerSupport(parsedInput.content);
      const supported = support !== "unsupported";
      const words = parsedInput.content.trim().split(/\s+/).filter(Boolean).length;
      // Phase 7: an answer counts as REASONING only when it meets the oral
      // rubric (names the idea, says why, shows the method, adds something).
      // Shape alone ("more than a number") is not enough for the ledger.
      const reasoning = assessReasoning({
        answer: parsedInput.content,
        question: pendingQuiz?.question ?? openTask?.prompt,
      });

      if (answeringQuiz && structured.quiz_grading) {
        const correct = structured.quiz_grading.correct;
        const prior = this.deps.learner.stateFor(learnerProfileId, concept.id);
        const delayed = isDelayedRecall(prior?.lastPracticedAt);
        this.deps.learner.recordEvidence({
          profileId: learnerProfileId,
          conceptId: concept.id,
          sessionId,
          kind: delayed
            ? "delayed_recall"
            : correct
              ? reasoning.passed
                ? "reasoning"
                : "correct_answer"
              : "attempt",
          correct,
          detail: correct ? "graded answer" : pendingQuiz?.question,
        });
        if (!correct) {
          const hits = detectMisconceptions({
            prompt: pendingQuiz?.question ?? openTask?.prompt ?? "",
            answer: parsedInput.content,
          });
          const diagnoses = mergeDiagnoses(structured.misconception, hits);
          for (const diagnosis of diagnoses) {
            this.deps.learner.recordMisconception(
              learnerProfileId,
              concept.id,
              diagnosis,
              sessionId,
            );
          }
        } else if (supported) {
          this.deps.learner.correctMisconceptions(learnerProfileId, concept.id);
          if (words >= 20 && reasoning.passed) {
            this.deps.learner.recordEvidence({
              profileId: learnerProfileId,
              conceptId: concept.id,
              sessionId,
              kind: "teach_back",
              detail: parsedInput.content.slice(0, 300),
            });
          }
        }
      } else if (probeAtStart) {
        // The student is answering the reasoning probe: this is exactly the
        // evidence a single correct answer lacks. The rubric decides whether it
        // is reasoning or just a longer answer.
        this.deps.learner.recordEvidence({
          profileId: learnerProfileId,
          conceptId: concept.id,
          sessionId,
          kind: reasoning.evidenceKind,
          correct: supported,
          detail: parsedInput.content.slice(0, 300),
        });
        if (supported) {
          this.deps.learner.correctMisconceptions(learnerProfileId, concept.id);
          if (words >= 20 && reasoning.passed) {
            this.deps.learner.recordEvidence({
              profileId: learnerProfileId,
              conceptId: concept.id,
              sessionId,
              kind: "teach_back",
              detail: parsedInput.content.slice(0, 300),
            });
          }
        }
      } else if (preTurnSnapshot.state.verificationKind && preTurnSnapshot.state.verificationLevel) {
        // Phase 11: the answer to a check is judged against the level it was
        // meant to demonstrate. A fail records an attempt, which can never
        // reach proficiency.
        const spec = verifierForLevel(preTurnSnapshot.state.verificationLevel);
        if (spec) {
          const judged = judgeVerification({
            task: { ...spec, concept: conceptName, instruction: "" },
            answer: parsedInput.content,
            reasoningPassed: reasoning.passed,
            supported,
          });
          verificationOutcome = { passed: judged.passed, level: judged.level };
          this.deps.learner.recordEvidence({
            profileId: learnerProfileId,
            conceptId: concept.id,
            sessionId,
            kind: judged.evidence,
            correct: judged.passed,
            detail: parsedInput.content.slice(0, 300),
          });
          if (judged.passed) {
            this.deps.learner.correctMisconceptions(learnerProfileId, concept.id);
          }
        }
      } else if (
        session.mode === "teach_back" &&
        supported &&
        words >= 12 &&
        reasoning.passed
      ) {
        // Teach-back mode: an explanation IS the assessment evidence, and the
        // rubric decides whether it is one. A fluent but empty answer is not.
        this.deps.learner.recordEvidence({
          profileId: learnerProfileId,
          conceptId: concept.id,
          sessionId,
          kind: "teach_back",
          detail: parsedInput.content.slice(0, 300),
        });
        this.deps.learner.correctMisconceptions(learnerProfileId, concept.id);
      }
    }

    // Phase 7: keep the rubric verdict on the turn so a caller (and the tests)
    // can see WHY an answer did or did not count as reasoning.
    const reasoningReport = assessReasoning({
      answer: parsedInput.content,
      question: pendingQuiz?.question ?? openTask?.prompt,
    });

    // Phase 16: reverse teaching. When the student explains the idea in their
    // own words, score the six axes and keep the assessment on the lesson. The
    // accuracy axis is only claimed when the answer was actually graded.
    const teachBack =
      session.mode === "teach_back" &&
      parsedInput.content.trim().split(/\s+/).filter(Boolean).length >= 12
        ? (() => {
            const assessment = assessTeachBack({
              explanation: parsedInput.content,
              concept: openTask?.concept ?? openTask?.title ?? session.title,
              answerCorrect: structured.quiz_grading?.correct,
            });
            this.deps.lesson.recordTeachBack(sessionId, assessment);
            return assessment;
          })()
        : undefined;

    // Phase 1: apply this turn's outcome to the lesson plan. A correct graded
    // answer closes the current TASK (mastery evidence is recorded above).
    let lessonSnapshot = this.deps.lesson.completeTurn(sessionId, {
      decision: lessonTurn.decision,
      grading: structured.quiz_grading
        ? { correct: structured.quiz_grading.correct }
        : undefined,
      posedQuiz: Boolean(structured.quiz),
      responseType: structured.response_type,
      studentMessage: parsedInput.content,
      probePending: !answeringQuiz && probeAtStart,
      helpLevel: session.helpLevel,
      // Phase 9: the move this message is judging, and what already failed.
      previousApproach: lessonTurn.previousApproach,
      previousAttempt: lessonTurn.previousAttempt,
      triedBefore: lessonTurn.triedBefore,
      profileId: learnerProfileId,
      verification: verificationOutcome,
    });

    const tutorMessage = this.deps.messages.create({
      id: crypto.randomUUID(),
      sessionId,
      role: "tutor",
      content: structured.message,
      responseType: structured.response_type,
      hintLevel: structured.hint_level,
      answerRevealed: structured.answer_revealed,
      // Retry (user spec: an incorrect attempt stays on the board AND the
      // student gets to try again): a wrong answer keeps the quiz pending —
      // it rides on this grading message — so the NEXT student message is
      // graded as the retry. Each attempt is graded and chalked in turn.
      // Quiz pending-pointer: a WRONG answer keeps the SAME question pending
      // (retry guarantee — the student tries again, both attempts chalked);
      // a CORRECT answer clears it; a newly posed quiz takes over otherwise;
      // side requests (hints, questions) ride the pending quiz forward.
      quiz:
        answeringQuiz && structured.quiz_grading
          ? structured.quiz_grading.correct
            ? undefined
            : pendingQuiz
          : (structured.quiz ?? (pendingQuiz && !movedOn ? pendingQuiz : undefined)),
      quizGrading: structured.quiz_grading,
      flashcards: structured.flashcards,
      subject: structured.subject,
      xpAwarded: xpAward,
    });
    // Spaced repetition (roadmap): every flashcard the tutor generates is
    // scheduled, so future lessons can warm up on it. No-op when none.
    // Repeated-behavior signals (self-improving personalization, spec §8):
    // recurring hint requests / simplify requests bump pattern counters so
    // the UI can offer the student a one-tap confirm. Never auto-saves.
    this.trackPatterns(session, parsedInput.content);
    if (structured.flashcards && structured.flashcards.length > 0) {
      this.deps.srs?.upsertMany(session.profileId, structured.flashcards);
    }
    if (answeringQuiz && structured.quiz_grading) {
      // Quiz results reference the grading tutor message.
      this.deps.quiz.linkMessage(tutorMessage.id, sessionId, pendingQuiz!.question);
    }

    const validOps = this.extractValidOps(structured.whiteboard_operations, session);

    // ---- Deterministic board guarantees (user-reported gaps the model can't
    // be trusted with) ----
    // 1) New problem: clear the board AND chalk the problem verbatim. The
    // student said "let's solve X" — the question MUST be on the board and
    // the previous explanation MUST be gone.
    let finalOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> = validOps;
    if (newProblem && strongReset) {
      const problemText = extractProblemText(parsedInput.content);
      const openingIllo = await timer.measureAsync("imageResolveMs", () =>
        buildIllustrationOp(problemText, structured.message, style.language, session.extractedProblem ?? problemText),
      );
      // APPEND-ONLY BOARD (user spec: the blackboard is the permanent record
      // of the whole session — the earlier question and every step stay).
      // A new problem opens a clearly-marked SECTION and flows BELOW the
      // existing chalk; nothing is erased or overwritten.
      finalOps = [
        {
          type: "write" as const,
          payload: {
            x: 40,
            y: 60,
            text: "─── New problem ───",
            kind: "fact" as const,
          },
        },
        {
          type: "write" as const,
          payload: {
            x: 40,
            y: 60,
            text: `Problem: ${problemText}`,
            kind: "question" as const,
          },
        },
        // Illustrate the new topic immediately — the picture is part of the
        // explanation, fetched from the internet, not decoration.
        ...(openingIllo ? [openingIllo] : []),
        // Keep only model ops that are not echo-writes of the problem itself.
        ...validOps.filter(
          (op) =>
            op.type !== "clear_region" &&
            !(
              op.type === "write" &&
              String(op.payload.text ?? "").includes(problemText.slice(0, 40))
            ),
        ),
      ];
    }
    // 2) Quiz question posed but never chalked → chalk it (it stays visible
    // while the student thinks — PRD board discipline, model-proof).
    if (structured.quiz) {
      const quizOp = buildQuizChalkOp(structured.quiz, finalOps);
      if (quizOp) finalOps = [...finalOps, quizOp];
    }
    // 3) Explanation beats: honour the model's own image_request first (it
    // knows which diagram this beat needs), then fall back to a topical
    // illustration when nothing visual was drawn at all.
    if (structured.image_request) {
      const requested = await timer.measureAsync("imageResolveMs", () =>
        buildIllustrationOp(
          structured.image_request!,
          structured.message,
          style.language,
          session.extractedProblem ?? session.title,
        ),
      );
      if (requested) finalOps = [...finalOps, requested];
    }
    const drewVisual = finalOps.some(
      (op) => op.type === "image" || op.type === "draw_equation" || op.type === "highlight" || op.type === "circle" || op.type === "arrow",
    );
    if (!drewVisual && structured.response_type === "explanation") {
      const illo = await timer.measureAsync("imageResolveMs", () =>
        buildIllustrationOp(
          session.extractedProblem ?? session.title,
          structured.message,
          style.language,
          session.extractedProblem ?? session.title,
        ),
      );
      if (illo) finalOps = [...finalOps, illo];
    }
    // 4) Model-proof writing: the tutor explained something real but wrote
    // nothing on the board. Chalk the key sentences ourselves.
    if (!finalOps.some(isTutorChalkOp)) {
      finalOps = [...finalOps, ...buildExplanationChalkOps(structured.message, finalOps)];
    }
    const modelEchoed = validOps.some(
      (op) => op.type === "write" && /^you\s*:/i.test(String(op.payload.text ?? "")),
    );
    const echoObjectId = `student-${tutorMessage.id}`;
    const echoOp =
      modelEchoed || tutorEcho
        ? []
        : [
            {
              type: "write" as const,
              payload: {
                x: 40,
                y: 60,
                text: `You: ${parsedInput.content.slice(0, 200)}`,
                color: "student",
                kind: "answer",
                objectId: echoObjectId,
              },
            },
          ];
    // Deterministic verdict chalk (user spec): the ✓/✗ line lands directly
    // under the student's attempt — both stay on the board forever. Every
    // graded attempt gets one; the model is never trusted to mark it.
    const verdictOp =
      structured.quiz_grading ? [buildVerdictOp(structured.quiz_grading)] : [];
    // Phase 5: attach the verdict / writing feedback to the student's OWN chalk
    // as an annotation, so the note stays anchored to their words even after
    // the board grows. The verdict line stays as well (both attempts visible).
    const studentObjectId =
      echoOp.length > 0
        ? echoObjectId
        : this.deps.ops
            .listBySession(sessionId, 400)
            .filter((op) => op.actor === "student" && op.type === "write")
            .at(-1)?.objectId;
    const writingFinding = writingMode
      ? analyzeWriting(parsedInput.content).findings[0]
      : undefined;
    const annotationText = structured.quiz_grading
      ? structured.quiz_grading.correct
        ? `Correct: ${structured.quiz_grading.feedback}`
        : `Not quite: ${structured.quiz_grading.feedback}`
      : writingFinding
        ? `${writingFinding.title} — ${writingFinding.explanation}`
        : undefined;
    const annotateOp =
      studentObjectId && annotationText
        ? [
            {
              type: "annotate" as const,
              payload: {
                targetObjectId: studentObjectId,
                text: annotationText.replace(/\s+/g, " ").slice(0, 240),
                kind: "answer",
              },
            },
          ]
        : [];
    const assembledOps: Array<{
      type: WhiteboardOpType;
      payload: Record<string, unknown>;
    }> = [...echoOp, ...verdictOp, ...annotateOp, ...finalOps];
    const ops = timer.measureSync("dbPersistMs", () =>
      this.deps.ops.appendMany(
        assembledOps.map((op) => ({
          sessionId,
          messageId: tutorMessage.id,
          actor: (op.type === "write" && op.payload.color === "student"
            ? "student"
            : "tutor") as "tutor" | "student",
          type: op.type,
          payload: op.payload,
        })),
      ),
    );

    // Topic capture: a fresh session learns WHAT the student wants to study
    // from the tutor's first content turn, and the session title follows it.
    const patch: UpdateSessionInput & {
      xpAward?: number;
      quizCorrectDelta?: number;
      quizAskedDelta?: number;
    } = {};
    if (!session.extractedProblem && (structured.topic || (newProblem && strongReset))) {
      const topic = (structured.topic ?? extractProblemText(parsedInput.content)).slice(0, 300);
      patch.extractedProblem = topic;
      patch.title = topic.slice(0, 120);
      patch.currentGoal = structured.student_action ?? `Learning: ${topic}`;
      // A lesson that begins without a worksheet gets a one-task concept plan
      // so the orchestrator has a position from the very next turn.
      lessonSnapshot = this.deps.lesson.ensurePlan({
        ...session,
        extractedProblem: topic,
        title: topic,
      });
    }
    // Subject pill (user spec): the tutor classifies what is actually being
    // studied; persist it so the board pill reflects the real material.
    if (structured.subject && structured.subject !== session.subject) {
      patch.subject = structured.subject;
    }
    // Follow the student's language in auto mode (persisted so voice and
    // board rendering switch on the very next turn); a pinned lesson keeps it.
    if (languageAuto && style.language !== session.language) {
      patch.language = style.language;
      patch.languageAuto = true;
    }
    if (xpAward !== undefined) patch.xpAward = xpAward;
    if (quizCorrectDelta !== undefined) patch.quizCorrectDelta = quizCorrectDelta;
    // Every graded ATTEMPT counts as asked (retries included) — the score
    // stays an honest record of what the student answered, never gamed.
    if (answeringQuiz && structured.quiz_grading) patch.quizAskedDelta = 1;
    timer.measureSync("dbPersistMs", () => {
      if (Object.keys(patch).length > 0) {
        this.deps.sessions.update(sessionId, patch);
      } else {
        this.deps.sessions.update(sessionId, {});
      }
    });

    const latency = timer.finalize({
      provider: provider.id,
      model: provider.model,
      fellBackToText,
    });
    this.deps.latency?.record(latency);

    // Apply subject-specific post-processing to the tutor response
    const subjectContext: SubjectContext = {
      subject: session.subject,
      gradeLevel: session.gradeLevel,
      helpLevel: session.helpLevel,
      mode: session.mode,
      extractedProblem: session.extractedProblem,
      currentGoal: session.currentGoal,
      persona: style.persona,
      language: style.language,
      adaptation: this.currentAdaptation(sessionId),
      studentPreferences: this.studentPreferences(session),
    };
    const adapter = getSubjectAdapter(session.subject);
    // Cast Message to TutorResponse-like type for the adapter
    const tutorResponseLike: TutorResponse = {
      message: tutorMessage.content,
      response_type: (tutorMessage.responseType ?? "explanation") as TutorResponse["response_type"],
      hint_level: tutorMessage.hintLevel ?? 0,
      should_draw: false,
      whiteboard_operations: (tutorMessage as any).whiteboard_operations ?? [],
      answer_revealed: tutorMessage.answerRevealed ?? false,
      topic: (tutorMessage as any).topic,
      subject: tutorMessage.subject,
      quiz: tutorMessage.quiz,
      quiz_grading: tutorMessage.quizGrading,
      flashcards: tutorMessage.flashcards,
      image_request: (tutorMessage as any).image_request,
    };
    const enhancedResponse = adapter.postProcessResponse(tutorResponseLike, subjectContext);

    // Merge enhanced response back into tutorMessage
    if (enhancedResponse.whiteboard_operations) {
      (tutorMessage as any).whiteboard_operations = enhancedResponse.whiteboard_operations;
    }
    if (enhancedResponse.image_request) {
      (tutorMessage as any).image_request = enhancedResponse.image_request;
    }

    return {
      studentMessage,
      tutorMessage,
      whiteboardOps: ops,
      teachBack,
      provider: provider.id,
      model: provider.model,
      fellBackToText,
      xpAwarded: xpAward,
      session: this.deps.sessions.getById(sessionId) ?? session,
      stats: statsAfter,
      newBadges,
      latency,
      quality: qualityReport,
      lesson: lessonSnapshot,
      decision: lessonTurn.decision,
      reasoning: reasoningReport,
    };
  }

  /**
   * Lesson opener (ADR-0005): once the problem is confirmed, the tutor
   * proactively chalks the problem and asks its diagnostic question — no
   * student message needed to start. Speaks + writes, Pengi-style.
   */
  async openLesson(
    sessionId: string,
    onToken?: (delta: string) => void | Promise<void>,
  ): Promise<TutorTurnResult> {
    const timer = new TurnLatencyTimer(crypto.randomUUID(), sessionId, "open");
    const session = await this.requireSession(sessionId);
    // Idle auto-save: a "· paused" lesson reopens too — the greeting re-run
    // resumes it (same rule as handleStudentMessage).
    if (session.status === "completed" && (session.title?.includes("· paused") ?? false)) {
      const reopened = this.deps.sessions.update(sessionId, {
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

    const { provider } = await timer.measureAsync("providerResolveMs", () =>
      this.deps.registry.resolve(),
    );
    const style = this.effectiveLessonStyle(session);
    const { systemPrompt, warmup, contextPack } = timer.measureSync(
      "contextBuildMs",
      () => {
        const sp = buildSystemPrompt({
          subject: session.subject,
          gradeLevel: session.gradeLevel,
          helpLevel: session.helpLevel,
          mode: session.mode,
          maxHintLevel: this.maxHintLevel(session, false),
          persona: style.persona,
          language: style.language,
          studentPreferences: this.studentPreferences(session),
        });
        const rOps = this.deps.ops
          .listBySession(sessionId)
          .slice(-12)
          .map((op) => ({ type: op.type, payload: op.payload }));
        const dueCards = this.deps.srs?.due(session.profileId) ?? [];
        const wu = dueCards.length > 0 ? warmupRequest(dueCards) : null;
        const cp = this.sessionContextPack(session, rOps);

        // Enhance with subject-specific teaching guidance
        const subjectContext: SubjectContext = {
          subject: session.subject,
          gradeLevel: session.gradeLevel,
          helpLevel: session.helpLevel,
          mode: session.mode,
          extractedProblem: session.extractedProblem,
          currentGoal: session.currentGoal,
          persona: style.persona,
          language: style.language,
          adaptation: this.currentAdaptation(sessionId),
          studentPreferences: this.studentPreferences(session),
        };
        const adapter = getSubjectAdapter(session.subject);
        const enhancedSystemPrompt = adapter.enhanceSystemPrompt(sp, subjectContext);
        const enhancedContextPack = adapter.enhanceContextPack(cp, subjectContext);

        return { systemPrompt: enhancedSystemPrompt, warmup: wu, contextPack: enhancedContextPack };
      },
    );

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "system", content: contextPack },
      {
        role: "user",
        content:
          (session.extractedProblem
            ? "The student just confirmed the problem on the board. Open the lesson: greet briefly, write the problem on the board, and ask your first diagnostic question. Respond with the JSON schema."
            : 'The student just opened a brand-new session. Greet them warmly and ask "What are we learning today?" (adjust the wording so it feels natural). Do NOT invent a topic and do not write lesson content on the board yet — this is only the hello. Respond with the JSON schema; whiteboard_operations should be empty.') +
          (warmup ? `\n\n${warmup}` : ""),
      },
    ];

    let raw = "";
    const llmTiming = timer.startLlmStream();
    for await (const delta of provider.streamChat({
      messages,
      forceJson: true,
      temperature: 0.7,
    })) {
      llmTiming.markFirstToken();
      raw += delta;
      if (onToken) await onToken(delta);
    }
    llmTiming.finish();

    const { structured, fellBackToText } = await timer.measureAsync("validationRepairMs", () =>
      this.validateOrRepair(provider, messages, raw, 0),
    );

    const tutorMessage = this.deps.messages.create({
      id: crypto.randomUUID(),
      sessionId,
      role: "tutor",
      content: structured.message,
      responseType: structured.response_type,
      hintLevel: structured.hint_level,
      answerRevealed: structured.answer_revealed,
      isGreeting: !session.extractedProblem,
    });

    const validOps = this.extractValidOps(structured.whiteboard_operations);

    // Deterministic problem chalk (user bug: the confirmed problem was spoken
    // but not always on the board). A confirmed problem is ALWAYS chalked
    // verbatim with a fresh tutor surface; model ops that duplicate it are
    // dropped, and the topic gets its internet illustration immediately.
    const problemText = (session.extractedProblem ?? "").trim();
    const probe = problemText.replace(/\s+/g, " ").slice(0, 40).toLowerCase();
    const modelChalkedProblem =
      probe.length >= 4 &&
      validOps.some(
        (op) =>
          (op.type === "write" || op.type === "draw_equation") &&
          String(op.payload.text ?? op.payload.latex ?? "").toLowerCase().includes(probe),
      );
    const openingIllo = await timer.measureAsync("imageResolveMs", () =>
      buildIllustrationOp(
        problemText,
        structured.message,
        session.language ?? this.deps.settings.get().lessonLanguage,
        session.extractedProblem ?? problemText,
      ),
    );
    const problemWriteOp: { type: WhiteboardOpType; payload: Record<string, unknown> } = {
      type: "write",
      payload: {
        x: 40,
        y: 60,
        text: `Problem: ${problemText.slice(0, 300)}`,
        kind: "question",
      },
    };
    const guaranteedOps: Array<{ type: WhiteboardOpType; payload: Record<string, unknown> }> =
      problemText.length > 0
        ? [
            // Append-only board: a confirmed problem opens a new section
            // below any existing chalk instead of erasing the board.
            {
              type: "write" as const,
              payload: {
                x: 40,
                y: 60,
                text: "─── New problem ───",
                kind: "fact",
              },
            },
            ...(modelChalkedProblem ? [] : [problemWriteOp]),
            ...(openingIllo ? [openingIllo] : []),
            ...validOps.filter(
              (op) =>
                op.type !== "clear_region" &&
                !(
                  op.type === "write" &&
                  probe.length >= 4 &&
                  String(op.payload.text ?? "").toLowerCase().includes(probe)
                ),
            ),
          ]
        : validOps;

    const ops = timer.measureSync("dbPersistMs", () =>
      this.deps.ops.appendMany(
        guaranteedOps.map((op) => ({
          sessionId,
          messageId: tutorMessage.id,
          actor: "tutor" as const,
          type: op.type,
          payload: op.payload,
        })),
      ),
    );

    timer.measureSync("dbPersistMs", () => this.deps.sessions.update(sessionId, {}));
    const latency = timer.finalize({
      provider: provider.id,
      model: provider.model,
      fellBackToText,
    });
    this.deps.latency?.record(latency);

    // Apply subject-specific post-processing to the tutor response
    const subjectContext: SubjectContext = {
      subject: session.subject,
      gradeLevel: session.gradeLevel,
      helpLevel: session.helpLevel,
      mode: session.mode,
      extractedProblem: session.extractedProblem,
      currentGoal: session.currentGoal,
      persona: style.persona,
      language: style.language,
      adaptation: this.currentAdaptation(sessionId),
      studentPreferences: this.studentPreferences(session),
    };
    const adapter = getSubjectAdapter(session.subject);
    // Cast Message to TutorResponse-like type for the adapter
    const tutorResponseLike: TutorResponse = {
      message: tutorMessage.content,
      response_type: (tutorMessage.responseType ?? "explanation") as TutorResponse["response_type"],
      hint_level: tutorMessage.hintLevel ?? 0,
      should_draw: false,
      whiteboard_operations: (tutorMessage as any).whiteboard_operations ?? [],
      answer_revealed: tutorMessage.answerRevealed ?? false,
      topic: (tutorMessage as any).topic,
      subject: tutorMessage.subject,
      quiz: tutorMessage.quiz,
      quiz_grading: tutorMessage.quizGrading,
      flashcards: tutorMessage.flashcards,
      image_request: (tutorMessage as any).image_request,
    };
    const enhancedResponse = adapter.postProcessResponse(tutorResponseLike, subjectContext);

    // Merge enhanced response back into tutorMessage
    if (enhancedResponse.whiteboard_operations) {
      (tutorMessage as any).whiteboard_operations = enhancedResponse.whiteboard_operations;
    }
    if (enhancedResponse.image_request) {
      (tutorMessage as any).image_request = enhancedResponse.image_request;
    }

    return {
      studentMessage: null as unknown as Message,
      tutorMessage,
      whiteboardOps: ops,
      provider: provider.id,
      model: provider.model,
      fellBackToText,
      session: this.deps.sessions.getById(sessionId) ?? session,
      latency,
    };
  }

  /** End-of-session recap (PRD Flow A step 13). */
  async generateSummary(sessionId: string): Promise<Message> {
    const session = await this.requireSession(sessionId);
    const history = this.historyTurns(sessionId);
    const { provider } = await this.deps.registry.resolve();
    const style = this.effectiveLessonStyle(session);

    const systemPrompt = buildSystemPrompt({
      subject: session.subject,
      gradeLevel: session.gradeLevel,
      helpLevel: session.helpLevel,
      mode: session.mode,
      maxHintLevel: this.maxHintLevel(session, false),
      persona: style.persona,
      language: style.language,
      studentPreferences: this.studentPreferences(session),
    });
    const { turns } = selectHistory(
      history.map((m) => ({
        role: m.role === "assistant" ? "tutor" : m.role === "user" ? "student" : "system",
        content: m.content,
      })),
      4000,
      20,
    );
    const chatTurns: ChatMessage[] = turns.map((t) => ({
      role: t.role === "tutor" ? "assistant" : t.role === "student" ? "user" : "system",
      content: t.content,
    }));
    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "system", content: this.sessionContextPack(session, []) },
      ...chatTurns,
      {
        role: "user",
        content:
          "The session is ending. Produce a JSON response of type \"summary\": a short recap (2-4 sentences) of the concepts the student worked through, one thing they did well, and one concrete practice suggestion. Do not include whiteboard operations.",
      },
    ];

    let raw = "";
    try {
      const response = await provider.chat({ messages, forceJson: true, temperature: 0.4 });
      raw = response.content;
    } catch (error) {
      // Deterministic fallback recap keeps the feature usable offline.
      const lastFew = this.deps.messages
        .listBySession(sessionId)
        .slice(-6)
        .map((m) => `${m.role}: ${m.content}`)
        .join("\n");
      const message = this.deps.messages.create({
        id: crypto.randomUUID(),
        sessionId,
        role: "tutor",
        content: `Session recap (offline fallback):\n${lastFew}`,
        responseType: "summary",
        hintLevel: 0,
        answerRevealed: false,
      });
      void error;
      return message;
    }

    const parsed = tutorResponseSchema.safeParse(tryParseJsonObject(raw) ?? {});
    const content = parsed.success
      ? parsed.data.message
      : raw.replace(/```(?:json)?/gi, "").trim() || "Session recap could not be generated.";
    return this.deps.messages.create({
      id: crypto.randomUUID(),
      sessionId,
      role: "tutor",
      content,
      responseType: "summary",
      hintLevel: 0,
      answerRevealed: parsed.success ? parsed.data.answer_revealed : false,
    });
  }

  /**
   * End-of-lesson ritual (ADR-0009): erase the board, chalk a compact recap
   * takeaway card, and stream the spoken sign-off. Persists the summary
   * message plus the clear_region + recap write ops, marks the session
   * completed, and returns the full turn result for the SSE route.
   */
  async recapLesson(
    sessionId: string,
    onToken?: (delta: string) => void | Promise<void>,
  ): Promise<TutorTurnResult> {
    const timer = new TurnLatencyTimer(crypto.randomUUID(), sessionId, "recap");
    const session = await this.requireSession(sessionId);
    const history = this.historyTurns(sessionId);
    const { provider } = await timer.measureAsync("providerResolveMs", () =>
      this.deps.registry.resolve(),
    );
    const style = this.effectiveLessonStyle(session);

    const { systemPrompt, chatTurns, contextPack } = timer.measureSync("contextBuildMs", () => {
      const sp = buildSystemPrompt({
        subject: session.subject,
        gradeLevel: session.gradeLevel,
        helpLevel: session.helpLevel,
        mode: session.mode,
        maxHintLevel: this.maxHintLevel(session, false),
        persona: style.persona,
        language: style.language,
        studentPreferences: this.studentPreferences(session),
      });
      const { turns } = selectHistory(
        history.map((m) => ({
          role: m.role === "assistant" ? "tutor" : m.role === "user" ? "student" : "system",
          content: m.content,
        })),
        4000,
        20,
      );
      const ct: ChatMessage[] = turns.map((t) => ({
        role: t.role === "tutor" ? "assistant" : t.role === "student" ? "user" : "system",
        content: t.content,
      }));
      const rOps = this.deps.ops
        .listBySession(sessionId)
        .slice(-12)
        .map((op) => ({ type: op.type, payload: op.payload }));
      const cp = this.sessionContextPack(session, rOps);

      // Enhance with subject-specific teaching guidance
      const subjectContext: SubjectContext = {
        subject: session.subject,
        gradeLevel: session.gradeLevel,
        helpLevel: session.helpLevel,
        mode: session.mode,
        extractedProblem: session.extractedProblem,
        currentGoal: session.currentGoal,
        persona: style.persona,
        language: style.language,
        adaptation: this.currentAdaptation(sessionId),
        studentPreferences: this.studentPreferences(session),
      };
      const adapter = getSubjectAdapter(session.subject);
      const enhancedSystemPrompt = adapter.enhanceSystemPrompt(sp, subjectContext);
      const enhancedContextPack = adapter.enhanceContextPack(cp, subjectContext);

      return { systemPrompt: enhancedSystemPrompt, chatTurns: ct, contextPack: enhancedContextPack };
    });

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      { role: "system", content: contextPack },
      ...chatTurns,
      { role: "user", content: RECAP_REQUEST },
    ];

    let raw = "";
    const llmTiming = timer.startLlmStream();
    try {
      for await (const delta of provider.streamChat({
        messages,
        forceJson: true,
        temperature: 0.4,
      })) {
        llmTiming.markFirstToken();
        raw += delta;
        if (onToken) await onToken(delta);
      }
    } catch {
      // Streaming failure falls through to the deterministic ritual below.
      raw = "";
    }
    llmTiming.finish();

    const parsed = tutorResponseSchema.safeParse(tryParseJsonObject(raw) ?? {});
    const structured = parsed.success ? parsed.data : undefined;

    // Deterministic fallback keeps the ritual intact when the model fails —
    // the student always gets an erase, a takeaway card, and a sign-off.
    const spoken =
      structured?.message ??
      `Great work today! We wrapped up ${session.extractedProblem ?? session.subject} — you asked good questions and pushed through the hard parts. Before next time, try explaining the main idea out loud in your own words. See you soon!`;
    const recapText =
      (structured?.whiteboard_operations ?? []).find(
        (op) => op.type === "write" && typeof (op.payload as { text?: unknown }).text === "string",
      )?.payload as { text?: string } | undefined;

    // Append-only board (user spec): finishing a lesson adds a recap card
    // below everything already chalked — nothing is erased until a NEW
    // session (or the student presses Clear deliberately).
    const ritualOps: { type: WhiteboardOpType; payload: Record<string, unknown> }[] = [
      {
        type: "write",
        payload: {
          x: 120,
          y: 160,
          kind: "explanation",
          text:
            recapText?.text ??
            `Lesson recap: ${session.extractedProblem ?? session.subject}\n• We worked through it step by step\n• Next: explain it back in your own words`,
        },
      },
    ];

    const tutorMessage = this.deps.messages.create({
      id: crypto.randomUUID(),
      sessionId,
      role: "tutor",
      content: spoken,
      responseType: "summary",
      hintLevel: 0,
      answerRevealed: structured?.answer_revealed ?? false,
    });

    const ops = timer.measureSync("dbPersistMs", () =>
      this.deps.ops.appendMany(
        ritualOps.map((op) => ({
          sessionId,
          messageId: tutorMessage.id,
          actor: "tutor" as const,
          type: op.type,
          payload: op.payload,
        })),
      ),
    );

    timer.measureSync("dbPersistMs", () =>
      this.deps.sessions.update(sessionId, { status: "completed" }),
    );
    const latency = timer.finalize({
      provider: provider.id,
      model: provider.model,
      fellBackToText: !structured,
    });
    this.deps.latency?.record(latency);

    const result: TutorTurnResult = {
      studentMessage: null as unknown as Message,
      tutorMessage,
      whiteboardOps: ops,
      provider: provider.id,
      model: provider.model,
      fellBackToText: !structured,
      session: this.deps.sessions.getById(sessionId) ?? session,
      latency,
    };
    // Conversational finish: handleStudentMessage may forward this result as
    // the turn when the student says they're done.
    this.lastRecapResult = result;
    return result;
  }

  /**
   * Vision-based problem extraction (PRD §5.2, Milestone 3). Requires a
   * vision-capable provider; unclear results raise the §14 ocr_unclear state.
   */
  async extractProblem(
    sessionId: string,
    imageBase64: string,
    imageMime: string,
  ): Promise<ExtractionResult> {
    await this.requireSession(sessionId);
    const { provider } = await this.deps.registry.resolve();
    if (typeof provider.vision !== "function") {
      throw Errors.visionUnsupported();
    }

    const response = await provider.vision({
      imageBase64,
      imageMime,
      forceJson: true,
      messages: [
        {
          role: "system",
          content:
            "You extract math and science problems from images. Never solve the problem. Return ONLY JSON: {\"text\": string, \"entities\": [{\"kind\": \"variable\"|\"equation\"|\"diagram\"|\"answer_choice\", \"value\": string}], \"unclear\": boolean, \"unclearNote\": string?}. If parts are unreadable, set unclear=true and explain in unclearNote.",
        },
        { role: "user", content: "Extract the problem text from this image." },
      ],
    });

    const parsed = tryParseJsonObject(response.text) ?? {};
    const result = {
      text: typeof parsed.text === "string" ? parsed.text : "",
      entities: Array.isArray(parsed.entities)
        ? (parsed.entities as ExtractionResult["entities"])
        : [],
      unclear: parsed.unclear === true,
      unclearNote:
        typeof parsed.unclearNote === "string" ? parsed.unclearNote : undefined,
    };
    if (result.unclear || result.text.trim().length === 0) {
      throw Errors.ocrUnclear(result.unclearNote);
    }
    return result;
  }
}
