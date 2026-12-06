/**
 * Interactive activity runs (Phase 20).
 *
 * The specification is stored with the run so a reload resumes the exact
 * activity: same items, same answer mapping, same difficulty. Drafts are saved
 * as the learner moves pieces, which is what makes an interrupted session
 * resumable without losing work.
 */
import { and, desc, eq } from "drizzle-orm";

import type {
  ActivityEvaluation,
  ActivityKind,
  ActivitySpec,
  ActivitySubmission,
  Difficulty,
} from "@local-live-tutor/shared";

import type { Db } from "../client.js";
import { activityRuns as table } from "../schema.js";

export interface ActivityRun {
  id: string;
  sessionId: string;
  profileId?: string;
  concept: string;
  kind: ActivityKind;
  difficulty: Difficulty;
  spec: ActivitySpec;
  draft: ActivitySubmission;
  attempts: number;
  hintsShown: number;
  lastState?: string;
  lastPercent?: number;
  revealed: boolean;
  submittedAt?: string;
  createdAt: string;
  updatedAt: string;
}

type Row = typeof table.$inferSelect;

function toRun(row: Row): ActivityRun {
  return {
    id: row.id,
    sessionId: row.sessionId,
    ...(row.profileId ? { profileId: row.profileId } : {}),
    concept: row.concept,
    kind: row.kind as ActivityKind,
    difficulty: row.difficulty as Difficulty,
    spec: row.spec as ActivitySpec,
    draft: (row.draft ?? {}) as ActivitySubmission,
    attempts: row.attempts,
    hintsShown: row.hintsShown,
    ...(row.lastState ? { lastState: row.lastState } : {}),
    ...(typeof row.lastPercent === "number" ? { lastPercent: row.lastPercent } : {}),
    revealed: Boolean(row.revealed),
    ...(row.submittedAt ? { submittedAt: row.submittedAt } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface CreateRunInput {
  spec: ActivitySpec;
  sessionId: string;
  profileId?: string;
  /** Reuse the spec id so the same activity resumes instead of duplicating. */
  reuseId?: boolean;
}

export class ActivityRunRepo {
  constructor(private readonly db: Db) {}

  /**
   * A run is scoped to its lesson.
   *
   * The activity spec id is deterministic (concept + kind + difficulty), so two
   * lessons on the same concept produce the same spec id. Keying the run on the
   * spec alone made a new lesson open with an older lesson's draft; the stored
   * key is therefore the pair.
   */
  static runIdFor(sessionId: string, specId: string): string {
    return `${sessionId}:${specId}`;
  }

  create(input: CreateRunInput): ActivityRun {
    const now = new Date().toISOString();
    const runId = ActivityRunRepo.runIdFor(input.sessionId, input.spec.id);
    const existing = input.reuseId ? this.get(runId) : undefined;
    if (existing) return existing;
    this.db
      .insert(table)
      .values({
        id: runId,
        sessionId: input.sessionId,
        profileId: input.profileId ?? null,
        concept: input.spec.concept,
        kind: input.spec.kind,
        difficulty: input.spec.difficulty,
        spec: input.spec as never,
        draft: {} as never,
        attempts: 0,
        hintsShown: 0,
        lastState: null,
        lastPercent: null,
        revealed: false,
        submittedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();
    return this.get(runId)!;
  }

  get(id: string): ActivityRun | undefined {
    const row = this.db.select().from(table).where(eq(table.id, id)).get();
    return row ? toRun(row) : undefined;
  }

  listBySession(sessionId: string): ActivityRun[] {
    return this.db
      .select()
      .from(table)
      .where(eq(table.sessionId, sessionId))
      .orderBy(desc(table.createdAt))
      .all()
      .map(toRun);
  }

  /** Save the learner's work in progress. Later saves win. */
  saveDraft(id: string, draft: ActivitySubmission): ActivityRun | undefined {
    this.db
      .update(table)
      .set({ draft: draft as never, updatedAt: new Date().toISOString() })
      .where(eq(table.id, id))
      .run();
    return this.get(id);
  }

  /** Record one submission. Attempts only ever increase. */
  recordSubmission(id: string, evaluation: ActivityEvaluation): ActivityRun | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    this.db
      .update(table)
      .set({
        attempts: existing.attempts + 1,
        lastState: evaluation.state,
        lastPercent: evaluation.percent,
        submittedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(table.id, id))
      .run();
    return this.get(id);
  }

  recordHint(id: string): ActivityRun | undefined {
    const existing = this.get(id);
    if (!existing) return undefined;
    this.db
      .update(table)
      .set({ hintsShown: existing.hintsShown + 1, updatedAt: new Date().toISOString() })
      .where(eq(table.id, id))
      .run();
    return this.get(id);
  }

  markRevealed(id: string): ActivityRun | undefined {
    this.db
      .update(table)
      .set({ revealed: true, updatedAt: new Date().toISOString() })
      .where(eq(table.id, id))
      .run();
    return this.get(id);
  }

  /** The activity a learner is currently on in this session, if any. */
  activeFor(sessionId: string): ActivityRun | undefined {
    const rows = this.listBySession(sessionId);
    return rows.find((run) => !run.lastState || run.lastState !== "correct");
  }

  /** Recent outcomes for this concept, oldest first, for difficulty adaptation. */
  historyFor(profileId: string | undefined, concept: string, limit = 4): ActivityRun[] {
    const rows = this.db
      .select()
      .from(table)
      .where(profileId ? eq(table.profileId, profileId) : eq(table.concept, concept))
      .orderBy(desc(table.updatedAt))
      .limit(limit * 3)
      .all()
      .map(toRun)
      .filter((run) => run.concept === concept && run.lastState)
      .slice(0, limit);
    return rows.reverse();
  }

  deleteForSession(sessionId: string, id: string): void {
    this.db
      .delete(table)
      .where(and(eq(table.sessionId, sessionId), eq(table.id, id)))
      .run();
  }
}
