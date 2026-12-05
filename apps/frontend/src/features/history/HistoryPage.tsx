/**
 * Session History — every lesson the student and AI teacher did together.
 *
 * Shows ACTUAL sessions with real metadata. Each session reopens the
 * actual lesson — it does NOT create a copy, lose the Blackboard,
 * reset the conversation, or remove previous attempts.
 *
 * NO mock data, NO manufactured stats, NO invented metrics.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Session, StudyStats, Subject } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import {
  BookOpenIcon,
  DownloadIcon,
  PenToolIcon,
  SearchIcon,
  TrendingUpIcon,
  ZapIcon,
} from "../../components/Icons";

/* ── Subject display helpers ─────────────────────────────────────── */

const SUBJECT_LABEL: Record<Subject, string> = {
  math: "Math",
  science: "Science",
  english: "English",
  history: "History",
  geography: "Geography",
  computer_science: "Computer Science",
  languages: "Languages",
  other: "General",
};

/* ── Helpers ─────────────────────────────────────────────────────── */

/** Compute human-readable session duration from real timestamps. */
function formatDuration(startIso: string, endIso: string): string | null {
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (diffMs < 60_000) return null; // sub-minute — too short to display
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function isPaused(s: Session): boolean {
  return s.status === "completed" && (s.title?.includes("· paused") ?? false);
}

function sessionLabel(s: Session): string {
  return s.title ?? s.extractedProblem ?? `${SUBJECT_LABEL[s.subject]} lesson`;
}

function statusDisplay(s: Session): { label: string; className: string; title: string } {
  if (isPaused(s)) {
    return {
      label: "⏸ Paused",
      className: "bg-amber-400/15 text-amber-300",
      title: "Auto-saved after a quiet stretch — tap to pick up where you left off",
    };
  }
  switch (s.status) {
    case "completed":
      return {
        label: "✓ Finished",
        className: "bg-emerald-400/15 text-emerald-300",
        title: "Lesson finished with a recap",
      };
    case "active":
      return {
        label: "● Active",
        className: "bg-blue-400/15 text-blue-300",
        title: "Lesson in progress",
      };
    case "abandoned":
      return {
        label: "Ended",
        className: "bg-white/10 text-[#cfc6b8]",
        title: "Session ended without completing",
      };
    default:
      return { label: s.status, className: "bg-white/10 text-[#cfc6b8]", title: "" };
  }
}

/* ── Page Component ──────────────────────────────────────────────── */

export default function HistoryPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState<Subject | "all">("all");
  const [deleting, setDeleting] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, st] = await Promise.all([
        api.listSessions(),
        api.getStats().catch(() => null),
      ]);
      setSessions(list);
      setStats(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load session history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  /* Subjects that actually exist in the student's data */
  const realSubjects = useMemo(() => {
    const set = new Set<Subject>();
    for (const s of sessions) set.add(s.subject);
    return [...set];
  }, [sessions]);

  /* Filter sessions by search query + subject */
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (subjectFilter !== "all" && s.subject !== subjectFilter) return false;
      if (!q) return true;
      const hay = `${s.title ?? ""} ${s.extractedProblem ?? ""} ${s.currentGoal ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sessions, query, subjectFilter]);

  const handleDeleteSession = async (id: string) => {
    if (!window.confirm("Delete this session? The conversation and Blackboard state will be lost."))
      return;
    setDeleting(id);
    try {
      await api.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // silently fail — session may already be gone
    } finally {
      setDeleting(null);
    }
  };

  /* ── Loading state ───────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-3">
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-amber-300" />
        <span className="text-sm text-[#cfc6b8]">Loading your session history…</span>
      </div>
    );
  }

  /* ── Empty state ─────────────────────────────────────────── */
  if (sessions.length === 0 && !error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-paper-grid bg-surface text-[#F5B731]">
          <BookOpenIcon size={28} />
        </div>
        <h1 className="mt-6 font-serif text-2xl font-bold text-ink">
          You haven&apos;t started a learning session yet.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Every lesson you do with your AI teacher will appear here — the questions,
          the explanations, the Blackboard work, and the results. Nothing is lost.
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#F5B731] px-7 py-3 text-sm font-bold text-[#161412] shadow-lg transition-colors hover:bg-[#F7C552]"
        >
          <PenToolIcon size={16} />
          <span>Start New Session</span>
        </Link>
      </div>
    );
  }

  /* ── Populated state ─────────────────────────────────────── */
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-2 sm:p-4">
      {/* Page header */}
      <header className="border-b border-paper-grid pb-5">
        <h1 className="font-serif text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Session History
        </h1>
        <p className="mt-1.5 text-sm text-ink-soft">
          Every lesson you and your teacher have explored together.
        </p>
      </header>

      {/* Real study stats strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="flex items-center gap-3 rounded-2xl border border-paper-grid bg-surface px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5B731]/15 text-[#F5B731]">
            <ZapIcon size={18} />
          </span>
          <div>
            <p className="text-base font-bold tabular-nums text-ink">{stats?.totalXp ?? 0} XP</p>
            <p className="text-xs text-ink-soft">Total earned</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-paper-grid bg-surface px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-950/80 text-emerald-300">
            <TrendingUpIcon size={18} />
          </span>
          <div>
            <p className="text-base font-bold tabular-nums text-ink">
              {stats?.dailyStreak ?? 0} day streak
            </p>
            <p className="text-xs text-ink-soft">Best: {stats?.bestDailyStreak ?? 0}</p>
          </div>
        </div>
        <div className="col-span-2 flex items-center gap-3 rounded-2xl border border-paper-grid bg-surface px-4 py-3 sm:col-span-1">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-950/80 text-sky-300">
            <BookOpenIcon size={18} />
          </span>
          <div>
            <p className="text-base font-bold tabular-nums text-ink">{sessions.length}</p>
            <p className="text-xs text-ink-soft">Saved lessons</p>
          </div>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-700/60 bg-red-950/60 px-4 py-3 text-sm text-red-100">
          {error}
        </div>
      )}

      {/* Search + subject filter bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft">
            <SearchIcon size={15} />
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search lessons by topic or concept…"
            aria-label="Search lessons"
            className="min-h-[44px] w-full rounded-full border border-paper-grid bg-surface py-2 pl-9 pr-4 text-sm text-ink placeholder:text-[#8E867B] outline-none focus:border-[#F5B731]"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubjectFilter("all")}
            className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              subjectFilter === "all"
                ? "border-[#F5B731] bg-[#F5B731]/20 text-[#FFE066]"
                : "border-paper-grid bg-surface text-ink-soft hover:bg-[#2B2620] hover:text-ink"
            }`}
          >
            All
          </button>
          {realSubjects.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSubjectFilter(subjectFilter === sub ? "all" : sub)}
              className={`min-h-[38px] rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                subjectFilter === sub
                  ? "border-[#F5B731] bg-[#F5B731]/20 text-[#FFE066]"
                  : "border-paper-grid bg-surface text-ink-soft hover:bg-[#2B2620] hover:text-ink"
              }`}
            >
              {SUBJECT_LABEL[sub]}
            </button>
          ))}
        </div>
      </div>

      {/* Results count when filtering */}
      {(query.trim() || subjectFilter !== "all") && (
        <p className="text-xs text-ink-soft">
          {filtered.length === 0
            ? "No lessons match your search."
            : `${filtered.length} lesson${filtered.length === 1 ? "" : "s"} found`}
        </p>
      )}

      {/* Session list */}
      <div className="space-y-3">
        {filtered.map((session) => {
          const status = statusDisplay(session);
          const duration = formatDuration(session.createdAt, session.updatedAt);
          const hasQuiz = session.quizScore[1] > 0;
          const isDeleting = deleting === session.id;

          return (
            <article
              key={session.id}
              className={`rounded-2xl border border-paper-grid bg-surface p-5 transition-colors hover:border-[#52493D] ${
                isDeleting ? "pointer-events-none opacity-40" : ""
              }`}
            >
              {/* Row 1: Subject · Date · Duration · Status */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                <span className="font-semibold text-[#FFE066]">
                  {SUBJECT_LABEL[session.subject]}
                </span>
                <span>
                  {new Date(session.createdAt).toLocaleDateString(undefined, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
                {duration && <span>{duration}</span>}
                {session.gradeLevel && (
                  <span className="capitalize">{session.gradeLevel.replace("_", " ")}</span>
                )}
                <span className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.className}`} title={status.title}>
                  {status.label}
                </span>
              </div>

              {/* Row 2: Title (clickable → reopens actual session) */}
              <Link
                to={`/sessions/${session.id}`}
                className="mt-2 block font-serif text-base font-semibold text-ink hover:text-[#FFE066]"
              >
                {sessionLabel(session)}
              </Link>

              {/* Row 3: Goal / extracted problem preview */}
              {session.currentGoal && (
                <p className="mt-1 line-clamp-2 text-xs text-ink-soft">
                  Goal: {session.currentGoal}
                </p>
              )}
              {session.extractedProblem && session.title !== session.extractedProblem && (
                <p className="mt-2 line-clamp-2 rounded-xl bg-[#161412] px-3.5 py-2.5 text-xs text-ink-soft">
                  {session.extractedProblem}
                </p>
              )}

              {/* Row 4: Actions + quiz info */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-paper-grid pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/sessions/${session.id}`}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-paper-grid bg-[#2B2620] px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-[#352F27]"
                  >
                    {session.status === "active" || isPaused(session) ? "Resume lesson" : "Reopen lesson"}
                  </Link>
                  <Link
                    to={`/sessions/${session.id}/transcript`}
                    className="inline-flex min-h-[36px] items-center rounded-full border border-paper-grid bg-[#2B2620] px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-[#352F27]"
                  >
                    Transcript
                  </Link>
                  <a
                    href={`/api/sessions/${session.id}/export.pdf`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-paper-grid bg-[#2B2620] px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-[#352F27]"
                  >
                    <DownloadIcon size={13} />
                    <span>Notes</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDeleteSession(session.id)}
                    disabled={isDeleting}
                    className="min-h-[36px] rounded-full border border-paper-grid bg-transparent px-3.5 py-1.5 text-xs font-semibold text-ink-soft transition-colors hover:border-red-500/50 hover:text-red-300"
                  >
                    Delete
                  </button>
                </div>
                {hasQuiz && (
                  <span
                    className="text-xs text-ink-soft"
                    title={`${session.quizScore[0]} of ${session.quizScore[1]} questions answered correctly`}
                  >
                    {session.quizScore[0]}/{session.quizScore[1]} quiz
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
