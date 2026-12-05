import { describe, expect, it } from "vitest";

import {
  buildLessonCoverage,
  nextTask,
  renderLessonBriefing,
  strategyInstruction,
  type LessonPlanSnapshot,
  type LessonTask,
  type LessonState,
} from "../src/lesson.js";

const task = (overrides: Partial<LessonTask> = {}): LessonTask => ({
  id: "t1",
  sessionId: "s1",
  kind: "activity",
  title: "Add fractions",
  prompt: "Calculate 2/3 + 1/4 and explain the first step.",
  source: "worksheet",
  sourceRef: "act-1",
  order: 0,
  status: "pending",
  attempts: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const state = (overrides: Partial<LessonState> = {}): LessonState => ({
  sessionId: "s1",
  stage: "warmup",
  strategy: "question",
  turnCount: 0,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const snapshot = (tasks: LessonTask[], overrides: Partial<LessonState> = {}): LessonPlanSnapshot => {
  const current = tasks.find((candidate) => candidate.status !== "done");
  const index = current ? tasks.indexOf(current) : -1;
  return {
    state: state(overrides),
    tasks,
    current,
    next: index >= 0 ? tasks.slice(index + 1).find((candidate) => candidate.status !== "done") : undefined,
    coverage: buildLessonCoverage(tasks),
  };
};

describe("buildLessonCoverage", () => {
  it("counts every status", () => {
    const coverage = buildLessonCoverage([
      task({ id: "1", status: "done" }),
      task({ id: "2", status: "in_progress" }),
      task({ id: "3", status: "pending" }),
      task({ id: "4", status: "needs_review" }),
    ]);
    expect(coverage).toEqual({
      total: 4,
      done: 1,
      inProgress: 1,
      pending: 1,
      needsReview: 1,
    });
  });
});

describe("nextTask", () => {
  it("never skips an in-progress task", () => {
    const tasks = [
      task({ id: "a", status: "done" }),
      task({ id: "b", status: "in_progress", order: 1 }),
      task({ id: "c", status: "pending", order: 2 }),
    ];
    expect(nextTask(tasks)?.id).toBe("b");
  });

  it("returns undefined when everything is done", () => {
    expect(nextTask([task({ status: "done" })])).toBeUndefined();
  });
});

describe("strategyInstruction", () => {
  it("makes each action concrete", () => {
    expect(strategyInstruction("explain")).toContain("TEACH this task");
    expect(strategyInstruction("question")).toContain("ASK one question");
    expect(strategyInstruction("hint", 2)).toContain("level 2");
    expect(strategyInstruction("assess")).toContain("ASSESS");
    expect(strategyInstruction("recap")).toContain("RECAP");
  });
});

describe("renderLessonBriefing", () => {
  it("states the position, coverage and the action", () => {
    const tasks = [task({ id: "t1", status: "done" }), task({ id: "t2", status: "pending", order: 1 })];
    const plan = snapshot(tasks);
    const briefing = renderLessonBriefing(plan, {
      stage: "explain",
      strategy: "explain",
      taskId: "t2",
      reason: "teach before testing",
    });
    expect(briefing).toContain("ORCHESTRATOR DECISION");
    expect(briefing).toContain("Stage: explain");
    expect(briefing).toContain("Planned action: explain");
    expect(briefing).toContain("Current task (2 of 2)");
    expect(briefing).toContain("Coverage: 1 done");
    expect(briefing).toContain("TEACH this task");
    expect(briefing).toContain("Do NOT skip ahead");
  });

  it("handles a lesson with no plan", () => {
    const briefing = renderLessonBriefing(snapshot([]), {
      stage: "warmup",
      strategy: "question",
      reason: "no plan yet",
    });
    expect(briefing).toContain("Current task: none open");
    expect(briefing).toContain("ASK one question");
  });
});
