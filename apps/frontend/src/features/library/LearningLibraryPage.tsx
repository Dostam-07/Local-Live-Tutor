import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { Session, StudyStats } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { Banner, Spinner } from "../../components/ui";

export default function LearningLibraryPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [dueCards, setDueCards] = useState<Array<{ front: string; back: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"notes" | "flashcards">("notes");
  const [revealedCardIndex, setRevealedCardIndex] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, studyStats, srs] = await Promise.all([
        api.listSessions().catch(() => []),
        api.getStats().catch(() => null),
        api.srsDue().catch(() => ({ due: [], count: 0 })),
      ]);
      setSessions(sessList);
      if (studyStats) setStats(studyStats);
      setDueCards(srs.due);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load learning library.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Lessons that have downloadable notes or study content
  const notesLessons = sessions.filter(
    (s) => s.status === "completed" || Boolean(s.extractedProblem) || s.xp > 0,
  );

  const isEmpty = notesLessons.length === 0 && dueCards.length === 0;

  const handleGrade = async (front: string, grade: 0 | 1 | 2 | 3) => {
    try {
      await api.srsGrade(front, grade);
      setDueCards((prev) => prev.filter((c) => c.front !== front));
      setRevealedCardIndex(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record flashcard grade.");
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-[#cfc6b8]">
        <Spinner /> <span className="ml-2">Opening your learning library…</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Learning Library
          </h1>
          <p className="mt-1 text-sm text-[#cfc6b8]">
            Study guides, verified lesson notes, and flashcards produced during your lessons.
          </p>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-400/25"
        >
          <span>✏️</span> New Lesson
        </Link>
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {isEmpty ? (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/5 text-3xl">
            📚
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#f0ead9]">Your learning library is empty</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
            As you learn, your teacher will compile downloadable study notes, solved problem sets,
            and review flashcards right here.
          </p>
          <div className="mt-6">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-6 py-2.5 text-sm font-bold text-[#201a14] shadow-md transition-transform hover:scale-105"
            >
              Start a lesson to create resources
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Tabs */}
          <div className="flex items-center gap-2 border-b border-white/10 pb-2">
            <button
              type="button"
              onClick={() => setActiveTab("notes")}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                activeTab === "notes"
                  ? "bg-amber-400/20 text-amber-200 border border-amber-300/40"
                  : "text-[#cfc6b8] hover:text-white"
              }`}
            >
              📝 Lesson Notes ({notesLessons.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("flashcards")}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${
                activeTab === "flashcards"
                  ? "bg-amber-400/20 text-amber-200 border border-amber-300/40"
                  : "text-[#cfc6b8] hover:text-white"
              }`}
            >
              🃏 Flashcards ({dueCards.length} due · {stats?.masteredFlashcards.length ?? 0} mastered)
            </button>
          </div>

          {activeTab === "notes" && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {notesLessons.map((s) => (
                  <div
                    key={s.id}
                    className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4"
                  >
                    <div>
                      <div className="flex justify-between text-xs text-[#cfc6b8]">
                        <span className="capitalize text-amber-200/90 font-medium">{s.subject}</span>
                        <span>{new Date(s.updatedAt).toLocaleDateString()}</span>
                      </div>
                      <h2 className="mt-2 font-serif text-base font-semibold text-[#f4f7f2]">
                        {s.title ?? s.extractedProblem?.slice(0, 60) ?? "Study Material"}
                      </h2>
                      {s.extractedProblem && (
                        <p className="mt-2 line-clamp-3 rounded bg-black/20 p-2 text-xs text-[#cfc6b8]">
                          {s.extractedProblem}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                      <Link
                        to={`/sessions/${s.id}`}
                        className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-[#f0ead9] hover:bg-white/10"
                      >
                        Chalkboard
                      </Link>
                      <a
                        href={`/api/sessions/${s.id}/export.pdf`}
                        className="rounded-full border border-amber-300/40 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
                      >
                        ⬇️ Download PDF
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "flashcards" && (
            <div className="space-y-6">
              {dueCards.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center text-[#cfc6b8]">
                  <p className="text-base font-semibold text-[#f0ead9]">
                    🎉 All caught up on flashcards!
                  </p>
                  <p className="mt-1 text-xs">
                    You have mastered {stats?.masteredFlashcards.length ?? 0} flashcard
                    {stats?.masteredFlashcards.length === 1 ? "" : "s"}. New cards will appear when
                    your teacher creates them during lessons.
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {dueCards.map((card, idx) => {
                    const isRevealed = revealedCardIndex === idx;
                    return (
                      <div
                        key={card.front}
                        className="flex flex-col justify-between rounded-xl border border-amber-300/30 bg-[#2b2924]/80 p-5 shadow-lg"
                      >
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                            Flashcard Due For Review
                          </span>
                          <p className="mt-2 text-base font-bold text-[#f4f7f2]">{card.front}</p>
                          {isRevealed && (
                            <div className="mt-4 rounded-lg border border-white/10 bg-black/30 p-3">
                              <p className="text-xs font-semibold text-emerald-300 uppercase tracking-wide">
                                Answer / Explanation:
                              </p>
                              <p className="mt-1 text-sm text-[#f0ead9]">{card.back}</p>
                            </div>
                          )}
                        </div>

                        <div className="mt-5 pt-3 border-t border-white/10">
                          {!isRevealed ? (
                            <button
                              type="button"
                              onClick={() => setRevealedCardIndex(idx)}
                              className="w-full rounded-full border border-amber-300/40 bg-amber-400/10 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
                            >
                              Reveal Answer
                            </button>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-[11px] text-center text-[#cfc6b8]">
                                How well did you recall this?
                              </p>
                              <div className="grid grid-cols-4 gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleGrade(card.front, 0)}
                                  className="rounded-lg bg-red-500/20 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/30"
                                >
                                  Forgot
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleGrade(card.front, 1)}
                                  className="rounded-lg bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                                >
                                  Hard
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleGrade(card.front, 2)}
                                  className="rounded-lg bg-blue-500/20 py-1 text-[11px] font-semibold text-blue-200 hover:bg-blue-500/30"
                                >
                                  Good
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleGrade(card.front, 3)}
                                  className="rounded-lg bg-emerald-500/20 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                                >
                                  Easy
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
