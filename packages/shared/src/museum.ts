/**
 * The mistake museum (Phase 16).
 *
 * A wrong rule that has been seen before is worth more than a fresh
 * explanation: it is a specific belief with a date, a count and a due date.
 * This module decides when a wrong rule comes back, and what it takes to mark
 * one overcome.
 *
 * The rule that keeps it honest: **only evidence retires a mistake.** A
 * resurfacing question that the student answers correctly, with reasoning,
 * is evidence. Time passing, or the lesson moving on, is not.
 */
export const MUSEUM_STATUSES = ["active", "overcome"] as const;
export type MuseumStatus = (typeof MUSEUM_STATUSES)[number];

/** Spaced resurfacing: a day, three days, a week, then a fortnight. */
export const RESURFACING_DAYS = [1, 3, 7, 14] as const;

export interface MuseumRecord {
  id: string;
  profileId: string;
  conceptKey: string;
  rule: string;
  status: MuseumStatus;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  /** When the rule should be tested again. Absent once overcome. */
  nextDueAt?: string;
  resurfacedCount: number;
  overcomeAt?: string;
  /** The answer that retired it, kept as the reason it is closed. */
  overcomeEvidence?: string;
}

/** When this rule should next be raised, from its last sighting and count. */
export function nextDueAt(lastSeenAt: string, resurfacedCount: number): string {
  const step = RESURFACING_DAYS[Math.min(resurfacedCount, RESURFACING_DAYS.length - 1)];
  const base = new Date(lastSeenAt);
  if (Number.isNaN(base.getTime())) return new Date(0).toISOString();
  return new Date(base.getTime() + (step ?? 1) * 24 * 60 * 60 * 1000).toISOString();
}

export function isDue(record: MuseumRecord, now: Date = new Date()): boolean {
  if (record.status !== "active" || !record.nextDueAt) return false;
  const due = new Date(record.nextDueAt);
  if (Number.isNaN(due.getTime())) return false;
  return due.getTime() <= now.getTime();
}

export interface MuseumSummary {
  active: number;
  due: number;
  overcome: number;
  /** True when at least one rule is asking to be raised again. */
  needsResurfacing: boolean;
}

export function museumSummary(
  records: readonly MuseumRecord[],
  now: Date = new Date(),
): MuseumSummary {
  const active = records.filter((record) => record.status === "active");
  const due = active.filter((record) => isDue(record, now));
  return {
    active: active.length,
    due: due.length,
    overcome: records.filter((record) => record.status === "overcome").length,
    needsResurfacing: due.length > 0,
  };
}

/** The rule whose turn it is: the most overdue active record, if any. */
export function dueForResurfacing(
  records: readonly MuseumRecord[],
  now: Date = new Date(),
): MuseumRecord | undefined {
  const due = records.filter((record) => isDue(record, now));
  if (due.length === 0) return undefined;
  return [...due].sort(
    (a, b) => new Date(a.nextDueAt ?? 0).getTime() - new Date(b.nextDueAt ?? 0).getTime(),
  )[0];
}

/**
 * The question that would expose the belief again. It is deliberately a
 * question, not a correction: the student either still holds the rule or they
 * do not, and only their answer can say which.
 */
export function resurfacingQuestion(record: MuseumRecord): string {
  return `Earlier you worked with the idea that ${record.rule}. Try this: why would that give the wrong answer here, and what should happen instead?`;
}

/** One briefing line for the tutor; empty when nothing is due. */
export function renderMuseumBriefing(record: MuseumRecord | undefined): string {
  if (!record) return "";
  return [
    "MISTAKE MUSEUM: a wrong rule is due to be tested again.",
    `- The rule as it was recorded: "${record.rule}" (seen ${record.occurrences} time${
      record.occurrences === 1 ? "" : "s"
    }).`,
    `- Ask: ${resurfacingQuestion(record)}`,
    "- Do not correct it in this turn and do not mark it overcome: only a correct, reasoned answer can retire it.",
  ].join("\n");
}

export type OvercomeResult =
  | { ok: true; record: MuseumRecord }
  | { ok: false; problem: string };

/**
 * Retire a rule, but only against evidence: a non-trivial answer that was
 * graded correct. This is the one place a museum record closes.
 */
export function markOvercome(
  record: MuseumRecord,
  evidence: { answer: string; correct: boolean; at?: string },
): OvercomeResult {
  if (!evidence.correct) {
    return { ok: false, problem: "A wrong answer cannot retire a mistake." };
  }
  const answer = evidence.answer.trim();
  if (answer.split(/\s+/).filter(Boolean).length < 4) {
    return { ok: false, problem: "The answer needs to show the reasoning, not just a result." };
  }
  const at = evidence.at ?? new Date().toISOString();
  return {
    ok: true,
    record: {
      ...record,
      status: "overcome",
      overcomeAt: at,
      overcomeEvidence: answer.slice(0, 400),
      nextDueAt: undefined,
    },
  };
}

/** Raise a rule again: bump its count and schedule the next check. */
export function markResurfaced(record: MuseumRecord, at: string): MuseumRecord {
  const resurfacedCount = record.resurfacedCount + 1;
  return {
    ...record,
    resurfacedCount,
    lastSeenAt: at,
    nextDueAt: nextDueAt(at, resurfacedCount),
  };
}
