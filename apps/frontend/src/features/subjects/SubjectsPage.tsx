import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Session, Subject } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { Banner, Spinner } from "../../components/ui";

const ALL_SUBJECTS: Array<{ id: Subject; name: string; icon: string; description: string }> = [
  {
    id: "math",
    name: "Mathematics",
    icon: "🧮",
    description: "Algebra, geometry, arithmetic, calculus, and step-by-step problem solving.",
  },
  {
    id: "science",
    name: "Science",
    icon: "🌱",
    description: "Physics, chemistry, biology, earth science, and scientific inquiry.",
  },
  {
    id: "english",
    name: "English & Literature",
    icon: "📖",
    description: "Reading comprehension, essay writing, grammar, analysis, and vocabulary.",
  },
  {
    id: "history",
    name: "History",
    icon: "🏛",
    description: "Historical events, civil movements, world cultures, and analytical timelines.",
  },
  {
    id: "geography",
    name: "Geography",
    icon: "🌍",
    description: "Physical geography, world regions, climate, maps, and demographics.",
  },
  {
    id: "computer_science",
    name: "Computer Science",
    icon: "💻",
    description: "Coding concepts, logic, algorithms, digital literacy, and problem solving.",
  },
  {
    id: "languages",
    name: "Languages",
    icon: "🗣",
    description: "Foreign language practice, syntax, vocabulary, and conversational fluency.",
  },
  {
    id: "other",
    name: "General Learning",
    icon: "📚",
    description: "Interdisciplinary study, critical thinking, research prompts, and homework help.",
  },
];

export default function SubjectsPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSubject, setSelectedSubject] = useState<Subject | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listSessions();
      setSessions(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load subjects.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Group real sessions by subject
  const subjectMap = useMemo(() => {
    const map = new Map<
      Subject,
      {
        sessions: Session[];
        totalXp: number;
        correct: number;
        asked: number;
        lastStudied: string | null;
      }
    >();

    for (const item of ALL_SUBJECTS) {
      map.set(item.id, {
        sessions: [],
        totalXp: 0,
        correct: 0,
        asked: 0,
        lastStudied: null,
      });
    }

    for (const s of sessions) {
      const entry = map.get(s.subject);
      if (entry) {
        entry.sessions.push(s);
        entry.totalXp += s.xp;
        entry.correct += s.quizScore[0];
        entry.asked += s.quizScore[1];
        if (!entry.lastStudied || s.updatedAt > entry.lastStudied) {
          entry.lastStudied = s.updatedAt;
        }
      }
    }

    return map;
  }, [sessions]);

  const activeSubjectCount = useMemo(() => {
    let count = 0;
    for (const [, val] of subjectMap.entries()) {
      if (val.sessions.length > 0) count++;
    }
    return count;
  }, [subjectMap]);

  const startSubjectLesson = async (subject: Subject) => {
    try {
      const session = await api.createSession({ subject });
      navigate(`/sessions/${session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start subject lesson.");
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-[#cfc6b8]">
        <Spinner /> <span className="ml-2">Organizing subjects…</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Subjects &amp; Learning Organization
          </h1>
          <p className="mt-1 text-sm text-[#cfc6b8]">
            Explore what you have studied across subjects or launch a targeted lesson.
          </p>
        </div>
        <div className="text-xs text-[#cfc6b8]">
          <span className="font-bold text-amber-300">{activeSubjectCount}</span> of{" "}
          {ALL_SUBJECTS.length} subjects studied
        </div>
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {/* Grid of Subjects */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ALL_SUBJECTS.map((item) => {
          const data = subjectMap.get(item.id);
          const hasSessions = (data?.sessions.length ?? 0) > 0;
          const accuracy =
            data && data.asked > 0 ? Math.round((data.correct / data.asked) * 100) : null;

          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between rounded-xl border p-5 transition-all ${
                hasSessions
                  ? "border-white/15 bg-white/5 hover:border-amber-300/40 hover:bg-white/10"
                  : "border-white/5 bg-black/20"
              }`}
            >
              <div>
                <div className="flex items-start justify-between">
                  <span className="text-3xl">{item.icon}</span>
                  {hasSessions ? (
                    <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      {data?.sessions.length} lesson{data?.sessions.length === 1 ? "" : "s"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-[#cfc6b8]/50">
                      Not started
                    </span>
                  )}
                </div>

                <h2 className="mt-3 font-serif text-lg font-bold text-[#f4f7f2]">{item.name}</h2>
                <p className="mt-1 text-xs text-[#cfc6b8] leading-relaxed">{item.description}</p>
              </div>

              <div className="mt-4 border-t border-white/10 pt-3">
                {hasSessions ? (
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs text-[#cfc6b8]">
                      <span>⚡ {data?.totalXp} XP</span>
                      {accuracy !== null && <span>🎯 {accuracy}% quiz</span>}
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedSubject(selectedSubject === item.id ? null : item.id)}
                        className="flex-1 rounded-full border border-white/15 bg-white/5 py-1 text-xs font-semibold text-[#f0ead9] hover:bg-white/10"
                      >
                        {selectedSubject === item.id ? "Hide Lessons" : "View Lessons"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void startSubjectLesson(item.id)}
                        title="Start a new lesson in this subject"
                        className="rounded-full border border-amber-300/40 bg-amber-400/15 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
                      >
                        Teach Me
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startSubjectLesson(item.id)}
                    className="w-full rounded-full border border-white/10 bg-white/5 py-1.5 text-xs font-semibold text-[#f0ead9] hover:border-amber-300/40 hover:bg-amber-400/15 hover:text-amber-200"
                  >
                    Start First Lesson
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Subject's Lessons Drawer/Section */}
      {selectedSubject && (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/90 p-6 backdrop-blur-sm">
          <div className="flex items-center justify-between pb-4 border-b border-white/10">
            <h2 className="font-serif text-lg font-bold text-[#f4f7f2]">
              Lessons in {ALL_SUBJECTS.find((s) => s.id === selectedSubject)?.name}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedSubject(null)}
              className="text-xs text-[#cfc6b8] hover:underline"
            >
              Close
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {subjectMap.get(selectedSubject)?.sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4"
              >
                <div>
                  <div className="flex justify-between items-center text-xs text-[#cfc6b8]">
                    <span>{new Date(sess.updatedAt).toLocaleDateString()}</span>
                    <span className="font-bold text-amber-300">⚡ {sess.xp} XP</span>
                  </div>
                  <Link
                    to={`/sessions/${sess.id}`}
                    className="mt-2 block font-semibold text-sm text-[#f0ead9] hover:text-amber-200 hover:underline"
                  >
                    {sess.title ?? sess.extractedProblem ?? "Lesson"}
                  </Link>
                </div>
                <div className="mt-3 flex items-center gap-2 pt-2 border-t border-white/10">
                  <Link
                    to={`/sessions/${sess.id}`}
                    className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-[#f0ead9] hover:bg-white/10"
                  >
                    Open
                  </Link>
                  <a
                    href={`/api/sessions/${sess.id}/export.pdf`}
                    className="rounded-full border border-amber-300/40 bg-amber-400/10 px-3 py-1 text-xs text-amber-200 hover:bg-amber-400/25"
                  >
                    ⬇️ Notes
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
