/**
 * Teaching Reflection Engine (Phase 9).
 *
 * Phase 3 taught the tutor to climb an assistance ladder and to change the
 * REPRESENTATION after two failed rephrasings. That policy only knew about the
 * current turn. It had no memory of WHICH kind of explanation had already been
 * tried on this concept, so a model could deliver an explanation, watch it
 * fail, and deliver the same kind of explanation again with different words.
 *
 * This module answers one question, deterministically, from signals we already
 * have: "did the teaching move that was just made land, and what may not be
 * repeated?" It is pure and persona-blind, and it stores concise decisions and
 * evidence rather than any private reasoning trace.
 *
 * The verdict is advisory to the pedagogy engine in exactly one way: it can
 * BAN an approach. It never chooses the turn's strategy on its own.
 */
import { detectConfusion, detectRepeatRequest, type PedagogyModality } from "./pedagogy.js";
import type { AssistanceRung } from "./pedagogy.js";
import type { LessonStrategy } from "./lesson.js";

/**
 * The kinds of explanation a tutor can offer. These are teaching approaches,
 * not difficulty levels and not personalities: the same concept can be taught
 * with any of them, and only ONE of them is used per turn.
 */
export const EXPLANATION_APPROACHES = [
  "direct",
  "step_by_step",
  "analogy",
  "story",
  "visual",
  "real_world",
  "guided_discovery",
] as const;
export type ExplanationApproach = (typeof EXPLANATION_APPROACHES)[number];

export const APPROACH_LABELS: Record<ExplanationApproach, string> = {
  direct: "direct explanation",
  step_by_step: "step-by-step breakdown",
  analogy: "analogy",
  story: "story",
  visual: "board drawing",
  real_world: "real-world example",
  guided_discovery: "guided discovery",
};

/** How each approach is rendered on the board. */
export function approachModality(approach: ExplanationApproach): PedagogyModality {
  switch (approach) {
    case "visual":
      return "visual";
    case "analogy":
      return "analogy";
    case "step_by_step":
      return "worked_example";
    case "real_world":
      return "visual";
    case "story":
    case "guided_discovery":
    case "direct":
      return "verbal";
  }
}

/**
 * The order approaches are tried in when an explanation fails. The head of the
 * list depends on WHY it failed: a student confused by words needs a picture,
 * a student asking for it "another way" needs a different frame, not a drawing.
 */
const PRIORITY_BY_FAILURE: Record<ReflectionFailure, readonly ExplanationApproach[]> = {
  representation: ["visual", "analogy", "real_world", "step_by_step", "story", "guided_discovery", "direct"],
  wording: ["story", "analogy", "visual", "real_world", "step_by_step", "guided_discovery", "direct"],
  prerequisite: ["guided_discovery", "visual", "step_by_step", "analogy", "real_world", "story", "direct"],
  attention: ["guided_discovery", "story", "visual", "analogy", "step_by_step", "real_world", "direct"],
};

export type ReflectionFailure = "representation" | "wording" | "prerequisite" | "attention";

export const REFLECTION_EVIDENCE = [
  "answer_correct",
  "answer_wrong",
  "answer_unsupported",
  "confusion_expressed",
  "repeat_requested",
  "probe_answered",
  "probe_missing",
  "task_closed",
] as const;
export type ReflectionEvidence = (typeof REFLECTION_EVIDENCE)[number];

/** landed: the move worked. failed: it visibly did not. partial/unknown: no verdict. */
export type ReflectionLanding = "landed" | "partial" | "failed" | "unknown";

/** One teaching attempt, as the ledger stores it. */
export interface ApproachAttempt {
  approach: ExplanationApproach;
  strategy?: LessonStrategy;
  modality?: PedagogyModality;
  rung?: AssistanceRung;
  /** Tutor turn index, for the "turn 3" wording in the briefing. */
  turn?: number;
}

export interface ReflectionInput {
  /** What the student just said. */
  message: string;
  /** The teaching move being judged: the last tutor turn (or this one). */
  previous?: ApproachAttempt;
  /** Earlier failed attempts on the same concept, oldest first. */
  history?: readonly ApproachAttempt[];
  answerToQuiz?: boolean;
  gradedCorrect?: boolean;
  /** The answer showed reasoning (not just a result). */
  supported?: boolean;
  /** This message answers a reasoning probe. */
  probeAnswer?: boolean;
  /** The plan task closed on this turn. */
  taskClosed?: boolean;
}

export interface ReflectionVerdict {
  landed: ReflectionLanding;
  evidence: ReflectionEvidence[];
  failureLikely?: ReflectionFailure;
  /** Approaches already attempted on this concept; none may be repeated. */
  tried: ExplanationApproach[];
  /** The next approach the tutor should use, when one is required. */
  nextApproach?: ExplanationApproach;
  /** True when the last move failed, so the same approach may not be reused. */
  mustChange: boolean;
  /**
   * Three distinct approaches failed on this concept: stop explaining and
   * isolate the missing prerequisite with one diagnostic question.
   */
  escalateToDiagnostic: boolean;
  /** One concise line for the briefing, evidence only, no private reasoning. */
  summary: string;
}

function uniqueApproaches(attempts: readonly (ApproachAttempt | undefined)[]): ExplanationApproach[] {
  const seen = new Set<ExplanationApproach>();
  const out: ExplanationApproach[] = [];
  for (const attempt of attempts) {
    if (!attempt) continue;
    if (seen.has(attempt.approach)) continue;
    seen.add(attempt.approach);
    out.push(attempt.approach);
  }
  return out;
}

function describeAttempt(attempt: ApproachAttempt): string {
  const label = APPROACH_LABELS[attempt.approach];
  return attempt.turn !== undefined ? `${label} (turn ${attempt.turn})` : label;
}

/**
 * Judge the last teaching move. Deterministic: identical inputs always produce
 * an identical verdict, which is what lets the scripted benchmark and the
 * integration tests assert it.
 */
export function reflectOnTurn(input: ReflectionInput): ReflectionVerdict {
  const evidence: ReflectionEvidence[] = [];
  const confusion = detectConfusion(input.message);
  const repeat = detectRepeatRequest(input.message);

  if (input.gradedCorrect === true) evidence.push("answer_correct");
  if (input.gradedCorrect === false) evidence.push("answer_wrong");
  if (input.answerToQuiz && input.supported === false) evidence.push("answer_unsupported");
  if (confusion) evidence.push("confusion_expressed");
  if (repeat) evidence.push("repeat_requested");
  if (input.probeAnswer) {
    evidence.push(input.supported === false ? "probe_missing" : "probe_answered");
  }
  if (input.taskClosed) evidence.push("task_closed");

  const failed =
    confusion ||
    repeat ||
    input.gradedCorrect === false ||
    evidence.includes("probe_missing");
  const landed: ReflectionLanding = failed
    ? "failed"
    : input.taskClosed
      ? "landed"
      : input.gradedCorrect === true && input.supported === false
        ? "partial"
        : "unknown";

  // An approach only counts as tried-and-failed. One that landed stays usable.
  const history = input.history ?? [];
  const tried = failed ? uniqueApproaches([...history, input.previous]) : uniqueApproaches(history);

  // "failed" judges the landing. Only a MOVE WE ACTUALLY MADE can be banned:
  // a bare "hint again" with no pending explanation climbs the ladder exactly
  // as it did before Phase 9 (two rephrasings, then the representation changes).
  const mustChange = failed && Boolean(input.previous);

  const failureLikely: ReflectionFailure | undefined = !failed
    ? undefined
    : confusion && input.previous?.modality === "verbal"
      ? "representation"
      : repeat
        ? "wording"
        : tried.length >= 3
          ? "prerequisite"
          : "representation";

  const priority = failureLikely ? PRIORITY_BY_FAILURE[failureLikely] : PRIORITY_BY_FAILURE.representation;
  const nextApproach = mustChange
    ? priority.find((approach) => !tried.includes(approach))
    : undefined;
  const escalateToDiagnostic = Boolean(mustChange && (!nextApproach || tried.length >= 3));

  const summary = mustChange
    ? `${input.previous ? `the ${describeAttempt(input.previous)}` : "the last explanation"} did not land` +
      (evidence.includes("confusion_expressed") ? " (the student said they are confused)" : "") +
      (evidence.includes("repeat_requested") ? " (they asked for it another way)" : "") +
      (evidence.includes("answer_wrong") ? " (the answer was wrong)" : "") +
      (escalateToDiagnostic
        ? "; every approach has been tried, so isolate the missing prerequisite"
        : nextApproach
          ? `; switch to ${APPROACH_LABELS[nextApproach]}`
          : "")
    : landed === "landed"
      ? "the last move landed; the task closed"
      : landed === "partial"
        ? "the answer was right without reasoning; the justification still needs checking"
        : "no verdict yet";

  return {
    landed,
    evidence,
    failureLikely,
    tried,
    nextApproach,
    mustChange,
    escalateToDiagnostic,
    summary,
  };
}

/**
 * The instruction the model receives for an approach. Kept next to the
 * approach list so a new approach cannot be added without a rendering.
 */
export function approachInstruction(
  approach: ExplanationApproach,
  options: { banned?: readonly ExplanationApproach[] } = {},
): string {
  const banned = options.banned ?? [];
  const avoid = banned.length
    ? ` Do NOT reuse ${banned.map((a) => APPROACH_LABELS[a]).join(" or ")}: it already failed on this concept.`
    : "";
  switch (approach) {
    case "direct":
      return `EXPLAIN the idea plainly in one short beat: what it is and why it works.${avoid}`;
    case "step_by_step":
      return `BREAK the idea into numbered steps and chalk each one as you say it.${avoid}`;
    case "analogy":
      return `EXPLAIN it through one concrete everyday analogy, and say where the analogy stops being true.${avoid}`;
    case "story":
      return `EXPLAIN it as a short story with a character and an outcome the student can remember.${avoid}`;
    case "visual":
      return `DRAW it: a labelled diagram or number line on the board carries the explanation, and your words point at the parts.${avoid}`;
    case "real_world":
      return `EXPLAIN it through a situation the student has actually met (a shop, a game, a kitchen, a phone battery).${avoid}`;
    case "guided_discovery":
      return `DO NOT explain. Ask one question whose answer makes the idea obvious, then build on what the student says.${avoid}`;
  }
}

/** Approaches a decision may choose from, given a ban list. */
export function availableApproaches(
  tried: readonly ExplanationApproach[],
  preferred: ExplanationApproach = "direct",
): ExplanationApproach[] {
  const rest = EXPLANATION_APPROACHES.filter((approach) => !tried.includes(approach));
  if (rest.length === 0) return [];
  return [preferred, ...rest.filter((approach) => approach !== preferred)].filter((approach) =>
    rest.includes(approach),
  );
}

/**
 * Word-level similarity, used to catch a model that ignores the "do not repeat
 * this explanation" directive. Deterministic and cheap: Jaccard over word
 * bigrams, which is insensitive to reordering filler but sensitive to a
 * reworded copy of the same sentences.
 */
export function explanationSimilarity(a: string, b: string): number {
  const grams = (text: string): Set<string> => {
    const words = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const out = new Set<string>();
    for (let i = 0; i < words.length; i += 1) {
      out.add(words[i]!);
      if (i + 1 < words.length) out.add(`${words[i]} ${words[i + 1]}`);
    }
    return out;
  };
  const left = grams(a);
  const right = grams(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/**
 * The short block the model reads when reflection requires a change. It is
 * evidence and an instruction, never a chain-of-thought dump.
 */
export function renderReflectionBrief(verdict: ReflectionVerdict, maxChars = 400): string {
  if (!verdict.mustChange) return "";
  const lines: string[] = [];
  lines.push("REFLECTION ON YOUR LAST TEACHING MOVE (act on this):");
  lines.push(`- Verdict: ${verdict.summary}`);
  if (verdict.tried.length > 0) {
    lines.push(
      `- Already tried on this concept: ${verdict.tried.map((a) => APPROACH_LABELS[a]).join(", ")}.`,
    );
  }
  if (verdict.nextApproach) {
    lines.push(`- Use this approach now: ${APPROACH_LABELS[verdict.nextApproach]}.`);
  }
  if (verdict.escalateToDiagnostic) {
    lines.push(
      "- DIAGNOSE: do NOT explain the concept again. Ask ONE diagnostic question that finds the missing prerequisite, and teach from the answer.",
    );
  }
  lines.push(
    "- Do not restate the explanation that failed, in any wording. If the student is still stuck after this, stop explaining and diagnose.",
  );
  const text = lines.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars - 3)}...` : text;
}
