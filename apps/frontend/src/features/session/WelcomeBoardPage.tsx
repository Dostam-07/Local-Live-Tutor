/**
 * Welcome board (user spec): the chalkboard is the home screen, but NO
 * session exists until the student actually says, types, or uploads
 * something. The tutor's greeting ("What are we learning today?") is a local
 * welcome line on an empty board — free, instant, and no empty sessions pile
 * up in History from idle visits.
 *
 * First input → create the session → hand the text/upload to the workspace,
 * which teaches from it immediately (no duplicate greeting there).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Spinner } from "../../components/ui";
import {
  LinkIcon,
  MicIcon,
  PaperclipIcon,
  SendIcon,
  SparklesIcon,
} from "../../components/Icons";
import { api } from "../../lib/api";
import { stashFirstMessage } from "../../lib/firstMessage";
import { sttLangTag } from "../../lib/lessonLanguage";
import { useSettingsStore } from "../../stores/settingsStore";
import { useProfilesStore } from "../../stores/profilesStore";
import { useUiPromptStore } from "../../stores/uiPromptStore";
import { useWhiteboardStore } from "../../stores/whiteboardStore";
import {
  LessonControlPopover,
  SUBJECT_LABELS,
  type LessonControlsPatch,
} from "./LessonControls";
import { RailButton, RailDivider } from "./LessonRail";
import { useVoiceConversation } from "./useVoiceConversation";

type StarterTopic = {
  title: string;
  subject: string;
  blurb: string;
  prompt: string;
};

const STARTER_TOPICS: StarterTopic[] = [
  {
    title: "Recursion in programming",
    subject: "Computer science",
    blurb: "Functions that call themselves, base cases, and how the stack unwinds.",
    prompt:
      "Teach me recursion in programming from the basics. Show me how a function calls itself and why a base case stops it.",
  },
  {
    title: "Photosynthesis",
    subject: "Biology",
    blurb: "How plants turn light, water, and air into food.",
    prompt: "Teach me photosynthesis from the basics, step by step.",
  },
  {
    title: "Quadratic equations",
    subject: "Maths",
    blurb: "Factor, complete the square, and use the quadratic formula.",
    prompt: "Teach me how to solve quadratic equations step by step, with examples.",
  },
  {
    title: "The water cycle",
    subject: "Earth science",
    blurb: "Evaporation, condensation, precipitation, and collection.",
    prompt: "Teach me the water cycle from the basics, step by step.",
  },
  {
    title: "Newton's laws of motion",
    subject: "Physics",
    blurb: "Force, mass, acceleration, and everyday examples.",
    prompt: "Teach me Newton's three laws of motion with simple examples.",
  },
  {
    title: "Balancing chemical equations",
    subject: "Chemistry",
    blurb: "Count atoms, adjust coefficients, and check both sides.",
    prompt: "Teach me how to balance chemical equations step by step.",
  },
  {
    title: "Cell division",
    subject: "Biology",
    blurb: "Mitosis, meiosis, and why each one matters.",
    prompt: "Teach me cell division, mitosis and meiosis, from the basics.",
  },
  {
    title: "Present perfect tense",
    subject: "English",
    blurb: "When to use have and has, and how it differs from the past simple.",
    prompt: "Teach me the present perfect tense with clear examples and practice.",
  },
  {
    title: "Supply and demand",
    subject: "Economics",
    blurb: "Prices, shortages, surpluses, and market equilibrium.",
    prompt: "Teach me supply and demand from the basics, with a simple graph explanation.",
  },
  {
    title: "SQL joins",
    subject: "Computer science",
    blurb: "INNER, LEFT, RIGHT, and how tables combine.",
    prompt: "Teach me SQL joins from the basics, with small examples of each join type.",
  },
  {
    title: "Probability basics",
    subject: "Maths",
    blurb: "Outcomes, independent events, and expected value.",
    prompt: "Teach me probability from the basics, step by step, with examples.",
  },
  {
    title: "The French Revolution",
    subject: "History",
    blurb: "Causes, key events, and the ideas that outlasted it.",
    prompt: "Teach me the French Revolution: its causes, main events, and consequences.",
  },
];

export default function WelcomeBoardPage() {
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  /** Explicit lesson settings — only sent when the student actually sets them. */
  const [prefs, setPrefs] = useState<LessonControlsPatch>({});
  /** Study-link import (roadmap): inline URL entry on the board. */
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  /** Starter topics: one featured pick plus a browsable set. */
  const [showAllTopics, setShowAllTopics] = useState(false);
  /** Compact navigation for phones, where the site shell is not visible. */
  const [navOpen, setNavOpen] = useState(false);
  /** Spaced repetition (roadmap): due flashcards for the warm-up badge. */
  const [dueCards, setDueCards] = useState(0);
  /** Live persona/voice so the popover reflects saved changes immediately. */
  const savedPersona = useSettingsStore((s) => s.settings?.tutorPersona ?? "friendly");
  const savedVoice = useSettingsStore((s) => s.settings?.tutorVoice ?? "auto");
  const savedLanguage = useSettingsStore((s) => s.settings?.lessonLanguage ?? "auto");
  const voiceMode = useSettingsStore((s) => s.settings?.voiceMode ?? true);
  const updateSettings = useSettingsStore((s) => s.update);
  const settingsLoaded = useSettingsStore((s) => s.settings !== null);
  const geminiKeyConfigured = useSettingsStore((s) => s.settings?.geminiLiveApiKeyConfigured ?? true);
  const voiceInteractionMode = useUiPromptStore((s) => s.voiceInteractionMode);
  const setVoiceInteractionMode = useUiPromptStore((s) => s.setVoiceInteractionMode);
  const geminiNoticeDismissed = useUiPromptStore((s) => s.geminiNoticeDismissed);
  const dismissGeminiNotice = useUiPromptStore((s) => s.dismissGeminiNotice);
  const openGeminiKeyModal = useUiPromptStore((s) => s.openGeminiKeyModal);
  const currentProfileId = useProfilesStore((s) => s.currentProfileId);
  const profiles = useProfilesStore((s) => s.profiles);
  const profile = profiles.find((p) => p.id === currentProfileId) ?? null;
  // Active profile's defaults prefill the board knobs (multi-student roadmap):
  // each student opens the board already tuned the way they learn best.
  const effectivePersona = prefs.persona ?? profile?.defaultPersona ?? savedPersona;
  const effectiveVoice = prefs.voice ?? profile?.defaultVoice ?? savedVoice;
  const effectiveLanguage = prefs.language ?? profile?.defaultLanguage ?? savedLanguage;
  /** StrictMode mounts effects twice — never double-create a session. */
  const creatingRef = useRef(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const voice = useVoiceConversation({
    onCommit: (text) => void begin(text, undefined),
    tutorSpeaking: false,
    continuousTurns: voiceInteractionMode !== "push_to_talk",
    // Multilingual (user bug: the welcome mic always listened in English).
    // The board pill's language (explicit pick or profile default) drives STT
    // so a Hindi lesson hears Hindi from the very first word.
    language: sttLangTag(effectiveLanguage),
  });

  /** Create the session with the student's first input, then board it. */
  const begin = useCallback(
    async (text?: string, upload?: { name: string; dataUrl: string }) => {
      const trimmed = text?.trim();
      if (!trimmed && !upload) return;
      if (creatingRef.current) return;
      creatingRef.current = true;
      setError(null);
      setBusy(upload ? "Reading your file…" : "Setting up the board…");
      voice.stopListening();
      try {
        const session = await api.createSession(prefs);
        stashFirstMessage(session.id, {
          ...(trimmed ? { text: trimmed } : {}),
          ...(upload ? { upload } : {}),
          ...(Object.keys(prefs).length > 0 ? { prefs } : {}),
        });
        navigate(`/sessions/${session.id}`, { replace: true });
      } catch (err) {
        creatingRef.current = false;
        setBusy(null);
        setError(err instanceof Error ? err.message : "Could not start the session.");
      }
    },
    [navigate, voice, prefs],
  );

  const submitTyped = useCallback(() => {
    if (!typed.trim() || busy) return;
    void begin(typed);
  }, [typed, busy, begin]);

  const attachFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => void begin(undefined, { name: file.name, dataUrl: String(reader.result) });
      reader.onerror = () => setError("Could not read that file.");
      reader.readAsDataURL(file);
    },
    [begin],
  );

  // Load settings so the provider pill in the app shell is accurate, and
  // reset any prior whiteboard state when returning to the welcome board.
  useEffect(() => {
    useWhiteboardStore.getState().reset();
    void useSettingsStore.getState().load();
    // Due-flashcard badge (roadmap: SRS warm-up). Silent on failure — the
    // badge is a nicety, never a blocker for starting a lesson.
    api
      .srsDue()
      .then((r) => setDueCards(r.count))
      .catch(() => undefined);
  }, []);

  // Auto-arm hands-free voice ONLY after the user explicitly opted into
  // hands-free mode and microphone permission is granted.
  useEffect(() => {
    if (!voiceMode || !voice.supported) return;
    if (voiceInteractionMode !== "hands_free") return;
    if (typeof navigator === "undefined" || navigator.webdriver) return;
    let cancelled = false;
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (cancelled) return;
        if (status.state === "granted" && voice.phase === "idle") {
          voice.startListening();
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [voiceMode, voiceInteractionMode, voice.supported, voice.phase, voice.startListening]);

  /** Fetch a study link and start the lesson from its extracted material. */
  const importLink = useCallback(async () => {
    const url = linkUrl.trim();
    if (!url || busy) return;
    setBusy("Reading that link…");
    setError(null);
    try {
      const material = await api.importLink(url);
      setLinkOpen(false);
      setLinkUrl("");
      setUploadNote(`Loaded: ${material.title}`);
      window.setTimeout(() => setUploadNote(null), 5000);
      await begin(material.text.slice(0, 4000));
    } catch (err) {
      setBusy(null);
      setError(err instanceof Error ? err.message : "Could not import that link.");
    }
  }, [linkUrl, busy, begin]);

  const isVoiceActive = voice.phase === "listening" || voice.phase === "endpointing";

  const toggleHandsFreeMic = useCallback(() => {
    if (isVoiceActive) {
      voice.stopListening();
    } else {
      voice.startListening();
    }
  }, [isVoiceActive, voice]);

  const micButton =
    voice.supported ? (
      <button
        type="button"
        aria-label={isVoiceActive ? "Stop listening" : "Start voice"}
        title={
          voiceInteractionMode === "push_to_talk"
            ? isVoiceActive
              ? "Listening — click to stop"
              : "Click mic to talk"
            : isVoiceActive
              ? "Hands-free live — click to mute"
              : "Start hands-free voice conversation"
        }
        onClick={toggleHandsFreeMic}
        className={`flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border shadow [touch-action:manipulation] transition-colors ${
          isVoiceActive
            ? "mic-live border-[#F5B731] bg-[#F5B731] text-[#161412]"
            : "border-[#4A4238] bg-[#2B2620] text-[#F5F2EB] hover:border-[#F5B731]/60 hover:bg-[#352F27]"
        }`}
      >
        <MicIcon size={18} />
      </button>
    ) : (
      <button
        type="button"
        aria-label="Voice input is not available in this browser"
        title="Voice input needs Chrome or Edge (Web Speech API)."
        onClick={voice.startListening}
        className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#4A4238] bg-[#2B2620]/70 text-[#C4BCB0] [touch-action:manipulation] hover:bg-[#352F27]"
      >
        <MicIcon size={18} />
      </button>
    );

  return (
    <div className="lesson-stage">
      {/* The chalkboard is the whole home screen. */}
      <div className="board-green absolute inset-0" data-testid="chalkboard-surface" />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-40 flex flex-wrap items-start justify-between gap-2 p-3 sm:p-4">
        <div className="glass pointer-events-auto flex min-w-0 items-center gap-2.5 rounded-full py-1.5 pl-3 pr-3.5">
          <span className="mockup-title whitespace-nowrap text-sm sm:text-base">AI Teacher</span>
          <span className="hidden min-w-0 truncate text-xs text-ink-soft sm:inline">
            Socratic voice and chalkboard tutor
          </span>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <Link to="/subjects" className="glass-chip hidden sm:inline-flex">
            Browse
          </Link>
          <Link to="/learning" className="glass-chip hidden sm:inline-flex">
            My learning
          </Link>
          <Link to="/settings" className="glass-chip hidden md:inline-flex">
            Settings
          </Link>
          <button
            type="button"
            className="glass-chip inline-flex sm:hidden"
            aria-expanded={navOpen}
            aria-controls="welcome-nav"
            onClick={() => setNavOpen((v) => !v)}
          >
            Menu
          </button>
          <div className="glass rounded-full p-0.5">
            <LessonControlPopover
              subject={prefs.subject ?? "other"}
              gradeLevel={prefs.gradeLevel}
              helpLevel={prefs.helpLevel ?? "socratic"}
              persona={effectivePersona}
              voice={effectiveVoice}
              language={effectiveLanguage}
              updateSettings={(patch) => setPrefs((prev) => ({ ...prev, ...patch }))}
              onChange={(patch) => setPrefs((prev) => ({ ...prev, ...patch }))}
            />
          </div>
        </div>
      </header>

      {navOpen && (
        <nav
          id="welcome-nav"
          aria-label="Site navigation"
          className="glass-strong absolute right-3 top-40 z-50 grid w-60 grid-cols-2 gap-1 rounded-xl p-2 text-sm sm:hidden"
        >
          <Link to="/learning" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            My learning
          </Link>
          <Link to="/subjects" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            Subjects
          </Link>
          <Link to="/library" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            Library
          </Link>
          <Link to="/progress" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            Progress
          </Link>
          <Link to="/history" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            History
          </Link>
          <Link to="/settings" className="rounded-lg px-2.5 py-2 font-medium text-ink hover:bg-white/10" onClick={() => setNavOpen(false)}>
            Settings
          </Link>
        </nav>
      )}

      {settingsLoaded && !geminiKeyConfigured && !geminiNoticeDismissed && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-40 flex justify-center px-3 sm:top-20">
          <div className="glass-strong pointer-events-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-ink">
            <span>A Gemini key unlocks real-time Gemini Live voice.</span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openGeminiKeyModal("missing")}
                className="min-h-[32px] rounded-lg bg-[#F5B731] px-3 py-1 text-xs font-semibold text-[#0B0E14] hover:bg-[#F7C552]"
              >
                Add key
              </button>
              <button
                type="button"
                onClick={dismissGeminiNotice}
                className="min-h-[32px] rounded-lg border border-paper-grid px-2.5 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink"
              >
                Dismiss
              </button>
            </span>
          </div>
        </div>
      )}

      {uploadNote && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-40 flex justify-center px-3 sm:top-20">
          <div className="pointer-events-auto rounded-lg border border-white/15 bg-black/55 px-3 py-1.5 text-xs text-[#f0ead9] backdrop-blur-sm">
            {uploadNote}
          </div>
        </div>
      )}

      <aside className="action-rail glass" aria-label="Start a lesson">
        <RailButton
          label={isVoiceActive ? "Listening" : "Talk"}
          icon={<MicIcon size={20} />}
          onClick={toggleHandsFreeMic}
          active={isVoiceActive}
          primary
          className="hidden lg:flex"
        />
        <RailButton
          label="Upload"
          icon={<PaperclipIcon size={18} />}
          disabled={busy !== null}
          onClick={() => uploadInputRef.current?.click()}
        />
        <RailButton
          label="Link"
          icon={<LinkIcon size={18} />}
          disabled={busy !== null}
          active={linkOpen}
          onClick={() => setLinkOpen((v) => !v)}
        />
        <RailDivider />
        <RailButton
          label="Ideas"
          icon={<SparklesIcon size={18} />}
          active={showAllTopics}
          onClick={() => setShowAllTopics((v) => !v)}
        />
      </aside>

      <main className="absolute inset-0 z-10 flex items-center overflow-y-auto px-4 pb-72 pt-36 sm:px-6 sm:pt-32 lg:pb-32">
        <div className="mx-auto my-auto w-full max-w-3xl">
          <p className="chalk-font text-xs font-bold uppercase tracking-[0.24em] text-[#F5B731]">
            Welcome
          </p>
          <h1 className="chalk-font chalk-text mt-2 text-3xl font-bold leading-tight sm:text-5xl">
            What are we learning today?
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#cbd5e1] sm:text-base">
            Pick a starting point, or say it in your own words. Voice, typing, a photo, a PDF, or a
            study link all work.
          </p>
          {dueCards > 0 && (
            <p className="mt-2 text-sm font-medium text-[#FDE047]" data-testid="srs-due-badge">
              {dueCards} flashcard{dueCards === 1 ? "" : "s"} due for review. We will warm up with
              them first.
            </p>
          )}

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(showAllTopics ? STARTER_TOPICS : STARTER_TOPICS.slice(0, 4)).map((topic, index) => (
              <button
                key={topic.title}
                type="button"
                data-featured={index === 0 ? "true" : undefined}
                disabled={busy !== null}
                onClick={() => void begin(topic.prompt)}
                className="topic-card"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#F5B731]">
                  {topic.subject}
                </span>
                <span className="text-base font-semibold text-[#F8FAFC]">{topic.title}</span>
                <span className="text-xs leading-snug text-[#cbd5e1]">{topic.blurb}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowAllTopics((v) => !v)}
            aria-expanded={showAllTopics}
            className="glass-chip mt-3 inline-flex"
          >
            {showAllTopics ? "Show fewer ideas" : "More ideas"}
          </button>
        </div>
      </main>

      {isVoiceActive && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center px-3 sm:top-20">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#F5B731]/50 bg-[#161412]/90 px-3.5 py-1.5 text-xs text-[#F5F2EB] backdrop-blur-sm">
            <MicIcon size={14} className="text-[#F5B731]" />
            <span>Listening: {voice.interim || "..."}</span>
          </div>
        </div>
      )}

      <section className="chat-dock glass" aria-label="Start with your voice or a question">
        <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-ink">
          <span
            className={`h-2 w-2 rounded-full ${
              isVoiceActive ? "bg-[#F5B731]" : busy ? "bg-[#94a3b8]" : "bg-[#34d399]"
            }`}
            aria-hidden="true"
          />
          {isVoiceActive ? "Listening" : busy ? "Getting the board ready" : "Tutor is ready"}
        </div>

        <div className="mb-2 max-h-24 overflow-y-auto pr-1 text-sm leading-relaxed text-[#f1f5f9]">
          <SparklesIcon size={15} className="mr-1.5 inline-block align-[-2px] text-[#F5B731]" />
          {busy ? (
            <span className="inline-flex items-center gap-2">
              <Spinner /> {busy}
            </span>
          ) : error ? (
            <span className="text-chalk-pink">{error}</span>
          ) : voice.error ? (
            <span data-testid="voice-fallback" className="text-chalk-pink">
              {voice.error}
            </span>
          ) : voice.interim ? (
            <span className="text-chalk">{voice.interim}</span>
          ) : (
            "Hey! I'm glad you're here. What are we learning today?"
          )}
        </div>

        {voice.supported &&
          voiceInteractionMode === "unset" &&
          typeof navigator !== "undefined" &&
          !navigator.webdriver && (
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5 text-[11px] text-ink-soft">
              <span>Keep the mic live between turns?</span>
              <button
                type="button"
                onClick={() => {
                  setVoiceInteractionMode("hands_free");
                  void updateSettings({ voiceMode: true }).catch(() => undefined);
                  voice.startListening();
                }}
                className="rounded-md bg-[#F5B731] px-2 py-0.5 font-semibold text-[#161412] hover:bg-[#F7C552]"
              >
                Hands-free
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoiceInteractionMode("push_to_talk");
                  void updateSettings({ voiceMode: false }).catch(() => undefined);
                  voice.stopListening();
                }}
                className="rounded-md border border-white/15 px-2 py-0.5 font-medium text-ink-soft hover:bg-white/10 hover:text-ink"
              >
                Click to talk
              </button>
            </div>
          )}

        {linkOpen && (
          <div className="mb-2 flex items-center gap-2">
            <input
              autoFocus
              type="url"
              aria-label="Study link URL"
              placeholder="Paste a Google Classroom, Moodle, or study page link…"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void importLink();
                if (e.key === "Escape") setLinkOpen(false);
              }}
              className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-paper-grid bg-[#161412] px-3 text-sm text-ink placeholder:text-[#8E867B] outline-none focus:border-[#F5B731]"
            />
            <button
              type="button"
              disabled={!linkUrl.trim() || busy !== null}
              onClick={() => void importLink()}
              className="min-h-[40px] shrink-0 rounded-lg bg-[#F5B731] px-3 text-xs font-semibold text-[#161412] transition-colors hover:bg-[#F7C552] disabled:opacity-45"
            >
              Import
            </button>
          </div>
        )}

        <div className="answer-bar flex items-center gap-2 px-2 py-1.5">
          <span className="lg:hidden">{micButton}</span>
          <label htmlFor="answer-input" className="sr-only">
            Ask anything or say what to teach you today
          </label>
          <input
            id="answer-input"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent px-1 text-sm text-ink outline-none"
            placeholder="Ask anything…"
            value={typed}
            disabled={busy !== null}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed.trim()) submitTyped();
            }}
            autoComplete="off"
            aria-describedby="answer-hint"
          />
          <span id="answer-hint" className="sr-only">
            Press Enter to send
          </span>
          <button
            type="button"
            aria-label="Upload a photo or PDF"
            disabled={busy !== null}
            onClick={() => uploadInputRef.current?.click()}
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-white/10 hover:text-ink disabled:opacity-45"
          >
            <PaperclipIcon size={17} />
          </button>
          <button
            type="button"
            aria-label="Send"
            disabled={busy !== null || typed.trim().length === 0}
            onClick={submitTyped}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#F5B731] text-[#161412] shadow transition-colors [touch-action:manipulation] hover:bg-[#F7C552] disabled:opacity-45"
          >
            <SendIcon size={18} />
          </button>
        </div>
      </section>

      <input
        ref={uploadInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) attachFile(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}
