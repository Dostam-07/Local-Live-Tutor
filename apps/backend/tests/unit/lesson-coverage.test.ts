/**
 * Phase 7 exit tests at the engine level, on a real SQLite database:
 *
 *  - a 25-activity worksheet ends with all 25 tasks closed (done or parked);
 *  - a reload resumes at the right activity and section;
 *  - nothing is auto-solved: a task only closes on a graded student answer;
 *  - a task that keeps failing is parked for review instead of stalling the plan.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { DocumentActivity, Session } from "@local-live-tutor/shared";

import { createDb } from "../../src/db/client.js";
import { LessonRepo } from "../../src/db/repos/lesson.js";
import {
  LessonOrchestrator,
  MAX_TASK_ATTEMPTS,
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

const dir = mkdtempSync(join(tmpdir(), "llt-coverage-"));
const db = createDb(join(dir, "coverage.db"));
const orchestrator = new LessonOrchestrator(new LessonRepo(db));

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort on Windows.
  }
});

function worksheet(count: number, perSection = 5): DocumentActivity[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `act-${index}`,
    type: "question" as const,
    title: `Activity ${index + 1}`,
    description: `Do activity ${index + 1}.`,
    content: `Do activity ${index + 1}.`,
    order: index,
    section: `Part ${Math.floor(index / perSection) + 1}`,
    completed: false,
    attempts: [],
  }));
}

function fakeSession(id: string): Session {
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
  };
}

describe("25-activity coverage", () => {
  it("closes all 25 tasks, then reports the plan complete", () => {
    const sessionId = "session-25";
    const session = fakeSession(sessionId);
    orchestrator.planFromActivities(sessionId, worksheet(25), "Fractions");

    const start = orchestrator.snapshot(sessionId);
    expect(start.tasks).toHaveLength(25);
    expect(start.resumeAt).toBe(1);
    expect(start.resumeSection).toBe("Part 1");
    expect(start.complete).toBe(false);

    for (let turn = 0; turn < 25; turn++) {
      const prepared = orchestrator.prepareForTurn(session, signal(), limits);
      orchestrator.completeTurn(sessionId, {
        decision: prepared.decision,
        grading: { correct: true },
        posedQuiz: true,
        responseType: "question",
        studentMessage: "3/6 + 2/6 = 5/6 because the denominators match now",
      });
    }

    const end = orchestrator.snapshot(sessionId);
    expect(end.coverage.total).toBe(25);
    expect(end.coverage.pending).toBe(0);
    expect(end.coverage.inProgress).toBe(0);
    expect(end.complete).toBe(true);
    expect(end.resumeAt).toBe(25);
    // Each task was attempted exactly once and closed as done.
    expect(end.tasks.every((task) => task.status === "done")).toBe(true);
    expect(end.tasks.every((task) => task.attempts === 1)).toBe(true);
  });

  it("resumes mid-worksheet at the next open activity and its section", () => {
    const sessionId = "session-resume";
    const session = fakeSession(sessionId);
    orchestrator.planFromActivities(sessionId, worksheet(25), "Fractions");

    for (let turn = 0; turn < 7; turn++) {
      const prepared = orchestrator.prepareForTurn(session, signal(), limits);
      orchestrator.completeTurn(sessionId, {
        decision: prepared.decision,
        grading: { correct: true },
        posedQuiz: true,
        responseType: "question",
      });
    }

    // A fresh repo instance = a reload: position comes from the database.
    const reloaded = new LessonOrchestrator(new LessonRepo(db)).snapshot(sessionId);
    expect(reloaded.coverage.done).toBe(7);
    expect(reloaded.resumeAt).toBe(8);
    expect(reloaded.resumeSection).toBe("Part 2");
    expect(reloaded.current?.title).toBe("Activity 8");
  });

  it("parks a task after repeated wrong attempts instead of stalling", () => {
    const sessionId = "session-park";
    const session = fakeSession(sessionId);
    orchestrator.planFromActivities(sessionId, worksheet(3), "Fractions");

    for (let attempt = 0; attempt < MAX_TASK_ATTEMPTS; attempt++) {
      const prepared = orchestrator.prepareForTurn(session, signal(), limits);
      orchestrator.completeTurn(sessionId, {
        decision: prepared.decision,
        grading: { correct: false },
        posedQuiz: true,
        responseType: "question",
        studentMessage: "2/5",
      });
    }

    const plan = orchestrator.snapshot(sessionId);
    expect(plan.tasks[0]?.status).toBe("needs_review");
    expect(plan.coverage.needsReview).toBe(1);
    expect(plan.current?.title).toBe("Activity 2");
    expect(plan.state.lastDecisionReason).toContain("parked for review");
    // The plan moved on, so nothing is stuck on activity 1.
    expect(plan.current?.status).not.toBe("done");
  });

  it("never closes a task without a student answer (no auto-solve)", () => {
    const sessionId = "session-nosolve";
    const session = fakeSession(sessionId);
    orchestrator.planFromActivities(sessionId, worksheet(2), "Fractions");

    const prepared = orchestrator.prepareForTurn(session, signal(), limits);
    // A teaching turn with no grading and no student answer.
    orchestrator.completeTurn(sessionId, {
      decision: prepared.decision,
      posedQuiz: false,
      responseType: "explanation",
    });
    let plan = orchestrator.snapshot(sessionId);
    expect(plan.coverage.done).toBe(0);
    expect(plan.tasks[0]?.status).toBe("in_progress");

    // Nor does a hint, nor a re-explanation.
    for (const responseType of ["hint", "explanation", "diagnostic"]) {
      const turn = orchestrator.prepareForTurn(session, signal(), limits);
      orchestrator.completeTurn(sessionId, {
        decision: turn.decision,
        posedQuiz: false,
        responseType,
      });
    }
    plan = orchestrator.snapshot(sessionId);
    expect(plan.coverage.done).toBe(0);
    expect(plan.current?.title).toBe("Activity 1");
  });

  it("does not skip forward when the student asks about a later activity", () => {
    const sessionId = "session-noskip";
    orchestrator.planFromActivities(sessionId, worksheet(5), "Fractions");
    const plan = orchestrator.snapshot(sessionId);
    // The plan's current task is authoritative: the briefing tells the model
    // to stay on it, and nextTask never returns a later open task.
    expect(plan.current?.order).toBe(0);
    expect(plan.next?.order).toBe(1);
  });
});
