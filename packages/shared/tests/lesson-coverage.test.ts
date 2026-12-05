/**
 * Phase 7: coverage and resume points are properties of the plan, not of the
 * conversation. A task is closed when it is done or parked for review, a reload
 * resumes at the first open task, and the briefing says so.
 */
import { describe, expect, it } from "vitest";
import {
  buildLessonCoverage,
  isClosedTask,
  planComplete,
  renderLessonBriefing,
  resumePoint,
  type LessonPlanSnapshot,
  type LessonTask,
} from "../src/lesson.js";

function task(order: number, status: LessonTask["status"], section?: string): LessonTask {
  return {
    id: `t${order}`,
    sessionId: "s1",
    kind: "activity",
    title: `Activity ${order}`,
    prompt: `Do activity ${order}.`,
    section,
    source: "worksheet",
    order,
    status,
    attempts: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("closing tasks", () => {
  it("treats done and needs_review as closed, nothing else", () => {
    expect(isClosedTask(task(1, "done"))).toBe(true);
    expect(isClosedTask(task(1, "needs_review"))).toBe(true);
    expect(isClosedTask(task(1, "in_progress"))).toBe(false);
    expect(isClosedTask(task(1, "pending"))).toBe(false);
  });

  it("completes a 25-task plan only when every task is closed", () => {
    const open = Array.from({ length: 25 }, (_, index) => task(index + 1, "pending"));
    expect(planComplete(open)).toBe(false);

    const closed = open.map((item, index) =>
      index === 24 ? task(item.order, "needs_review") : task(item.order, "done"),
    );
    expect(planComplete(closed)).toBe(true);
    expect(buildLessonCoverage(closed)).toEqual({
      total: 25,
      done: 24,
      inProgress: 0,
      pending: 0,
      needsReview: 1,
    });
  });
});

describe("resume point", () => {
  it("resumes at the first open task, not at the first task", () => {
    const tasks = [
      task(1, "done"),
      task(2, "done"),
      task(3, "needs_review"),
      task(4, "in_progress"),
      task(5, "pending"),
    ];
    const resume = resumePoint(tasks);
    expect(resume.index).toBe(4);
    expect(resume.task?.id).toBe("t4");
    expect(resume.task?.section).toBeUndefined();
  });

  it("reports the section the resume point sits in", () => {
    const tasks = [
      task(1, "done", "Part 1"),
      task(2, "done", "Part 1"),
      task(3, "pending", "Part 2"),
    ];
    expect(resumePoint(tasks)).toMatchObject({ index: 3, task: { section: "Part 2" } });
  });

  it("points past the end when everything is closed", () => {
    const tasks = [task(1, "done"), task(2, "needs_review")];
    expect(resumePoint(tasks).index).toBe(tasks.length);
    expect(planComplete(tasks)).toBe(true);
  });
});

describe("the briefing states position and coverage", () => {
  const snapshot: LessonPlanSnapshot = {
    state: {
      sessionId: "s1",
      stage: "check",
      strategy: "question",
      currentTaskId: "t3",
      turnCount: 6,
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    tasks: [
      task(1, "done", "Part 1"),
      task(2, "needs_review", "Part 1"),
      task(3, "in_progress", "Part 2"),
      task(4, "pending", "Part 2"),
    ],
    current: task(3, "in_progress", "Part 2"),
    next: task(4, "pending", "Part 2"),
    coverage: { total: 4, done: 1, inProgress: 1, pending: 1, needsReview: 1 },
    resumeAt: 3,
    resumeSection: "Part 2",
    complete: false,
  };

  const briefing = renderLessonBriefing(snapshot, {
    stage: "check",
    strategy: "question",
    reason: "asking about activity 3",
  });

  it("names the section and the resume point", () => {
    expect(briefing).toContain("Section: Part 2");
    expect(briefing).toContain("Resume point: task 3 of 4");
    expect(briefing).toContain("(section: Part 2)");
  });

  it("lists parked tasks so they are not silently dropped", () => {
    expect(briefing).toContain("Parked for review");
    expect(briefing).toContain("Activity 2");
  });
});
