/**
 * Transcript — the full conversation between the student and AI teacher.
 *
 * This is a historical record, NOT a cleaned-up summary:
 * - Wrong answers remain visible
 * - Corrected answers remain visible
 * - Hints, escalation levels, quiz results, and flashcards are shown
 * - Real timestamps from the data (never invented)
 *
 * Feels like opening the teacher's lesson notebook, not a generic chat app.
 *
 * NO mock data.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { Message, Session, Subject } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { renderTextWithMath } from "../../lib/katex";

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

/** Human-readable label for tutor response types. */
const RESPONSE_TYPE_LABELS: Record<string, { label: string; color: string }> = {
  diagnostic: { label: "Assessment", color: "text-cyan-300 bg-cyan-400/10" },
  question: { label: "Question", color: "text-blue-300 bg-blue-400/10" },
  hint: { label: "Hint", color: "text-amber-300 bg-amber-400/10" },
  partial_step: { label: "Step", color: "text-purple-300 bg-purple-400/10" },
  explanation: { label: "Explanation", color: "text-emerald-300 bg-emerald-400/10" },
  summary: { label: "Summary", color: "text-pink-300 bg-pink-400/10" },
};

/* ── Helpers ─────────────────────────────────────────────────────── */

function sessionLabel(s: Session): string {
  return s.title ?? s.extractedProblem ?? `${SUBJECT_LABEL[s.subject]} lesson`;
}

/** Format a real timestamp. Never invents one. */
function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/* ── Page Component ──────────────────────────────────────────────── */

export default function TranscriptPage() {
  const { sessionId: routeSessionId } = useParams<{ sessionId?: string }>();
  const navigate = useNavigate();

  /* State */
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(routeSessionId ?? null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [playingId, setPlayingId] = useState<string | null>(null);

  /* Load all real sessions for the selector */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingSessions(true);
      try {
        const list = await api.listSessions();
        if (cancelled) return;
        setSessions(list);
        if (!routeSessionId && list.length > 0) {
          setActiveSessionId(list[0]!.id);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load sessions.");
      } finally {
        if (!cancelled) setLoadingSessions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [routeSessionId]);

  /* Load real messages when activeSessionId changes */
  const loadMessages = useCallback(async (sessionId: string) => {
    setLoadingMessages(true);
    setError(null);
    try {
      const msgs = await api.listMessages(sessionId);
      setMessages(msgs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load conversation.");
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }
    void loadMessages(activeSessionId);
  }, [activeSessionId, loadMessages]);

  /* Derived */
  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  /* Filter messages by search query (if any) */
  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => m.content.toLowerCase().includes(q));
  }, [messages, searchQuery]);

  const matchCount = searchQuery.trim() ? filteredMessages.length : null;

  /* TTS playback */
  const playSpeech = (msg: Message) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    if (playingId === msg.id) {
      setPlayingId(null);
      return;
    }
    const clean = msg.content.replace(/[$#*_`]/g, "").trim();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.onend = () => setPlayingId(null);
    utterance.onerror = () => setPlayingId(null);
    setPlayingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  /* ── Loading state ─────────────────────────────────────── */
  if (loadingSessions) {
    return (
      <div className="flex h-96 flex-col items-center justify-center gap-3">
        <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-amber-300" />
        <span className="text-sm text-[#cfc6b8]">Loading sessions…</span>
      </div>
    );
  }

  /* ── Empty state (no sessions at all) ──────────────────── */
  if (sessions.length === 0 && !error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-white/5 text-4xl">
          💬
        </div>
        <h1 className="mt-6 font-serif text-2xl font-bold text-[#f0ead9]">No conversations yet.</h1>
        <p className="mt-3 text-sm leading-relaxed text-[#cfc6b8]">
          Start a lesson on the Blackboard to begin talking with your AI teacher. Every
          conversation — questions, answers, hints, corrections — will be preserved here.
        </p>
        <Link
          to="/"
          className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#f6c453] px-7 py-3 text-sm font-bold text-[#201a14] shadow-lg transition-transform hover:scale-105 active:scale-[0.97]"
        >
          <span>✏️</span> Start your first session
        </Link>
      </div>
    );
  }

  /* ── Main transcript view ──────────────────────────────── */
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
      {/* Page header */}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Conversation Transcript
          </h1>
          <p className="mt-1.5 text-sm text-[#cfc6b8]">
            The complete dialog between you and your AI teacher — nothing is removed or hidden.
          </p>
        </div>
        {activeSessionId && (
          <div className="flex items-center gap-2">
            <Link
              to={`/sessions/${activeSessionId}`}
              className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/25"
            >
              🧑‍🏫 Open Blackboard
            </Link>
          </div>
        )}
      </header>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Session selector bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
        <label
          htmlFor="transcript-session-select"
          className="text-xs font-semibold uppercase tracking-wider text-[#cfc6b8]"
        >
          Lesson:
        </label>
        <select
          id="transcript-session-select"
          value={activeSessionId ?? ""}
          onChange={(e) => {
            const id = e.target.value;
            setActiveSessionId(id);
            setSearchQuery("");
            navigate(`/sessions/${id}/transcript`, { replace: true });
          }}
          className="min-w-[240px] flex-1 rounded-lg border border-white/15 bg-[#201a14] px-3 py-1.5 text-sm text-[#f0ead9] outline-none focus:border-amber-300"
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {SUBJECT_EMOJI[s.subject]} {sessionLabel(s)} — {formatDate(s.createdAt)}
            </option>
          ))}
        </select>
      </div>

      {/* Active session info + search */}
      {activeSession && (
        <div className="space-y-3">
          {/* Session metadata banner */}
          <div className="rounded-xl border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#cfc6b8]">
              <span className="flex items-center gap-1.5 font-medium capitalize text-amber-200/80">
                <span aria-hidden>{SUBJECT_EMOJI[activeSession.subject]}</span>
                {SUBJECT_LABEL[activeSession.subject]}
                {activeSession.gradeLevel && (
                  <span className="ml-1 text-[#cfc6b8]">
                    · {activeSession.gradeLevel.replace("_", " ")}
                  </span>
                )}
              </span>
              <span>{formatDate(activeSession.createdAt)}</span>
            </div>
            <h2 className="mt-1 font-serif text-lg font-bold text-[#f4f7f2]">
              {sessionLabel(activeSession)}
            </h2>
            {activeSession.currentGoal && (
              <p className="mt-1 text-xs italic text-[#cfc6b8]/80">🎯 {activeSession.currentGoal}</p>
            )}

            {/* Document reference */}
            {activeSession.originalImagePath && (
              <div className="mt-2 flex items-center gap-2">
                <a
                  href={`/api/sessions/${activeSession.id}/document/raw`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold text-[#f0ead9] hover:bg-white/10"
                >
                  📄 View uploaded document
                </a>
              </div>
            )}
          </div>

          {/* Search within transcript */}
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[#cfc6b8]">
              🔍
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search within this conversation…"
              aria-label="Search transcript"
              className="w-full rounded-full border border-white/10 bg-white/5 py-2 pl-8 pr-4 text-sm text-[#f0ead9] placeholder:text-[#cfc6b8]/50 outline-none focus:border-amber-300/50"
            />
            {matchCount !== null && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[#cfc6b8]">
                {matchCount} {matchCount === 1 ? "match" : "matches"}
              </span>
            )}
          </div>
        </div>
      )}

      {/* ── Messages feed ──────────────────────────────────── */}
      {loadingMessages ? (
        <div className="flex h-48 flex-col items-center justify-center gap-3">
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-white/20 border-t-amber-300" />
          <span className="text-sm text-[#cfc6b8]">Loading conversation…</span>
        </div>
      ) : messages.length === 0 && activeSessionId ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-sm text-[#cfc6b8]">No messages have been recorded in this session yet.</p>
          <Link
            to={`/sessions/${activeSessionId}`}
            className="mt-3 inline-block text-xs font-semibold text-amber-300 hover:underline"
          >
            Go to the Blackboard to start talking →
          </Link>
        </div>
      ) : searchQuery.trim() && filteredMessages.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-sm text-[#cfc6b8]">
            No messages match "<span className="text-[#f0ead9]">{searchQuery}</span>".
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          {filteredMessages.map((msg, idx) => (
            <TranscriptTurn
              key={msg.id || idx}
              message={msg}
              searchQuery={searchQuery.trim().toLowerCase()}
              isPlaying={playingId === msg.id}
              onPlaySpeech={() => playSpeech(msg)}
            />
          ))}

          {/* End of transcript marker */}
          {messages.length > 0 && !searchQuery.trim() && (
            <div className="flex items-center gap-3 pt-4 text-xs text-[#cfc6b8]/50">
              <span className="h-px flex-1 bg-white/10" />
              <span>End of transcript · {messages.length} messages</span>
              <span className="h-px flex-1 bg-white/10" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Transcript Turn ─────────────────────────────────────────────── */

function TranscriptTurn({
  message,
  searchQuery,
  isPlaying,
  onPlaySpeech,
}: {
  message: Message;
  searchQuery: string;
  isPlaying: boolean;
  onPlaySpeech: () => void;
}) {
  const isTutor = message.role === "tutor";
  const isSystem = message.role === "system";

  /* Skip system messages (internal bookkeeping) */
  if (isSystem) return null;

  const responseInfo = isTutor && message.responseType
    ? RESPONSE_TYPE_LABELS[message.responseType]
    : null;

  return (
    <div
      className={`rounded-xl border p-4 ${
        isTutor
          ? "border-amber-300/10 bg-[#2b2924]/60"
          : "border-white/[0.06] bg-white/[0.02]"
      }`}
    >
      {/* Header: role + type badges + timestamp + TTS */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2">
          {/* Role avatar */}
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
              isTutor ? "bg-amber-400/20 text-amber-300" : "bg-white/10 text-white/70"
            }`}
          >
            {isTutor ? "🧑‍🏫" : "🙋"}
          </span>
          <span
            className={`text-xs font-bold uppercase tracking-wide ${
              isTutor ? "text-amber-300" : "text-[#cfc6b8]"
            }`}
          >
            {isTutor ? "Tutor" : "You"}
          </span>

          {/* Response type badge (tutor only) */}
          {responseInfo && (
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${responseInfo.color}`}>
              {responseInfo.label}
            </span>
          )}

          {/* Hint level badge (tutor only) */}
          {isTutor && message.hintLevel !== undefined && message.hintLevel > 0 && (
            <span className="rounded bg-amber-400/10 px-1.5 py-0.5 text-[10px] text-amber-200">
              Hint Lv {message.hintLevel}
            </span>
          )}

          {/* Input type for student (voice / image) */}
          {!isTutor && message.inputType && message.inputType !== "text" && (
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#cfc6b8]">
              {message.inputType === "voice" ? "🎤 spoken" : "📷 image"}
            </span>
          )}
        </div>

        {/* Right side: timestamp + TTS */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[#cfc6b8]/50">{formatTimestamp(message.createdAt)}</span>
          {isTutor && (
            <button
              type="button"
              onClick={onPlaySpeech}
              title={isPlaying ? "Stop reading aloud" : "Read aloud"}
              className={`rounded-full p-1 text-xs transition-colors ${
                isPlaying
                  ? "bg-amber-300 text-[#201a14]"
                  : "text-[#cfc6b8]/60 hover:bg-white/10 hover:text-white"
              }`}
            >
              {isPlaying ? "⏹" : "🔊"}
            </button>
          )}
        </div>
      </div>

      {/* Message content (with KaTeX math rendering) */}
      <div
        className="text-sm leading-relaxed text-[#f0ead9]"
        dangerouslySetInnerHTML={{
          __html: highlightSearch(renderTextWithMath(message.content), searchQuery),
        }}
      />

      {/* XP awarded (real data from message) */}
      {message.xpAwarded && message.xpAwarded > 0 && (
        <div className="mt-2 text-xs font-semibold text-amber-300">⚡ +{message.xpAwarded} XP</div>
      )}

      {/* Quiz grading (real) — wrong answers remain visible */}
      {message.quizGrading && (
        <div
          className={`mt-3 rounded-lg border p-3 ${
            message.quizGrading.correct
              ? "border-emerald-400/20 bg-emerald-400/5"
              : "border-red-400/20 bg-red-400/5"
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold">
            <span>{message.quizGrading.correct ? "✅" : "❌"}</span>
            <span className={message.quizGrading.correct ? "text-emerald-300" : "text-red-300"}>
              {message.quizGrading.correct ? "Correct" : "Incorrect"}
            </span>
          </div>
          {message.quizGrading.feedback && (
            <p className="mt-1 text-xs text-[#cfc6b8]">{message.quizGrading.feedback}</p>
          )}
        </div>
      )}

      {/* Quiz question embedded in message */}
      {message.quiz && (
        <div className="mt-3 rounded-lg border border-blue-400/20 bg-blue-400/5 p-3">
          <p className="text-xs font-bold text-blue-300">📝 Quiz Question</p>
          <p className="mt-1 text-xs text-[#f0ead9]">{message.quiz.question}</p>
          {message.quiz.choices && message.quiz.choices.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-xs text-[#cfc6b8]">
              {message.quiz.choices.map((choice, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-[#cfc6b8]/40" />
                  {choice}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Flashcards created in this turn (real data) */}
      {message.flashcards && message.flashcards.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#cfc6b8]">
            📇 Flashcards saved
          </p>
          {message.flashcards.map((card, i) => (
            <div
              key={i}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs"
            >
              <span className="font-semibold text-amber-200">{card.front}</span>
              <span className="mx-2 text-[#cfc6b8]/40">→</span>
              <span className="text-[#cfc6b8]">{card.back}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Search highlighting ─────────────────────────────────────────── */

function highlightSearch(html: string, query: string): string {
  if (!query) return html;
  // Escape regex special chars in the query
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Only highlight text outside HTML tags
  return html.replace(
    new RegExp(`(?<=>)([^<]*?)(?=<)`, "gi"),
    (segment) =>
      segment.replace(
        new RegExp(`(${escaped})`, "gi"),
        '<mark style="background:rgba(246,196,83,0.25);color:#f6c453;border-radius:2px;padding:0 1px">$1</mark>',
      ),
  );
}
