/**
 * Shared pedagogical and deterministic blackboard helpers used across both
 * `TutoringService` and unified `DialogueAdapter` implementations
 * (`LocalCascadeAdapter` and `GeminiLiveAdapter`), ensuring quiz grading, XP,
 * SRS scheduling, illustrations, new-problem headers, and student echo chalk
 * behave consistently regardless of provider.
 */
import { normalizeSpokenMath } from "@local-live-tutor/shared";
import type {
  BadgeId,
  Quiz,
  QuizGrading,
  Session,
  StudyStats,
  TutorResponse,
  UpdateSessionInput,
  WhiteboardOpType,
} from "@local-live-tutor/shared";
import type { PreferencesRepo } from "../../db/repos/preferences.js";
import type { QuizRepo } from "../../db/repos/quiz.js";
import type { MessageRepo, SessionRepo } from "../../db/repos/session.js";
import type { SrsRepo } from "../../db/repos/srs.js";
import type { StudyStatsRepo } from "../../db/repos/studyStats.js";
import { resolveEducationalImage } from "../images/resolver.js";

/** XP awards (ADR-0006 gamification). */
export const XP_CORRECT_QUIZ = 10;
export const XP_PARTICIPATION = 2;

const NEW_PROBLEM_PATTERNS: RegExp[] = [
  /\b(let'?s|let us)\s+(solve|do|learn|study|work on|tackle|practice|go over|review|start|try)\b/i,
  /\b(help me (with|solve|understand)|teach me|explain (to )?me|i want to learn|i need help with|can you (solve|explain|teach|help))\b/i,
  /\b(solve|simplify|calculate|evaluate|factor(?:i[sz]e)?|derive|prove|convert|translate|conjugate)\b/i,
  /\b(what is|what'?s|what are|why (does|do|is|are)|how (does|do|can)|define|describe)\b/i,
];

/** True when a student utterance explicitly asks to finish/wrap up the lesson. */
export function isConversationalFinish(content: string): boolean {
  return /\b(i'?m done|i am done|that'?s all (for )?today|i'?m finished|i am finished|finish the lesson|let'?s (wrap|call it)|wrap (it )?up|end (the )?(lesson|session)|that'?s it for today)\b/i.test(
    content,
  );
}

/** True when the student introduces a new problem or question to work on. */
export function isNewProblemStatement(content: string): boolean {
  const c = content.trim();
  if (c.length < 3 || c.length > 500) return false;
  if (
    /^(yes|no|ok(ay)?|sure|go on|continue|next|wait|stop|hold on|sorry|actually|i don'?t know|idk|i'?m done|i am done|done|thanks|thank you|that'?s all)\b/i.test(
      c,
    )
  ) {
    return false;
  }
  if (
    /\b(apologize|confusion|skipping|clearing the board|skip the board|why are we)\b/i.test(c)
  ) {
    return false;
  }
  if (c.length > 140 && !/[=+\-*/^]/.test(c) && !/\b(new|next|another)\s+(problem|question|equation)\b/i.test(c)) {
    return false;
  }
  return NEW_PROBLEM_PATTERNS.some((re) => re.test(c));
}

/** Explicit cue that the student is starting a DIFFERENT problem than the
 * one already on the board. A question mid-lesson ("what is x?") is not a
 * new section; "next problem" / "let's solve this one" is. */
export function isExplicitNewProblemCue(content: string): boolean {
  return (
    /\b(new|next|another|different|second)\s+(problem|question|equation|example|exercise)\b/i.test(content) ||
    /\b(let'?s|let us|can you|could you|i want to)\s+(now\s+)?(solve|do|try|work on|start)\b/i.test(content) ||
    /\bstart over\b/i.test(content)
  );
}

/**
 * A section divider is only warranted when the board has no problem yet, or
 * the student explicitly asks for a new one. This is what stops the board
 * from printing "─── New problem ───" on every single turn.
 */
export function shouldStartNewProblemSection(
  content: string,
  extractedProblem: string | undefined,
): boolean {
  const hasProblem = Boolean(extractedProblem && extractedProblem.trim().length > 0);
  // An explicit "next problem / let's solve" always opens a section, even when
  // the phrasing alone would not match the looser problem patterns.
  if (hasProblem && isExplicitNewProblemCue(content)) return true;
  if (!isNewProblemStatement(content)) return false;
  return !hasProblem;
}

/** Does the persisted board already show a problem/section header? */
export function boardHasProblemHeader(
  ops: Array<{ type: string; payload: Record<string, unknown> }>,
): boolean {
  return ops.some(
    (op) =>
      op.type === "write" &&
      /\b(new problem|problem:)/i.test(String(op.payload.text ?? "")),
  );
}

/** One decision for opening a new board section (all providers use it). */
export function shouldOpenNewSection(
  content: string,
  extractedProblem: string | undefined,
  boardHasSection = false,
): boolean {
  if (!shouldStartNewProblemSection(content, extractedProblem)) return false;
  if (boardHasSection && !isExplicitNewProblemCue(content)) return false;
  return true;
}

/** True when the incoming "student" text is really the tutor's own spoken
 * reply picked up by the microphone (speaker echo). Compared as normalized
 * words so math notation ("3x + 5") matches the spoken form ("three x plus 5").
 */
export function isTutorEchoTurn(content: string, lastTutorContent: string | undefined): boolean {
  if (!lastTutorContent || lastTutorContent.trim().length < 20) return false;
  const words = (text: string) =>
    normalizeSpokenMath(text)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  const candidate = words(content);
  if (candidate.length === 0) return false;
  const tutorSet = new Set(words(lastTutorContent));
  if (tutorSet.size === 0) return false;
  const hits = candidate.filter((w) => tutorSet.has(w)).length;
  return candidate.length >= 2 && hits / candidate.length >= 0.6;
}

/** Strips conversational framing so the chalked problem stays clean and focused. */
export function extractProblemText(content: string): string {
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
 * True when the student's message asks for a hint/explanation/next question
 * rather than attempting to answer the pending quiz.
 */
export function answerIsNewRequest(quiz: { question: string }, content: string): boolean {
  void quiz;
  const c = content.toLowerCase();
  return /\b(hint|explain|flashcard|summar|recap|next question|another question|i don't know|skip)\b/.test(
    c,
  );
}

/** Deterministic fallback grader when a model omits `quiz_grading`. */
export function fallbackGrade(
  quiz: { question: string; answer: string },
  studentAnswer: string,
): QuizGrading | undefined {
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

const IMAGE_NOISE_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "into", "about", "over",
  "image", "images", "picture", "pictures", "photo", "diagram", "diagrams",
  "illustration", "drawing", "draw", "show", "showing", "explain", "explaining",
  "explanation", "example", "examples", "simple", "basic", "easy", "best",
]);

/** Does a resolved image's article title belong to the lesson text? */
export function illustrationMatchesTitle(
  title: string | undefined,
  corpus: string,
): boolean {
  if (!title) return true; // generated art has no article title to check
  const tokens = (value: string) =>
    (value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(
      (w) => !IMAGE_NOISE_WORDS.has(w),
    );
  const titleWords = tokens(title);
  if (titleWords.length === 0) return true;
  const corpusWords = new Set(tokens(corpus));
  return titleWords.some((w) => corpusWords.has(w));
}

/**
 * Removes "I can't write on the board" style refusals. The tutor always can
 * write through whiteboard_operations, so saying otherwise is false and
 * confusing to the student.
 */
export function stripBoardRefusal(message: string): string {
  const cleaned = message
    .replace(
      /(?:i (?:can'?t|cannot|am unable to|am not able to|don'?t have the ability to)|i'?m unable to)[^.!?]{0,80}(?:board|chalk|write|draw|whiteboard)[^,.!?]*[,.]?/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length >= 8 ? cleaned : message;
}

/** True when an op puts the tutor's own teaching on the board. */
export function isTutorChalkOp(op: {
  type: string;
  payload: Record<string, unknown>;
}): boolean {
  if (op.type !== "write" && op.type !== "draw_equation") return false;
  const text = String(op.payload.text ?? op.payload.latex ?? "").trim();
  if (text.length < 3) return false;
  if (/^(you\s*:|problem\s*:|new problem)/i.test(text)) return false;
  return true;
}

const NON_TEACHING_START =
  /^(hi|hey|hello|sure|okay|ok|great|nice|good|well|right|exactly|correct|not quite|you got|that'?s right|good job|well done|let'?s|let me|i'?ll|i will|do you|can you|could you|would you|are you|shall we|ready|what do you|how do you|why do you)\b/i;

/**
 * Model-proof chalk: when a tutor turn contains real teaching but the model
 * forgot to emit whiteboard_operations, the backend chalks the key sentences
 * itself. A teacher always writes the important line while explaining.
 */
export function buildExplanationChalkOps(
  message: string,
  existingOps: Array<{ type: string; payload: Record<string, unknown> }>,
  maxLines = 2,
): Array<{ type: "write"; payload: Record<string, unknown> }> {
  const clean = message
    .replace(/[*_`#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length < 30) return [];
  const sentences = clean.match(/[^.!?\u0964]+[.!?\u0964]+|[^.!?\u0964]+$/g) ?? [];
  const already = existingOps
    .filter((op) => op.type === "write" || op.type === "draw_equation")
    .map((op) => String(op.payload.text ?? op.payload.latex ?? "").toLowerCase())
    .join(" ");
  const chosen: string[] = [];
  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim().replace(/^[-•]\s*/, "");
    if (sentence.length < 20) continue;
    if (sentence.endsWith("?")) continue;
    if (NON_TEACHING_START.test(sentence)) continue;
    if (/\b(make sense|understand|ready to continue|shall we|do you follow)\b/i.test(sentence)) {
      continue;
    }
    if (/\b(really interesting|great question|good question|interesting (topic|point)|fun debate|let'?s get back)\b/i.test(sentence)) {
      continue;
    }
    const words = sentence.split(/\s+/).filter(Boolean);
    if (words.length < 5) continue;
    let line = sentence.slice(0, 150);
    if (sentence.length > 150) line = `${line.replace(/\s+\S*$/, "")}…`;
    const probe = line.toLowerCase().slice(0, 60);
    if (already.includes(probe)) continue;
    if (chosen.some((existing) => existing.toLowerCase().includes(probe))) continue;
    chosen.push(line);
    if (chosen.length >= maxLines) break;
  }
  return chosen.map((text) => ({
    type: "write" as const,
    payload: { x: 40, y: 60, text, kind: "explanation" as const },
  }));
}

/** Fetches an educational image op when helpful for the active topic. */
export async function buildIllustrationOp(
  topic: string | undefined,
  message: string,
  language?: string,
  expectedTopic?: string,
): Promise<{
  type: "image";
  payload: { url: string; x: number; y: number; w: number; label: string; credit?: string };
} | null> {
  const description = (topic ?? message ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
  if (description.length < 3) return null;
  // Relevance gate: a picture of logic gates must not appear in a recursion
  // lesson just because it was the top search hit.
  const corpus = `${expectedTopic ?? topic ?? ""} ${message}`.slice(0, 400);
  let resolved = await resolveEducationalImage(description, language);
  if (resolved && !illustrationMatchesTitle(resolved.title, corpus)) resolved = null;
  if (!resolved && expectedTopic && expectedTopic.trim().length >= 3) {
    resolved = await resolveEducationalImage(expectedTopic.trim().slice(0, 90), language);
    if (resolved && !illustrationMatchesTitle(resolved.title, corpus)) resolved = null;
  }
  if (!resolved) return null;
  return {
    type: "image",
    payload: {
      url: resolved.url,
      x: 0,
      y: 0,
      w: 420,
      // The article title is an accurate written caption for the picture;
      // the raw search phrase stays only as a fallback.
      label: (resolved.title ?? description).slice(0, 120),
      credit: resolved.credit,
    },
  };
}

/** Deterministic verdict chalk rendered directly under the student's attempt. */
export function buildVerdictOp(grading: {
  correct: boolean;
  feedback: string;
}): { type: "write"; payload: { x: number; y: number; text: string; kind: "answer" } } {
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

/** Ensures a posed quiz is visibly chalked if the model only spoke it. */
export function buildQuizChalkOp(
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

/** Records repeated help/simplification patterns (best-effort personalization). */
export function trackStudentPatterns(
  preferences: PreferencesRepo | undefined,
  session: Session,
  content: string,
): void {
  if (!preferences) return;
  try {
    if (/\b(hint|give me a hint|help me|stuck)\b/i.test(content)) {
      preferences.bumpPattern(session.profileId, "hints");
    }
    if (
      /\b(simpler|simplify|don'?t understand|too (hard|complex)|easier|explain that (again|differently))\b/i.test(
        content,
      )
    ) {
      preferences.bumpPattern(session.profileId, "simplify");
    }
  } catch {
    // Pattern tracking must never disturb a lesson
  }
}

export type QuizOutcome = {
  answeringQuiz: boolean;
  movedOn: boolean;
  pendingQuiz?: Quiz;
  xpAward?: number;
  quizCorrectDelta?: number;
  statsAfter?: StudyStats;
  newBadges: BadgeId[];
  pendingQuizAfter?: Quiz;
};

/** Evaluates pending quiz answers, updates XP/streaks/SRS, and returns outcomes. */
export function processTurnQuizEffects(params: {
  session: Session;
  studentContent: string;
  structured: TutorResponse;
  messages: MessageRepo;
  quiz: QuizRepo;
  studyStats: StudyStatsRepo;
  srs?: SrsRepo;
}): QuizOutcome {
  const { session, studentContent, structured, messages, quiz, studyStats, srs } = params;
  const previousTurn = messages.lastTutorMessage(session.id);
  const pendingQuiz = previousTurn?.quiz;
  const newProblem = isNewProblemStatement(studentContent);
  const strongReset =
    newProblem &&
    (!/^(what|why|how|define|describe)\b/i.test(studentContent.trim()) ||
      !session.extractedProblem);
  const movedOn = newProblem && strongReset;
  const answeringQuiz =
    pendingQuiz != null && !movedOn && !answerIsNewRequest(pendingQuiz, studentContent);

  if (structured.quiz_grading && !answeringQuiz) {
    structured.quiz_grading = undefined;
  }
  if (answeringQuiz && !structured.quiz_grading) {
    structured.quiz_grading = fallbackGrade(pendingQuiz!, studentContent);
    if (structured.quiz_grading) {
      structured.message = `${structured.message}\n\n${
        structured.quiz_grading.correct ? "That's right" : "Not quite"
      } — ${structured.quiz_grading.feedback}`;
    }
  }

  let xpAward: number | undefined;
  let quizCorrectDelta: number | undefined;
  let statsAfter: StudyStats | undefined;
  let newBadges: BadgeId[] = [];

  if (answeringQuiz && structured.quiz_grading) {
    const recorded = studyStats.recordAnswer(
      structured.quiz_grading.correct,
      structured.quiz_grading.correct ? XP_CORRECT_QUIZ : XP_PARTICIPATION,
    );
    statsAfter = recorded.stats;
    newBadges = recorded.newBadges;
    quiz.create({
      sessionId: session.id,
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

    if (pendingQuiz && srs) {
      const card = srs.matchFront(session.profileId, pendingQuiz.question);
      if (card) {
        srs.grade(session.profileId, card.front, structured.quiz_grading.correct ? 2 : 0);
      }
    }
  }

  const pendingQuizAfter =
    answeringQuiz && structured.quiz_grading
      ? structured.quiz_grading.correct
        ? undefined
        : pendingQuiz
      : (structured.quiz ?? (pendingQuiz && !movedOn ? pendingQuiz : undefined));

  return {
    answeringQuiz,
    movedOn,
    pendingQuiz,
    xpAward,
    quizCorrectDelta,
    statsAfter,
    newBadges,
    pendingQuizAfter,
  };
}

/** Updates session title/topic/subject/XP/quiz counts atomically. */
export function updateSessionFromTurn(params: {
  sessions: SessionRepo;
  session: Session;
  structured?: Partial<TutorResponse>;
  quizOutcome: QuizOutcome;
  /** Verbatim problem the board just recorded for a new section. */
  problemText?: string;
  /** Effective lesson language for this turn (auto-detected or pinned). */
  language?: string;
  /** Keep following the student's language (auto) instead of pinning. */
  languageAuto?: boolean;
}): Session {
  const { sessions, session, structured, quizOutcome, problemText, language, languageAuto } = params;
  const patch: UpdateSessionInput & {
    xpAward?: number;
    quizCorrectDelta?: number;
    quizAskedDelta?: number;
  } = {};

  if (!session.extractedProblem && (structured?.topic || problemText)) {
    const topic = (structured?.topic ?? problemText ?? "").slice(0, 300);
    patch.extractedProblem = topic;
    patch.title = topic.slice(0, 120);
    patch.currentGoal = structured?.student_action ?? `Learning: ${topic}`;
  }
  if (structured?.subject && structured.subject !== session.subject) {
    patch.subject = structured.subject;
  }
  if (language && language !== session.language) {
    patch.language = language as UpdateSessionInput["language"];
  }
  if (languageAuto !== undefined && languageAuto !== session.languageAuto) {
    patch.languageAuto = languageAuto;
  }
  if (quizOutcome.xpAward !== undefined) patch.xpAward = quizOutcome.xpAward;
  if (quizOutcome.quizCorrectDelta !== undefined) {
    patch.quizCorrectDelta = quizOutcome.quizCorrectDelta;
  }
  if (quizOutcome.answeringQuiz && structured?.quiz_grading) {
    patch.quizAskedDelta = 1;
  }

  if (Object.keys(patch).length > 0) {
    return sessions.update(session.id, patch) ?? session;
  }
  return sessions.update(session.id, {}) ?? session;
}
