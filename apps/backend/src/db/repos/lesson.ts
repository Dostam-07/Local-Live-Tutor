/**
 * Lesson state and plan repository (Phase 1).
 *
 * `lesson_state` holds one row per session; `lesson_tasks` holds the ordered
 * plan. The plan is derived from the worksheet (or from the topic when there is
 * no worksheet) but the STUDENT'S progress in it is authoritative, so
 * re-planning matches by stable task id and keeps status and attempts.
 */
import { and, asc, eq } from "drizzle-orm";

import {
  buildLessonCoverage,
  nextTask,
  planComplete,
  resumePoint,
  type AssistanceRung,
  type LessonPlanSnapshot,
  type LessonStage,
  type LessonState,
  type LessonStrategy,
  type LessonTask,
  type LessonTaskKind,
  type LessonTaskSource,
  type LessonTaskStatus,
  type PedagogyModality,
  type ExplanationApproach,
} from "@local-live-tutor/shared";
import type { Db } from "../client.js";
import { lessonState as stateTable, lessonTasks as tasksTable } from "../schema.js";

type StateRow = typeof stateTable.$inferSelect;
type TaskRow = typeof tasksTable.$inferSelect;

export type NewLessonTask = {
  id: string;
  kind: LessonTaskKind;
  title: string;
  prompt: string;
  concept?: string;
  /** Worksheet section this task belongs to (Phase 7). */
  section?: string;
  source: LessonTaskSource;
  sourceRef?: string;
  order: number;
};

/**
 * Phase 15: the control state is one JSON column. A malformed value must never
 * take the lesson down, so it falls back to "running".
 */
function parseControl(value: string | null | undefined): LessonState["control"] {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as LessonState["control"];
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.trail) ||
      !["running", "paused", "exploring"].includes(String(parsed.status))
    ) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

/** A JSON column that must never take the lesson down when it is malformed. */
function parseJson<T>(value: string | null | undefined): T | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

function toState(row: StateRow): LessonState {
  return {
    sessionId: row.sessionId,
    objective: row.objective ?? undefined,
    stage: row.stage as LessonStage,
    strategy: row.strategy as LessonStrategy,
    currentTaskId: row.currentTaskId ?? undefined,
    currentConcept: row.currentConcept ?? undefined,
    turnCount: row.turnCount,
    lastDecisionReason: row.lastDecisionReason ?? undefined,
    assistanceRung: row.assistanceRung as AssistanceRung,
    rephraseCount: row.rephraseCount,
    probeCount: row.probeCount,
    modality: row.modality as PedagogyModality,
    approach: (row.approach as ExplanationApproach | null) ?? undefined,
    prerequisiteFocus: row.prerequisiteFocus ?? undefined,
    verificationKind: (row.verificationKind as LessonState["verificationKind"]) ?? undefined,
    verificationLevel: (row.verificationLevel as LessonState["verificationLevel"]) ?? undefined,
    verificationFailures: row.verificationFailures ?? 0,
    control: parseControl(row.control),
    teachBack: parseJson<LessonState["teachBack"]>(row.teachback),
    connectionSeen: row.connectionSeen ?? undefined,
    updatedAt: row.updatedAt,
  };
}

function toTask(row: TaskRow): LessonTask {
  return {
    id: row.id,
    sessionId: row.sessionId,
    kind: row.kind as LessonTaskKind,
    title: row.title,
    prompt: row.prompt,
    concept: row.concept ?? undefined,
    section: row.section ?? undefined,
    source: row.source as LessonTaskSource,
    sourceRef: row.sourceRef ?? undefined,
    order: row.taskOrder,
    status: row.status as LessonTaskStatus,
    attempts: row.attempts,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class LessonRepo {
  constructor(private readonly db: Db) {}

  getState(sessionId: string): LessonState | undefined {
    const row = this.db
      .select()
      .from(stateTable)
      .where(eq(stateTable.sessionId, sessionId))
      .get();
    return row ? toState(row) : undefined;
  }

  ensureState(sessionId: string): LessonState {
    const existing = this.getState(sessionId);
    if (existing) return existing;
    return this.saveState({
      sessionId,
      stage: "warmup",
      strategy: "question",
      turnCount: 0,
      updatedAt: new Date().toISOString(),
    });
  }

  saveState(state: LessonState): LessonState {
    const row = {
      sessionId: state.sessionId,
      objective: state.objective ?? null,
      stage: state.stage,
      strategy: state.strategy,
      currentTaskId: state.currentTaskId ?? null,
      currentConcept: state.currentConcept ?? null,
      turnCount: state.turnCount,
      lastDecisionReason: state.lastDecisionReason ?? null,
      assistanceRung: state.assistanceRung ?? "guiding_question",
      rephraseCount: state.rephraseCount ?? 0,
      probeCount: state.probeCount ?? 0,
      modality: state.modality ?? "verbal",
      approach: state.approach ?? null,
      prerequisiteFocus: state.prerequisiteFocus ?? null,
      verificationKind: state.verificationKind ?? null,
      verificationLevel: state.verificationLevel ?? null,
      verificationFailures: state.verificationFailures ?? 0,
      control: state.control ? JSON.stringify(state.control) : null,
      teachback: state.teachBack ? JSON.stringify(state.teachBack) : null,
      connectionSeen: state.connectionSeen ?? null,
      updatedAt: state.updatedAt,
    };
    this.db
      .insert(stateTable)
      .values(row)
      .onConflictDoUpdate({ target: stateTable.sessionId, set: row })
      .run();
    return toState(row as StateRow);
  }

  listTasks(sessionId: string): LessonTask[] {
    return this.db
      .select()
      .from(tasksTable)
      .where(eq(tasksTable.sessionId, sessionId))
      .orderBy(asc(tasksTable.taskOrder))
      .all()
      .map(toTask);
  }

  /**
   * Replace the worksheet part of the plan, preserving the student's state for
   * tasks whose stable id is still present.
   */
  replaceWorksheetTasks(sessionId: string, incoming: NewLessonTask[]): LessonTask[] {
    const now = new Date().toISOString();
    this.db.transaction(() => {
      const existing = this.db
        .select()
        .from(tasksTable)
        .where(and(eq(tasksTable.sessionId, sessionId), eq(tasksTable.source, "worksheet")))
        .all();
      const keep = new Set(incoming.map((task) => task.id));
      for (const row of existing) {
        if (!keep.has(row.id)) {
          this.db.delete(tasksTable).where(eq(tasksTable.id, row.id)).run();
        }
      }
      for (const task of incoming) {
        const previous = existing.find((row) => row.id === task.id);
        const row = {
          id: task.id,
          sessionId,
          kind: task.kind,
          title: task.title,
          prompt: task.prompt,
          concept: task.concept ?? null,
          section: task.section ?? null,
          source: task.source,
          sourceRef: task.sourceRef ?? null,
          taskOrder: task.order,
          status: previous?.status ?? "pending",
          attempts: previous?.attempts ?? 0,
          createdAt: previous?.createdAt ?? now,
          updatedAt: now,
        };
        this.db
          .insert(tasksTable)
          .values(row)
          .onConflictDoUpdate({ target: tasksTable.id, set: row })
          .run();
      }
    });
    return this.listTasks(sessionId);
  }

  /** Create (or refresh) the single concept task used when there is no worksheet. */
  ensureConceptTask(sessionId: string, objective: string): LessonTask {
    const existing = this.db
      .select()
      .from(tasksTable)
      .where(and(eq(tasksTable.sessionId, sessionId), eq(tasksTable.source, "lesson")))
      .all()
      .map(toTask);
    const open = existing.find((task) => task.status !== "done") ?? existing[0];
    if (open) {
      return open;
    }
    const now = new Date().toISOString();
    const task: NewLessonTask = {
      id: `task-concept-${sessionId}`,
      kind: "concept",
      title: objective.slice(0, 120),
      prompt: objective.slice(0, 600),
      source: "lesson",
      order: 0,
    };
    this.db
      .insert(tasksTable)
      .values({
        ...task,
        sessionId,
        concept: null,
        sourceRef: null,
        taskOrder: 0,
        status: "pending",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: tasksTable.id,
        set: { prompt: task.prompt, title: task.title, updatedAt: now },
      })
      .run();
    return this.listTasks(sessionId).find((candidate) => candidate.id === task.id)!;
  }

  updateTask(
    taskId: string,
    patch: Partial<Pick<LessonTask, "status" | "attempts" | "prompt" | "title" | "concept">>,
  ): LessonTask | undefined {
    const existing = this.db.select().from(tasksTable).where(eq(tasksTable.id, taskId)).get();
    if (!existing) return undefined;
    this.db
      .update(tasksTable)
      .set({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.attempts !== undefined ? { attempts: patch.attempts } : {}),
        ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.concept !== undefined ? { concept: patch.concept } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tasksTable.id, taskId))
      .run();
    return this.listTasks(existing.sessionId).find((task) => task.id === taskId);
  }

  /** Snapshot used by the orchestrator, the API and the UI. */
  snapshot(sessionId: string): LessonPlanSnapshot {
    const state = this.ensureState(sessionId);
    const tasks = this.listTasks(sessionId);
    const current =
      tasks.find((task) => task.id === state.currentTaskId) ?? nextTask(tasks);
    const afterCurrent = current
      ? tasks.filter((task) => task.order > current.order && task.status !== "done")[0]
      : nextTask(tasks);
    const resume = resumePoint(tasks);
    return {
      state,
      tasks,
      current,
      next: afterCurrent,
      coverage: buildLessonCoverage(tasks),
      resumeAt: resume.index,
      resumeSection: resume.task?.section,
      complete: planComplete(tasks),
    };
  }
}
