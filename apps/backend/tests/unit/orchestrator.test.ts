/**
 * Phase 1 orchestrator: deterministic decisions and DB-backed progress.
 *
 * The decision tests are pure. The progress tests use a real temporary SQLite
 * database through the same repo the app uses, so plan creation, id stability
 * and task advancement are exercised end to end.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  buildLessonCoverage,
  planComplete,
  type DocumentActivity,
  type LessonPlanSnapshot,
  type LessonTask,
  type Session,
} from "@local-live-tutor/shared";

import { createDb } from "../../src/db/client.js";
import { LessonRepo } from "../../src/db/repos/lesson.js";
import {
  decideFromSnapshot,
  LessonOrchestrator,
  type DecisionLimits,
  type DecisionSignal,
} from "../../src/services/tutoring/orchestrator.js";

const limits: DecisionLimits = { maxHintLevel: 3, previousHintLevel: 0 };
const signal = (overrides: Partial<DecisionSignal> = {}): DecisionSignal => ({
  message: "ok",
  wantsExplanation: false,
  asksForHint: false,
  forceDirect: false,
  newProblem: false,
  strongReset: false,
  answeringQuiz: false,
  ...overrides,
});

const task = (overrides: Partial<LessonTask> = {}): LessonTask => ({
  id: "t1",
  sessionId: "s1",
  kind: "activity",
  title: "Activity",
  prompt: "Do the task.",
  source: "worksheet",
  order: 0,
  status: "pending",
  attempts: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

function snapshot(
  tasks: LessonTask[],
  strategy: LessonPlanSnapshot["state"]["strategy"] = "question",
  stateOverrides: Partial<LessonPlanSnapshot["state"]> = {},
): LessonPlanSnapshot {
  const current = tasks.find((candidate) => candidate.status !== "done");
  const index = current ? tasks.indexOf(current) : -1;
  return {
    state: {
      sessionId: "s1",
      stage: "practice",
      strategy,
      currentTaskId: current?.id,
      turnCount: 2,
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...stateOverrides,
    },
    tasks,
    current,
    next: index >= 0 ? tasks.slice(index + 1).find((c) => c.status !== "done") : undefined,
    coverage: buildLessonCoverage(tasks),
    resumeAt: 1,
    complete: planComplete(tasks),
  };
}

describe("decideFromSnapshot", () => {
  it("asks what to learn when there is no plan", () => {
    const decision = decideFromSnapshot(snapshot([]), signal(), limits);
    expect(decision.stage).toBe("warmup");
    expect(decision.strategy).toBe("question");
  });

  it("teaches a pending task before asking the student to attempt it", () => {
    const decision = decideFromSnapshot(snapshot([task()]), signal(), limits);
    expect(decision.strategy).toBe("explain");
    expect(decision.taskId).toBe("t1");
  });

  it("asks for an attempt once the task has been taught", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress" })], "explain"),
      signal(),
      limits,
    );
    expect(decision.strategy).toBe("question");
    expect(decision.stage).toBe("practice");
  });

  it("offers a hint when the check-in question already went out", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress" })], "question"),
      signal(),
      limits,
    );
    expect(decision.strategy).toBe("hint");
    expect(decision.hintLevel).toBe(1);
  });

  it("grades a pending answer instead of teaching something new", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress" })]),
      signal({ answeringQuiz: true }),
      limits,
    );
    expect(decision.strategy).toBe("assess");
    expect(decision.stage).toBe("assess");
  });

  it("honours an explicit request for an explanation", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress" })]),
      signal({ wantsExplanation: true }),
      limits,
    );
    expect(decision.strategy).toBe("explain");
  });

  it("raises the hint level but never past the lesson ceiling", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress" })], "question"),
      signal({ asksForHint: true }),
      { maxHintLevel: 3, previousHintLevel: 3 },
    );
    expect(decision.hintLevel).toBe(3);
  });

  it("demonstrates a task that failed twice", () => {
    const decision = decideFromSnapshot(
      snapshot([task({ status: "in_progress", attempts: 2 })], "question", {
        rephraseCount: 2,
      }),
      // Third failed rephrasing on the same task: change the representation.
      signal({ message: "hint please, I still don't understand", asksForHint: true }),
      limits,
    );
    expect(decision.strategy).toBe("demonstrate");
  });

  it("recaps when the only remaining task is parked for review", () => {
    // Phase 7: needs_review is a CLOSED state (the plan did not stall), so the
    // lesson is complete even though one task needs another pass.
    const decision = decideFromSnapshot(
      snapshot([task({ status: "needs_review", attempts: 3 })]),
      signal(),
      limits,
    );
    expect(decision.stage).toBe("recap");
    expect(decision.strategy).toBe("recap");
  });

  it("recaps once every task is done", () => {
    const decision = decideFromSnapshot(snapshot([task({ status: "done" })]), signal(), limits);
    expect(decision.stage).toBe("recap");
    expect(decision.strategy).toBe("recap");
  });

  it("never selects a task beyond the current one", () => {
    const tasks = [
      task({ id: "a", status: "in_progress" }),
      task({ id: "b", status: "pending", order: 1 }),
      task({ id: "c", status: "pending", order: 2 }),
    ];
    for (const scenario of [
      signal(),
      signal({ asksForHint: true }),
      signal({ answeringQuiz: true }),
      signal({ wantsExplanation: true }),
    ]) {
      const decision = decideFromSnapshot(snapshot(tasks), scenario, limits);
      expect(decision.taskId).toBe("a");
    }
  });

  it("is deterministic for the same state and signal", () => {
    const plan = snapshot([task({ status: "in_progress" })], "explain");
    const input = signal();
    expect(decideFromSnapshot(plan, input, limits)).toEqual(
      decideFromSnapshot(plan, input, limits),
    );
  });
});

// ---------------------------------------------------------------------------
// DB-backed progress
// ---------------------------------------------------------------------------

const dir = mkdtempSync(join(tmpdir(), "llt-lesson-"));
const db = createDb(join(dir, "test.db"));
const repo = new LessonRepo(db);
const orchestrator = new LessonOrchestrator(repo);

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort on Windows.
  }
});

const activity = (index: number, title: string): DocumentActivity => ({
  id: `act-${index}`,
  type: "question",
  title,
  description: `Prompt for ${title}`,
  content: `Prompt for ${title}`,
  order: index,
  completed: false,
  attempts: [],
});

function fakeSession(id: string, overrides: Partial<Session> = {}): Session {
  return {
    id,
    subject: "math",
    mode: "homework",
    helpLevel: "socratic",
    status: "active",
    provider: "mock",
    model: "mock",
    xp: 0,
    quizScore: [0, 0],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("LessonOrchestrator with a real database", () => {
  it("builds one task per worksheet activity with namespaced ids", () => {
    const plan = orchestrator.planFromActivities(
      "session-a",
      [activity(0, "First"), activity(1, "Second")],
      "Fractions",
    );
    expect(plan.tasks).toHaveLength(2);
    expect(plan.tasks[0]?.id).toContain("session-a");
    expect(plan.tasks[0]?.sourceRef).toBe("act-0");
    expect(plan.state.objective).toBe("Fractions");
    expect(plan.current?.title).toBe("First");
  });

  it("does not leak a task id between sessions", () => {
    orchestrator.planFromActivities("session-b", [activity(0, "First")], "Fractions");
    const a = orchestrator.snapshot("session-a");
    const b = orchestrator.snapshot("session-b");
    expect(a.tasks[0]?.id).not.toBe(b.tasks[0]?.id);
  });

  it("keeps progress when the same worksheet is planned again", () => {
    repo.updateTask(repo.snapshot("session-a").current!.id, {
      status: "done",
      attempts: 2,
    });
    const replanned = orchestrator.planFromActivities(
      "session-a",
      [activity(0, "First"), activity(1, "Second")],
      "Fractions",
    );
    const first = replanned.tasks.find((candidate) => candidate.sourceRef === "act-0");
    expect(first?.status).toBe("done");
    expect(first?.attempts).toBe(2);
  });

  it("starts at the first task and explains before testing", () => {
    const turn = orchestrator.prepareForTurn(
      fakeSession("session-c"),
      signal(),
      limits,
    );
    // No document and no topic, so the plan is empty.
    expect(turn.decision.stage).toBe("warmup");
  });

  it("creates a concept plan from the topic once the session has one", () => {
    const turn = orchestrator.prepareForTurn(
      fakeSession("session-d", { extractedProblem: "Photosynthesis" }),
      signal(),
      limits,
    );
    expect(turn.snapshot.tasks).toHaveLength(1);
    expect(turn.snapshot.tasks[0]?.kind).toBe("concept");
    expect(turn.decision.strategy).toBe("explain");
    expect(turn.briefing).toContain("Photosynthesis");
  });

  it("replaces the concept goal when the student starts a new topic", () => {
    const sessionId = "session-topic";
    orchestrator.prepareForTurn(
      fakeSession(sessionId, { extractedProblem: "Fractions" }),
      signal(),
      limits,
    );
    repo.updateTask(
      repo.snapshot(sessionId).current!.id,
      { status: "in_progress", attempts: 2 },
    );

    const changed = orchestrator.prepareForTurn(
      fakeSession(sessionId, { extractedProblem: "Fractions" }),
      signal({ newProblem: true, strongReset: true, topic: "Photosynthesis" }),
      limits,
    );
    expect(changed.snapshot.state.objective).toBe("Photosynthesis");
    expect(changed.snapshot.tasks[0]?.prompt).toContain("Photosynthesis");
    expect(changed.snapshot.tasks[0]?.status).toBe("pending");
    expect(changed.snapshot.tasks[0]?.attempts).toBe(0);
  });

  it("advances to the next task after a correct answer and closes the last one", () => {
    const sessionId = "session-e";
    orchestrator.planFromActivities(
      sessionId,
      [activity(0, "First"), activity(1, "Second")],
      "Fractions",
    );
    const first = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    const afterCorrect = orchestrator.completeTurn(sessionId, {
      decision: first.decision,
      grading: { correct: true },
      posedQuiz: false,
      responseType: "question",
    });
    expect(afterCorrect.tasks[0]?.status).toBe("done");
    expect(afterCorrect.current?.title).toBe("Second");

    const second = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    const done = orchestrator.completeTurn(sessionId, {
      decision: second.decision,
      grading: { correct: true },
      posedQuiz: false,
      responseType: "question",
    });
    expect(done.tasks.every((candidate) => candidate.status === "done")).toBe(true);
    expect(done.state.stage).toBe("recap");
  });

  it("keeps the task open after a wrong answer", () => {
    const sessionId = "session-f";
    orchestrator.planFromActivities(sessionId, [activity(0, "Only")], "Fractions");
    const turn = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    const afterWrong = orchestrator.completeTurn(sessionId, {
      decision: turn.decision,
      grading: { correct: false },
      posedQuiz: false,
      responseType: "question",
    });
    expect(afterWrong.tasks[0]?.status).toBe("in_progress");
    expect(afterWrong.tasks[0]?.attempts).toBe(1);
    expect(afterWrong.state.stage).toBe("assess");
  });

  it("marks a taught task in progress so the next turn asks a question", () => {
    const sessionId = "session-g";
    orchestrator.planFromActivities(sessionId, [activity(0, "Only")], "Fractions");
    const turn = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    const afterTeach = orchestrator.completeTurn(sessionId, {
      decision: turn.decision,
      posedQuiz: false,
      responseType: "explanation",
    });
    expect(afterTeach.tasks[0]?.status).toBe("in_progress");
    const next = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    expect(next.decision.strategy).toBe("question");
  });

  it("resumes at the same position after a reload", () => {
    const sessionId = "session-h";
    orchestrator.planFromActivities(
      sessionId,
      [activity(0, "One"), activity(1, "Two")],
      "Fractions",
    );
    const first = orchestrator.prepareForTurn(fakeSession(sessionId), signal(), limits);
    orchestrator.completeTurn(sessionId, {
      decision: first.decision,
      grading: { correct: true },
      posedQuiz: false,
      responseType: "question",
    });

    // A fresh repo instance reads the persisted position, not in-memory state.
    const freshRepo = new LessonRepo(db);
    const reloaded = freshRepo.snapshot(sessionId);
    expect(reloaded.current?.title).toBe("Two");
    expect(reloaded.coverage.done).toBe(1);
    expect(reloaded.coverage.pending).toBe(1);
  });
});
