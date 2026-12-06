/**
 * Understanding verification (Phase 11).
 *
 * "Do you understand?" is not evidence. A learner saying yes is a claim, and
 * this module exists to make the system treat it as one: a claim buys a
 * verification task, never a mastery record.
 *
 * Six levels, from recognition to mastery, each with the kind of task that
 * actually shows it. Two rules are enforced in code rather than in prose:
 *
 *  - mastery is never granted by a verifier: it needs cross-session evidence
 *    and delayed recall (`computeMastery` in learner.ts), so a single answer
 *    can at most reach comprehension/application/transfer;
 *  - a self-report is classified, recorded as an attempt, and answered with a
 *    task above the level the learner is claiming.
 */
import type { EvidenceKind } from "./learner.js";

export const UNDERSTANDING_LEVELS = [
  "recognition",
  "recall",
  "comprehension",
  "application",
  "transfer",
  "mastery",
] as const;
export type UnderstandingLevel = (typeof UNDERSTANDING_LEVELS)[number];

export const LEVEL_RANK: Record<UnderstandingLevel, number> = {
  recognition: 0,
  recall: 1,
  comprehension: 2,
  application: 3,
  transfer: 4,
  mastery: 5,
};

export const UNDERSTANDING_LABELS: Record<UnderstandingLevel, string> = {
  recognition: "Recognises it",
  recall: "Remembers it",
  comprehension: "Can explain it",
  application: "Can use it",
  transfer: "Uses it in a new situation",
  mastery: "Consistent across sessions",
};

export const VERIFIER_KINDS = [
  "explain_own_words",
  "spot_wrong_explanation",
  "compare_concepts",
  "complete_partial_example",
  "predict_next_step",
  "apply_new_scenario",
] as const;
export type VerifierKind = (typeof VERIFIER_KINDS)[number];

export interface VerifierSpec {
  kind: VerifierKind;
  /** The level this task actually demonstrates. */
  level: UnderstandingLevel;
  /** The evidence kind a pass records. */
  evidence: EvidenceKind;
  /** How the task is described to the tutor, in one line. */
  ask: string;
}

/**
 * One task per level above recognition:
 *  - comprehension: explain it, or find the wrong explanation;
 *  - application: finish a half-done example, or predict the next step;
 *  - transfer: use it in a case the lesson never covered.
 */
export const VERIFIERS: readonly VerifierSpec[] = [
  {
    kind: "explain_own_words",
    level: "comprehension",
    evidence: "reasoning",
    ask: "ask the student to explain the idea in their own words, including WHY it works",
  },
  {
    kind: "spot_wrong_explanation",
    level: "comprehension",
    evidence: "reasoning",
    ask: "give two short statements about the idea, one wrong, and ask which is wrong and why",
  },
  {
    kind: "compare_concepts",
    level: "comprehension",
    evidence: "reasoning",
    ask: "ask how this idea differs from a closely related one, and what changes because of it",
  },
  {
    kind: "complete_partial_example",
    level: "application",
    evidence: "correct_answer",
    ask: "start a worked example and stop halfway; ask the student to finish that step and say why",
  },
  {
    kind: "predict_next_step",
    level: "application",
    evidence: "correct_answer",
    ask: "show the first move of a new problem and ask what the next move must be, and why",
  },
  {
    kind: "apply_new_scenario",
    level: "transfer",
    evidence: "transfer",
    ask: "pose a case the lesson never covered and ask the student to use the same idea in it",
  },
];

/** The task that demonstrates a level. Mastery has none by design. */
export function verifierForLevel(level: UnderstandingLevel): VerifierSpec | undefined {
  return VERIFIERS.find((verifier) => verifier.level === level);
}

/** What to verify next, given what has been demonstrated so far. */
export function nextVerificationLevel(shown?: UnderstandingLevel): UnderstandingLevel {
  if (!shown) return "comprehension";
  const next = UNDERSTANDING_LEVELS[Math.min(LEVEL_RANK[shown] + 1, 4)] ?? "comprehension";
  // A verifier never asks for mastery; that is the learner model's business.
  return next === "mastery" ? "transfer" : next;
}

const CLAIM =
  /\b(i (get|got|understand|understood) (it|this|that)|i (do )?understand|makes sense|that makes sense|got it|i'?m good|i know this|easy|obviously|of course|clear now|i'?m done)\b/i;

const ACK = /^\s*(ok(ay)?|k|yes|yeah|yep|sure|fine|right|true|agreed|mm+|hmm+)\W*$/i;

/**
 * Is this message a claim of understanding rather than a demonstration?
 *
 * A bare acknowledgement right after teaching counts too: "ok" is not evidence,
 * and it is the most common form of the claim in a spoken lesson.
 */
export function isUnderstandingClaim(message: string, options: { afterTeaching?: boolean } = {}): boolean {
  const text = message.trim();
  if (!text) return false;
  if (CLAIM.test(text)) return true;
  return Boolean(options.afterTeaching && ACK.test(text));
}

export interface VerificationTask extends VerifierSpec {
  /** The concept under check, as the lesson knows it. */
  concept?: string;
  /** One sentence the model must say, rendered from the verifier. */
  instruction: string;
}

/**
 * Choose the check for a claim.
 *
 * A learner who says "I get it" after an explanation is asked to explain it
 * (comprehension), not to confirm it. If the lesson has already verified
 * comprehension, the check moves up rather than repeating.
 */
export function chooseVerification(input: {
  concept?: string;
  /** The highest level already demonstrated on this concept, if known. */
  shown?: UnderstandingLevel;
  /** How many verification attempts have already failed in a row. */
  failedAttempts?: number;
}): VerificationTask {
  const failures = input.failedAttempts ?? 0;
  // Two failed checks in a row: drop back to application (a smaller ask)
  // instead of repeating the same failing question a third time.
  const target: UnderstandingLevel =
    failures >= 2 ? "application" : nextVerificationLevel(input.shown);
  const spec =
    verifierForLevel(target) ??
    VERIFIERS.find((verifier) => verifier.level === "comprehension") ??
    VERIFIERS[0]!;
  const concept = input.concept?.trim();
  return {
    ...spec,
    concept,
    instruction: concept
      ? `VERIFY UNDERSTANDING of "${concept}": ${spec.ask}.`
      : `VERIFY UNDERSTANDING: ${spec.ask}.`,
  };
}

/**
 * The instruction the model reads when a check is due. It carries the two hard
 * rules in words, so a model cannot decide that "yes" was good enough.
 */
export function verificationDirective(task: VerificationTask, maxChars = 500): string {
  const lines = [
    "CHECK UNDERSTANDING (the student claimed they understood; that claim is not evidence):",
    `- Task: ${task.ask}.`,
    `- This demonstrates: ${UNDERSTANDING_LABELS[task.level]}.`,
    "- Do NOT accept the claim, do NOT say \"great, you understand it\", and do NOT move to another task in this turn.",
    "- Ask exactly this one thing, then stop and wait for the answer.",
  ];
  const text = lines.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
}

export interface VerificationOutcome {
  /** Did the answer actually demonstrate the level? */
  passed: boolean;
  evidence: EvidenceKind;
  level: UnderstandingLevel;
  /** One line the tutor can use for the next move. */
  note: string;
}

/**
 * Judge a verification answer.
 *
 * Deterministic and conservative: an explanation must clear the reasoning
 * rubric; a completion/prediction must show the step; a transfer must do both.
 * A failed check records an `attempt`, which by definition can never reach
 * proficiency.
 */
export function judgeVerification(input: {
  task: VerificationTask;
  answer: string;
  reasoningPassed: boolean;
  supported: boolean;
}): VerificationOutcome {
  const words = input.answer.trim().split(/\s+/).filter(Boolean).length;
  let passed = false;
  switch (input.task.kind) {
    case "explain_own_words":
    case "spot_wrong_explanation":
    case "compare_concepts":
      passed = words >= 8 && input.reasoningPassed;
      break;
    case "complete_partial_example":
    case "predict_next_step":
      passed = input.supported && words >= 4;
      break;
    case "apply_new_scenario":
      passed = input.supported && input.reasoningPassed && words >= 10;
      break;
  }
  return {
    passed,
    evidence: passed ? input.task.evidence : "attempt",
    level: input.task.level,
    note: passed
      ? `the student demonstrated ${UNDERSTANDING_LABELS[input.task.level].toLowerCase()}`
      : `the check did not show ${UNDERSTANDING_LABELS[input.task.level].toLowerCase()}; teach the missing step before checking again`,
  };
}

/**
 * Which understanding levels a set of evidence rows can support. Used by the
 * tests and the progress view; mastery always requires the learner model's own
 * cross-session rule.
 */
export function levelsFromEvidence(kinds: readonly EvidenceKind[]): UnderstandingLevel {
  const set = new Set(kinds);
  if (set.has("transfer")) return "transfer";
  if (set.has("reasoning") || set.has("teach_back")) return "comprehension";
  if (set.has("correct_answer")) return "recall";
  if (set.has("attempt")) return "recognition";
  return "recognition";
}
