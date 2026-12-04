import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Session, TutorPreference } from "@local-live-tutor/shared";

import { api, type UploadedDocument } from "../../lib/api";
import { Banner, Spinner } from "../../components/ui";

type SearchResult = {
  type: "session" | "document" | "preference";
  id: string;
  title: string;
  subtitle: string;
  snippet?: string;
  url: string;
  date?: string;
};

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParam = searchParams.get("q") ?? "";

  const [inputQuery, setInputQuery] = useState(queryParam);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [preferences, setPreferences] = useState<TutorPreference[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sync state if URL queryParam changes
  useEffect(() => {
    setInputQuery(queryParam);
  }, [queryParam]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, docsRes, prefsRes] = await Promise.all([
        api.listSessions().catch(() => []),
        api.listDocuments().catch(() => ({ documents: [] })),
        api.listPreferences().catch(() => ({ preferences: [] })),
      ]);
      setSessions(sessList);
      setDocuments(docsRes.documents);
      setPreferences(prefsRes.preferences);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load data for search.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchParams({ q: inputQuery.trim() });
  };

  const q = queryParam.trim().toLowerCase();

  // Search across real records
  const results: SearchResult[] = [];
  if (q) {
    // 1. Sessions
    for (const s of sessions) {
      const titleMatch = (s.title ?? "").toLowerCase().includes(q);
      const probMatch = (s.extractedProblem ?? "").toLowerCase().includes(q);
      const goalMatch = (s.currentGoal ?? "").toLowerCase().includes(q);
      const subjMatch = (s.subject ?? "").toLowerCase().includes(q);

      if (titleMatch || probMatch || goalMatch || subjMatch) {
        results.push({
          type: "session",
          id: s.id,
          title: s.title ?? s.extractedProblem?.slice(0, 50) ?? "Lesson",
          subtitle: `Lesson · ${s.subject} · ${s.status}`,
          snippet: s.currentGoal ?? s.extractedProblem ?? undefined,
          url: `/sessions/${s.id}`,
          date: new Date(s.updatedAt).toLocaleDateString(),
        });
      }
    }

    // 2. Documents
    for (const doc of documents) {
      const nameMatch = doc.fileName.toLowerCase().includes(q);
      const previewMatch = (doc.previewText ?? "").toLowerCase().includes(q);
      const sessMatch = doc.sessionTitle.toLowerCase().includes(q);

      if (nameMatch || previewMatch || sessMatch) {
        results.push({
          type: "document",
          id: doc.id,
          title: doc.fileName,
          subtitle: `Study Document · ${doc.subject}`,
          snippet: doc.previewText ?? undefined,
          url: `/sessions/${doc.sessionId}`,
          date: new Date(doc.createdAt).toLocaleDateString(),
        });
      }
    }

    // 3. Preferences
    for (const pref of preferences) {
      if (pref.text.toLowerCase().includes(q) || pref.category.toLowerCase().includes(q)) {
        results.push({
          type: "preference",
          id: pref.id,
          title: pref.text,
          subtitle: `Tutor Preference · ${pref.category}`,
          url: `/preferences`,
          date: new Date(pref.updatedAt).toLocaleDateString(),
        });
      }
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      {/* Header */}
      <div className="border-b border-white/10 pb-4">
        <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
          Search Learning Records
        </h1>
        <p className="mt-1 text-sm text-[#cfc6b8]">
          Find anything you and your teacher have covered, saved, or uploaded.
        </p>

        <form onSubmit={handleSearchSubmit} className="mt-4 flex items-center gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#cfc6b8]">
              🔍
            </span>
            <input
              type="search"
              placeholder="Search topics, questions, formulas, notes, or documents…"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              className="w-full rounded-full border border-white/15 bg-white/5 py-2.5 pl-10 pr-4 text-sm text-[#f4f7f2] placeholder:text-[#cfc6b8]/50 outline-none focus:border-amber-300 focus:bg-black/30"
            />
          </div>
          <button
            type="submit"
            className="rounded-full bg-[#f6c453] px-6 py-2.5 text-sm font-bold text-[#201a14] shadow hover:bg-amber-300"
          >
            Search
          </button>
        </form>
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {loading ? (
        <div className="flex h-64 items-center justify-center text-sm text-[#cfc6b8]">
          <Spinner /> <span className="ml-2">Searching your learning records…</span>
        </div>
      ) : !queryParam.trim() ? (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/5 text-3xl">
            🔍
          </div>
          <h2 className="mt-4 text-lg font-bold text-[#f0ead9]">Search your learning knowledge</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
            Enter a keyword or topic above to find past chalkboard lessons, conversations, uploaded
            documents, and saved study rules.
          </p>
        </div>
      ) : results.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
          <h2 className="text-lg font-bold text-[#f0ead9]">No results found for "{queryParam}"</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
            Your teacher has not recorded any lessons, documents, or rules matching this keyword
            yet.
          </p>
          <div className="mt-6">
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-6 py-2.5 text-sm font-bold text-[#201a14] shadow hover:scale-105"
            >
              Start a lesson about "{queryParam}"
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-between items-center text-xs text-[#cfc6b8]">
            <span>
              Found <strong className="text-amber-300">{results.length}</strong> matching item
              {results.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="space-y-3">
            {results.map((res) => (
              <Link
                key={`${res.type}-${res.id}`}
                to={res.url}
                className="group flex flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4 transition-all hover:border-amber-300/40 hover:bg-white/10"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[#cfc6b8]">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-200 uppercase tracking-wide">
                      {res.type === "session" && "🧑‍🏫 Lesson"}
                      {res.type === "document" && "📄 Document"}
                      {res.type === "preference" && "⚙️ Preference"}
                    </span>
                    {res.date && <span>{res.date}</span>}
                  </div>

                  <h3 className="mt-2 text-base font-semibold text-[#f4f7f2] group-hover:text-amber-200">
                    {res.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#cfc6b8]">{res.subtitle}</p>

                  {res.snippet && (
                    <p className="mt-2 line-clamp-2 rounded bg-black/25 p-2 text-xs text-[#cfc6b8]/90">
                      {res.snippet}
                    </p>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-amber-300">
                  <span>Open {res.type}</span>
                  <span className="transition-transform group-hover:translate-x-1">→</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
