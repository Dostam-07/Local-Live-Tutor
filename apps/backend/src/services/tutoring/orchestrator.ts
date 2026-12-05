/**
 * Teaching orchestrator (Phase 1).
 *
 * One deterministic decision per turn: which stage we are in, what the tutor
 * should do, and which plan task it serves. The model renders the decision; it
 * does not choose it. That is what makes "teach before test", "do not skip an
 * activity" and reload-stability testable.
 *
 * The decision function is pure (`decideFromSnapshot`) so the rules can be read
 * and tested without a database. `LessonOrchestrator` adds persistence.
 */
import {
  applyGradedOutcome,
  classifyAnswerSupport,
  decidePedagogy,
  defaultRung,
  nextRung,
  type AssistanceRung,
  type PedagogyModality,
} from "@local-live-tutor/shared";
import {
  nextTask,
  isClosedTask,
  planComplete,
  renderLessonBriefing,
  type DocumentActivity,
  type LessonDecision,
  type LessonPlanSnapshot,
  type LessonStage,
  type LessonTask,
  type Session,
} from "@local-live-tutor/shared";

import type { LessonRepo, NewLessonTask } from "../../db/repos/lesson.js";

/**
 * Phase 7: how many honest attempts a task gets before it is parked for review.
 * Without a cap, a plan with 25 activities could never reach 25 closed.
 */
export const MAX_TASK_ATTEMPTS = 3;

/** The first task after `afterOrder` that is not closed, else the first open one. */
function nextOpenAfter(tasks: readonly LessonTask[], afterOrder: number): LessonTask | undefined {
  const open = [...tasks].filter((task) => !isClosedTask(task)).sort((a, b) => a.order - b.order);
  return open.find((task) => task.order > afterOrder) ?? open[0];
}

export interface DecisionSignal {
  /** What the student actually said. */
  message: string;
  wantsExplanation: boolean;
  asksForHint: boolean;
  forceDirect: boolean;
  /** A new topic/problem was stated and the board was reset. */
  newProblem: boolean;
  strongReset: boolean;
  /** True when the previous tutor turn posed a question still awaiting an answer. */
  answeringQuiz: boolean;
  /** A topic the student named, when the session had none. */
  topic?: string;
  /** Needed by the assistance ladder (ceiling per help level). */
  helpLevel?: Session["helpLevel"];
  /** The previous turn opened a reasoning probe awaiting an answer. */
  probeAnswer?: boolean;
  /** Classification of the student's message, when already computed. */
  supportedAnswer?: boolean;
  /** Phase 4: a misconception on this concept has recurred. */
  recurringMisconception?: boolean;
  /** Phase 6: the lesson mode (test/revision/teach_back/explore/...). */
  mode?: Session["mode"];
}

export interface DecisionLimits {
  maxHintLevel: number;
  previousHintLevel: number;
}

function stageForTask(task: LessonTask | undefined): LessonStage {
  if (!task) return "warmup";
  if (task.status === "done") return "practice";
  if (task.status === "needs_review") return "practice";
  if (task.attempts === 0) return "explain";
  return "practice";
}

/**
 * The rule table now lives in the shared pedagogy engine; this function only
 * resolves WHICH task the decision applies to and guarantees the tutor never
 * points at a task outside the plan.
 */
export function decideFromSnapshot(
  snapshot: LessonPlanSnapshot,
  signal: DecisionSignal,
  limits: DecisionLimits,
): LessonDecision {
  const tasks = snapshot.tasks;
  const state = snapshot.state;
  const current = snapshot.current;
  const helpLevel = signal.helpLevel ?? "socratic";
  const rung = state.assistanceRung ?? defaultRung(helpLevel);

  const decision = decidePedagogy(
    {
      helpLevel,
      stage: state.stage,
      rung,
      hintLevel: limits.previousHintLevel,
      maxHintLevel: limits.maxHintLevel,
      rephraseCount: state.rephraseCount ?? 0,
      probeCount: state.probeCount ?? 0,
      taskAttempts: current?.attempts ?? 0,
      taskStatus: current?.status,
      previousStrategy: state.strategy,
      hasPlan: tasks.length > 0,
      // A parked task (needs review) counts as closed: the plan did not stall.
      allTasksDone: planComplete(tasks),
      recurringMisconception: signal.recurringMisconception,
      mode: signal.mode,
    },
    {
      message: signal.message,
      answerToQuiz: signal.answeringQuiz,
      supportedAnswer:
        signal.supportedAnswer ?? classifyAnswerSupport(signal.message) !== "unsupported",
      asksForHint: signal.asksForHint,
      wantsExplanation: signal.wantsExplanation,
      forceDirect: signal.forceDirect,
      newProblem: signal.newProblem,
      strongReset: signal.strongReset,
      probeAnswer: signal.probeAnswer,
    },
  );

  const taskId = current?.id ?? nextTask(tasks)?.id;
  return {
    stage: decision.stage,
    strategy: decision.strategy,
    taskId,
    hintLevel: decision.hintLevel,
    rung: decision.rung,
    modality: decision.modality,
    probe: decision.probe,
    rephraseCount: decision.rephraseCount,
    probeCount: decision.probeCount,
    reason: decision.reason,
  };
}

export interface PrepareTurnResult {
  snapshot: LessonPlanSnapshot;
  decision: LessonDecision;
  briefing: string;
}

export interface TurnOutcome {
  decision: LessonDecision;
  grading?: { correct: boolean };
  posedQuiz: boolean;
  responseType: string;
  /** Phase 3: the raw student message, for support classification. */
  studentMessage?: string;
  /** Phase 3: a reasoning probe was open when this turn started. */
  probePending?: boolean;
  /** Phase 3: needed for the assistance-ladder ceiling. */
  helpLevel?: Session["helpLevel"];
}

export class LessonOrchestrator {
  constructor(private readonly repo: LessonRepo) {}

  snapshot(sessionId: string): LessonPlanSnapshot {
    return this.repo.snapshot(sessionId);
  }

  /** Build the plan from a worksheet's activities. Stable ids survive re-uploads. */
  planFromActivities(
    sessionId: string,
    activities: DocumentActivity[],
    objective?: string,
  ): LessonPlanSnapshot {
    const incoming: NewLessonTask[] = activities.map((activity, index) => ({
      // Namespaced: the same worksheet can be uploaded to two sessions.
      id: `task-${sessionId}-${activity.id}`,
      kind: "activity",
      title: activity.title.slice(0, 200),
      prompt: (activity.description || activity.content || activity.title).slice(0, 1200),
      concept: activity.learningObjectives?.[0],
      section: activity.section,
      source: "worksheet",
      sourceRef: activity.id,
      order: Number.isInteger(activity.order) ? activity.order : index,
    }));
    const tasks = this.repo.replaceWorksheetTasks(sessionId, incoming);

    const state = this.repo.ensureState(sessionId);
    const current =
      tasks.find((task) => task.id === state.currentTaskId) ?? nextTask(tasks);
    this.repo.saveState({
      ...state,
      objective: objective ?? state.objective ?? activities[0]?.title,
      stage: current ? stageForTask(current) : "warmup",
      strategy: state.strategy,
      currentTaskId: current?.id,
      updatedAt: new Date().toISOString(),
    });
    return this.repo.snapshot(sessionId);
  }

  /** Ensure a plan exists for the session before the tutor speaks. */
  ensurePlan(session: Session): LessonPlanSnapshot {
    const state = this.repo.ensureState(session.id);
    let tasks = this.repo.listTasks(session.id);

    const objective =
      state.objective ?? session.extractedProblem ?? session.title ?? undefined;

    if (tasks.length === 0 && objective) {
      const task = this.repo.ensureConceptTask(session.id, objective);
      tasks = this.repo.listTasks(session.id);
      this.repo.saveState({
        ...state,
        objective,
        currentTaskId: state.currentTaskId ?? task.id,
        updatedAt: new Date().toISOString(),
      });
    } else if (!state.objective && objective) {
      this.repo.saveState({
        ...state,
        objective,
        updatedAt: new Date().toISOString(),
      });
    }
    return this.repo.snapshot(session.id);
  }

  /** Decide this turn's action, persist the position, and render the briefing. */
  prepareForTurn(
    session: Session,
    signal: DecisionSignal,
    limits: DecisionLimits,
  ): PrepareTurnResult {
    const before = this.ensurePlan(session);
    const decision = decideFromSnapshot(before, signal, limits);
    const state = before.state;

    // A fresh topic in a worksheet-free lesson replaces the single concept
    // task and resets its attempts: it is a different goal, not a retry.
    if (
      signal.topic &&
      signal.topic.trim().length >= 3 &&
      before.tasks.length > 0 &&
      before.tasks.every((task) => task.source === "lesson")
    ) {
      const concept = before.tasks[0]!;
      this.repo.updateTask(concept.id, {
        title: signal.topic.slice(0, 120),
        prompt: signal.topic.slice(0, 600),
        status: "pending",
        attempts: 0,
      });
    }

    const tasks = this.repo.listTasks(session.id);
    const current =
      tasks.find((task) => task.id === decision.taskId) ??
      tasks.find((task) => task.id === state.currentTaskId) ??
      nextTask(tasks);

    this.repo.saveState({
      ...state,
      objective: signal.topic ?? state.objective ?? session.extractedProblem ?? session.title,
      stage: decision.stage,
      strategy: decision.strategy,
      currentTaskId: current?.id,
      currentConcept: current?.concept ?? state.currentConcept,
      turnCount: state.turnCount + 1,
      lastDecisionReason: decision.reason,
      assistanceRung: decision.rung ?? state.assistanceRung,
      modality: decision.modality ?? state.modality,
      rephraseCount: decision.rephraseCount ?? state.rephraseCount,
      probeCount: decision.probeCount ?? state.probeCount,
      updatedAt: new Date().toISOString(),
    });

    const snapshot = this.repo.snapshot(session.id);
    return {
      snapshot,
      decision: {
        ...decision,
        taskId: snapshot.current?.id ?? decision.taskId,
      },
      briefing: renderLessonBriefing(snapshot, decision),
    };
  }

  /**
   * Apply the turn's outcome: attempts, completion, and the position for the
   * next turn. A single correct graded answer closes the TASK, not the concept
   * (mastery evidence is Phase 4).
   */
  completeTurn(sessionId: string, outcome: TurnOutcome): LessonPlanSnapshot {
    const state = this.repo.ensureState(sessionId);
    const tasks = this.repo.listTasks(sessionId);
    let current =
      tasks.find((task) => task.id === outcome.decision.taskId) ??
      tasks.find((task) => task.id === state.currentTaskId) ??
      nextTask(tasks);

    const helpLevel = outcome.helpLevel ?? "socratic";
    const supported =
      outcome.studentMessage !== undefined
        ? classifyAnswerSupport(outcome.studentMessage) !== "unsupported"
        : true;

    let nextStage: LessonStage = state.stage;
    let strategy = state.strategy;
    let rung: AssistanceRung = state.assistanceRung ?? defaultRung(helpLevel);
    let rephraseCount = state.rephraseCount ?? 0;
    let probeCount = state.probeCount ?? 0;
    let modality: PedagogyModality = state.modality ?? "verbal";
    let reason = state.lastDecisionReason;
    let closeTask = false;

    if (current && outcome.grading) {
      const update = applyGradedOutcome(
        {
          helpLevel,
          stage: state.stage,
          rung,
          hintLevel: 0,
          maxHintLevel: 5,
          rephraseCount,
          probeCount,
          taskAttempts: current.attempts,
          taskStatus: current.status,
          hasPlan: tasks.length > 0,
          allTasksDone: false,
        },
        { correct: outcome.grading.correct, supported, probeAnswer: outcome.probePending },
      );
      rung = update.rung;
      rephraseCount = update.rephraseCount;
      probeCount = update.probeCount;
      modality = update.modality;
      reason = update.reason;
      const attempts = current.attempts + 1;
      closeTask = outcome.grading.correct && !update.probeNext;
      // Three honest attempts at one task without a correct step closes it as
      // needs-review: a plan may not stall on a single activity forever, and a
      // parked task is still a closed task (Phase 7 coverage rule).
      const parkForReview = !closeTask && !update.probeNext && attempts >= MAX_TASK_ATTEMPTS;
      closeTask = closeTask || parkForReview;
      const updated = this.repo.updateTask(current.id, {
        attempts,
        status: closeTask
          ? outcome.grading.correct
            ? "done"
            : "needs_review"
          : "in_progress",
      });
      if (updated) current = updated;
      nextStage = closeTask ? "practice" : "assess";
      strategy = closeTask ? "question" : update.probeNext ? "question" : "correct";
      if (parkForReview) {
        reason =
          "three attempts on this task without a correct step; parked for review and moving on";
      }
    } else if (current && outcome.probePending) {
      // The student replied to a reasoning probe; no quiz grading this turn.
      if (supported) {
        rung = "encourage";
        probeCount = 0;
        rephraseCount = 0;
        closeTask = true;
        const updated = this.repo.updateTask(current.id, { status: "done" });
        if (updated) current = updated;
        nextStage = "practice";
        strategy = "question";
        reason = "the student justified the answer; the task can close";
      } else {
        rung = "contextual_hint";
        probeCount = 1;
        nextStage = "check";
        strategy = "hint";
        reason = "the reasoning is still missing; hint at showing the step";
      }
    } else if (current && outcome.posedQuiz) {
      const updated = this.repo.updateTask(current.id, {
        status: current.status === "pending" ? "in_progress" : current.status,
      });
      if (updated) current = updated;
      nextStage = "check";
      // The check-in question is now on the board; if the student does not
      // answer it next turn, the orchestrator should hint rather than re-ask.
      // A hint or demonstration this turn keeps its own action: posing the
      // check-in question must not overwrite the engine's choice.
      if (strategy !== "hint" && strategy !== "demonstrate") strategy = "question";
    } else if (current && current.status === "pending" && outcome.responseType !== "summary") {
      // Teaching a task starts it, so the next turn asks rather than re-explains.
      const updated = this.repo.updateTask(current.id, { status: "in_progress" });
      if (updated) current = updated;
      nextStage = "explain";
      rung = nextRung(rung, helpLevel);
    }

    const refreshed = this.repo.listTasks(sessionId);
    const allDone = planComplete(refreshed);
    const currentOpen = current
      ? refreshed.find((task) => task.id === current!.id)
      : undefined;
    // The current task stays current only while it is genuinely open. A closed
    // task (done or parked) hands the lesson to the next UNCLOSED one, which is
    // also where a reload resumes.
    const nextCurrent = allDone
      ? undefined
      : currentOpen && !isClosedTask(currentOpen)
        ? currentOpen
        : (nextOpenAfter(refreshed, current?.order ?? -1) ?? nextOpenAfter(refreshed, -1));

    // A new task starts with a fresh ladder: progress on the previous task
    // must not leave the next one at "similar example".
    const movedToNewTask = closeTask && nextCurrent && nextCurrent.id !== current?.id;
    if (movedToNewTask) {
      rung = defaultRung(helpLevel);
      rephraseCount = 0;
      probeCount = 0;
      modality = "verbal";
    }

    this.repo.saveState({
      ...state,
      stage: allDone ? "recap" : nextStage,
      strategy: allDone ? "recap" : strategy,
      currentTaskId: nextCurrent?.id,
      currentConcept: nextCurrent?.concept ?? state.currentConcept,
      assistanceRung: rung,
      rephraseCount,
      probeCount,
      modality,
      lastDecisionReason: allDone ? "every planned task is closed" : reason,
      updatedAt: new Date().toISOString(),
    });

    return this.repo.snapshot(sessionId);
  }
}
