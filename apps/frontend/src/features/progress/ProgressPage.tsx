import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type {
  Forecast,
  MuseumRecord,
  LearnerSnapshot,
  MasteryLevel,
  Session,
  StudyStats,
  Subject,
} from "@local-live-tutor/shared";
import { BADGES } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { Banner, Spinner } from "../../components/ui";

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

const MASTERY_TONE: Record<MasteryLevel, string> = {
  unseen: "border-white/15 bg-white/5 text-[#cfc6b8]",
  introduced: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  practicing: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  proficient: "border-indigo-400/30 bg-indigo-400/10 text-indigo-200",
  mastered: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
};

const SUBJECT_LABEL: Record<Subject, string> = {
  math: "Math",
  science: "Science",
  english: "English",
  history: "History",
  geography: "Geography",
  computer_science: "Computer science",
  languages: "Languages",
  other: "General",
};

export default function ProgressPage() {
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [learner, setLearner] = useState<LearnerSnapshot | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Phase 12: prerequisites, retention and confidence, from the learner graph. */
  const [graph, setGraph] = useState<Awaited<ReturnType<typeof api.getLearnerGraph>> | null>(null);
  /** Phase 16: the mistake museum and the readiness forecast. */
  const [museum, setMuseum] = useState<{
    records: MuseumRecord[];
    summary: { active: number; due: number; overcome: number; needsResurfacing: boolean };
  } | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  const [forgetting, setForgetting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, sess, model, knowledge, mistakes, readiness] = await Promise.all([
        api.getStats().catch(() => null),
        api.listSessions().catch(() => []),
        api.getLearner().catch(() => null),
        api.getLearnerGraph().catch(() => null),
        api.getMuseum().catch(() => null),
        api.getForecast().catch(() => null),
      ]);
      if (mistakes) setMuseum({ records: mistakes.records, summary: mistakes.summary });
      if (readiness) setForecast(readiness.forecast);
      if (s) setStats(s);
      setSessions(sess);
      if (model) setLearner(model.learner);
      if (knowledge) setGraph(knowledge);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load progress data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Aggregate quiz data strictly from real session numbers
  const aggregates = useMemo(() => {
    let asked = 0;
    let correct = 0;
    let xp = 0;
    const subjectStats: Record<string, { lessons: number; xp: number; correct: number; asked: number }> = {};

    for (const s of sessions) {
      asked += s.quizScore[1];
      correct += s.quizScore[0];
      xp += s.xp;

      const prev = subjectStats[s.subject] ?? { lessons: 0, xp: 0, correct: 0, asked: 0 };
      subjectStats[s.subject] = {
        lessons: prev.lessons + 1,
        xp: prev.xp + s.xp,
        correct: prev.correct + s.quizScore[0],
        asked: prev.asked + s.quizScore[1],
      };
    }

    const accuracy = asked > 0 ? Math.round((correct / asked) * 100) : null;
    return { asked, correct, xp, accuracy, subjectStats };
  }, [sessions]);

  const totalXp = stats?.totalXp ?? aggregates.xp;
  const level = Math.floor(totalXp / 50) + 1;
  const xpIntoLevel = totalXp % 50;
  const levelProgressPct = Math.round((xpIntoLevel / 50) * 100);

  const hasActivity = totalXp > 0 || sessions.length > 0;

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-[#cfc6b8]">
        <Spinner /> <span className="ml-2">Calculating learning progress…</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Learning Progress &amp; Mastery
          </h1>
          <p className="mt-1 text-sm text-[#cfc6b8]">
            Demonstrated mastery and achievements verified by your AI teacher.
          </p>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-400/25"
        >
          <span>✏️</span> Practice on board
        </Link>
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {!hasActivity ? (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/5 text-3xl">
            📈
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#f0ead9]">No progress recorded yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
            Start learning with your teacher to earn XP, build daily streaks, and unlock learning
            mastery badges.
          </p>
          <div className="mt-6">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-6 py-2.5 text-sm font-bold text-[#201a14] shadow-md transition-transform hover:scale-105"
            >
              Start your first lesson
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Level & XP Mastery Card */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/30 bg-amber-400/10 text-3xl font-bold text-amber-300">
                  {level}
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[#f4f7f2]">Level {level} Scholar</h2>
                  <p className="text-xs text-[#cfc6b8]">
                    {totalXp} Total XP Earned · {50 - xpIntoLevel} XP to Level {level + 1}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 text-center">
                <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-2">
                  <span className="text-lg font-bold text-amber-300">
                    🔥 {stats?.dailyStreak ?? 0}
                  </span>
                  <p className="text-[10px] uppercase tracking-wider text-[#cfc6b8]">
                    Day Streak (Best: {stats?.bestDailyStreak ?? 0})
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-2">
                  <span className="text-lg font-bold text-emerald-300">
                    🎯 {stats?.answerStreak ?? 0}
                  </span>
                  <p className="text-[10px] uppercase tracking-wider text-[#cfc6b8]">
                    Answer Streak (Best: {stats?.bestAnswerStreak ?? 0})
                  </p>
                </div>
              </div>
            </div>

            {/* Progress bar */}
            <div className="mt-5 space-y-1.5">
              <div className="flex justify-between text-xs text-[#cfc6b8]">
                <span>Progress to Level {level + 1}</span>
                <span>{levelProgressPct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/40">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-200 transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, levelProgressPct))}%` }}
                />
              </div>
            </div>
          </div>

          {learner && learner.concepts.length > 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-serif text-lg font-semibold text-[#f4f7f2]">
                  Concepts you understand
                </h2>
                <p className="text-xs text-[#cfc6b8]">
                  {learner.summary.mastered} mastered · {learner.summary.proficient} proficient ·{" "}
                  {learner.summary.practicing} practicing
                </p>
              </div>
              <p className="mt-1 text-xs text-[#cfc6b8]">
                Mastery needs reasoning and teach-back across two sessions. XP is not mastery.
              </p>
              <ul className="mt-4 space-y-2">
                {learner.concepts.slice(0, 8).map((entry) => {
                  const active = entry.misconceptions.filter((m) => m.status === "active");
                  return (
                    <li
                      key={entry.concept.id}
                      className="rounded-xl border border-white/10 bg-black/20 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#f4f7f2]">
                          {entry.concept.name}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${MASTERY_TONE[entry.state.level]}`}
                        >
                          {entry.state.level}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#cfc6b8]">
                        {entry.state.correctCount}/{entry.state.attemptCount} correct ·{" "}
                        {entry.state.sessionCount} session
                        {entry.state.sessionCount === 1 ? "" : "s"} · evidence:{" "}
                        {entry.state.evidenceKinds.join(", ") || "none yet"}
                      </p>
                      {active.length > 0 ? (
                        <p className="mt-1 text-[11px] text-amber-200">
                          Working on: {active[0]?.rule}
                          {active[0]?.occurrences && active[0].occurrences > 1
                            ? ` (${active[0].occurrences}x)`
                            : ""}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {/* Phase 16: the mistake museum */}
          {museum && museum.records.length > 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/5 p-5">
              <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-[#f4f7f2]">
                Mistake museum
              </h3>
              <p className="mt-1 text-xs text-[#a8a29a]">
                {museum.summary.active} open
                {museum.summary.due > 0 ? `, ${museum.summary.due} due to be tested again` : ""}
                {museum.summary.overcome > 0 ? `, ${museum.summary.overcome} retired` : ""}.
                A mistake is only retired by a correct answer that shows the reasoning.
              </p>
              <ul className="mt-3 space-y-2">
                {museum.records
                  .filter((record) => record.status === "active")
                  .slice(0, 6)
                  .map((record) => (
                    <li
                      key={record.id}
                      className="rounded-lg border border-white/10 bg-black/20 px-3 py-2"
                    >
                      <p className="text-sm text-[#f4f7f2]">&ldquo;{record.rule}&rdquo;</p>
                      <p className="mt-0.5 text-[11px] text-[#a8a29a]">
                        {record.conceptKey} · seen {record.occurrences} time
                        {record.occurrences === 1 ? "" : "s"}
                        {record.nextDueAt
                          ? ` · next check ${new Date(record.nextDueAt).toLocaleDateString()}`
                          : ""}
                        {record.resurfacedCount > 0
                          ? ` · raised ${record.resurfacedCount} time${record.resurfacedCount === 1 ? "" : "s"} since`
                          : ""}
                      </p>
                    </li>
                  ))}
              </ul>
              {museum.records.some((record) => record.status === "overcome") ? (
                <p className="mt-3 text-[11px] text-[#8fd6b4]">
                  Retired:{" "}
                  {museum.records
                    .filter((record) => record.status === "overcome")
                    .slice(0, 3)
                    .map((record) => `"${record.rule}"`)
                    .join(", ")}
                  .
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Phase 16: what to work on next, from the learner's own evidence */}
          {forecast && forecast.entries.length > 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/5 p-5">
              <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-[#f4f7f2]">
                What to work on next
              </h3>
              <p className="mt-1 text-xs text-[#a8a29a]">{forecast.summary}</p>
              <ul className="mt-3 space-y-1.5">
                {forecast.entries.slice(0, 6).map((entry) => (
                  <li key={entry.concept} className="flex flex-wrap items-baseline gap-2 text-sm">
                    <span className="text-[#f4f7f2]">{entry.concept}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        entry.readiness === "ready"
                          ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
                          : entry.readiness === "practise"
                            ? "border-amber-400/40 bg-amber-400/10 text-amber-200"
                            : "border-white/15 bg-white/5 text-[#cfc6b8]"
                      }`}
                    >
                      {entry.readiness === "needs-prerequisite"
                        ? "needs an earlier idea"
                        : entry.readiness}
                    </span>
                    <span className="text-[11px] text-[#a8a29a]">{entry.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Phase 12: what this builds on */}
          {graph && graph.chains.some((chain) => chain.prerequisites.length > 0) ? (
            <div className="rounded-xl border border-white/10 bg-white/5 p-5">
              <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-[#f4f7f2]">
                What this builds on
              </h3>
              <p className="mt-1 text-xs text-[#cfc6b8]">
                Earlier ideas these concepts depend on. A gap here is worth fixing before the
                harder one, and a concept you have never touched is shown as unknown, not weak.
              </p>
              <ul className="mt-3 space-y-3">
                {graph.chains
                  .filter((chain) => chain.prerequisites.length > 0)
                  .slice(0, 6)
                  .map((chain) => (
                    <li key={chain.concept}>
                      <p className="text-sm font-semibold text-[#f4f7f2]">{chain.concept}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {chain.prerequisites.map((prereq) => (
                          <span
                            key={`${chain.concept}-${prereq.concept}`}
                            title={
                              prereq.hasEvidence
                                ? "Your own work covers this"
                                : "No evidence yet: unknown, not a gap"
                            }
                            className={`rounded-full border px-2 py-0.5 text-[11px] ${
                              !prereq.hasEvidence
                                ? "border-white/10 bg-white/5 text-[#cfc6b8]/70"
                                : prereq.level === "mastered" || prereq.level === "proficient"
                                  ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200"
                                  : "border-amber-400/30 bg-amber-400/10 text-amber-200"
                            }`}
                          >
                            {prereq.concept}
                            {prereq.hasEvidence ? ` · ${prereq.level}` : " · unknown"}
                            {prereq.retention.retained > 0
                              ? ` · ${Math.round(prereq.retention.retained * 100)}% retained`
                              : ""}
                          </span>
                        ))}
                      </div>
                      {chain.rootCause ? (
                        <p className="mt-1 text-[11px] leading-snug text-amber-200">
                          Likely earlier gap: {chain.rootCause.concept}. {chain.rootCause.why}
                        </p>
                      ) : null}
                    </li>
                  ))}
              </ul>
              {graph.calibration.filter((entry) => entry.label !== "unknown").length > 0 ? (
                <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-[#cfc6b8]">
                  Self-report vs evidence:{" "}
                  {graph.calibration
                    .filter((entry) => entry.label !== "unknown")
                    .map((entry) => `${entry.concept} (${entry.label})`)
                    .join(", ")}
                  .
                </p>
              ) : null}
              <div className="mt-3 border-t border-white/10 pt-3">
                {confirmForget ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#cfc6b8]">
                      Delete every concept, evidence record and mistake for this profile?
                    </span>
                    <button
                      type="button"
                      disabled={forgetting}
                      onClick={() => {
                        setForgetting(true);
                        void api
                          .deleteLearnerHistory()
                          .then(() => {
                            setConfirmForget(false);
                            return loadData();
                          })
                          .catch(() => setError("Could not delete the learning history."))
                          .finally(() => setForgetting(false));
                      }}
                      className="rounded-md border border-red-400/40 bg-red-500/15 px-2 py-1 text-xs font-semibold text-red-200"
                    >
                      {forgetting ? "Deleting…" : "Yes, delete it"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmForget(false)}
                      className="rounded-md border border-white/15 px-2 py-1 text-xs text-[#cfc6b8]"
                    >
                      Keep it
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmForget(true)}
                    className="text-xs text-[#cfc6b8] underline decoration-white/30 underline-offset-2"
                  >
                    Forget my learning history
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {/* Quiz & Memory Mastery */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-white/5 p-5">
              <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-[#f4f7f2]">
                <span>🎯</span> Quiz Accuracy
              </h3>
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-3xl font-bold text-emerald-300">
                  {aggregates.accuracy !== null ? `${aggregates.accuracy}%` : "—"}
                </span>
                <span className="text-sm text-[#cfc6b8]">
                  {aggregates.correct} correct out of {aggregates.asked} asked
                </span>
              </div>
              <p className="mt-2 text-xs text-[#cfc6b8]">
                Derived from real quiz questions answered during your lessons.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/5 p-5">
              <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-[#f4f7f2]">
                <span>🃏</span> Spaced Repetition Mastery
              </h3>
              <div className="mt-4 flex items-baseline gap-3">
                <span className="text-3xl font-bold text-amber-300">
                  {stats?.masteredFlashcards.length ?? 0}
                </span>
                <span className="text-sm text-[#cfc6b8]">flashcards mastered</span>
              </div>
              <p className="mt-2 text-xs text-[#cfc6b8]">
                Cards reviewed and committed to long-term memory.
              </p>
            </div>
          </div>

          {/* Badges Section */}
          <div className="rounded-xl border border-white/10 bg-white/5 p-6">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <h2 className="font-serif text-lg font-bold text-[#f4f7f2]">
                Earned Badges ({stats?.badges.length ?? 0} / {BADGES.length})
              </h2>
              <span className="text-xs text-[#cfc6b8]">Real milestones achieved</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
              {BADGES.map((badge) => {
                const unlocked = (stats?.badges as string[] | undefined)?.includes(badge.id);
                return (
                  <div
                    key={badge.id}
                    className={`flex flex-col items-center justify-center rounded-xl border p-3 text-center transition-all ${
                      unlocked
                        ? "border-amber-300/40 bg-amber-400/10 text-[#f4f7f2]"
                        : "border-white/5 bg-black/20 text-[#cfc6b8]/40 opacity-50"
                    }`}
                  >
                    <span className="text-2xl">{badge.icon}</span>
                    <span className="mt-1.5 text-xs font-bold">{badge.label}</span>
                    <span className="mt-0.5 text-[10px] leading-tight text-[#cfc6b8]">
                      {badge.description}
                    </span>
                    <span
                      className={`mt-2 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                        unlocked
                          ? "bg-amber-300/20 text-amber-200"
                          : "bg-white/5 text-[#cfc6b8]/40"
                      }`}
                    >
                      {unlocked ? "Unlocked" : "Locked"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Subject Breakdown */}
          {Object.keys(aggregates.subjectStats).length > 0 && (
            <div className="rounded-xl border border-white/10 bg-white/5 p-6">
              <h2 className="font-serif text-lg font-bold text-[#f4f7f2] mb-4">
                Mastery by Subject
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {Object.entries(aggregates.subjectStats).map(([subj, subStats]) => {
                  const subjectKey = subj as Subject;
                  const pct =
                    subStats.asked > 0
                      ? Math.round((subStats.correct / subStats.asked) * 100)
                      : null;

                  return (
                    <div
                      key={subj}
                      className="flex items-center justify-between rounded-lg border border-white/10 bg-black/20 p-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-xl">
                          {SUBJECT_EMOJI[subjectKey] ?? "📚"}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[#f0ead9]">
                            {SUBJECT_LABEL[subjectKey] ?? subj}
                          </p>
                          <p className="text-xs text-[#cfc6b8]">
                            {subStats.lessons} lesson{subStats.lessons === 1 ? "" : "s"} · {subStats.xp} XP
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-amber-200">
                          {pct !== null ? `${pct}%` : "—"}
                        </span>
                        <p className="text-[10px] text-[#cfc6b8]">quiz accuracy</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
