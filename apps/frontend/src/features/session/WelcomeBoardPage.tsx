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
import { useNavigate } from "react-router-dom";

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
import { useVoiceConversation } from "./useVoiceConversation";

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
    <div className="mockup-shell relative flex h-full min-h-0 flex-col">
      {/* Framed chalkboard — full stage without duplicate inner header */}
      <div className="chalk-frame min-h-0 flex-1">
        <div className="board-green relative flex h-full min-h-0 flex-col" data-testid="chalkboard-surface">
          <div className="flex items-center justify-end px-4 pt-3 sm:px-5 sm:pt-4">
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
          {/* Welcome chalk — the tutor's stand-up greeting, no session yet. */}
          <div className="pointer-events-none flex flex-1 flex-col items-center justify-center gap-4 px-5 pb-8 text-center sm:px-8">
            <p className="chalk-font chalk-text text-3xl font-bold sm:text-4xl">Welcome</p>
            <p className="chalk-font chalk-text text-xl font-medium text-[#E2E8F0] sm:text-2xl">
              What are we learning today?
            </p>
            <p className="max-w-md text-sm leading-relaxed text-[#CBD5E1] sm:text-base">
              Say it, type it below, upload a photo or PDF, or paste a study link.
            </p>
            {dueCards > 0 && (
              <p className="text-sm font-medium text-[#FDE047]" data-testid="srs-due-badge">
                {dueCards} flashcard{dueCards === 1 ? "" : "s"} due for review — we&apos;ll warm up
                with them first.
              </p>
            )}
          </div>

          {isVoiceActive && (
            <div className="absolute inset-x-4 top-3 z-20 flex items-center justify-center gap-2 rounded-xl border border-[#F5B731]/50 bg-[#161412]/90 px-3.5 py-2 text-center text-sm text-[#F5F2EB] backdrop-blur-sm">
              <MicIcon size={15} className="text-[#F5B731]" />
              <span>Listening: &ldquo;{voice.interim || "…"}&rdquo;</span>
            </div>
          )}
          {uploadNote && (
            <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-xl border border-paper-grid bg-[#161412]/90 px-3.5 py-2 text-xs text-ink backdrop-blur-sm">
              {uploadNote}
            </div>
          )}
        </div>
      </div>

      {/* Startup notices: Gemini API key check & conversational voice preference */}
      {settingsLoaded && !geminiKeyConfigured && !geminiNoticeDismissed && (
        <div
          role="region"
          aria-label="Gemini API key setup notice"
          className="mx-auto mt-2.5 flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5B731]/40 bg-surface px-4 py-2.5 text-xs text-ink"
        >
          <span>
            A Gemini API key is needed for Gemini Live real-time voice and chalkboard mode.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openGeminiKeyModal("missing")}
              className="min-h-[32px] rounded-lg bg-[#F5B731] px-3 py-1 text-xs font-semibold text-[#0B0E14] hover:bg-[#F7C552]"
            >
              Add Gemini key
            </button>
            <button
              type="button"
              onClick={dismissGeminiNotice}
              className="min-h-[32px] rounded-lg border border-paper-grid px-2.5 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {voice.supported &&
        voiceInteractionMode === "unset" &&
        typeof navigator !== "undefined" &&
        !navigator.webdriver && (
          <div
            role="region"
            aria-label="Voice conversation preference"
            className="mx-auto mt-2 flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-paper-grid bg-surface px-4 py-2.5 text-xs text-ink"
          >
            <span>
              Keep the mic live continuously for natural hands-free conversation, or click the mic each turn?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setVoiceInteractionMode("hands_free");
                  void updateSettings({ voiceMode: true }).catch(() => undefined);
                  voice.startListening();
                }}
                className="min-h-[32px] rounded-lg bg-[#F5B731] px-3 py-1 text-xs font-semibold text-[#0B0E14] hover:bg-[#F7C552]"
              >
                Yes, hands-free voice
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoiceInteractionMode("push_to_talk");
                  void updateSettings({ voiceMode: false }).catch(() => undefined);
                  voice.stopListening();
                }}
                className="min-h-[32px] rounded-lg border border-paper-grid px-2.5 py-1 text-xs text-ink-soft hover:bg-white/10 hover:text-ink"
              >
                No, click mic to talk
              </button>
            </div>
          </div>
        )}

      {/* Conversational answer bar — the only way in, exactly like a lesson. */}
      <div className="shrink-0 px-3 pt-3 sm:px-5">
        <div className="answer-bar mx-auto flex max-w-4xl items-center gap-2 px-2.5 py-2">
          {micButton}
          <label htmlFor="answer-input" className="sr-only">
            Ask anything or say what to teach you today
          </label>
          <input
            id="answer-input"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent px-2 text-sm text-ink outline-none"
            placeholder="Ask anything — or say what to teach you today…"
            value={typed}
            disabled={busy !== null}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed.trim()) submitTyped();
            }}
            autoComplete="off"
            aria-describedby="answer-hint"
          />
          <span id="answer-hint" className="sr-only">Press Enter to send</span>
          <button
            type="button"
            aria-label="Send"
            disabled={busy !== null || typed.trim().length === 0}
            onClick={submitTyped}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#F5B731] text-[#161412] shadow transition-colors [touch-action:manipulation] hover:bg-[#F7C552] disabled:opacity-45"
          >
            <SendIcon size={18} />
          </button>
          <button
            type="button"
            aria-label="Upload a photo or PDF"
            disabled={busy !== null}
            onClick={() => uploadInputRef.current?.click()}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#4A4238] bg-[#2B2620] text-[#F5F2EB] shadow transition-colors [touch-action:manipulation] hover:border-[#F5B731]/60 hover:bg-[#352F27] disabled:opacity-45"
          >
            <PaperclipIcon size={18} />
          </button>
          <button
            type="button"
            aria-label="Import a study link"
            title="Import from Google Classroom, Moodle, or any study page"
            disabled={busy !== null}
            onClick={() => setLinkOpen((v) => !v)}
            className={`flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border shadow transition-colors [touch-action:manipulation] disabled:opacity-45 ${
              linkOpen
                ? "border-[#F5B731] bg-[#F5B731] text-[#161412]"
                : "border-[#4A4238] bg-[#2B2620] text-[#F5F2EB] hover:border-[#F5B731]/60 hover:bg-[#352F27]"
            }`}
          >
            <LinkIcon size={18} />
          </button>
        </div>
        {linkOpen && (
          <div className="mx-auto mt-2 flex max-w-4xl items-center gap-2">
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
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-paper-grid bg-[#161412] px-3.5 text-sm text-ink placeholder:text-[#8E867B] outline-none focus:border-[#F5B731]"
            />
            <button
              type="button"
              disabled={!linkUrl.trim() || busy !== null}
              onClick={() => void importLink()}
              className="min-h-[44px] shrink-0 rounded-xl bg-[#F5B731] px-4 text-sm font-semibold text-[#161412] transition-colors hover:bg-[#F7C552] disabled:opacity-45"
            >
              Import
            </button>
          </div>
        )}
      </div>

      {/* Tutor speech bubble: greeting is local, voice errors surface here. */}
      <div className="shrink-0 px-3 pb-4 pt-2.5 sm:px-5">
        <div className="speech-bubble mx-auto flex max-w-4xl items-start gap-2.5 px-4 py-3 text-sm">
          <SparklesIcon size={16} className="mt-0.5 text-[#F5B731]" />
          <div className="min-w-0 flex-1">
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
              `You: ${voice.interim}`
            ) : (
              "Hey! I'm so glad you're here. What are we learning today?"
            )}
          </div>
        </div>
      </div>

      {/* Hidden file input: images + PDFs. */}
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
