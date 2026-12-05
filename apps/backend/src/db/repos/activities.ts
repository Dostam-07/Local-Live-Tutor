/**
 * Worksheet activity progress repository.
 *
 * The activity list is derived from the uploaded document on demand, so only
 * the student's state is stored: completion, when, and the attempts made. The
 * progress row is keyed by (session, activity) and the activity id is stable
 * across re-processing (see documentProcessor), so a reload keeps the ticks.
 */
import { and, eq } from "drizzle-orm";

import type { Db } from "../client.js";
import { activityProgress as activityTable } from "../schema.js";

export type ActivityAttemptRecord = {
  id: string;
  timestamp: string;
  response: string;
  feedback?: string;
  score?: number;
  completed: boolean;
};

export type ActivityProgressRecord = {
  sessionId: string;
  activityId: string;
  completed: boolean;
  completedAt?: string;
  attempts: ActivityAttemptRecord[];
  updatedAt: string;
};

type Row = typeof activityTable.$inferSelect;

function toRecord(row: Row): ActivityProgressRecord {
  const attempts = Array.isArray(row.attempts)
    ? (row.attempts as ActivityAttemptRecord[])
    : [];
  return {
    sessionId: row.sessionId,
    activityId: row.activityId,
    completed: row.completed,
    completedAt: row.completedAt ?? undefined,
    attempts,
    updatedAt: row.updatedAt,
  };
}

export class ActivityProgressRepo {
  constructor(private readonly db: Db) {}

  get(sessionId: string, activityId: string): ActivityProgressRecord | undefined {
    const row = this.db
      .select()
      .from(activityTable)
      .where(
        and(
          eq(activityTable.sessionId, sessionId),
          eq(activityTable.activityId, activityId),
        ),
      )
      .get();
    return row ? toRecord(row) : undefined;
  }

  listBySession(sessionId: string): ActivityProgressRecord[] {
    return this.db
      .select()
      .from(activityTable)
      .where(eq(activityTable.sessionId, sessionId))
      .all()
      .map(toRecord);
  }

  /**
   * Merge an attempt into the existing record and set the completion flag.
   * One row per (session, activity); the id is created on first write.
   */
  upsert(input: {
    sessionId: string;
    activityId: string;
    completed: boolean;
    attempt?: Omit<ActivityAttemptRecord, "id" | "timestamp"> & {
      id?: string;
      timestamp?: string;
    };
  }): ActivityProgressRecord {
    const existing = this.get(input.sessionId, input.activityId);
    const now = new Date().toISOString();
    const attempts = existing ? [...existing.attempts] : [];
    if (input.attempt) {
      attempts.push({
        id: input.attempt.id ?? crypto.randomUUID(),
        timestamp: input.attempt.timestamp ?? now,
        response: input.attempt.response,
        feedback: input.attempt.feedback,
        score: input.attempt.score,
        completed: input.attempt.completed,
      });
    }

    const completedAt = input.completed
      ? (existing?.completedAt ?? now)
      : null;

    const record = {
      sessionId: input.sessionId,
      activityId: input.activityId,
      completed: input.completed,
      completedAt,
      attempts,
      updatedAt: now,
    };

    if (existing) {
      this.db
        .update(activityTable)
        .set({
          completed: record.completed,
          completedAt: record.completedAt,
          attempts: record.attempts,
          updatedAt: record.updatedAt,
        })
        .where(
          and(
            eq(activityTable.sessionId, input.sessionId),
            eq(activityTable.activityId, input.activityId),
          ),
        )
        .run();
    } else {
      this.db
        .insert(activityTable)
        .values({
          id: crypto.randomUUID(),
          sessionId: record.sessionId,
          activityId: record.activityId,
          completed: record.completed,
          completedAt: record.completedAt,
          attempts: record.attempts,
          updatedAt: record.updatedAt,
        })
        .run();
    }

    return {
      ...record,
      completedAt: completedAt ?? undefined,
    };
  }

  /** Merge persisted state onto a freshly processed activity list. */
  applyTo<T extends { id: string; completed: boolean; completedAt?: string; attempts: ActivityAttemptRecord[] }>(
    sessionId: string,
    activities: T[],
  ): T[] {
    const byId = new Map(this.listBySession(sessionId).map((row) => [row.activityId, row]));
    return activities.map((activity) => {
      const saved = byId.get(activity.id);
      if (!saved) return activity;
      return {
        ...activity,
        completed: saved.completed,
        completedAt: saved.completedAt,
        attempts: saved.attempts,
      };
    });
  }
}
