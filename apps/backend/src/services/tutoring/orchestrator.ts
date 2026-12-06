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
  controlAction,
  detectConfusion,
  directAction,
  endTrail,
  initialControl,
  pauseLesson,
  renderControlBriefing,
  renderMuseumBriefing,
  connectionsFor,
  renderConnectionBriefing,
  type ConnectionHit,
  resumeLesson,
  rungCeiling,
  rungIndex,
  startTrail,
  decidePedagogy,
  defaultRung,
  nextRung,
  preferredApproaches,
  diagnoseRootCause,
  reflectOnTurn,
  type AssistanceRung,
  type ExplanationApproach,
  type LessonControlState,
  type MuseumRecord,
  type TeachBackAssessment,
  type PedagogyModality,
  type ReflectionVerdict,
  type UnderstandingLevel,
  type VerificationTask,
} from "@local-live-tutor/shared";
import {
  nextTask,
  isClosedTask,
  planComplete,
  renderLessonBriefing,
  renderReflectionBrief,
  type DocumentActivity,
  type LessonDecision,
  type LessonPlanSnapshot,
  type LessonStage,
  type LessonTask,
  type Session,
} from "@local-live-tutor/shared";

import type { LessonRepo, NewLessonTask } from "../../db/repos/lesson.js";
import type { LearnerRepo } from "../../db/repos/learner.js";
import type { ReflectionRepo } from "../../db/repos/reflection.js";

/** A teaching move as the reflection ledger stores it (Phase 9). */
export interface ApproachAttemptRow {
  approach: ExplanationApproach;
  strategy: LessonDecision["strategy"];
  modality: PedagogyModality;
  rung: AssistanceRung;
  turn: number;
}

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
  /** Phase 10: the learner's teaching style. */
  teachingStyle?: Session["teachingStyle"];
  /** Phase 11: the student claimed understanding instead of showing it. */
  claimsUnderstanding?: boolean;
  /** Phase 11: the concept a check would verify. */
  concept?: string;
  /** Phase 12: an earlier concept the learner's own evidence says is weak. */
  prerequisite?: { concept: string; why: string };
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
  reflection?: ReflectionVerdict,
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
      // Phase 10: the learner's style is an ordered approach preference. It
      // decides which explanation comes first, never what happens.
      approachPreference: preferredApproaches(signal.teachingStyle),
      // Phase 11: what a check would verify, and how many checks already failed.
      concept: signal.concept ?? current?.concept ?? current?.title,
      verificationFailures: state.verificationFailures ?? 0,
      // Phase 12: the prerequisite the learner's evidence points at, if any.
      prerequisite: signal.prerequisite,
      // Phase 9: the ledger can only ban an approach, never pick the strategy.
      reflection: reflection
        ? {
            mustChange: reflection.mustChange,
            nextApproach: reflection.nextApproach,
            tried: reflection.tried,
            escalateToDiagnostic: reflection.escalateToDiagnostic,
          }
        : undefined,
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
      claimsUnderstanding: signal.claimsUnderstanding,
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
    approach: decision.approach,
    bannedApproaches: reflection?.tried,
    diagnostic: decision.diagnostic,
    verification: decision.verification,
    prerequisite: decision.prerequisite,
    reason: decision.reason,
  };
}

export interface PrepareTurnResult {
  snapshot: LessonPlanSnapshot;
  decision: LessonDecision;
  briefing: string;
  /** Phase 9: the reflection verdict on the previous teaching move. */
  reflection: ReflectionVerdict;
  /** Phase 9: the teaching move being judged by this turn, if any. */
  previousApproach?: ExplanationApproach;
  /** Phase 9: full description of that move, for the ledger row. */
  previousAttempt?: ApproachAttemptRow;
  /** Phase 9: approaches that had already failed before this turn. */
  triedBefore: ExplanationApproach[];
  /** Phase 11: the understanding check this turn poses, if any. */
  verification?: VerificationTask;
  /** Phase 15: pause, detour and return, plus the curiosity trail. */
  control?: LessonControlState;
  /** Phase 16: a wrong rule being raised again, and the question that raises it. */
  museum?: MuseumRecord;
  /** Phase 17: a seeded cross-subject link worth mentioning once. */
  connection?: ConnectionHit;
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
  /** Phase 9: the approach this student message is judging, if any. */
  previousApproach?: ExplanationApproach;
  /** Phase 9: full description of the judged move, for the ledger row. */
  previousAttempt?: ApproachAttemptRow;
  /** Phase 9: approaches that had failed before this turn was planned. */
  triedBefore?: ExplanationApproach[];
  /** Phase 9: whose ledger the row belongs to. */
  profileId?: string;
  /** Phase 11: the judged understanding check, when one was pending. */
  verification?: { passed: boolean; level: UnderstandingLevel };
}

export class LessonOrchestrator {
  constructor(
    private readonly repo: LessonRepo,
    private readonly reflections?: ReflectionRepo,
    private readonly learner?: LearnerRepo,
  ) {}

  snapshot(sessionId: string): LessonPlanSnapshot {
    return this.repo.snapshot(sessionId);
  }

  /** The concept row the reflection ledger keys on for this session. */
  private conceptKeyFor(sessionId: string): string | undefined {
    const snapshot = this.repo.snapshot(sessionId);
    const task = snapshot.current;
    return task?.concept?.trim() || task?.title?.trim() || snapshot.state.objective?.trim();
  }

  /** Approaches that already failed on the open concept (none may be reused). */
  triedApproaches(sessionId: string, profileId?: string): ExplanationApproach[] {
    if (!this.reflections) return [];
    const conceptKey = this.conceptKeyFor(sessionId);
    return this.reflections.failedApproaches({
      sessionId,
      conceptKey,
      profileId: profileId ?? "local",
    });
  }

  /**
   * What the reflection engine concluded about the last move, for the API and
   * the UI. Evidence and a recommendation only; nothing internal is exposed.
   */
  reflectionSummary(sessionId: string): {
    landed: ReflectionVerdict["landed"];
    summary?: string;
    tried: ExplanationApproach[];
    nextApproach?: ExplanationApproach;
    attempts: number;
  } {
    const events = this.reflections?.listBySession(sessionId, 12) ?? [];
    const conceptKey = this.conceptKeyFor(sessionId);
    const relevant = conceptKey
      ? events.filter((event) => event.conceptKey === conceptKey)
      : events;
    const last = relevant[0];
    // Same walk as the repository's ban list: a landed move clears what came
    // before it, so the workspace never shows failures the tutor has moved on from.
    const tried: ExplanationApproach[] = [];
    for (const event of relevant) {
      if (event.landed === "landed") break;
      if (event.landed === "failed" && !tried.includes(event.approach)) {
        tried.push(event.approach);
      }
    }
    return {
      landed: last?.landed ?? "unknown",
      summary: last?.summary,
      tried,
      nextApproach: last?.recommended,
      attempts: relevant.filter((event) => event.approach).length,
    };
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
    const state = before.state;
    const styleSignal = signal.teachingStyle ?? session.teachingStyle;

    // ---- Phase 9: reflect on the last teaching move before deciding ----
    // The ledger is keyed on the CONCEPT, so a failure on fractions does not
    // ban an approach on poetry. `state.approach` is only set by turns that
    // actually explained something; hints and questions judge nothing.
    const previousAttempt: ApproachAttemptRow | undefined =
      state.approach && (state.strategy === "explain" || state.strategy === "demonstrate")
        ? {
            approach: state.approach,
            strategy: state.strategy,
            modality: state.modality ?? "verbal",
            rung: state.assistanceRung ?? "guiding_question",
            turn: state.turnCount,
          }
        : undefined;
    const previousApproach = previousAttempt?.approach;
    const triedBefore = this.triedApproaches(session.id, session.profileId);
    const reflection = reflectOnTurn({
      message: signal.message,
      previous: previousAttempt,
      history: triedBefore.map((approach) => ({ approach })),
      answerToQuiz: signal.answeringQuiz,
      supported: signal.supportedAnswer,
      probeAnswer: signal.probeAnswer,
    });

    // Phase 12: before teaching a task for the first time, ask whether an
    // earlier concept is the real problem. Evidence only, so a prerequisite
    // nobody has touched stays unknown.
    const prerequisite =
      this.learner &&
      before.current &&
      before.current.status === "pending" &&
      before.current.attempts === 0
        ? (() => {
            const rootCause = diagnoseRootCause({
              concept: before.current!.concept ?? before.current!.title,
              states: this.learner!.views(session.profileId ?? "local"),
            });
            return rootCause
              ? { concept: rootCause.concept, why: rootCause.why }
              : undefined;
          })()
        : undefined;

    const baseDecision = decideFromSnapshot(
      before,
      { ...signal, teachingStyle: styleSignal, prerequisite },
      limits,
      reflection,
    );

    // ---- Phase 15: learner control, then the expanded action space ----
    // Control is not advice: a paused lesson holds and a detour answers the
    // tangent. After that the director may refine the engine's action using
    // evidence the engine does not see (section boundaries, attempts spent).
    const control = state.control ?? initialControl();
    const currentIndex = before.tasks.findIndex((task) => task.id === before.current?.id);
    const section = before.current?.section;
    const remainingInSection =
      currentIndex === -1
        ? before.tasks.length
        : before.tasks
            .slice(currentIndex + 1)
            .filter(
              (task) =>
                task.status !== "done" &&
                task.status !== "needs_review" &&
                (section === undefined || task.section === section),
            ).length;
    const tasksRemaining = before.tasks.filter(
      (task) => task.status !== "done" && task.status !== "needs_review",
    ).length;
    const directed = directAction({
      base: baseDecision.strategy,
      control,
      tasksCompleted: before.coverage.done,
      tasksRemaining,
      remainingInSection,
      taskAttempts: before.current?.attempts ?? 0,
      rungExhausted:
        rungIndex(baseDecision.rung ?? "guiding_question") >=
          rungIndex(rungCeiling(signal.helpLevel ?? "socratic")),
      stuck: Boolean(signal.asksForHint) || detectConfusion(signal.message),
      misconceptionSurvivedCounterExample:
        Boolean(signal.recurringMisconception) && state.strategy === "demonstrate",
      testMode: signal.mode === "test",
      verificationPending: Boolean(baseDecision.verification),
      prerequisitePending: Boolean(baseDecision.prerequisite),
    });
    const decision = directed.refined
      ? { ...baseDecision, strategy: directed.strategy, reason: directed.reason }
      : baseDecision;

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

    // The approach is remembered only when this turn teaches something; a hint
    // or a question leaves the pending explanation where it is.
    // ---- Phase 17: at most one cross-subject connection, said once ----
    // The map is seeded content, so an unmatched concept gets nothing rather
    // than a plausible-sounding link. `connectionSeen` stops a lesson from
    // repeating the same connection every turn, and it is saved WITH the turn
    // rather than in a second write that would overwrite it.
    const profileId = session.profileId ?? "local";
    const conceptName =
      before.current?.concept ?? before.current?.title ?? state.currentConcept ?? undefined;
    const connection =
      conceptName && controlAction(control) === "teach"
        ? connectionsFor(conceptName).find(
            (hit) => hit.from.toLowerCase() !== state.connectionSeen,
          )
        : undefined;

    const nextApproach =
      decision.strategy === "explain" || decision.strategy === "demonstrate"
        ? (decision.approach ?? "direct")
        : state.approach;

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
      approach: nextApproach,
      prerequisiteFocus: decision.prerequisite?.concept,
      verificationKind: decision.verification?.kind ?? state.verificationKind,
      verificationLevel: decision.verification?.level ?? state.verificationLevel,
      rephraseCount: decision.rephraseCount ?? state.rephraseCount,
      probeCount: decision.probeCount ?? state.probeCount,
      connectionSeen: connection ? connection.from.toLowerCase() : state.connectionSeen,
      updatedAt: new Date().toISOString(),
    });

    // ---- Phase 16: a wrong rule that is due gets raised again ----
    // Only evidence schedules this (the misconception ledger), and only a
    // correct reasoned answer retires it. A paused or detouring lesson is not
    // the moment for it.
    const museum =
      this.learner && conceptName && controlAction(control) === "teach" && !decision.verification
        ? this.learner.dueMuseum(profileId, conceptName)
        : undefined;
    if (museum) this.learner?.resurfaceMuseum(museum.id);

    const snapshot = this.repo.snapshot(session.id);
    const reflectionBrief = renderReflectionBrief(reflection);
    const briefing = [
      renderLessonBriefing(snapshot, decision),
      reflectionBrief,
      renderControlBriefing(control),
      renderMuseumBriefing(museum),
      connection ? renderConnectionBriefing([connection]) : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      snapshot,
      decision: {
        ...decision,
        taskId: snapshot.current?.id ?? decision.taskId,
      },
      briefing,
      reflection,
      previousApproach,
      previousAttempt,
      triedBefore,
      verification: decision.verification,
      control,
      museum,
      connection,
    };
  }

  /**
   * Phase 16: keep the last six-axis assessment of the student's own
   * explanation on the lesson, so a reload still shows what was said about it.
   */
  recordTeachBack(sessionId: string, assessment: TeachBackAssessment): void {
    const state = this.repo.snapshot(sessionId).state;
    this.repo.saveState({
      ...state,
      teachBack: assessment,
      updatedAt: new Date().toISOString(),
    });
  }

  /**
   * Phase 15: pause, resume, take a detour or return to the plan.
   *
   * Control never rewrites the plan. A detour is recorded in the trail so the
   * lesson can show what was explored off the plan, and the current task stays
   * exactly where it was.
   */
  applyControl(
    sessionId: string,
    action: "pause" | "resume" | "explore" | "return",
    topic?: string,
  ): LessonPlanSnapshot {
    const state = this.repo.snapshot(sessionId).state;
    const turn = state.turnCount;
    const current = state.control ?? initialControl();
    let next = current;
    switch (action) {
      case "pause":
        next = pauseLesson(current, turn);
        break;
      case "resume":
        next = resumeLesson(current, turn);
        break;
      case "explore":
        next = startTrail(current, String(topic ?? "").trim(), turn);
        break;
      case "return":
        next = endTrail(current, turn);
        break;
    }
    this.repo.saveState({
      ...state,
      control: next,
      lastDecisionReason:
        controlAction(next) === "hold"
          ? "the learner paused the lesson"
          : controlAction(next) === "explore"
            ? `curiosity trail: ${next.topic}`
            : "back on the plan",
      updatedAt: new Date().toISOString(),
    });
    return this.repo.snapshot(sessionId);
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

    // ---- Phase 9: write the reflection ledger row for the judged move ----
    // The row pairs the approach the PREVIOUS turn used with what this turn's
    // student message and grading say about it. Once judged, the pending
    // approach is cleared unless this turn taught something new itself.
    let judgedMove = false;
    if (
      this.reflections &&
      outcome.previousAttempt &&
      outcome.studentMessage !== undefined
    ) {
      judgedMove = true;
      const attempt = outcome.previousAttempt;
      const verdict = reflectOnTurn({
        message: outcome.studentMessage,
        previous: attempt,
        history: (outcome.triedBefore ?? []).map((approach) => ({ approach })),
        answerToQuiz: Boolean(outcome.grading),
        gradedCorrect: outcome.grading?.correct,
        supported,
        probeAnswer: outcome.probePending,
        taskClosed: closeTask,
      });
      this.reflections.append({
        sessionId,
        profileId: outcome.profileId,
        conceptKey: this.conceptKeyFor(sessionId),
        taskId: current?.id ?? state.currentTaskId,
        turnIndex: attempt.turn,
        approach: attempt.approach,
        strategy: attempt.strategy,
        modality: attempt.modality,
        rung: attempt.rung,
        landed: verdict.landed,
        evidence: verdict.evidence,
        failureLikely: verdict.failureLikely,
        repeatBlocked: verdict.mustChange,
        recommended: verdict.nextApproach,
        summary: verdict.summary,
      });
    }
    // A task that closed is proof that teaching worked, even when it closed on
    // an answer rather than on the back of one explanation. Record it as a
    // landed row so the ban list resets instead of haunting the next concept.
    if (this.reflections && closeTask && !judgedMove) {
      const previousRow = this.reflections.lastForSession(sessionId);
      this.reflections.append({
        sessionId,
        profileId: outcome.profileId,
        conceptKey: this.conceptKeyFor(sessionId),
        taskId: current?.id ?? state.currentTaskId,
        turnIndex: state.turnCount,
        approach: previousRow?.approach ?? "direct",
        strategy: previousRow?.strategy ?? outcome.decision.strategy,
        modality: previousRow?.modality ?? "verbal",
        rung: previousRow?.rung ?? "guiding_question",
        landed: "landed",
        evidence: ["task_closed"],
        repeatBlocked: false,
        summary: "the task closed; earlier failed approaches are history",
      });
    }
    // ---- Phase 11: settle the pending understanding check ----
    // A passed check clears the failure streak; a failed one counts up, and the
    // check itself is no longer pending either way.
    let verificationFailures = state.verificationFailures ?? 0;
    if (outcome.verification) {
      verificationFailures = outcome.verification.passed ? 0 : verificationFailures + 1;
    }

    const thisTurnExplained =
      outcome.decision.strategy === "explain" || outcome.decision.strategy === "demonstrate";
    const pendingApproach = thisTurnExplained
      ? (outcome.decision.approach ?? "direct")
      : undefined;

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
      approach: pendingApproach,
      // A check that was answered is no longer pending; one posed this turn is.
      verificationKind: outcome.decision.verification?.kind,
      verificationLevel: outcome.decision.verification?.level,
      verificationFailures,
      lastDecisionReason: allDone ? "every planned task is closed" : reason,
      updatedAt: new Date().toISOString(),
    });

    return this.repo.snapshot(sessionId);
  }
}
