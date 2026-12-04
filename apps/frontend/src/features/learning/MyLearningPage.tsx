/**
 * My Learning — the student's personal learning notebook.
 *
 * Answers: "What have I actually learned with my AI teacher?"
 *
 * Every piece of data comes from real session records and the SRS system.
 * NO mock data, NO invented metrics, NO manufactured streaks.
 * Sections appear only when real data exists to populate them.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Session, Subject } from "@local-live-tutor/shared";

import { api } from "../../lib/api";

/* ── Subject display helpers ─────────────────────────────────────── */

const SUBJECT_EMOJI: Record<Subject, string> = {
  math: "🧮",
  science: "🌱",
  english: "📖",
  history: "🏛",
  geography: "🌍",
  computer_science: "💻",
  languages: "🗣",
  other: "📚",
};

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

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function isPaused(s: Session): boolean {
  return s.status === "completed" && (s.title?.includes("· paused") ?? false);
}

function isResumable(s: Session): boolean {
  return s.status === "active" || isPaused(s);
}

function sessionLabel(s: Session): string {
  return s.title ?? s.extractedProblem ?? `${SUBJECT_LABEL[s.subject]} lesson`;
}

/* ── Page Component ──────────────────────────────────────────────── */

export default function MyLearningPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dueCardCount, setDueCardCount] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, srs] = await Promise.all([
        api.listSessions(),
        api.srsDue().catch(() => ({ due: [], count: 0 })),
      ]);
      setSessions(sessList);
      setDueCardCount(srs.count);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your learning data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  /* Derive sections strictly from real session data */
  const resumable = useMemo(() => sessions.filter(isResumable), [sessions]);

  const completed = useMemo(
    () =>
      sessions
        .filter((s) => s.status === "completed" && !isPaused(s))
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [sessions],
  );

  const needsReview = useMemo(
    () => sessions.filter((s) => s.quizScore[1] > 0 && s.quizScore[0] < s.quizScore[1]),
    [sessions],
  );

  const withDocuments = useMemo(
    () => sessions.filter((s) => s.originalImagePath),
    [sessions],
  );

  /* ── Loading ─────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-3">
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-amber-300" />
        <span className="text-sm text-[#cfc6b8]">Opening your learning notebook…</span>
      </div>
    );
  }

  /* ── Empty state ─────────────────────────────────────────── */
  if (sessions.length === 0 && !error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-white/5 text-4xl">
          📓
        </div>
        <h1 className="mt-6 font-serif text-2xl font-bold text-[#f0ead9]">
          You haven't built your learning history yet.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#cfc6b8]">
          Start a lesson with your AI Teacher and your learning journey will appear here —
          every concept explored, every question answered, and every explanation saved.
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-7 py-3 text-sm font-bold text-[#201a14] shadow-lg transition-transform hover:scale-105 active:scale-[0.97]"
        >
          <span>✏️</span> Start New Session
        </Link>
      </div>
    );
  }

  /* ── Populated state ─────────────────────────────────────── */
  return (
    <div className="mx-auto max-w-4xl space-y-8 p-4 sm:p-6">
      {/* Page header */}
      <header className="border-b border-white/10 pb-5">
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
          My Learning
        </h1>
        <p className="mt-1.5 text-sm text-[#cfc6b8]">
          Your personal learning notebook — everything you've explored with your AI teacher.
        </p>
      </header>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* ── Continue where you left off ────────────────────── */}
      {resumable.length > 0 && (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-300 animate-pulse" />
            Continue where you left off
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {resumable.map((s) => (
              <Link
                key={s.id}
                to={`/sessions/${s.id}`}
                className="group flex flex-col gap-2 rounded-xl border border-amber-300/20 bg-amber-400/5 p-4 transition-all hover:border-amber-300/40 hover:bg-amber-400/10"
              >
                <div className="flex items-center gap-2 text-xs text-[#cfc6b8]">
                  <span aria-hidden>{SUBJECT_EMOJI[s.subject]}</span>
                  <span>{SUBJECT_LABEL[s.subject]}</span>
                  <span className="ml-auto text-[10px]">{formatRelativeDate(s.updatedAt)}</span>
                </div>
                <span className="font-serif text-base font-semibold text-[#f4f7f2] group-hover:text-amber-200">
                  {sessionLabel(s)}
                </span>
                {s.currentGoal && (
                  <p className="line-clamp-1 text-xs italic text-[#cfc6b8]/80">🎯 {s.currentGoal}</p>
                )}
                <span className="mt-auto self-start rounded-full border border-amber-300/30 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-200">
                  {isPaused(s) ? "Resume →" : "Continue →"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Flashcards due for review ──────────────────────── */}
      {dueCardCount > 0 && (
        <section className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 p-4">
          <div>
            <h2 className="text-sm font-bold text-[#f0ead9]">Flashcards due for review</h2>
            <p className="mt-0.5 text-xs text-[#cfc6b8]">
              {dueCardCount} {dueCardCount === 1 ? "card" : "cards"} ready to practice
            </p>
          </div>
          <Link
            to="/library"
            className="rounded-full border border-amber-300/30 bg-amber-400/15 px-4 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
          >
            Practice now
          </Link>
        </section>
      )}

      {/* ── Topics with missed questions ───────────────────── */}
      {needsReview.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#cfc6b8]">
            Topics with missed questions
          </h2>
          <div className="space-y-2">
            {needsReview.slice(0, 5).map((s) => (
              <Link
                key={s.id}
                to={`/sessions/${s.id}`}
                className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-4 py-3 transition-colors hover:border-white/20 hover:bg-white/10"
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-sm" aria-hidden>
                    {SUBJECT_EMOJI[s.subject]}
                  </span>
                  <span className="text-sm font-medium text-[#f0ead9]">{sessionLabel(s)}</span>
                </div>
                <span
                  className="text-xs text-[#cfc6b8]"
                  title={`${s.quizScore[0]} correct out of ${s.quizScore[1]} asked`}
                >
                  {s.quizScore[0]}/{s.quizScore[1]} correct
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── Saved study materials ──────────────────────────── */}
      {withDocuments.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#cfc6b8]">
            Uploaded study materials
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {withDocuments.slice(0, 6).map((s) => (
              <Link
                key={s.id}
                to={`/sessions/${s.id}`}
                className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/5 px-4 py-3 transition-colors hover:border-white/20 hover:bg-white/10"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-base">
                  📄
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#f0ead9]">{sessionLabel(s)}</p>
                  <p className="text-[10px] text-[#cfc6b8]">
                    {SUBJECT_LABEL[s.subject]} ·{" "}
                    {new Date(s.createdAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                </div>
              </Link>
            ))}
          </div>
          {withDocuments.length > 6 && (
            <Link to="/documents" className="mt-2 block text-xs font-semibold text-amber-300 hover:underline">
              View all {withDocuments.length} documents →
            </Link>
          )}
        </section>
      )}

      {/* ── Completed learning sessions ────────────────────── */}
      {completed.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#cfc6b8]">
              Completed learning sessions
            </h2>
            <Link
              to="/history"
              className="text-xs font-semibold text-amber-300 hover:text-amber-200 hover:underline"
            >
              View all →
            </Link>
          </div>
          <div className="space-y-3">
            {completed.slice(0, 8).map((session) => (
              <SessionCard key={session.id} session={session} />
            ))}
          </div>
        </section>
      )}

      {/* If there are sessions but none completed, show all as "recent activity" */}
      {completed.length === 0 && sessions.length > 0 && resumable.length === 0 && (
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#cfc6b8]">
            Recent learning sessions
          </h2>
          <div className="space-y-3">
            {sessions.map((session) => (
              <SessionCard key={session.id} session={session} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ── Session Card ────────────────────────────────────────────────── */

function SessionCard({ session }: { session: Session }) {
  const hasQuiz = session.quizScore[1] > 0;
  const paused = isPaused(session);

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-white/15">
      {/* Top row: subject + date + status */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium text-amber-200/80">
          <span aria-hidden>{SUBJECT_EMOJI[session.subject]}</span>
          {SUBJECT_LABEL[session.subject]}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[#cfc6b8]/70">
            {new Date(session.updatedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              paused
                ? "bg-amber-400/15 text-amber-300"
                : session.status === "completed"
                  ? "bg-emerald-400/15 text-emerald-300"
                  : session.status === "abandoned"
                    ? "bg-white/10 text-[#cfc6b8]"
                    : "bg-blue-400/15 text-blue-300"
            }`}
          >
            {paused
              ? "Paused"
              : session.status === "completed"
                ? "Completed"
                : session.status === "abandoned"
                  ? "Ended"
                  : "Active"}
          </span>
        </div>
      </div>

      {/* Title */}
      <Link
        to={`/sessions/${session.id}`}
        className="mt-2 block font-serif text-base font-semibold text-[#f4f7f2] hover:text-amber-200"
      >
        {sessionLabel(session)}
      </Link>

      {/* Goal */}
      {session.currentGoal && (
        <p className="mt-1.5 line-clamp-2 text-xs italic text-[#cfc6b8]/80">
          🎯 {session.currentGoal}
        </p>
      )}

      {/* Extracted problem preview (when different from title) */}
      {session.extractedProblem && session.title !== session.extractedProblem && (
        <p className="mt-2 line-clamp-2 rounded-lg bg-black/20 px-3 py-2 text-xs text-[#cfc6b8]/80">
          {session.extractedProblem}
        </p>
      )}

      {/* Actions row */}
      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
        <div className="flex items-center gap-2">
          <Link
            to={`/sessions/${session.id}`}
            className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-[#f0ead9] hover:bg-white/10"
          >
            {session.status === "active" || paused ? "Continue" : "Review lesson"}
          </Link>
          <Link
            to={`/sessions/${session.id}/transcript`}
            className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-[#f0ead9] hover:bg-white/10"
          >
            Transcript
          </Link>
        </div>
        {hasQuiz && (
          <span
            className="text-xs text-[#cfc6b8]"
            title={`${session.quizScore[0]} of ${session.quizScore[1]} questions answered correctly`}
          >
            {session.quizScore[0]}/{session.quizScore[1]} quiz
          </span>
        )}
      </div>
    </div>
  );
}
