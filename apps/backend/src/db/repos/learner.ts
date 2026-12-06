/**
 * Learner model repository (Phase 4).
 *
 * Writes are append-only for evidence: every graded outcome is a row, and the
 * per-concept state is recomputed from that ledger. That means a bug in one
 * write cannot silently rewrite a student's history.
 *
 * Misconceptions are one row per (profile, concept, rule); recurrence bumps the
 * counter and adds the session, so "seen 3 times across 2 sessions" is a fact,
 * not an estimate.
 */
import { and, desc, eq } from "drizzle-orm";

import {
  buildLearnerBrief,
  computeMastery,
  isDue as museumDue,
  markOvercome as retireMistake,
  nextDueAt as museumNextDue,
  predictNextConcepts,
  type Forecast,
  type MuseumRecord,
  type OvercomeResult,
  conceptIdFor,
  evidenceWeight,
  type Concept,
  type ConceptState,
  type EvidenceKind,
  type LearnerConceptEntry,
  type LearnerSnapshot,
  type MasteryLevel,
  type Misconception,
  type MisconceptionSource,
  type MisconceptionStatus,
} from "@local-live-tutor/shared";

import type { LearnerConceptView } from "@local-live-tutor/shared";

import type { Db } from "../client.js";
import {
  concepts as conceptsTable,
  conceptState as stateTable,
  evidence as evidenceTable,
  misconceptions as misconceptionTable,
} from "../schema.js";

type ConceptRow = typeof conceptsTable.$inferSelect;
type StateRow = typeof stateTable.$inferSelect;
type MisconceptionRow = typeof misconceptionTable.$inferSelect;

function parseArray<T extends string>(raw: string | null | undefined): T[] {
  try {
    const value = JSON.parse(raw ?? "[]");
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

function toConcept(row: ConceptRow): Concept {
  return {
    id: row.id,
    name: row.name,
    subject: row.subject ?? undefined,
    createdAt: row.createdAt,
  };
}

function toState(row: StateRow): ConceptState {
  return {
    profileId: row.profileId,
    conceptId: row.conceptId,
    level: row.level as MasteryLevel,
    evidenceKinds: parseArray<EvidenceKind>(row.evidenceKinds),
    correctCount: row.correctCount,
    attemptCount: row.attemptCount,
    sessionCount: parseArray<string>(row.sessionIds).length,
    lastPracticedAt: row.lastPracticedAt ?? undefined,
    lastRecalledAt: row.lastRecalledAt ?? undefined,
    downgradedAt: row.downgradedAt ?? undefined,
    updatedAt: row.updatedAt,
  };
}

function toMisconception(row: MisconceptionRow): Misconception {
  return {
    id: row.id,
    profileId: row.profileId,
    conceptId: row.conceptId,
    rule: row.rule,
    source: row.source as MisconceptionSource,
    status: row.status as MisconceptionStatus,
    occurrences: row.occurrences,
    sessionIds: parseArray<string>(row.sessionIds),
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    evidence: row.evidence ?? undefined,
  };
}

export interface EvidenceInput {
  profileId: string;
  conceptId: string;
  sessionId?: string;
  kind: EvidenceKind;
  correct?: boolean;
  detail?: string;
}

export interface MisconceptionInput {
  rule: string;
  concept: string;
  source: MisconceptionSource;
  detail?: string;
}

/** A concept untouched for this long is due a delayed-recall check. */
export const DELAYED_RECALL_DAYS = 7;

export function isDelayedRecall(lastPracticedAt: string | undefined, now = new Date()): boolean {
  if (!lastPracticedAt) return false;
  const last = new Date(lastPracticedAt).getTime();
  if (Number.isNaN(last)) return false;
  return now.getTime() - last >= DELAYED_RECALL_DAYS * 24 * 60 * 60 * 1000;
}

export class LearnerRepo {
  constructor(private readonly db: Db) {}

  /** Create the concept row if needed; the id is a stable slug. */
  ensureConcept(name: string, subject?: string): Concept {
    const id = conceptIdFor(name, subject);
    const existing = this.db.select().from(conceptsTable).where(eq(conceptsTable.id, id)).get();
    if (existing) return toConcept(existing);
    const row = {
      id,
      name: name.trim().slice(0, 200) || "Concept",
      subject: subject ?? null,
      createdAt: new Date().toISOString(),
    };
    this.db.insert(conceptsTable).values(row).onConflictDoNothing().run();
    return toConcept(row as ConceptRow);
  }

  stateFor(profileId: string, conceptId: string): ConceptState | undefined {
    const row = this.db
      .select()
      .from(stateTable)
      .where(and(eq(stateTable.profileId, profileId), eq(stateTable.conceptId, conceptId)))
      .get();
    return row ? toState(row) : undefined;
  }

  /** Append one evidence row and recompute the concept state from the ledger. */
  recordEvidence(input: EvidenceInput): ConceptState {
    const now = new Date().toISOString();
    const correct = input.correct ?? true;
    this.db
      .insert(evidenceTable)
      .values({
        id: crypto.randomUUID(),
        profileId: input.profileId,
        conceptId: input.conceptId,
        sessionId: input.sessionId ?? null,
        kind: input.kind,
        weight: evidenceWeight(input.kind),
        correct,
        detail: input.detail ?? null,
        createdAt: now,
      })
      .run();

    const existing = this.stateFor(input.profileId, input.conceptId);
    const kinds = new Set<EvidenceKind>(existing?.evidenceKinds ?? []);
    kinds.add(input.kind);
    const sessionIds = new Set<string>(
      this.sessionIdsFor(input.profileId, input.conceptId),
    );
    if (input.sessionId) sessionIds.add(input.sessionId);

    const correctCount = (existing?.correctCount ?? 0) + (correct ? 1 : 0);
    const attemptCount = (existing?.attemptCount ?? 0) + 1;
    const downgradedAt =
      input.kind === "delayed_recall" && !correct
        ? now
        : existing?.downgradedAt;

    const level = computeMastery({
      evidenceKinds: [...kinds],
      correctCount,
      attemptCount,
      sessionCount: sessionIds.size,
      downgradedAt,
    });

    return this.saveState({
      profileId: input.profileId,
      conceptId: input.conceptId,
      level,
      evidenceKinds: [...kinds],
      correctCount,
      attemptCount,
      sessionCount: sessionIds.size,
      lastPracticedAt: input.kind === "delayed_recall" ? existing?.lastPracticedAt : now,
      lastRecalledAt: input.kind === "delayed_recall" ? now : existing?.lastRecalledAt,
      downgradedAt,
      updatedAt: now,
    }, [...sessionIds]);
  }

  /**
   * Phase 12: every tracked concept in the shape the knowledge graph reads.
   * Kept here so the routes and the orchestrator cannot drift apart.
   */
  views(profileId: string): LearnerConceptView[] {
    return this.snapshot(profileId).concepts.map((entry) => ({
      name: entry.concept.name,
      level: entry.state.level,
      evidenceKinds: entry.state.evidenceKinds,
      correctCount: entry.state.correctCount,
      attemptCount: entry.state.attemptCount,
      claims: entry.state.claims ?? 0,
      activeMisconceptions: entry.misconceptions.filter((m) => m.status === "active").length,
      lastPracticedAt: entry.state.lastPracticedAt,
      lastRecalledAt: entry.state.lastRecalledAt,
      downgradedAt: entry.state.downgradedAt,
    }));
  }

  /**
   * Phase 12: count a self-report of understanding. This is NOT evidence and is
   * never read by computeMastery; it exists only so confidence can be compared
   * with what the learner could actually show.
   */
  recordClaim(profileId: string, conceptId: string): void {
    const existing = this.stateFor(profileId, conceptId);
    if (!existing) return;
    this.saveState(
      { ...existing, claims: (existing.claims ?? 0) + 1, updatedAt: new Date().toISOString() },
      this.sessionIdsFor(profileId, conceptId),
    );
  }

  /**
   * Phase 12: forget everything this profile has shown. Evidence first, then
   * the derived state, then misconceptions and concepts, so no orphan remains.
   */
  reset(profileId: string): number {
    const evidence = this.db.delete(evidenceTable).where(eq(evidenceTable.profileId, profileId)).run();
    this.db.delete(stateTable).where(eq(stateTable.profileId, profileId)).run();
    this.db.delete(misconceptionTable).where(eq(misconceptionTable.profileId, profileId)).run();
    this.db.delete(conceptsTable).run();
    return Number(evidence.changes ?? 0);
  }

  private sessionIdsFor(profileId: string, conceptId: string): string[] {
    const row = this.db
      .select()
      .from(stateTable)
      .where(and(eq(stateTable.profileId, profileId), eq(stateTable.conceptId, conceptId)))
      .get();
    return row ? parseArray<string>(row.sessionIds) : [];
  }

  private saveState(state: ConceptState, sessionIds: string[]): ConceptState {
    const row = {
      profileId: state.profileId,
      conceptId: state.conceptId,
      level: state.level,
      evidenceKinds: JSON.stringify(state.evidenceKinds),
      correctCount: state.correctCount,
      attemptCount: state.attemptCount,
      sessionIds: JSON.stringify(sessionIds),
      claims: state.claims ?? 0,
      lastPracticedAt: state.lastPracticedAt ?? null,
      lastRecalledAt: state.lastRecalledAt ?? null,
      downgradedAt: state.downgradedAt ?? null,
      updatedAt: state.updatedAt,
    };
    this.db
      .insert(stateTable)
      .values(row)
      .onConflictDoUpdate({
        target: [stateTable.profileId, stateTable.conceptId],
        set: row,
      })
      .run();
    return toState(row as StateRow);
  }

  // -------------------------------------------------------------------------
  // Phase 16: the mistake museum
  // -------------------------------------------------------------------------

  /** Every recorded wrong rule, with the concept name, for the museum view. */
  museum(profileId: string): MuseumRecord[] {
    const rows = this.db
      .select({
        mistake: misconceptionTable,
        concept: conceptsTable.name,
      })
      .from(misconceptionTable)
      .innerJoin(conceptsTable, eq(conceptsTable.id, misconceptionTable.conceptId))
      .where(eq(misconceptionTable.profileId, profileId))
      .orderBy(desc(misconceptionTable.lastSeenAt))
      .all();
    return rows.map(({ mistake, concept }) => ({
      id: mistake.id,
      profileId: mistake.profileId,
      conceptKey: concept,
      rule: mistake.rule,
      status: mistake.status === "active" ? "active" : "overcome",
      occurrences: mistake.occurrences,
      firstSeenAt: mistake.firstSeenAt,
      lastSeenAt: mistake.lastSeenAt,
      nextDueAt: mistake.nextDueAt ?? undefined,
      resurfacedCount: mistake.resurfacedCount ?? 0,
      overcomeAt: mistake.overcomeAt ?? undefined,
      overcomeEvidence: mistake.overcomeEvidence ?? undefined,
    }));
  }

  /** The rule asking to be raised again, optionally for one concept. */
  dueMuseum(profileId: string, conceptName?: string): MuseumRecord | undefined {
    const records = this.museum(profileId);
    const scoped = conceptName
      ? records.filter(
          (record) =>
            record.conceptKey.toLowerCase().trim() === conceptName.toLowerCase().trim(),
        )
      : records;
    return scoped.filter((record) => museumDue(record))[0];
  }

  /** Record that the rule was raised again, and schedule the next check. */
  resurfaceMuseum(id: string, at = new Date().toISOString()): MuseumRecord | undefined {
    const row = this.db
      .select()
      .from(misconceptionTable)
      .where(eq(misconceptionTable.id, id))
      .get();
    if (!row) return undefined;
    const count = (row.resurfacedCount ?? 0) + 1;
    this.db
      .update(misconceptionTable)
      .set({
        resurfacedCount: count,
        lastSeenAt: at,
        nextDueAt: museumNextDue(at, count),
      })
      .where(eq(misconceptionTable.id, id))
      .run();
    return {
      id: row.id,
      profileId: row.profileId,
      conceptKey: row.conceptId,
      rule: row.rule,
      status: "active",
      occurrences: row.occurrences,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: at,
      nextDueAt: museumNextDue(at, count),
      resurfacedCount: count,
    };
  }

  /**
   * Retire a wrong rule against evidence. This goes through the shared
   * `markOvercome`, which refuses a wrong or bare answer, so the museum cannot
   * be emptied by clicking a button.
   */
  overcomeMuseum(
    id: string,
    evidence: { answer: string; correct: boolean },
  ): OvercomeResult {
    const rows = this.db
      .select({
        mistake: misconceptionTable,
        concept: conceptsTable.name,
      })
      .from(misconceptionTable)
      .innerJoin(conceptsTable, eq(conceptsTable.id, misconceptionTable.conceptId))
      .where(eq(misconceptionTable.id, id))
      .all();
    const found = rows[0];
    if (!found) return { ok: false, problem: "No such mistake." };
    const current: MuseumRecord = {
      id: found.mistake.id,
      profileId: found.mistake.profileId,
      conceptKey: found.concept,
      rule: found.mistake.rule,
      status: found.mistake.status === "active" ? "active" : "overcome",
      occurrences: found.mistake.occurrences,
      firstSeenAt: found.mistake.firstSeenAt,
      lastSeenAt: found.mistake.lastSeenAt,
      nextDueAt: found.mistake.nextDueAt ?? undefined,
      resurfacedCount: found.mistake.resurfacedCount ?? 0,
      overcomeAt: found.mistake.overcomeAt ?? undefined,
      overcomeEvidence: found.mistake.overcomeEvidence ?? undefined,
    };
    const outcome = retireMistake(current, evidence);
    if (!outcome.ok) return outcome;
    this.db
      .update(misconceptionTable)
      .set({
        status: "corrected",
        overcomeAt: outcome.record.overcomeAt,
        overcomeEvidence: outcome.record.overcomeEvidence,
        nextDueAt: null,
      })
      .where(eq(misconceptionTable.id, id))
      .run();
    return outcome;
  }

  /** Phase 16: what this learner is ready for, from their own evidence. */
  forecast(profileId: string, limit = 8): Forecast {
    return predictNextConcepts({ views: this.views(profileId), limit });
  }

  /** Insert or bump a misconception; returns the stored record. */
  recordMisconception(
    profileId: string,
    conceptId: string,
    input: MisconceptionInput,
    sessionId?: string,
  ): Misconception {
    const now = new Date().toISOString();
    const rule = input.rule.trim().slice(0, 400);
    const existing = this.db
      .select()
      .from(misconceptionTable)
      .where(
        and(
          eq(misconceptionTable.profileId, profileId),
          eq(misconceptionTable.conceptId, conceptId),
          eq(misconceptionTable.rule, rule),
        ),
      )
      .get();

    if (existing) {
      const sessions = new Set(parseArray<string>(existing.sessionIds));
      if (sessionId) sessions.add(sessionId);
      this.db
        .update(misconceptionTable)
        .set({
          occurrences: existing.occurrences + 1,
          sessionIds: JSON.stringify([...sessions]),
          lastSeenAt: now,
          status: "active",
          source: input.source,
          evidence: input.detail ?? existing.evidence ?? null,
          nextDueAt: museumNextDue(now, existing.resurfacedCount ?? 0),
        })
        .where(eq(misconceptionTable.id, existing.id))
        .run();
      return toMisconception({
        ...existing,
        occurrences: existing.occurrences + 1,
        sessionIds: JSON.stringify([...sessions]),
        lastSeenAt: now,
        status: "active",
        source: input.source,
        evidence: input.detail ?? existing.evidence,
      });
    }

    const row = {
      id: crypto.randomUUID(),
      profileId,
      conceptId,
      rule,
      source: input.source,
      status: "active",
      occurrences: 1,
      sessionIds: JSON.stringify(sessionId ? [sessionId] : []),
      firstSeenAt: now,
      lastSeenAt: now,
      evidence: input.detail ?? null,
    };
    this.db.insert(misconceptionTable).values(row).run();
    return toMisconception(row as MisconceptionRow);
  }

  /** A correct, justified answer retires the active rules for that concept. */
  correctMisconceptions(profileId: string, conceptId: string): number {
    const result = this.db
      .update(misconceptionTable)
      .set({ status: "corrected" })
      .where(
        and(
          eq(misconceptionTable.profileId, profileId),
          eq(misconceptionTable.conceptId, conceptId),
          eq(misconceptionTable.status, "active"),
        ),
      )
      .run();
    return result.changes;
  }

  misconceptionList(profileId: string, conceptId: string): Misconception[] {
    return this.db
      .select()
      .from(misconceptionTable)
      .where(
        and(
          eq(misconceptionTable.profileId, profileId),
          eq(misconceptionTable.conceptId, conceptId),
        ),
      )
      .orderBy(desc(misconceptionTable.lastSeenAt))
      .all()
      .map(toMisconception);
  }

  entry(profileId: string, conceptId: string): LearnerConceptEntry | undefined {
    const concept = this.db.select().from(conceptsTable).where(eq(conceptsTable.id, conceptId)).get();
    const state = this.stateFor(profileId, conceptId);
    if (!concept || !state) return undefined;
    return {
      concept: toConcept(concept),
      state,
      misconceptions: this.misconceptionList(profileId, conceptId),
    };
  }

  snapshot(profileId: string): LearnerSnapshot {
    const rows = this.db
      .select()
      .from(stateTable)
      .where(eq(stateTable.profileId, profileId))
      .all();
    const concepts = rows
      .map((row) => this.entry(profileId, row.conceptId))
      .filter((entry): entry is LearnerConceptEntry => Boolean(entry))
      .sort((a, b) => (b.state.lastPracticedAt ?? "").localeCompare(a.state.lastPracticedAt ?? ""));
    return {
      profileId,
      concepts,
      summary: {
        tracked: concepts.length,
        mastered: concepts.filter((entry) => entry.state.level === "mastered").length,
        proficient: concepts.filter((entry) => entry.state.level === "proficient").length,
        practicing: concepts.filter((entry) => entry.state.level === "practicing").length,
        activeMisconceptions: concepts.reduce(
          (total, entry) =>
            total + entry.misconceptions.filter((m) => m.status === "active").length,
          0,
        ),
      },
    };
  }

  brief(profileId: string, maxChars = 900): string {
    return buildLearnerBrief(this.snapshot(profileId), maxChars);
  }
}
