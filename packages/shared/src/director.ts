/**
 * The lesson director (Phase 15).
 *
 * Two things live here, both deterministic:
 *
 * 1. **Learner control as first-class state.** Pause, take a detour, come back.
 *    A paused lesson holds; an exploring lesson answers the tangent while the
 *    plan waits intact; returning closes the trail.
 * 2. **The expanded action space.** Six actions beyond the Phase 3 eight, chosen
 *    from evidence the pedagogy engine does not see (how many tasks closed, how
 *    many attempts were spent, whether a section is ending). The director never
 *    replaces the pedagogy engine's safety rules: it refines an action, and it
 *    cannot turn test mode, a diagnostic escalation or a verification gate into
 *    something else.
 */
import type { LessonStrategy } from "./lesson.js";

export const CONTROL_STATUSES = ["running", "paused", "exploring"] as const;
export type ControlStatus = (typeof CONTROL_STATUSES)[number];

export interface TrailEntry {
  concept: string;
  /** Turn number when the detour started. */
  startedAtTurn: number;
  status: "open" | "closed";
}

export interface LessonControlState {
  status: ControlStatus;
  /** The topic under exploration, when exploring. */
  topic?: string;
  /** Turn number when the control state last changed. */
  sinceTurn: number;
  /** Every detour taken this lesson, newest last. Persisted with the lesson. */
  trail: TrailEntry[];
  /** One line the learner would recognise, e.g. "paused after 4 tasks". */
  note?: string;
}

export const MAX_TRAIL_ENTRIES = 30;

export function initialControl(): LessonControlState {
  return { status: "running", sinceTurn: 0, trail: [] };
}

/** Pause: the tutor stops teaching and says so. Nothing else changes. */
export function pauseLesson(control: LessonControlState, turn: number): LessonControlState {
  return {
    ...control,
    status: "paused",
    sinceTurn: turn,
    note: "paused by the learner",
  };
}

/** Resume: back to the current task, exactly where the plan left it. */
export function resumeLesson(control: LessonControlState, turn: number): LessonControlState {
  return {
    ...control,
    status: "running",
    topic: undefined,
    sinceTurn: turn,
    note: "resumed by the learner",
  };
}

/**
 * Start a detour. The plan is never rewritten: the trail records what was
 * explored off the plan so the lesson can show both.
 */
export function startTrail(
  control: LessonControlState,
  topic: string,
  turn: number,
): LessonControlState {
  const clean = topic.trim().slice(0, 120);
  if (!clean) return control;
  // A new detour closes the previous one rather than erasing it: the trail is
  // the record of what was explored off the plan.
  const trail: TrailEntry[] = control.trail.map((entry) =>
    entry.status === "open" ? { ...entry, status: "closed" as const } : entry,
  );
  return {
    ...control,
    status: "exploring",
    topic: clean,
    sinceTurn: turn,
    trail: [
      ...trail,
      { concept: clean, startedAtTurn: turn, status: "open" as const },
    ].slice(-MAX_TRAIL_ENTRIES),
    note: `detour: ${clean}`,
  };
}

/** Return to the plan: close every open detour and resume the task. */
export function endTrail(control: LessonControlState, turn: number): LessonControlState {
  if (!control.trail.some((entry) => entry.status === "open") && control.status !== "exploring") {
    return control;
  }
  return {
    ...control,
    status: "running",
    topic: undefined,
    sinceTurn: turn,
    trail: control.trail.map((entry) =>
      entry.status === "open" ? { ...entry, status: "closed" } : entry,
    ),
    note: "returned to the plan",
  };
}

/** What the director must do about control before anything else. */
export type ControlAction = "hold" | "explore" | "teach";

export function controlAction(control: LessonControlState): ControlAction {
  if (control.status === "paused") return "hold";
  if (control.status === "exploring" && control.topic) return "explore";
  return "teach";
}

/** The learner-facing split: what the plan covered, what was explored. */
export function trailSplit(control: LessonControlState): {
  explored: string[];
  open: string[];
} {
  return {
    explored: control.trail
      .filter((entry) => entry.status === "closed")
      .map((entry) => entry.concept),
    open: control.trail.filter((entry) => entry.status === "open").map((entry) => entry.concept),
  };
}

/**
 * The briefing line for the model. A paused lesson must not teach; a detour must
 * answer the tangent and then hand the task back.
 */
export function renderControlBriefing(control: LessonControlState): string {
  switch (controlAction(control)) {
    case "hold":
      return [
        "LEARNER CONTROL: PAUSED.",
        "Do not teach, hint, quiz or reveal anything. Acknowledge the pause in one short sentence and offer to continue when they are ready. Chalk nothing new unless they ask.",
      ].join("\n");
    case "explore":
      return [
        `LEARNER CONTROL: DETOUR on "${control.topic}".`,
        "Answer this tangent in one turn, at most three short board lines. Do not rewrite the lesson plan and do not mark the current task done. End by connecting it back to the task or offering to return.",
      ].join("\n");
    case "teach": {
      const explored = trailSplit(control).explored;
      if (explored.length === 0) return "";
      return `LEARNER CONTROL: back on the plan. Explored earlier: ${explored
        .slice(-3)
        .map((entry) => `"${entry}"`)
        .join(", ")}. Do not re-teach those unless asked.`;
    }
  }
}

// ---------------------------------------------------------------------------
// Expanded action space
// ---------------------------------------------------------------------------

/** What each action is for. Used in the plan view and in the tests. */
export const STRATEGY_PURPOSE: Record<LessonStrategy, string> = {
  explain: "teach the idea in plain language",
  demonstrate: "show the same kind of step, then hand the task back",
  question: "ask one attempt and stop",
  hint: "give the next hint only",
  challenge: "raise the difficulty with a related problem",
  correct: "name the specific error and ask for a retry",
  assess: "grade the attempt and say why",
  recap: "close the lesson: what they can do, what needs another pass",
  diagnose: "find the belief behind a wrong rule before correcting it again",
  worked_example: "solve one complete instance, since smaller steps are exhausted",
  compare: "put the student's attempt beside the correct form and name the difference",
  summarize: "compress what has been learned before the lesson moves on",
  transfer: "use the idea somewhere the lesson has not been",
  pause: "hold the lesson at the learner's request",
};

export const ADVANCED_STRATEGIES: LessonStrategy[] = [
  "diagnose",
  "worked_example",
  "compare",
  "summarize",
  "transfer",
  "pause",
];

export interface DirectorInput {
  /** The action the pedagogy engine chose, before refinement. */
  base: LessonStrategy;
  control: LessonControlState;
  /** Evidence the pedagogy engine does not see. */
  tasksCompleted: number;
  tasksRemaining: number;
  remainingInSection: number;
  taskAttempts: number;
  /** The student is stuck again at the top of the assistance ladder. */
  rungExhausted: boolean;
  stuck: boolean;
  /** A recurring misconception has already survived a counter-example. */
  misconceptionSurvivedCounterExample: boolean;
  /** Students in test mode never get a new action chosen for them. */
  testMode: boolean;
  /** A pending understanding check must be honoured as-is. */
  verificationPending: boolean;
  /** A weak prerequisite redirect must be honoured as-is. */
  prerequisitePending: boolean;
}

export interface DirectorDecision {
  strategy: LessonStrategy;
  reason: string;
  /** True when the director changed what the pedagogy engine proposed. */
  refined: boolean;
  /** Set when the action opens or closes a curiosity trail. */
  trail?: { action: "open" | "close"; topic?: string };
}

/**
 * Choose the action for this turn.
 *
 * Order matters: control beats everything (a paused lesson does not teach),
 * then the actions that must never be overridden, then the expanded space, then
 * the engine's own choice.
 */
export function directAction(input: DirectorInput): DirectorDecision {
  const action = controlAction(input.control);

  // 1. Learner control. Pause and detour are not advisory.
  if (action === "hold") {
    return {
      strategy: "pause",
      reason: "the learner paused the lesson",
      refined: input.base !== "pause",
    };
  }
  if (action === "explore") {
    return {
      strategy: "explain",
      reason: `curiosity trail: ${input.control.topic}`,
      refined: input.base !== "explain",
      trail: { action: "open", topic: input.control.topic },
    };
  }

  // 2. Test mode is absolute: no new action is chosen for a test.
  if (input.testMode) {
    return { strategy: input.base, reason: "test mode keeps the engine's action", refined: false };
  }

  // 3. A pending check or a prerequisite redirect is already the right action.
  if (input.verificationPending || input.prerequisitePending) {
    return {
      strategy: input.base,
      reason: input.verificationPending
        ? "a pending understanding check must be posed as asked"
        : "the prerequisite redirect stands",
      refined: false,
    };
  }

  // 4. A wrong rule that survived a counter-example is a belief problem, not a
  // teaching problem: find the belief.
  if (input.misconceptionSurvivedCounterExample && input.taskAttempts >= 2) {
    return {
      strategy: "diagnose",
      reason: "the same wrong rule survived a counter-example; ask what rule they are using",
      refined: true,
    };
  }

  // 5. Three attempts are spent and the engine still wants to hint: put their
  // attempt next to the right one, so the difference is visible.
  if (input.taskAttempts >= 3 && input.base === "hint") {
    return {
      strategy: "compare",
      reason: "two attempts and a hint have not closed it; set their attempt beside the correct form",
      refined: true,
    };
  }

  // 6. The ladder is exhausted and attempts are spent: one complete worked
  // instance beats another step-by-step fragment. One stuck turn is not enough;
  // the ladder has to have been used first.
  if (input.base === "hint" && input.stuck && input.rungExhausted && input.taskAttempts >= 2) {
    return {
      strategy: "worked_example",
      reason: "the assistance ladder is exhausted; solve one complete example",
      refined: true,
    };
  }

  // 7. Nothing left in this section but more of the plan ahead: compress before
  // moving on, so the lesson does not drift task to task.
  if (
    input.base === "question" &&
    input.remainingInSection === 0 &&
    input.tasksRemaining > 0 &&
    input.tasksCompleted >= 2
  ) {
    return {
      strategy: "summarize",
      reason: "this section is finished; summarize it before the next one starts",
      refined: true,
    };
  }

  // 8. The plan has one task left and it just closed: use the idea in a new
  // place rather than repeating the same shape of question.
  if (
    input.base === "question" &&
    input.tasksRemaining === 0 &&
    input.tasksCompleted > 0
  ) {
    return {
      strategy: "transfer",
      reason: "the plan is covered; ask them to use the idea somewhere new",
      refined: true,
    };
  }

  // 9. Hand the engine's own choice through untouched.
  return { strategy: input.base, reason: "the pedagogy engine's action stands", refined: false };
}
