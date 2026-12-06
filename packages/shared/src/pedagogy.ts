/**
 * Pedagogy engine (Phase 3).
 *
 * The orchestrator (Phase 1) answers "which task, which stage". This module
 * answers the next question: "given what the student just did, what is the ONE
 * teaching action now?" It is pure, deterministic and persona-blind, so the
 * strategy sequence can be tested against a fixed learner script and two
 * personas cannot teach differently.
 *
 * The assistance ladder is enforced here, not in prompt prose:
 *   encourage -> guiding question -> contextual hint -> smaller steps ->
 *   similar example -> explain
 *
 * Two policies that used to live only in the model's instructions:
 *  - a short, unsupported correct answer is PROBED for reasoning before the
 *    task is closed;
 *  - after two failed rephrasings the representation changes (visual, worked
 *    example or analogy), it is not repeated a third time.
 */
import type { HelpLevel, SessionMode } from "./types.js";
import type { LessonStage, LessonStrategy, LessonTaskStatus } from "./lesson.js";
import {
  approachModality,
  EXPLANATION_APPROACHES,
  type ExplanationApproach,
} from "./reflection.js";
import { chooseVerification, type UnderstandingLevel, type VerificationTask } from "./verification.js";

export const ASSISTANCE_LADDER = [
  "encourage",
  "guiding_question",
  "contextual_hint",
  "smaller_steps",
  "similar_example",
  "explain",
] as const;
export type AssistanceRung = (typeof ASSISTANCE_LADDER)[number];

export type PedagogyModality = "verbal" | "visual" | "worked_example" | "analogy";

export interface LearnerSignals {
  message: string;
  /** The student's message answers a question the tutor posed last turn. */
  answerToQuiz: boolean;
  /** Server-side grading, when the answer was graded this turn. */
  gradedCorrect?: boolean;
  /** False when the answer is a bare result with no visible reasoning. */
  supportedAnswer?: boolean;
  asksForHint: boolean;
  wantsExplanation: boolean;
  forceDirect: boolean;
  newProblem: boolean;
  strongReset: boolean;
  /** The student is answering a reasoning probe from the previous turn. */
  probeAnswer?: boolean;
  /** Phase 11: the student claimed understanding without showing any. */
  claimsUnderstanding?: boolean;
}

export interface PedagogyState {
  helpLevel: HelpLevel;
  stage: LessonStage;
  /** Current rung, persisted so a reload does not restart the ladder. */
  rung?: AssistanceRung;
  hintLevel: number;
  maxHintLevel: number;
  rephraseCount: number;
  probeCount: number;
  taskAttempts: number;
  taskStatus?: LessonTaskStatus;
  previousStrategy?: LessonStrategy;
  hasPlan: boolean;
  allTasksDone: boolean;
  /** The concept has a misconception seen more than once. */
  recurringMisconception?: boolean;
  /** Phase 6: the lesson mode constrains which actions are allowed. */
  mode?: SessionMode;
  /**
   * Phase 9: the reflection verdict on the last teaching move. It can only
   * BAN an approach; it never chooses the turn's strategy by itself.
   */
  reflection?: {
    mustChange: boolean;
    nextApproach?: ExplanationApproach;
    tried: readonly ExplanationApproach[];
    escalateToDiagnostic: boolean;
  };
  /**
   * Phase 10: the learner's teaching style as an ordered approach preference.
   * It only decides WHICH explanation comes first; it never changes the
   * strategy, the ladder or the plan.
   */
  approachPreference?: readonly ExplanationApproach[];
  /** Phase 11: the concept a verification would check. */
  concept?: string;
  /** Phase 11: the highest understanding level already demonstrated. */
  shownLevel?: UnderstandingLevel;
  /** Phase 11: failed checks in a row, so a check never loops forever. */
  verificationFailures?: number;
  /** Phase 12: an earlier concept the learner's own record shows is weak. */
  prerequisite?: { concept: string; why: string };
}

export interface PedagogyDecision {
  strategy: LessonStrategy;
  stage: LessonStage;
  rung: AssistanceRung;
  hintLevel?: number;
  modality: PedagogyModality;
  /** Ask the student to show reasoning before accepting a correct answer. */
  probe: boolean;
  /** The representation changed this turn (visual, worked example, analogy). */
  changeModality: boolean;
  rephraseCount: number;
  probeCount: number;
  /** Phase 9: the approach this turn must use, when it is an explanation. */
  approach?: ExplanationApproach;
  /** Phase 9: stop explaining and isolate the missing prerequisite. */
  diagnostic?: boolean;
  /** Phase 11: the understanding check this turn must pose. */
  verification?: VerificationTask;
  /** Phase 12: the prerequisite to teach before this task. */
  prerequisite?: { concept: string; why: string };
  reason: string;
}

export function rungIndex(rung: AssistanceRung): number {
  return ASSISTANCE_LADDER.indexOf(rung);
}

/** The deepest rung this help level allows; the engine never exceeds it. */
export function rungCeiling(helpLevel: HelpLevel): AssistanceRung {
  switch (helpLevel) {
    case "socratic":
      return "contextual_hint";
    case "hints":
      return "smaller_steps";
    case "step_by_step":
      return "similar_example";
    case "direct":
      return "explain";
  }
}

/** Where the ladder starts when nothing has gone wrong yet. */
export function defaultRung(helpLevel: HelpLevel): AssistanceRung {
  switch (helpLevel) {
    case "socratic":
    case "hints":
      return "guiding_question";
    case "step_by_step":
      return "smaller_steps";
    case "direct":
      return "explain";
    default:
      return "guiding_question";
  }
}

export function nextRung(current: AssistanceRung, helpLevel: HelpLevel): AssistanceRung {
  const ceiling = rungIndex(rungCeiling(helpLevel));
  const next = Math.min(rungIndex(current) + 1, ceiling);
  return ASSISTANCE_LADDER[next] ?? "guiding_question";
}

/**
 * "Supported" means the student showed the reasoning, not just a result.
 * This is what decides whether a correct answer is probed.
 */
export function classifyAnswerSupport(text: string): "empty" | "unsupported" | "supported" {
  const clean = text.trim();
  if (!clean) return "empty";
  if (
    /\b(because|since|therefore|so that|first|then|next|step|i (added|multiplied|divided|subtracted|used|converted|found|counted|split))\b/i.test(
      clean,
    )
  ) {
    return "supported";
  }
  // A bare result, however it is written ("5/12", "twelve", "2+2"), is not
  // reasoning: it gets probed before the task closes.
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 3 || clean.length <= 12) return "unsupported";
  if (/^[-+]?\d+([.,]\d+)?(\s*\/\s*[-+]?\d+)?$/.test(clean)) return "unsupported";
  return "supported";
}

export function detectConfusion(text: string): boolean {
  return /\b(i (still )?(don'?t|do not) (get|understand|follow)|i'?m (confused|lost)|confus(ed|ing)|no idea|makes no sense|not making sense|i don'?t follow|huh)\b/i.test(
    text,
  );
}

export function detectRepeatRequest(text: string): boolean {
  return /\b(again|repeat|say that again|one more time|rephrase|another way|different way|explain it differently)\b/i.test(
    text,
  );
}

const MODALITY_LABEL: Record<PedagogyModality, string> = {
  verbal: "words",
  visual: "a simple diagram on the board",
  worked_example: "a fully worked example of the same step",
  analogy: "a different everyday analogy",
};

/**
 * The instruction the model receives for the chosen rung. This replaces the
 * strategic ladder that used to be spelled out in the system prompt.
 */
export function assistanceInstruction(
  rung: AssistanceRung,
  modality: PedagogyModality,
  hintLevel?: number,
  maxHintLevel?: number,
): string {
  const cap =
    maxHintLevel !== undefined && hintLevel !== undefined ? ` (level ${hintLevel}, ceiling ${maxHintLevel})` : "";
  switch (rung) {
    case "encourage":
      return "ACKNOWLEDGE what the student did well in one sentence, then hand the next step back to them.";
    case "guiding_question":
      return "ASK one guiding question that points at the next step. Do not give the step away.";
    case "contextual_hint":
      return `GIVE one contextual hint tied to THIS problem${cap}. Do not reveal the final answer.`;
    case "smaller_steps":
      return `BREAK the step into a smaller piece and work only that piece${cap}.`;
    case "similar_example":
      return `CHANGE THE REPRESENTATION: show ${MODALITY_LABEL[modality]}. Do not repeat the explanation that already failed.`;
    case "explain":
      return `EXPLAIN the idea fully in plain language, using ${MODALITY_LABEL[modality]}, then check in.`;
  }
}

/**
 * Phase 9: the approach this explanation must use. An approach the reflection
 * engine banned is never returned while an alternative exists, and the
 * reflection's own recommendation always wins over the default preference.
 */
function chooseApproach(
  state: PedagogyState,
  preferred: ExplanationApproach,
): ExplanationApproach {
  const tried = state.reflection?.tried ?? [];
  // Order of authority: the learner's style, then the reflection engine's
  // recommendation, then the default for this rule, then anything untried.
  const candidates: ExplanationApproach[] = [
    ...(state.approachPreference ?? []),
    ...(state.reflection?.nextApproach ? [state.reflection.nextApproach] : []),
    preferred,
    ...EXPLANATION_APPROACHES,
  ];
  return candidates.find((approach) => !tried.includes(approach)) ?? preferred;
}

/** Three distinct approaches failed on this concept: diagnose, do not explain. */
function mustDiagnose(state: PedagogyState): boolean {
  return state.reflection?.escalateToDiagnostic === true;
}

function diagnosticDecision(state: PedagogyState, base: Omit<PedagogyDecision, "stage" | "strategy" | "reason">): PedagogyDecision {
  return {
    ...base,
    stage: "check",
    strategy: "question",
    rung: "guiding_question",
    approach: "guided_discovery",
    modality: "verbal",
    changeModality: true,
    diagnostic: true,
    reason:
      "three different explanations have failed on this concept; stop explaining and isolate the missing prerequisite with one question",
  };
}

/**
 * The rule table, in precedence order. Every branch is defensible from the
 * student's signal and the plan; none depends on persona.
 */
export function decidePedagogy(
  state: PedagogyState,
  signals: LearnerSignals,
): PedagogyDecision {
  const rung = state.rung ?? defaultRung(state.helpLevel);
  const base = {
    rung,
    modality: "verbal" as PedagogyModality,
    probe: false,
    changeModality: false,
    rephraseCount: state.rephraseCount,
    probeCount: state.probeCount,
  };
  const stuck = signals.asksForHint || detectConfusion(signals.message);
  const repeated = detectRepeatRequest(signals.message);

  if (!state.hasPlan) {
    if (signals.newProblem && signals.strongReset) {
      return {
        ...base,
        stage: "explain",
        strategy: "explain",
        rung: "explain",
        approach: "direct",
        reason: "a new topic was stated and there is no plan yet; teach its first beat",
      };
    }
    return {
      ...base,
      stage: "warmup",
      strategy: "question",
      reason: "the lesson has no plan yet; ask what the student wants to learn",
    };
  }

  if (state.allTasksDone) {
    return {
      ...base,
      stage: "recap",
      strategy: "recap",
      rung: "encourage",
      reason: "every planned task is closed; summarise what the student can do",
    };
  }

  // 1. The student answered the pending question. (graded first: a test still grades)
  if (signals.answerToQuiz) {
    if (signals.gradedCorrect === false) {
      const change = state.rephraseCount >= 2 || state.taskAttempts >= 3;
      const next = change ? "similar_example" : nextRung(rung, state.helpLevel);
      const approach = change ? chooseApproach(state, "visual") : "direct";
      return {
        ...base,
        stage: "assess",
        strategy: "correct",
        rung: next,
        approach,
        modality: change ? approachModality(approach) : "verbal",
        changeModality: change,
        rephraseCount: state.rephraseCount + 1,
        // Test mode: feedback on the wrong step, but no hint ladder.
        hintLevel:
          state.mode === "test" ? 0 : Math.min(state.hintLevel + 1, state.maxHintLevel),
        reason: state.mode === "test"
          ? "test mode: mark the step wrong and ask for another attempt, without hinting"
          : change
          ? "the same step has failed repeatedly; correct it through a different representation"
          : "the answer was wrong; correct the specific step and hand it back",
      };
    }
    if (signals.gradedCorrect === true) {
      if (signals.supportedAnswer === false && state.probeCount === 0) {
        // Correct but unjustified: ask for the reasoning BEFORE closing the task.
        return {
          ...base,
          stage: "assess",
          strategy: "question",
          rung: "guiding_question",
          probe: true,
          probeCount: 1,
          reason:
            "the answer is correct but shows no reasoning; probe how the student got it before closing the task",
        };
      }
      return {
        ...base,
        stage: "assess",
        strategy: "assess",
        rung: "encourage",
        probeCount: 0,
        rephraseCount: 0,
        reason: "the answer was graded; confirm it and let the ladder reset",
      };
    }
    return {
      ...base,
      stage: "assess",
      strategy: "assess",
      rung: nextRung(rung, state.helpLevel),
      reason: "the student answered; assess it before teaching anything new",
    };
  }

  // 2. TEST MODE: assessment. Once a submitted answer has been graded above, no
  // hint, no explanation and no worked demonstration may be produced, even if
  // the student asks for one. Enforced in code, not in prompt prose.
  if (state.mode === "test") {
    return {
      ...base,
      stage: "check",
      strategy: "question",
      rung: "guiding_question",
      hintLevel: 0,
      reason:
        "test mode: ask for the student's own attempt; hints, explanations and reveals are disabled",
    };
  }

  // 2b. Phase 12: a weak prerequisite outranks teaching the advanced concept.
  // It fires before any generic "teach me" request, and only when the learner's
  // own evidence says the earlier idea is missing (never on a guess). An
  // explicit "just tell me the answer" still overrides it.
  if (state.prerequisite && state.taskStatus === "pending" && !signals.forceDirect) {
    return {
      ...base,
      stage: "check",
      strategy: "question",
      rung: "guiding_question",
      approach: "guided_discovery",
      prerequisite: state.prerequisite,
      reason: `the learner's record shows "${state.prerequisite.concept}" is weak; check that before teaching this task`,
    };
  }

  // 3. Explicit requests always win: a student asking to be taught gets taught.
  if (signals.forceDirect || signals.wantsExplanation) {
    // Phase 9: after three failed approaches an explanation is not the answer
    // to "I still don't get it". An explicit "just tell me" still overrides.
    if (!signals.forceDirect && mustDiagnose(state)) {
      return diagnosticDecision(state, base);
    }
    const change = state.rephraseCount >= 2 || Boolean(state.reflection?.mustChange);
    const approach = chooseApproach(state, change ? "visual" : "direct");
    return {
      ...base,
      stage: "explain",
      strategy: "explain",
      rung: "explain",
      approach,
      modality: change ? approachModality(approach) : "verbal",
      changeModality: change,
      reason: signals.forceDirect
        ? "the student explicitly asked for the answer and reasoning"
        : change
          ? "the student asked again; the previous explanation did not land, change the approach"
          : "the student asked to be taught or had something explained",
    };
  }

  // 4. Answering a reasoning probe: accept the justification or ask for it.
  if (signals.probeAnswer) {
    if (signals.supportedAnswer !== false) {
      return {
        ...base,
        stage: "assess",
        strategy: "assess",
        rung: "encourage",
        probeCount: 0,
        rephraseCount: 0,
        reason: "the student justified the answer; it can be accepted",
      };
    }
    return {
      ...base,
      stage: "check",
      strategy: "hint",
      rung: "contextual_hint",
      probeCount: 1,
      reason: "the reasoning is still missing; hint at showing the step",
    };
  }

  // 4b. Phase 11: "I get it" is a claim, not evidence. It buys a check, never
  // an assessment. Test mode already returned above, so a test never verifies.
  if (signals.claimsUnderstanding) {
    const task = chooseVerification({
      concept: state.concept,
      shown: state.shownLevel,
      failedAttempts: state.verificationFailures ?? 0,
    });
    return {
      ...base,
      stage: "check",
      strategy: "question",
      rung: "guiding_question",
      verification: task,
      approach: "guided_discovery",
      modality: "verbal",
      reason:
        "the student said they understood; that is a claim, so ask one question that demonstrates it",
    };
  }

  // 5. Teach-back: the student is explaining; grade the reasoning, do not
  // re-teach over the top of their attempt.
  if (state.mode === "teach_back" && !signals.answerToQuiz) {
    const words = signals.message.trim().split(/\s+/).filter(Boolean).length;
    if (signals.supportedAnswer !== false && words >= 12) {
      return {
        ...base,
        stage: "assess",
        strategy: "assess",
        rung: "encourage",
        reason: "teach-back mode: the student explained the idea; grade the reasoning",
      };
    }
  }

  // 6. A recurring wrong rule outranks ordinary teaching: confront it with a
  // counter-example instead of explaining the correct method again.
  if (state.recurringMisconception) {
    return {
      ...base,
      stage: "explain",
      strategy: "demonstrate",
      rung: "similar_example",
      approach: "step_by_step",
      modality: "worked_example",
      changeModality: true,
      reason:
        "a recurring misconception is active; confront the wrong rule with a worked counter-example",
    };
  }

  // 7. Stuck, confused, or asked to repeat.
  if (stuck || repeated) {
    const newCount = state.rephraseCount + 1;
    // Two rephrasings may fail; the third request changes the approach. A
    // reflection verdict saying the last move failed changes it immediately.
    const change = newCount >= 3 || Boolean(state.reflection?.mustChange);
    if (change && mustDiagnose(state)) {
      return diagnosticDecision(state, base);
    }
    const approach = change ? chooseApproach(state, "visual") : undefined;
    const next = change ? "similar_example" : nextRung(rung, state.helpLevel);
    return {
      ...base,
      stage: "practice",
      strategy: change ? "demonstrate" : "hint",
      rung: next,
      approach,
      modality: approach ? approachModality(approach) : "verbal",
      changeModality: change,
      rephraseCount: newCount,
      hintLevel: Math.min(state.hintLevel + (change ? 0 : 1), state.maxHintLevel),
      reason: change
        ? "the previous explanation did not land; change the approach instead of repeating it"
        : "the student said they are stuck; climb one rung of the assistance ladder",
    };
  }

  // 8. What the plan says about this task.
  if (state.taskStatus === "needs_review") {
    const change = state.taskAttempts >= 2;
    return {
      ...base,
      stage: "practice",
      strategy: change ? "demonstrate" : "explain",
      rung: change ? "similar_example" : nextRung(rung, state.helpLevel),
      approach: "step_by_step",
      modality: change ? "worked_example" : "verbal",
      changeModality: change,
      reason: change
        ? "this task has failed repeatedly; demonstrate a similar worked example"
        : "this task needs reinforcement before another attempt",
    };
  }

  if (state.taskStatus === "pending" || state.previousStrategy === undefined) {
    return {
      ...base,
      stage: "explain",
      strategy: "explain",
      rung: "explain",
      approach: "step_by_step",
      reason: "teach this task before asking the student to attempt it",
    };
  }

  if (state.previousStrategy === "question") {
    return {
      ...base,
      stage: "check",
      strategy: "hint",
      rung: nextRung(rung, state.helpLevel),
      hintLevel: Math.min(state.hintLevel + 1, state.maxHintLevel),
      reason: "the check-in question was already asked; offer the next small hint",
    };
  }

  return {
    ...base,
    stage: "practice",
    strategy: "question",
    rung,
    reason: "the student has been taught this task; ask them to attempt it",
  };
}

export interface GradedOutcome {
  correct: boolean;
  /** The answer showed reasoning, not just a result. */
  supported: boolean;
  /** This answer was itself a response to a reasoning probe. */
  probeAnswer?: boolean;
}

export interface LadderUpdate {
  rung: AssistanceRung;
  rephraseCount: number;
  probeCount: number;
  modality: PedagogyModality;
  /** Ask for reasoning on the next turn instead of closing the task. */
  probeNext: boolean;
  reason: string;
}

/**
 * Where the ladder stands after a graded answer. Kept separate from
 * `decidePedagogy` because grading happens after the turn is generated.
 *
 * A correct-but-unsupported answer is NOT accepted the first time: the task
 * stays open and the next turn probes for the reasoning. A second unsupported
 * answer after a probe is accepted (the student was already asked once), so the
 * loop is bounded.
 */
export function applyGradedOutcome(
  state: PedagogyState,
  outcome: GradedOutcome,
): LadderUpdate {
  if (outcome.correct) {
    if (!outcome.supported && state.probeCount === 0 && !outcome.probeAnswer) {
      return {
        rung: "guiding_question",
        rephraseCount: state.rephraseCount,
        probeCount: 1,
        modality: "verbal",
        probeNext: true,
        reason:
          "the answer is correct but shows no reasoning; probe how the student got it before closing the task",
      };
    }
    return {
      rung: "encourage",
      rephraseCount: 0,
      probeCount: 0,
      modality: "verbal",
      probeNext: false,
      reason: "the answer was correct with enough reasoning to accept it",
    };
  }

  const newCount = state.rephraseCount + 1;
  const change = newCount >= 3 || state.taskAttempts >= 3;
  return {
    rung: change
      ? "similar_example"
      : nextRung(state.rung ?? defaultRung(state.helpLevel), state.helpLevel),
    rephraseCount: newCount,
    probeCount: 0,
    modality: change ? "worked_example" : "verbal",
    probeNext: false,
    reason: change
      ? "the same step has failed repeatedly; change the representation instead of rephrasing"
      : "the answer was wrong; correct the specific step and hand it back",
  };
}
