/**
 * Lesson state and plan (Phase 1).
 *
 * Before this module, the tutor's position in a lesson was inferred from the
 * conversation. That cannot answer "which activity are we on", "what is left",
 * or "may I skip ahead". These types are the source of truth, persisted in
 * `lesson_state` / `lesson_tasks` and rendered into the model context as an
 * authoritative briefing.
 *
 * The decision ALGORITHM lives in the backend orchestrator. The types and the
 * briefing renderer live here so the API, the prompt and the tests share one
 * definition.
 */

import {
  assistanceInstruction,
  type AssistanceRung,
  type PedagogyModality,
} from "./pedagogy.js";
import {
  approachInstruction,
  APPROACH_LABELS,
  type ExplanationApproach,
} from "./reflection.js";
import type { LessonControlState } from "./director.js";
import type { TeachBackAssessment } from "./rubric.js";
import {
  verifierForLevel,
  verificationDirective,
  type UnderstandingLevel,
  type VerificationTask,
  type VerifierKind,
} from "./verification.js";

export const LESSON_STAGES = [
  "warmup",
  "explain",
  "check",
  "practice",
  "assess",
  "recap",
] as const;
export type LessonStage = (typeof LESSON_STAGES)[number];

export const LESSON_STRATEGIES = [
  "explain",
  "demonstrate",
  "question",
  "hint",
  "challenge",
  "correct",
  "assess",
  "recap",
  // Phase 15: the expanded action space. Each one is reachable from evidence;
  // see `director.ts` for the rules and `STRATEGY_PURPOSE` for what it is for.
  "diagnose",
  "worked_example",
  "compare",
  "summarize",
  "transfer",
  "pause",
] as const;
export type LessonStrategy = (typeof LESSON_STRATEGIES)[number];

export const LESSON_TASK_KINDS = ["activity", "concept", "assessment", "recap"] as const;
export type LessonTaskKind = (typeof LESSON_TASK_KINDS)[number];

export const LESSON_TASK_STATUSES = [
  "pending",
  "in_progress",
  "done",
  "needs_review",
] as const;
export type LessonTaskStatus = (typeof LESSON_TASK_STATUSES)[number];

export const LESSON_TASK_SOURCES = ["worksheet", "lesson", "planner"] as const;
export type LessonTaskSource = (typeof LESSON_TASK_SOURCES)[number];

export interface LessonState {
  sessionId: string;
  /** What the learner set out to learn, when known. */
  objective?: string;
  stage: LessonStage;
  /** The action chosen for the NEXT turn (or the one just completed). */
  strategy: LessonStrategy;
  currentTaskId?: string;
  currentConcept?: string;
  /** Number of completed tutor turns under orchestrator control. */
  turnCount: number;
  /** Why the last action was chosen; surfaced in logs and the plan view. */
  lastDecisionReason?: string;
  /** Phase 3: where the assistance ladder stands for this task. */
  assistanceRung?: AssistanceRung;
  /** Consecutive rephrasings since the last real progress. */
  rephraseCount?: number;
  /** Correct answers that still need a reasoning probe. */
  probeCount?: number;
  /** Representation used by the last teaching action. */
  modality?: PedagogyModality;
  /** Phase 9: the approach used by the last teaching action. */
  approach?: ExplanationApproach;
  /** Phase 12: the prerequisite the tutor is working on instead of the task. */
  prerequisiteFocus?: string;
  /** Phase 11: the check that is waiting for an answer. */
  verificationKind?: VerifierKind;
  verificationLevel?: UnderstandingLevel;
  /** Phase 11: consecutive failed checks on the open concept. */
  verificationFailures?: number;
  /** Phase 15: pause, detour and return, with the curiosity trail. */
  control?: LessonControlState;
  /** Phase 16: the last six-axis assessment of the student's explanation. */
  teachBack?: TeachBackAssessment;
  /** Phase 17: the cross-subject connection already mentioned in this lesson. */
  connectionSeen?: string;
  updatedAt: string;
}

export interface LessonTask {
  id: string;
  sessionId: string;
  kind: LessonTaskKind;
  title: string;
  /** The activity text or concept goal the tutor must teach. */
  prompt: string;
  concept?: string;
  /** Worksheet unit/chapter the task came from (Phase 7 resume points). */
  section?: string;
  source: LessonTaskSource;
  /** Page, slide or activity id in the source material. */
  sourceRef?: string;
  order: number;
  status: LessonTaskStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface LessonCoverage {
  total: number;
  done: number;
  inProgress: number;
  pending: number;
  needsReview: number;
}

export interface LessonPlanSnapshot {
  state: LessonState;
  tasks: LessonTask[];
  current?: LessonTask;
  next?: LessonTask;
  coverage: LessonCoverage;
  /** 1-based position of the task a reload would resume at (Phase 7). */
  resumeAt?: number;
  /** The section the resume point sits in, when the source had sections. */
  resumeSection?: string;
  /** Every planned task reached a closed state (done or needs review). */
  complete: boolean;
}

export interface LessonDecision {
  stage: LessonStage;
  strategy: LessonStrategy;
  taskId?: string;
  /** Hint level to use when strategy is "hint" (0 to 5). */
  hintLevel?: number;
  /** Phase 3: assistance rung the model must render. */
  rung?: AssistanceRung;
  /** Phase 3: representation to use (verbal, visual, worked example, analogy). */
  modality?: PedagogyModality;
  /** Phase 3: probe the reasoning behind a correct but unsupported answer. */
  probe?: boolean;
  /** Phase 3: ladder counters carried by the decision. */
  rephraseCount?: number;
  probeCount?: number;
  /** Phase 9: the explanation approach this turn must use. */
  approach?: ExplanationApproach;
  /** Phase 9: approaches that already failed on this concept, for the prompt. */
  bannedApproaches?: ExplanationApproach[];
  /** Phase 9: stop explaining; isolate the missing prerequisite. */
  diagnostic?: boolean;
  /** Phase 11: the understanding check this turn poses. */
  verification?: VerificationTask;
  /** Phase 12: the prerequisite to address before this task. */
  prerequisite?: { concept: string; why: string };
  reason: string;
}

/**
 * Phase 9: what the tutor concluded about its own last teaching move. Evidence
 * and a recommendation only — never a reasoning trace. Served by
 * `GET /api/sessions/:id/lesson`.
 */
export interface LessonReflection {
  landed: "landed" | "partial" | "failed" | "unknown";
  summary?: string;
  /** Approaches that already failed on the open concept. */
  tried: ExplanationApproach[];
  /** The approach reflection recommends next, when a change is required. */
  nextApproach?: ExplanationApproach;
  /** Teaching attempts recorded for this concept. */
  attempts: number;
}

export function buildLessonCoverage(tasks: readonly LessonTask[]): LessonCoverage {
  let done = 0;
  let inProgress = 0;
  let pending = 0;
  let needsReview = 0;
  for (const task of tasks) {
    switch (task.status) {
      case "done":
        done++;
        break;
      case "in_progress":
        inProgress++;
        break;
      case "needs_review":
        needsReview++;
        break;
      default:
        pending++;
    }
  }
  return { total: tasks.length, done, inProgress, pending, needsReview };
}

/** A task is closed when it is done or explicitly sent for review. */
export function isClosedTask(task: LessonTask): boolean {
  return task.status === "done" || task.status === "needs_review";
}

/**
 * Resume point: the first task that is not closed. A student who reloads a
 * 25-activity worksheet lands on the activity they were on, not the first one.
 */
export function resumePoint(
  tasks: readonly LessonTask[],
): { index: number; task?: LessonTask } {
  const open = tasks.find((task) => !isClosedTask(task));
  if (!open) return { index: tasks.length };
  return { index: tasks.indexOf(open) + 1, task: open };
}

/** Every planned task is closed: nothing may be skipped or left dangling. */
export function planComplete(tasks: readonly LessonTask[]): boolean {
  return tasks.length > 0 && tasks.every(isClosedTask);
}

/** The next task the tutor may legally move to: never skips an open one. */
export function nextTask(tasks: readonly LessonTask[]): LessonTask | undefined {
  return (
    tasks.find((task) => task.status === "in_progress") ??
    tasks.find((task) => task.status === "needs_review") ??
    tasks.find((task) => task.status === "pending")
  );
}

function quoted(text: string, max = 220): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

/**
 * What the tutor must do this turn, in words the model can follow.
 *
 * The instruction is action-specific on purpose: free models follow a concrete
 * action far better than "continue the lesson".
 */
export function strategyInstruction(
  strategy: LessonStrategy,
  hintLevel?: number,
  maxHintLevel?: number,
): string {
  switch (strategy) {
    case "explain":
      return "TEACH this task now in plain language: the key idea plus one example. Chalk 1 to 3 short lines. Do not solve the task for the student yet.";
    case "demonstrate":
      return "SHOW a worked example of the SAME kind of step, then hand the task back. Chalk each step.";
    case "question":
      return "ASK one question about this task and stop. Chalk the question. Do not answer it.";
    case "hint": {
      const level = hintLevel ?? 1;
      const cap = maxHintLevel !== undefined ? ` (ceiling ${maxHintLevel})` : "";
      return `GIVE the next hint only, at level ${level}${cap}. Do not reveal the final answer.`;
    }
    case "challenge":
      return "RAISE the difficulty with one related problem that uses the same concept. Do not repeat the current task.";
    case "correct":
      return "CORRECT the specific error, explain why it is wrong in one or two sentences, and ask the student to retry the step.";
    case "assess":
      return "ASSESS the student's attempt: state whether it is correct, explain why, and do not move on to a new task in this turn.";
    case "recap":
      return "RECAP what the student can now do, name any task that needs another pass, and invite them to continue or finish.";
    case "diagnose":
      return "DIAGNOSE the belief: ask the student to say the rule or method they are using, in their own words, and why they think it applies here. Do not correct it in this turn.";
    case "worked_example":
      return "SOLVE one complete example of this kind yourself, end to end, chalked step by step. Then hand the original task back without giving its answer.";
    case "compare":
      return "COMPARE the student's attempt with the correct form: state both, name the one thing that differs, and ask which they think is right and why. Do not simply re-explain the method.";
    case "summarize":
      return "SUMMARIZE this section in at most three lines: what was learned, the one thing that was hard, and what comes next. Do not start the next task in this turn.";
    case "transfer":
      return "TRANSFER the idea: pose one question that uses the same concept in a context this lesson has not used yet. Do not repeat a task from the plan.";
    case "pause":
      return "HOLD the lesson: acknowledge the pause in one sentence and stop. No questions, no hints, no new chalk.";
  }
}

/**
 * Render the authoritative plan briefing for the model. This is appended as its
 * own system message after the context pack so it outranks general prompt advice.
 */
export function renderLessonBriefing(
  snapshot: LessonPlanSnapshot,
  decision: LessonDecision,
): string {
  const { state, coverage, current, next } = snapshot;
  const lines: string[] = [];
  lines.push("ORCHESTRATOR DECISION FOR THIS TURN (authoritative; follow it):");
  lines.push(`- Objective: ${state.objective ? quoted(state.objective, 160) : "not set yet"}`);
  lines.push(`- Stage: ${decision.stage}`);
  lines.push(`- Planned action: ${decision.strategy}`);
  lines.push(`- Reason: ${decision.reason}`);

  if (current) {
    const position = `${current.order + 1} of ${coverage.total}`;
    lines.push(
      `- Current task (${position}): "${quoted(current.prompt)}" [${current.source}${
        current.sourceRef ? `, ref ${current.sourceRef}` : ""
      }]`,
    );
    if (current.section) lines.push(`- Section: ${quoted(current.section, 80)}`);
    lines.push(
      `- Task status: ${current.status}; attempts so far: ${current.attempts}`,
    );
  } else {
    lines.push("- Current task: none open.");
  }

  lines.push(
    `- Coverage: ${coverage.done} done, ${coverage.inProgress} in progress, ${coverage.pending} pending, ${coverage.needsReview} needing review.`,
  );
  if (snapshot.resumeAt !== undefined) {
    lines.push(
      snapshot.complete
        ? "- Resume point: every task is closed."
        : `- Resume point: task ${snapshot.resumeAt} of ${coverage.total}${
            snapshot.resumeSection ? ` (section: ${quoted(snapshot.resumeSection, 60)})` : ""
          }.`,
    );
  }
  if (state.prerequisiteFocus) {
    lines.push(`- Working on prerequisite first: ${state.prerequisiteFocus}.`);
  }
  if (state.verificationKind) {
    const task = state.verificationLevel
      ? verifierForLevel(state.verificationLevel)
      : undefined;
    lines.push(
      `- Understanding check pending: ${task?.ask ?? state.verificationKind.replace(/_/g, " ")}.`,
    );
  }
  if (coverage.needsReview > 0) {
    const parked = snapshot.tasks
      .filter((task) => task.status === "needs_review")
      .slice(0, 4)
      .map((task) => `"${quoted(task.title, 60)}"`);
    lines.push(
      `- Parked for review (closed, revisit at the end if time allows): ${parked.join(", ")}`,
    );
  }
  if (next) {
    lines.push(`- After this task: "${quoted(next.prompt, 140)}"`);
  } else {
    lines.push("- After this task: nothing left in the plan.");
  }

  lines.push("");
  lines.push("What to do now:");
  // Phase 12: the prerequisite comes before the advanced concept. The chain and
  // the evidence are printed so the reason is auditable, not asserted.
  if (decision.prerequisite) {
    lines.push(`PREREQUISITE FIRST: ${decision.prerequisite.concept}.`);
    lines.push(`- Why: ${decision.prerequisite.why}`);
    lines.push(
      "- Ask ONE question that checks that earlier idea, teach it if it is missing, and only then return to this task.",
    );
    return lines.join("\n");
  }
  // Phase 11: a check replaces the teaching instruction entirely. The claim was
  // not evidence, so this turn asks the question and nothing else.
  if (decision.verification) {
    lines.push(verificationDirective(decision.verification));
    return lines.join("\n");
  }
  // Phase 9: when an explanation is required, the APPROACH is named first: the
  // reflection engine decides which kinds of explanation may not be repeated.
  if (decision.approach && !decision.diagnostic) {
    lines.push(
      approachInstruction(decision.approach, { banned: decision.bannedApproaches ?? [] }),
    );
  }
  lines.push(
    decision.rung
      ? assistanceInstruction(decision.rung, decision.modality ?? "verbal", decision.hintLevel)
      : strategyInstruction(decision.strategy, decision.hintLevel, undefined),
  );
  if (decision.approach && !decision.diagnostic) {
    lines.push(`Approach this turn: ${APPROACH_LABELS[decision.approach]}.`);
  }
  if (decision.diagnostic) {
    lines.push(
      "DIAGNOSE: do NOT explain this concept again. Ask ONE question that shows which prerequisite is missing, and teach from the student's answer.",
    );
  }
  if (decision.probe) {
    lines.push(
      "PROBE: the last answer was correct but shows no reasoning. Ask the student to show or explain HOW they got it. Do not accept it as done and do not move to another task in this turn.",
    );
  }
  if (decision.modality && decision.modality !== "verbal") {
    lines.push(`Representation: ${decision.modality.replace("_", " ")}.`);
  }
  lines.push(
    "Do NOT skip ahead to another task, do NOT clear the board, and do NOT reveal the answer. Keep the board and the spoken words on this one action.",
  );
  return lines.join("\n");
}
