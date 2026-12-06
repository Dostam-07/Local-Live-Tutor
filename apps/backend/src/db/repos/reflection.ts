/**
 * Teaching-reflection ledger (Phase 9).
 *
 * One row per teaching turn that used an explanation approach, recording
 * whether it landed and which evidence said so. The next turn reads the rows
 * for this concept and is forbidden from reusing an approach that is still in
 * the failed set. A "landed" row clears the set: progress resets the ban list.
 *
 * Only decisions, evidence codes and outcomes are stored. No private reasoning
 * trace is written, read or shown.
 */
import { and, desc, eq } from "drizzle-orm";

import type {
  AssistanceRung,
  ExplanationApproach,
  LessonStrategy,
  PedagogyModality,
  ReflectionEvidence,
  ReflectionFailure,
  ReflectionLanding,
} from "@local-live-tutor/shared";

import type { Db } from "../client.js";
import { reflectionEvents } from "../schema.js";

export interface NewReflectionEvent {
  sessionId: string;
  profileId?: string;
  /** Concept (or task title) the approach was used on. */
  conceptKey?: string;
  taskId?: string;
  turnIndex: number;
  approach: ExplanationApproach;
  strategy: LessonStrategy;
  modality: PedagogyModality;
  rung: AssistanceRung;
  landed: ReflectionLanding;
  evidence: ReflectionEvidence[];
  failureLikely?: ReflectionFailure;
  /** True when this attempt was already a forced change of approach. */
  repeatBlocked: boolean;
  recommended?: ExplanationApproach;
  summary?: string;
}

export interface ReflectionEvent extends NewReflectionEvent {
  id: string;
  createdAt: string;
}

type Row = typeof reflectionEvents.$inferSelect;

function parseEvidence(raw: string): ReflectionEvidence[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ReflectionEvidence[]) : [];
  } catch {
    return [];
  }
}

function toEvent(row: Row): ReflectionEvent {
  return {
    id: row.id,
    sessionId: row.sessionId,
    profileId: row.profileId ?? undefined,
    conceptKey: row.conceptKey ?? undefined,
    taskId: row.taskId ?? undefined,
    turnIndex: row.turnIndex,
    approach: row.approach as ExplanationApproach,
    strategy: row.strategy as LessonStrategy,
    modality: row.modality as PedagogyModality,
    rung: row.rung as AssistanceRung,
    landed: row.landed as ReflectionLanding,
    evidence: parseEvidence(row.evidence),
    failureLikely: (row.failureLikely as ReflectionFailure | null) ?? undefined,
    repeatBlocked: row.repeatBlocked === 1,
    recommended: (row.recommended as ExplanationApproach | null) ?? undefined,
    summary: row.summary ?? undefined,
    createdAt: row.createdAt,
  };
}

export class ReflectionRepo {
  constructor(private readonly db: Db) {}

  append(event: NewReflectionEvent): ReflectionEvent {
    const row: Row = {
      id: crypto.randomUUID(),
      sessionId: event.sessionId,
      profileId: event.profileId ?? null,
      conceptKey: event.conceptKey ?? null,
      taskId: event.taskId ?? null,
      turnIndex: event.turnIndex,
      approach: event.approach,
      strategy: event.strategy,
      modality: event.modality,
      rung: event.rung,
      landed: event.landed,
      evidence: JSON.stringify(event.evidence),
      failureLikely: event.failureLikely ?? null,
      repeatBlocked: event.repeatBlocked ? 1 : 0,
      recommended: event.recommended ?? null,
      summary: event.summary ?? null,
      createdAt: new Date().toISOString(),
    };
    this.db.insert(reflectionEvents).values(row).run();
    return toEvent(row);
  }

  /** Newest first, for the UI and for the briefing. */
  listBySession(sessionId: string, limit = 20): ReflectionEvent[] {
    return this.db
      .select()
      .from(reflectionEvents)
      .where(eq(reflectionEvents.sessionId, sessionId))
      .orderBy(desc(reflectionEvents.turnIndex), desc(reflectionEvents.createdAt))
      .limit(limit)
      .all()
      .map(toEvent);
  }

  lastForSession(sessionId: string): ReflectionEvent | undefined {
    return this.listBySession(sessionId, 1)[0];
  }

  listByConcept(input: {
    profileId?: string;
    conceptKey: string;
    limit?: number;
  }): ReflectionEvent[] {
    const where = input.profileId
      ? and(
          eq(reflectionEvents.profileId, input.profileId),
          eq(reflectionEvents.conceptKey, input.conceptKey),
        )
      : eq(reflectionEvents.conceptKey, input.conceptKey);
    return this.db
      .select()
      .from(reflectionEvents)
      .where(where)
      .orderBy(desc(reflectionEvents.createdAt))
      .limit(input.limit ?? 12)
      .all()
      .map(toEvent);
  }

  /**
   * The approaches that must not be repeated on this concept.
   *
   * Walk newest to oldest and stop at the first "landed" row: once the teaching
   * worked, the failures before it are history, not a ban list. A "partial" or
   * "unknown" row neither adds nor clears.
   */
  failedApproaches(input: {
    sessionId: string;
    conceptKey?: string;
    profileId?: string;
  }): ExplanationApproach[] {
    const rows = input.conceptKey
      ? this.listByConcept({
          profileId: input.profileId,
          conceptKey: input.conceptKey,
          limit: 12,
        })
      : this.listBySession(input.sessionId, 12);
    const failed: ExplanationApproach[] = [];
    for (const row of rows) {
      if (row.landed === "landed") break;
      if (row.landed === "failed" && !failed.includes(row.approach)) {
        failed.push(row.approach);
      }
    }
    return failed;
  }

  count(sessionId: string): number {
    return this.db
      .select()
      .from(reflectionEvents)
      .where(eq(reflectionEvents.sessionId, sessionId))
      .all().length;
  }
}
