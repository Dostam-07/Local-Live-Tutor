/**
 * Workspace (ADR-0005 + ADR-0006): the chalkboard IS the lesson, and the
 * lesson is a conversation.
 *
 * Flow: the student lands, the tutor greets ("What are we learning today?"),
 * the student answers by voice or the always-on conversational bar — even
 * mid-explanation questions are welcome. Study material can arrive at any
 * time via the Upload orb (photo or PDF). After teaching, the tutor quizzes
 * (marks, XP) and deals flashcards. Download exports the complete lesson.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type {
  DocumentSummary,
  LessonLanguage,
  LessonControlState,
  TeachBackAssessment,
  LessonReflection,
  TeachingStyle,
  ExplanationLevel,
  Message,
  QualityReport,
  Session,
  StudyStats,
  WhiteboardOperation,
} from "@local-live-tutor/shared";
import { BADGES, buildActivityChecklist, detectLessonLanguage } from "@local-live-tutor/shared";

import { Banner, Spinner } from "../../components/ui";
import {
  BookOpenIcon,
  CheckCircleIcon,
  DownloadIcon,
  EraserIcon,
  FileTextIcon,
  KeyboardIcon,
  LayersIcon,
  LightbulbIcon,
  MessageSquareIcon,
  MicIcon,
  PaperclipIcon,
  PenToolIcon,
  SendIcon,
  SparklesIcon,
  ZapIcon,
} from "../../components/Icons";
import { api } from "../../lib/api";
import { consumeFirstMessage, type FirstInput } from "../../lib/firstMessage";
import { primeVoices, type TutorVoicePref } from "../../lib/tutorVoice";
import { sttLangTag } from "../../lib/lessonLanguage";
import { LiveSpeechExtractor } from "../../lib/liveSpeech";
import { SpeechQueue } from "../../lib/speechQueue";
import { StreamingAudioPlayer } from "../../lib/streamingAudioPlayer";
import { InactivityTimer, pickNudge } from "../../lib/inactivityNudge";
import { streamDialogueTurn } from "../../lib/dialogueClient";
import { streamLessonOpener, streamRecap } from "../../lib/sse";
import { ClientLatencyTracker, recordClientLatency } from "../../lib/latencyMetrics";
import { useSettingsStore } from "../../stores/settingsStore";
import { isGeminiKeyError, useUiPromptStore } from "../../stores/uiPromptStore";
import { useWhiteboardStore } from "../../stores/whiteboardStore";
import { CHALK_STEP_MS, scheduleChalkOps, runChalkSequence } from "../whiteboard/chalkSequencer";
import { setBoardLanguage } from "../whiteboard/opsBridge";
import { WhiteboardPanel } from "../whiteboard/WhiteboardPanel";
import { LessonControlPopover } from "./LessonControls";
import { RailButton, RailDivider } from "./LessonRail";
import { ProblemSetupOverlay } from "./ProblemSetupOverlay";
import { TranscriptDrawer, type ChatEntry } from "./TranscriptDrawer";
import { FeedbackPrompt } from "./FeedbackPrompt";
import { PushToTalkButton } from "./PushToTalkButton";
import { FlashcardsModal } from "./FlashcardsModal";
import { HandwritingModal } from "./HandwritingModal";
import { WritingCoachPanel } from "../writing/WritingCoachPanel";
import { ExercisePanel } from "../exercises/ExercisePanel";
import { ActivitySurface } from "../activities/ActivitySurface";
import { ActivityProgressTracker, type DocumentActivity, type ActivityChecklist } from "./ActivityProgressTracker";
import { useVoiceConversation } from "./useVoiceConversation";

export default function WorkspacePage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [started, setStarted] = useState(false); // greeting delivered
  const [material, setMaterial] = useState<string | null>(null); // confirmed topic/material
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Optional feedback prompt on New-session exit (personalization, spec §1). */
  const [exitFeedbackOpen, setExitFeedbackOpen] = useState(false);
  /** A real lesson = at least one tutor turn (greeting or teaching). */
  const hasRealLesson = entries.length > 0;
  const [tutorSpeaking, setTutorSpeaking] = useState(false);
  const [caption, setCaption] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [typed, setTyped] = useState("");
  const [xpToast, setXpToast] = useState<number | null>(null);
  const [flashcards, setFlashcards] = useState<Array<{ front: string; back: string }> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const [greetingDelivered, setGreetingDelivered] = useState(false);
  /** End-of-lesson ritual (ADR-0009): streaming + post-download-CTA states. */
  const [recapping, setRecapping] = useState(false);
  const [ritualDone, setRitualDone] = useState(false);
  /** Encouragement note: ONLY on a hint or after a correct answer (user spec). */
  const [note, setNote] = useState<{ title: string; body: string } | null>(null);
  /** Cumulative study stats + level-up celebration (ADR-0007). */
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const [badgeToast, setBadgeToast] = useState<string | null>(null);
  /** A posed quiz awaiting the student's answer (multiple-choice or spoken). */
  const [activeQuiz, setActiveQuiz] = useState<{
    question: string;
    choices?: string[];
  } | null>(null);
  /** Handwriting practice (roadmap): prompt + modal visibility. */
  const [handwriting, setHandwriting] = useState<string | null>(null);
  /** Document activities from uploaded worksheet/document. */
  const [activities, setActivities] = useState<DocumentActivity[]>([]);
  const [activityChecklist, setActivityChecklist] = useState<ActivityChecklist | null>(null);
  const [documentSummary, setDocumentSummary] = useState<DocumentSummary | undefined>();
  const [activityTrackerOpen, setActivityTrackerOpen] = useState(false);
  /** Writing assistance mode (explanations, never rewrites). */
  const [writingOpen, setWritingOpen] = useState(false);
  /** Interactive practice (draggable diagrams, manipulable math, scenarios). */
  const [practiceOpen, setPracticeOpen] = useState(false);
  /** Latest eleven-point quality report from the backend gate. */
  const [qualityReport, setQualityReport] = useState<QualityReport | null>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  // On a phone the tutor panel starts collapsed so the lesson keeps the screen.
  // Collapsed by default only where the screen is small; a laptop has room.
  const [dockCollapsed, setDockCollapsed] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 1024 : false,
  );
  /** Phase 3: the teaching move the engine chose for the last turn. */
  const [teachingMove, setTeachingMove] = useState<{
    strategy: string;
    rung?: string;
    hintLevel?: number;
    /** Phase 9: the explanation approach the engine chose. */
    approach?: string;
    /** Phase 9: the reflection verdict on the previous teaching move. */
    reflection?: LessonReflection;
  } | null>(null);
  /** Phase 7: the activity a reload resumes at (1-based), from the plan. */
  const [resumeAt, setResumeAt] = useState<number | undefined>(undefined);
  /** Phase 10: the depth in force (the engine infers one when none is selected). */
  const [levelInForce, setLevelInForce] = useState<{
    effective: ExplanationLevel;
    inferred: boolean;
    reason: string;
  } | null>(null);
  /** Phase 10: a teaching style the server thinks is worth offering. */
  const [styleSuggestion, setStyleSuggestion] = useState<TeachingStyle | undefined>(undefined);
  /** Phase 11: the understanding check waiting for an answer, if any. */
  const [pendingCheck, setPendingCheck] = useState<{ level: string; ask: string } | undefined>(
    undefined,
  );
  /** Phase 12: the earlier concept the tutor is working on first. */
  const [prerequisiteFocus, setPrerequisiteFocus] = useState<string | undefined>(undefined);
  /** Phase 15: pause / detour / return, and the curiosity trail. */
  const [lessonControl, setLessonControl] = useState<LessonControlState | undefined>(undefined);
  /** Phase 16: the six-axis assessment of the student's own explanation. */
  const [teachBack, setTeachBack] = useState<TeachBackAssessment | undefined>(undefined);
  /** Phase 17: a seeded cross-subject connection for the open concept. */
  const [connection, setConnection] = useState<
    { from: string; to: string; subject: string; why: string } | undefined
  >(undefined);
  /**
   * Student-inactivity nudge (user spec: patient human tutor, not a timeout).
   * `nudgeFired` marks that the CURRENT nudge was delivered (re-set by any
   * interaction); unanswered counting drives the escalation ladder, and each
   * subsequent check-in waits twice as long. `interactionTick` bumps on
   * every meaningful student action, restarting the countdown.
   */
  const [nudgeFired, setNudgeFired] = useState(false);
  const [interactionTick, setInteractionTick] = useState(0);
  /** The gentle check-in text, visible until the student interacts. */
  const [nudge, setNudge] = useState<string | null>(null);
  /** Consecutive nudges the student hasn't answered (drives escalation). */
  const [unansweredNudges, setUnansweredNudges] = useState(0);
  /** True while the student is actively drawing on the board (pen down). */
  const [drawingOnBoard, setDrawingOnBoard] = useState(false);
  /**
   * Engagement tracking (parent view: quiet/resume patterns per subject).
   * `quietSinceRef` marks when the tutor started waiting; on each nudge we
   * record the quiet spell (subject + escalation rung), on the student's
   * return we record the resume (typed/spoke/tapped + total gap).
   */
  const quietSinceRef = useRef<number | null>(null);
  const lastNudgeAtRef = useRef<number | null>(null);

  const loadSessionBoard = useWhiteboardStore((s) => s.loadSession);
  const appendServerOps = useWhiteboardStore((s) => s.appendServerOps);
  const autoSpeak = useSettingsStore((s) => s.settings?.autoSpeak ?? false);
  const voiceMode = useSettingsStore((s) => s.settings?.voiceMode ?? false);
  const sttProvider = useSettingsStore((s) => s.settings?.sttProvider ?? "browser");
  const dialogueMode = useSettingsStore((s) => s.settings?.dialogueMode ?? "local_cascade");
  const speakingRate = useSettingsStore((s) => s.settings?.speakingRate ?? 0.94);
  const voiceAccent = useSettingsStore((s) => s.settings?.voiceAccent ?? "");
  // Refs, so speech callbacks stay stable while the setting still applies.
  const speakingRateRef = useRef(speakingRate);
  const voiceAccentRef = useRef(voiceAccent);
  speakingRateRef.current = speakingRate;
  voiceAccentRef.current = voiceAccent;
  const geminiKeyConfigured = useSettingsStore((s) => s.settings?.geminiLiveApiKeyConfigured ?? true);
  const voiceInteractionMode = useUiPromptStore((s) => s.voiceInteractionMode);
  const setVoiceInteractionMode = useUiPromptStore((s) => s.setVoiceInteractionMode);
  const openGeminiKeyModal = useUiPromptStore((s) => s.openGeminiKeyModal);
  const appVoice = useSettingsStore((s) => s.settings?.tutorVoice ?? "auto");
  const appPersona = useSettingsStore((s) => s.settings?.tutorPersona ?? "friendly");
  const appLanguage = useSettingsStore((s) => s.settings?.lessonLanguage ?? "auto");
  /** Quiet check-in knob (settings): seconds of silence before a gentle nudge; 0 = off. */
  const nudgeTimeoutSeconds = useSettingsStore((s) => s.settings?.nudgeTimeoutSeconds ?? 120);

  // Per-session persona & voice memory (roadmap): how THIS lesson is taught
  // rides on the session row — set via the board pill, saved with the lesson,
  // and restored automatically when the student reopens it. Falls back to
  // the app-wide settings for older sessions that never saved a snapshot.
  const tutorPersona = session?.persona ?? appPersona;
  const tutorVoicePref = session?.voice ?? appVoice;
  const lessonLanguage = session?.language ?? appLanguage;
  // The spoken language for the CURRENT turn. Auto lessons detect it from the
  // student's message so the very first Hindi reply is voiced in Hindi, not
  // only after the backend has persisted the session language.
  const speechLanguageRef = useRef<LessonLanguage>(lessonLanguage);
  speechLanguageRef.current = lessonLanguage;

  // RTL board layout (roadmap: right-to-left chalk flow for Arabic/Hebrew):
  // the renderer mirrors the chalk column whenever the lesson language pins
  // an RTL script. Applies to session loads AND live pill changes.
  useEffect(() => {
    setBoardLanguage(session?.language ?? appLanguage);
  }, [session?.language, appLanguage]);

  const knownOpIdsRef = useRef<Set<string>>(new Set());
  const ttsStopRef = useRef<() => void>(() => undefined);
  const activeTurnAbortRef = useRef<AbortController | null>(null);
  /** Fire-time learning context for the inactivity nudge (quiz vs stuck vs waiting). */
  const nudgeContextRef = useRef<"quiz" | "explained" | "stuck" | "waiting">("waiting");
  const inactivityTimerRef = useRef<InactivityTimer | null>(null);
  if (!inactivityTimerRef.current) inactivityTimerRef.current = new InactivityTimer();
  const entriesRef = useRef<ChatEntry[]>([]);
  entriesRef.current = entries;
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const noteTimerRef = useRef<number | undefined>(undefined);
  const hintCountRef = useRef(0);
  const levelRef = useRef(1);

  /**
   * Show the sticky note on a hint or a correct answer; auto-hide after 8s.
   * Escalating variants (user spec): correct answers streak up, and repeated
   * hints rotate warmer messages so it never feels like a broken record.
   */
  const showEncouragement = useCallback(
    (m: Message, stats?: StudyStats) => {
      const isHint = m.responseType === "hint";
      const correct = m.quizGrading?.correct === true;
      if (!isHint && !correct) return;
      if (correct) {
        const streak = stats?.answerStreak ?? 1;
        const title =
          streak >= 5
            ? "UNSTOPPABLE!"
            : streak >= 3
              ? "On fire!"
              : "You're doing great!";
        const body =
          streak >= 5
            ? `Five in a row: ${streak} streak. Keep the momentum going.`
            : streak >= 3
              ? `${streak} correct in a row. Small steps lead to big understanding.`
              : "Exactly right — small steps lead to big understanding.";
        setNote({ title, body });
      } else {
        hintCountRef.current += 1;
        const n = hintCountRef.current;
        const title =
          n >= 3 ? "Every expert was once stuck" : n === 2 ? "You are close now" : "Keep going!";
        const body =
          n >= 3
            ? "Asking for a hint is a power move. That is how learning works."
            : n === 2
              ? "One more nudge and it will click."
              : "Small steps lead to big understanding.";
        setNote({ title, body });
      }
      if (noteTimerRef.current !== undefined) window.clearTimeout(noteTimerRef.current);
      noteTimerRef.current = window.setTimeout(() => setNote(null), 8000);
    },
    [],
  );

  useEffect(
    () => () => {
      if (noteTimerRef.current !== undefined) window.clearTimeout(noteTimerRef.current);
    },
    [],
  );

  const refreshMessages = useCallback(async (): Promise<ChatEntry[]> => {
    if (!sessionId) return [];
    const messages = await api.listMessages(sessionId);
    const next = messages.map((message) => ({ message }));
    setEntries(next);
    entriesRef.current = next;
    return next;
  }, [sessionId]);

  const applySession = useCallback((next: Session | undefined | null) => {
    if (next) setSession(next);
  }, []);

  /** Late-bound greeting trigger; the load effect runs before openLesson exists. */
  const greetingRef = useRef<() => void>(() => undefined);
  /** First-input handoff from the welcome board (text or upload), if any. */
  const firstInputRef = useRef<FirstInput | null>(null);
  const lastResetSessionIdRef = useRef<string | null>(null);
  /** Late-bound runners for the handoff (sendTurn/upload live further down). */
  const handoffRunnersRef = useRef<{
    sendText: (text: string) => void;
    sendUpload: (upload: { name: string; dataUrl: string }) => void;
  }>({ sendText: () => undefined, sendUpload: () => undefined });

  // Load settings (persona/voice) and warm the TTS voice list early —
  // Chrome populates speechSynthesis.getVoices() asynchronously.
  useEffect(() => {
    void useSettingsStore.getState().load();
    primeVoices();
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    // Reset all UI state and chalkboard state when entering a different session
    // so a new lesson never starts showing an older session's board or caption.
    if (lastResetSessionIdRef.current !== sessionId) {
      lastResetSessionIdRef.current = sessionId;
      useWhiteboardStore.getState().reset();
      knownOpIdsRef.current.clear();
      firstInputRef.current = null;
      setSession(null);
      setLoadError(null);
      setMaterial(null);
      setEntries([]);
      entriesRef.current = [];
      setCaption(null);
      setStarted(false);
      setGreetingDelivered(false);
      setActiveQuiz(null);
      setFlashcards(null);
      setRitualDone(false);
      setNudge(null);
      setUnansweredNudges(0);
      setNote(null);
    }
    void (async () => {
      try {
        const loaded = await api.getSession(sessionId);
        if (cancelled) return;
        setSession(loaded);
        // Phase 7: read the plan once on load so the worksheet tracker can
        // mark the resume point before the student sends anything.
        // Phase 9: the same read restores the teaching move and the reflection
        // verdict, so a reopened lesson still shows what was already tried.
        void api
          .getLesson(sessionId)
          .then(({ lesson, reflection, explanationLevel, styleSuggestion: suggestion, verification, prerequisite, control, teachBack: assessment, connection: link }) => {
            if (cancelled) return;
            setPrerequisiteFocus(prerequisite?.concept);
            setLessonControl(control);
            if (assessment) setTeachBack(assessment);
            setConnection(link ?? undefined);
            setResumeAt(lesson.resumeAt);
            setPendingCheck(
              verification ? { level: verification.level, ask: verification.ask } : undefined,
            );
            if (explanationLevel) {
              setLevelInForce({
                effective: explanationLevel.effective,
                inferred: explanationLevel.inferred,
                reason: explanationLevel.reason,
              });
            }
            setStyleSuggestion(suggestion);
            setTeachingMove({
              strategy: lesson.state.strategy,
              rung: lesson.state.assistanceRung,
              approach: lesson.state.approach,
              reflection,
            });
          })
          .catch(() => undefined);
        setMaterial(loaded.extractedProblem ?? null);
        await loadSessionBoard(sessionId);
        knownOpIdsRef.current = new Set(
          useWhiteboardStore.getState().ops.map((op) => op.id),
        );
        const loadedEntries = await refreshMessages();
        const lastTutor = [...loadedEntries].reverse().find((e) => e.message.role === "tutor");
        if (lastTutor) setCaption(lastTutor.message.content);
        // Confirmation gate (ADR-0008): material with NO tutor turn yet means
        // the student never confirmed it (e.g. photo attached pre-session) —
        // keep the overlay up. Material + conversation = already confirmed.
        const hasConversation = Boolean(lastTutor);
        setStarted(Boolean(loaded.extractedProblem) && hasConversation);
        // Cumulative stats for the XP pill (level, streak, badges — ADR-0007).
        api.getStats().then((s) => { if (!cancelled) { setStats(s); levelRef.current = Math.floor(s.totalXp / 50) + 1; } }).catch(() => undefined);
        // Greeting-first (ADR-0006): a fresh session's tutor opens with
        // "What are we learning today?" — but the welcome board already did
        // that for free. If the student arrived carrying their first input,
        // THAT starts the lesson instead of a redundant greeting: text runs
        // as turn one; an upload flows through the confirmation gate
        // (ADR-0008) exactly like a photo-primed session. Sessions with
        // unconfirmed material and no handoff wait on the overlay.
        const handoff = consumeFirstMessage(sessionId);
        if (handoff) firstInputRef.current = handoff;
        if (!cancelled && !lastTutor) {
          const pending = firstInputRef.current;
          if (pending?.prefs) {
            // Explicit lesson settings from the welcome board apply before
            // turn one, so the very first teaching answer respects them.
            void api.updateSession(sessionId, pending.prefs).then(applySession).catch(() => undefined);
          }
          if (pending?.text) {
            firstInputRef.current = null;
            handoffRunnersRef.current.sendText(pending.text);
          } else if (pending?.upload) {
            firstInputRef.current = null;
            handoffRunnersRef.current.sendUpload(pending.upload);
          } else if (!loaded.extractedProblem) {
            greetingRef.current();
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load the session.");
        }
      }
    })();
    return () => {
      cancelled = true;
      useWhiteboardStore.getState().reset();
    };
  }, [sessionId, loadSessionBoard, refreshMessages]);

  /** Speaks text aloud through SpeechQueue (streaming local/cloud TTS + fallback). */
  const speakTutor = useCallback(
    (text: string) => {
      if (!autoSpeak || !text.trim()) return;
      liveSpeechRef.current?.stop();
      nativeAudioPlayerRef.current?.stop();
      const queue = new SpeechQueue({
        language: speechLanguageRef.current,
        voicePref: tutorVoicePref,
        rate: speakingRateRef.current,
        accent: voiceAccentRef.current,
        onSpeakingChange: setTutorSpeaking,
      });
      liveSpeechRef.current = queue;
      ttsStopRef.current = () => {
        queue.stop();
        nativeAudioPlayerRef.current?.stop();
        setTutorSpeaking(false);
      };
      queue.enqueue([text]);
    },
    [autoSpeak, tutorVoicePref],
  );

  const stopSpeaking = useCallback(() => {
    ttsStopRef.current();
    liveSpeechRef.current?.stop();
    nativeAudioPlayerRef.current?.stop();
    setTutorSpeaking(false);
  }, []);

  const cancelActiveTurn = useCallback(() => {
    stopSpeaking();
    if (activeTurnAbortRef.current) {
      activeTurnAbortRef.current.abort();
      activeTurnAbortRef.current = null;
    }
    if (sessionId) {
      void fetch(`/api/runtime/sessions/${sessionId}/cancel`, { method: "POST" }).catch(() => undefined);
    }
  }, [sessionId, stopSpeaking]);

  /**
   * Live speech (streaming sentences + native PCM16 audio playback).
   */
  const liveSpeechRef = useRef<SpeechQueue | null>(null);
  const nativeAudioPlayerRef = useRef<StreamingAudioPlayer | null>(null);
  if (!nativeAudioPlayerRef.current && typeof window !== "undefined") {
    nativeAudioPlayerRef.current = new StreamingAudioPlayer((playing) => {
      setTutorSpeaking(playing);
      if (playing) activeLatencyRef.current?.markFirstAudio();
    });
  }
  const liveExtractorRef = useRef<LiveSpeechExtractor | null>(null);
  const activeLatencyRef = useRef<ClientLatencyTracker | null>(null);
  const beginLiveSpeech = useCallback(() => {
    liveSpeechRef.current?.stop();
    nativeAudioPlayerRef.current?.stop();
    if (!autoSpeak) {
      liveSpeechRef.current = null;
      liveExtractorRef.current = null;
      return;
    }
    liveSpeechRef.current = new SpeechQueue({
      language: speechLanguageRef.current,
      voicePref: tutorVoicePref,
      rate: speakingRateRef.current,
      accent: voiceAccentRef.current,
      onSpeakingChange: (speaking) => {
        setTutorSpeaking(speaking);
        if (speaking) activeLatencyRef.current?.markFirstAudio();
      },
    });
    liveExtractorRef.current = new LiveSpeechExtractor("message");
  }, [autoSpeak, tutorVoicePref]);
  const speakStreamDelta = useCallback((raw: string) => {
    const queue = liveSpeechRef.current;
    const extractor = liveExtractorRef.current;
    if (!queue || !extractor) return;
    const sentences = extractor.push(raw);
    if (sentences.length > 0) {
      queue.enqueue(sentences);
      // Live caption tracks exactly what is being said/queued.
      setCaption(extractor.spoken);
    }
  }, []);
  const endLiveSpeech = useCallback(() => {
    const queue = liveSpeechRef.current;
    const extractor = liveExtractorRef.current;
    if (!queue || !extractor) return;
    const rest = extractor.flush();
    if (rest) {
      queue.enqueue([rest]);
      setCaption(extractor.spoken);
    }
    liveExtractorRef.current = null;
  }, []);

  /** Chalk-in the ops from a completed turn, staggered to feel like writing. */
  const revealChalkOps = useCallback(
    (ops: WhiteboardOperation[]) => {
      if (ops.length === 0) return;
      const fresh = ops.filter((op) => !knownOpIdsRef.current.has(op.id));
      if (fresh.length === 0) return;
      const existing = useWhiteboardStore.getState().ops;
      const claimedRows: number[] = [
        ...existing
          .filter((op) => op.type === "write")
          .map((op) => Number(op.payload.y ?? 0)),
      ];
      const spaced = fresh.map((op) => {
        if (op.type !== "write") return op;
        let y = Math.max(Number(op.payload.y ?? 0), 150);
        const x = Number(op.payload.x ?? 0);
        while (
          claimedRows.some((cy) => Math.abs(cy - y) < 70) ||
          existing.some(
            (prev) =>
              prev.type === "write" &&
              Math.abs(Number(prev.payload.y ?? 0) - y) < 70,
          )
        ) {
          y += 80;
          if (y > 900) y = 40;
        }
        claimedRows.push(y);
        return { ...op, payload: { ...op.payload, y } };
      });
      // Reveal ops ONE per beat: each op lands in the store only when its
      // delay fires, so the panel applies them like real sequential writing
      // (appending them all at once would collapse the stagger).
      runChalkSequence(
        scheduleChalkOps(spaced, CHALK_STEP_MS),
        (op) => {
          knownOpIdsRef.current.add(op.id);
          appendServerOps([op]);
        },
      );
    },
    [appendServerOps],
  );

  /** Adopt fresh stats; celebrate level-ups and new badges (ADR-0007). */
  const absorbStats = useCallback((next?: StudyStats, newBadges?: string[]) => {
    if (!next) return;
    setStats(next);
    const nextLevel = Math.floor(next.totalXp / 50) + 1;
    if (nextLevel > levelRef.current) {
      levelRef.current = nextLevel;
      setLevelUp(nextLevel);
      window.setTimeout(() => setLevelUp(null), 4000);
    }
    const firstBadge = newBadges?.[0];
    if (firstBadge) {
      const info = BADGES.find((b) => b.id === firstBadge);
      if (info) {
        setBadgeToast(`${info.icon} Badge unlocked: ${info.label}`);
        window.setTimeout(() => setBadgeToast(null), 5000);
      }
    }
  }, []);

  const absorbTurn = useCallback(
    (result: {
      tutorMessage: Message;
      session?: Session;
      xpAwarded?: number;
      stats?: StudyStats;
      newBadges?: string[];
      /** Ten-point pre-response quality report from the backend. */
      quality?: QualityReport;
      /** Phase 16: the six-axis assessment of the student's explanation. */
      teachBack?: TeachBackAssessment;
      /** Live speech already spoke this turn mid-stream (pengi mode). */
      spokenLive?: boolean;
      lesson?: {
        state: { strategy: string; assistanceRung?: string; approach?: string };
        current?: { id: string };
        /** Phase 7: 1-based position a reload resumes at. */
        resumeAt?: number;
      };
    }) => {
      if (result.quality) setQualityReport(result.quality);
      if (result.teachBack) setTeachBack(result.teachBack);
      if (result.lesson) {
        setTeachingMove({
          strategy: result.lesson.state.strategy,
          rung: result.lesson.state.assistanceRung,
          approach: result.lesson.state.approach,
        });
        setResumeAt(result.lesson.resumeAt);
      } else if (sessionId) {
        // Streaming completion payloads do not carry the plan; read it once per
        // turn so the move chip reflects the engine, not the model's prose.
        void api
          .getLesson(sessionId)
          .then(({ lesson, reflection, explanationLevel, styleSuggestion: suggestion, verification, prerequisite }) => {
            setPrerequisiteFocus(prerequisite?.concept);
            setPendingCheck(
              verification ? { level: verification.level, ask: verification.ask } : undefined,
            );
            setTeachingMove({
              strategy: lesson.state.strategy,
              rung: lesson.state.assistanceRung,
              approach: lesson.state.approach,
              reflection,
            });
            setResumeAt(lesson.resumeAt);
            if (explanationLevel) {
              setLevelInForce({
                effective: explanationLevel.effective,
                inferred: explanationLevel.inferred,
                reason: explanationLevel.reason,
              });
            }
            setStyleSuggestion(suggestion);
          })
          .catch(() => undefined);
      }
      // Quiz lifecycle: a posed question lights up the interactive answer
      // card (buttons for choices, mic-ready for open questions); a grading
      // clears it. Spoken quizzes are read aloud: the question AND, when
      // present, the choices are appended so TTS speaks them too.
      let spoken = result.tutorMessage.content;
      // The quiet check-in reads the room: what it says depends on what the
      // tutor just did (posed a quiz / explained / simply waiting).
      nudgeContextRef.current = result.tutorMessage.quiz
        ? "quiz"
        : result.tutorMessage.responseType === "hint" || result.tutorMessage.responseType === "partial_step" || result.tutorMessage.responseType === "diagnostic"
          ? "explained"
          : "waiting";
      if (result.tutorMessage.quiz) {
        setActiveQuiz(result.tutorMessage.quiz);
        const q = result.tutorMessage.quiz;
        if (q.choices?.length) {
          spoken = `${spoken} Your options: ${q.choices.join(", ")}.`;
          // The choices were never in the streamed sentence flow — speak them.
          if (result.spokenLive) {
            liveSpeechRef.current?.enqueue([`Your options: ${q.choices.join(", ")}.`]);
          }
        }
      } else if (result.tutorMessage.quizGrading) {
        setActiveQuiz(null);
      }
      setCaption(spoken);
      // Live speech already spoke the streamed sentences — do NOT restart the
      // whole reply from the top (that is the old, laggy behavior).
      if (!result.spokenLive) {
        speakTutor(spoken);
      }
      showEncouragement(result.tutorMessage, result.stats);
      applySession(result.session);
      absorbStats(result.stats, result.newBadges);
      // Any completed tutor turn means the lesson conversation is live — the
      // answer bar and lesson orbs unlock (the welcome board's handoff turn
      // skips openLesson, so this is what flips the gate for it).
      setGreetingDelivered(true);
      setStarted((prev) => prev || Boolean(result.tutorMessage));
      if (result.tutorMessage.flashcards?.length) {
        setFlashcards(result.tutorMessage.flashcards);
      }
      if (result.xpAwarded) {
        setXpToast(result.xpAwarded);
        window.setTimeout(() => setXpToast(null), 3500);
      }
      void loadSessionBoard(sessionId ?? "").then(() => {
        const ops = useWhiteboardStore.getState().ops;
        const fresh = ops.filter((op) => !knownOpIdsRef.current.has(op.id));
        revealChalkOps(fresh);
        if (activeLatencyRef.current) {
          activeLatencyRef.current.markBoardApplied();
          recordClientLatency(activeLatencyRef.current.snapshot());
          activeLatencyRef.current = null;
        }
      });
    },
    [speakTutor, showEncouragement, applySession, absorbStats, loadSessionBoard, sessionId, revealChalkOps],
  );

  /**
   * The quiet check-in (user spec): armed ONLY while the tutor is waiting on
   * the student — never while generating, speaking, recapping, or when the
   * lesson is over. Any meaningful student interaction (typing, speaking,
   * sending, answering a quiz, touching the board) restarts the countdown
   * and resets the escalation ladder. Unanswered nudges climb the ladder
   * (space → hint offer → smaller-sub-step offer) with a doubled wait each
   * time — patient, never nagging.
   */
  useEffect(() => {
    const timer = inactivityTimerRef.current;
    if (!timer) return;
    const lessonLive = started || greetingDelivered; // fresh greeting OR reopened lesson
    // Smart quiet-detection (user spec): the pen moving on the board or the
    // handwriting modal being open IS engagement — the timer pauses entirely
    // (it re-arms fresh when the drawing stops, so no nudge fires mid-stroke).
    const waitingOnStudent =
      lessonLive &&
      !thinking &&
      !tutorSpeaking &&
      !recapping &&
      !ritualDone &&
      !uploading &&
      !drawingOnBoard &&
      handwriting === null;
    if (!waitingOnStudent || nudgeTimeoutSeconds <= 0) {
      timer.cancel();
      quietSinceRef.current = null;
      return;
    }
    // The quiet clock starts when the tutor first starts waiting (and is NOT
    // restarted by nudges — quietSeconds measures the student's silence).
    quietSinceRef.current ??= Date.now();
    // Escalation ladder (user spec: distinguish thinking from stuck): after a
    // nudge goes unanswered the tutor checks in AGAIN — slower each time
    // (double the window, capped) — with a climbing ladder: space → hint
    // offer → smaller-sub-step offer. A human tutor doesn't nag on a fixed
    // clock; they wait longer before each next gentle check.
    const waitSeconds = Math.min(nudgeTimeoutSeconds * 2 ** unansweredNudges, 600);
    timer.arm(waitSeconds, () => {
      // Escalation reads the PRE-fire count: nudge 1 = space, 2 = hint offer,
      // 3+ = smaller-sub-step offer. Side effects stay OUT of the state
      // updater (StrictMode double-invokes updaters; they must stay pure).
      const text = pickNudge(nudgeContextRef.current, unansweredNudges);
      setUnansweredNudges(unansweredNudges + 1);
      setNudge(text);
      setNudgeFired(true);
      // A human tutor says it out loud, naturally — same speech layer as a
      // real turn (speech sets tutorSpeaking, which also unarms the timer).
      setCaption(text);
      speakTutor(text);
      // Engagement tracking (parent view): record the quiet spell — how long
      // the student had been silent and how far up the ladder this reached.
      const quietSeconds = quietSinceRef.current
        ? Math.round((Date.now() - quietSinceRef.current) / 1000)
        : undefined;
      lastNudgeAtRef.current = Date.now();
      void api
        .recordEngagement({
          sessionId: sessionId ?? "",
          kind: "nudge_fired",
          rung: unansweredNudges + 1,
          quietSeconds,
          subject: session?.subject ?? undefined,
          profileId: session?.profileId ?? undefined,
        })
        .catch(() => undefined); // telemetry must never disturb the lesson
    });
    return () => timer.cancel();
  }, [started, greetingDelivered, thinking, tutorSpeaking, recapping, ritualDone, uploading, drawingOnBoard, handwriting, nudgeTimeoutSeconds, unansweredNudges, interactionTick, speakTutor]);

  /** Any student interaction clears the nudge and restarts the countdown. */
  /**
   * Warm re-entry (user spec): set when the student returns after a nudge,
   * consumed by the NEXT sendTurn so the tutor opens with a one-breath recap
   * of the last board step. Cleared after one turn (or after 10 idle minutes
   * — a re-entry hint hours later would be stale and confusing).
   */
  const returnedAfterAbsenceRef = useRef(false);
  useEffect(() => {
    if (unansweredNudges > 0) returnedAfterAbsenceRef.current = true;
  }, [unansweredNudges]);
  useEffect(() => {
    if (!returnedAfterAbsenceRef.current) return;
    const t = window.setTimeout(() => {
      returnedAfterAbsenceRef.current = false;
    }, 600_000);
    return () => window.clearTimeout(t);
  }, [unansweredNudges]);

  const noteStudentInteraction = useCallback(
    (resumedVia?: "typed" | "spoke" | "tapped") => {
      // Engagement tracking (parent view): if a nudge was outstanding, the
      // student just came back — record the resume with the full quiet gap.
      if (unansweredNudges > 0 && sessionId) {
        const quietSeconds = quietSinceRef.current
          ? Math.round((Date.now() - quietSinceRef.current) / 1000)
          : undefined;
        void api
          .recordEngagement({
            sessionId,
            kind: "resumed",
            quietSeconds,
            resumedVia: resumedVia ?? "tapped",
            subject: session?.subject ?? undefined,
            profileId: session?.profileId ?? undefined,
          })
          .catch(() => undefined);
      }
      setNudge(null);
      setNudgeFired(false);
      setUnansweredNudges(0); // the student is back — the ladder resets
      quietSinceRef.current = null;
      lastNudgeAtRef.current = null;
      // returnedAfterAbsenceRef intentionally NOT cleared here: the flag is
      // consumed by the next sendTurn (the actual re-entry message).
      setInteractionTick((t) => t + 1);
    },
    [unansweredNudges, sessionId, session?.subject, session?.profileId],
  );

  const handleTurnComplete = useCallback(async () => {
    noteStudentInteraction();
    const all = await refreshMessages();
    const last = [...all].reverse().find((e) => e.message.role === "tutor");
    if (last) {
      setCaption(last.message.content);
      speakTutor(last.message.content);
      showEncouragement(last.message);
    }
    const freshSession = await api.getSession(sessionId ?? "").catch(() => undefined);
    applySession(freshSession);
    api.getStats().then((s) => absorbStats(s)).catch(() => undefined);
    void loadSessionBoard(sessionId ?? "").then(() => {
      const ops = useWhiteboardStore.getState().ops;
      const fresh = ops.filter((op) => !knownOpIdsRef.current.has(op.id));
      revealChalkOps(fresh);
    });
  }, [refreshMessages, speakTutor, showEncouragement, absorbStats, loadSessionBoard, sessionId, revealChalkOps, applySession, noteStudentInteraction]);

  /**
   * End-of-lesson ritual choreography (ADR-0009, user spec): the tutor ERASES
   * the board, CHALKS a compact recap card (staggered, like real writing),
   * SPEAKS the sign-off, and only then reveals the download CTA. Runs both
   * for the drawer/CTA entry AND for the conversational finish — the student
   * simply saying they're done (backend routes that turn to recapLesson).
   */
  const runRitual = useCallback(
    async (result: {
      tutorMessage: Message;
      whiteboardOps: WhiteboardOperation[];
      session?: Session;
      stats?: StudyStats;
      newBadges?: string[];
    }) => {
      setRecapping(true);
      try {
        // Deliberately NOT absorbTurn() here — its board reload would insta-
        // apply every ritual op in one commit and kill the choreography.
        // Append-only board (user spec): the recap card lands BELOW the
        // existing chalk; a clear op (old sessions) is ignored, never applied.
        for (const op of result.whiteboardOps) {
          if (op.type === "clear_region") knownOpIdsRef.current.add(op.id);
        }
        // 2) CHALK — recap ops land one per beat, like real sequential writing.
        const chalkOps = result.whiteboardOps.filter(
          (op) => op.type !== "clear_region" && !knownOpIdsRef.current.has(op.id),
        );
        runChalkSequence(
          scheduleChalkOps(chalkOps, CHALK_STEP_MS),
          (op) => {
            knownOpIdsRef.current.add(op.id);
            appendServerOps([op]);
          },
        );
        // 3) SPEAK — caption + TTS carry the streamed recap sign-off.
        setCaption(result.tutorMessage.content);
        speakTutor(result.tutorMessage.content);
        applySession(result.session);
        absorbStats(result.stats, result.newBadges);
        // 4) REVEAL the download CTA once the chalk finishes landing.
        const waitMs = chalkOps.length * CHALK_STEP_MS + 600;
        window.setTimeout(() => {
          setRitualDone(true);
          setRecapping(false);
        }, waitMs);
      } catch (err) {
        setUploadNote(err instanceof Error ? err.message : "Could not finish the lesson.");
        setRecapping(false);
      }
    },
    [appendServerOps, speakTutor, applySession, absorbStats],
  );

  const sendTurn = useCallback(
    async (content: string, forceDirectAnswer = false, inputType: "text" | "voice" = "voice") => {
      if (!sessionId) return;
      if (thinking || tutorSpeaking) {
        cancelActiveTurn();
      }
      // Warm re-entry (user spec): if the student is returning after a nudge,
      // tell the tutor so it OPENS with a recap of the last board step. The
      // flag is consumed by this one turn (recap on the re-entry only).
      const returnedAfterAbsence = returnedAfterAbsenceRef.current;
      returnedAfterAbsenceRef.current = false;
      noteStudentInteraction(inputType === "text" ? "typed" : "spoke");
      // Auto language: follow what the student just wrote/spoke for this
      // turn's voice and board rendering; a pinned lesson keeps its language.
      const languageAuto = session?.languageAuto ?? !session?.language;
      const turnLanguage = languageAuto
        ? (detectLessonLanguage(content) ?? lessonLanguage)
        : lessonLanguage;
      speechLanguageRef.current = turnLanguage;
      if (languageAuto && session && turnLanguage !== session.language) {
        setSession((prev) => (prev ? { ...prev, language: turnLanguage } : prev));
      }
      setThinking(true);
      const abortController = new AbortController();
      activeTurnAbortRef.current = abortController;
      const tracker = new ClientLatencyTracker(crypto.randomUUID(), sessionId);
      activeLatencyRef.current = tracker;
      beginLiveSpeech();

      let captionBuf = "";
      let nativeAudioActive = false;
      let hasSpokenSentence = false;

      try {
        const completion = await streamDialogueTurn(
          sessionId,
          {
            content,
            inputSource: inputType === "text" ? "text" : "voice",
            providerId: dialogueMode,
            forceDirectAnswer,
            returnedAfterAbsence,
          },
          (event) => {
            if (abortController.signal.aborted) return;
            switch (event.type) {
              case "tutor.delta":
                tracker.markFirstDelta();
                captionBuf += event.text;
                setCaption(captionBuf);
                break;
              case "tutor.sentence":
                hasSpokenSentence = true;
                if (!nativeAudioActive) {
                  liveSpeechRef.current?.enqueue([event.text]);
                }
                break;
              case "audio.chunk":
                if (autoSpeak && event.chunk.pcm16Base64) {
                  if (!nativeAudioActive) {
                    nativeAudioActive = true;
                    liveSpeechRef.current?.stop();
                  }
                  tracker.markFirstAudio();
                  nativeAudioPlayerRef.current?.enqueuePcm16Base64(
                    event.chunk.pcm16Base64,
                    event.chunk.sampleRate,
                  );
                }
                break;
              case "board.ack":
                useWhiteboardStore.getState().applyAck(event.ack);
                if (event.operations && event.operations.length > 0) {
                  revealChalkOps(event.operations);
                }
                break;
              case "board.failed":
                setUploadNote(event.ack.clarificationPrompt ?? event.ack.message);
                window.setTimeout(() => setUploadNote(null), 6000);
                break;
              case "turn.completed":
                tracker.markDone(event.completion.latency);
                break;
            }
          },
          abortController.signal,
        );
        if (abortController.signal.aborted || !completion) return;
        tracker.markDone(completion.latency);
        await refreshMessages();
        // Conversational finish: the backend detected "I'm done / let's wrap
        // up" and ran the end-of-lesson ritual — play its choreography
        // (erase → chalk → speak → download CTA) instead of a normal turn.
        if (
          completion.tutorMessage.responseType === "summary" &&
          completion.session?.status === "completed"
        ) {
          await runRitual({
            tutorMessage: completion.tutorMessage,
            whiteboardOps: completion.whiteboardOps,
            session: completion.session,
            stats: completion.stats,
            newBadges: completion.newBadges,
          });
          return;
        }
        absorbTurn({
          tutorMessage: completion.tutorMessage,
          session: completion.session,
          xpAwarded: completion.xpAwarded,
          stats: completion.stats,
          newBadges: completion.newBadges,
          spokenLive: (hasSpokenSentence || nativeAudioActive) && autoSpeak,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (isGeminiKeyError(err)) {
          openGeminiKeyModal(
            "expired",
            err instanceof Error
              ? err.message
              : "Your Gemini API key expired or was rejected.",
          );
          return;
        }
        const msg = err instanceof Error ? err.message : "Could not complete turn.";
        setUploadNote(msg);
        window.setTimeout(() => setUploadNote(null), 6000);
      } finally {
        if (activeTurnAbortRef.current === abortController) {
          activeTurnAbortRef.current = null;
        }
        setThinking(false);
      }
  }, [
    sessionId,
    thinking,
    tutorSpeaking,
    dialogueMode,
    autoSpeak,
    cancelActiveTurn,
    openGeminiKeyModal,
    refreshMessages,
    absorbTurn,
    runRitual,
    beginLiveSpeech,
    revealChalkOps,
    noteStudentInteraction,
    session,
    lessonLanguage,
  ]);

  /** Greeting-first opening: tutor says hello and asks what we're learning. */
  const openLesson = useCallback(async () => {
    if (!sessionId) return;
    setThinking(true);
    beginLiveSpeech();
    try {
      const result = await streamLessonOpener(sessionId, { onDelta: speakStreamDelta });
      endLiveSpeech();
      await refreshMessages();
      absorbTurn({ ...result, spokenLive: autoSpeak });
    } catch (err) {
      if (isGeminiKeyError(err)) {
        openGeminiKeyModal(
          "expired",
          err instanceof Error
            ? err.message
            : "Your Gemini API key expired or was rejected.",
        );
      }
      // Non-fatal: the student can still type/talk; the drawer shows history.
    } finally {
      endLiveSpeech();
      setThinking(false);
      setGreetingDelivered(true);
    }
  }, [sessionId, autoSpeak, refreshMessages, absorbTurn, beginLiveSpeech, speakStreamDelta, endLiveSpeech]);

  /** Drawer / CTA entry: explicitly ask the tutor to wrap up the lesson. */
  const finishLesson = useCallback(async () => {
    if (!sessionId || recapping || ritualDone) return;
    setRecapping(true);
    try {
      const result = await streamRecap(sessionId, { onDelta: () => undefined });
      await refreshMessages();
      setRecapping(false);
      await runRitual(result);
    } catch (err) {
      setUploadNote(err instanceof Error ? err.message : "Could not finish the lesson.");
      setRecapping(false);
    }
  }, [sessionId, recapping, ritualDone, refreshMessages, runRitual]);

  // Echo reference: the last few tutor turns PLUS the live caption. Speaker
  // echo often arrives after the caption changed, so one message was not
  // enough to recognise the tutor's own words.
  const recentTutorText = [
    ...entries
      .filter((entry) => entry.message.role === "tutor")
      .slice(-3)
      .map((entry) => entry.message.content),
    caption ?? "",
  ].join("\n");

  const voice = useVoiceConversation({
    sessionId,
    sttProvider,
    continuousTurns: voiceInteractionMode !== "push_to_talk",
    recentTutorText,
    onCommit: (text) => {
      // A spoken answer is the strongest engagement signal there is.
      noteStudentInteraction("spoke");
      void sendTurn(text, false, "voice");
    },
    tutorSpeaking,
    tutorThinking: thinking,
    // Multilingual roadmap: the mic listens in the lesson's language.
    language: sttLangTag(lessonLanguage),
    // Live conversation (user spec): talking over the tutor interrupts it
    // mid-sentence — the student never waits for permission to speak.
    onBargeIn: cancelActiveTurn,
    // Interim speech also restarts the quiet countdown (they're mid-answer).
    onInterim: () => noteStudentInteraction("spoke"),
  });

  // The load effect fires before openLesson is defined; bind it late.
  greetingRef.current = openLesson;

  const isVoiceListening =
    voice.phase === "listening" || voice.phase === "endpointing" || voice.phase === "interrupted";

  const onMicClick = useCallback(() => {
    // Pressing the mic is a meaningful interaction by definition.
    noteStudentInteraction("spoke");
    if (isVoiceListening || voice.phase === "thinking") {
      voice.stopListening();
    } else if (voice.phase === "speaking") {
      stopSpeaking();
    } else {
      voice.startListening();
    }
  }, [isVoiceListening, voice, stopSpeaking, noteStudentInteraction]);

  // Hands-free conversation continuity: ONLY auto-arms when the user opted into
  // "hands_free" voice mode and mic permission is granted (respecting "push_to_talk").
  const autoArmedRef = useRef(false);
  useEffect(() => {
    if (autoArmedRef.current || ritualDone || !voiceMode || !voice.supported) return;
    if (voiceInteractionMode !== "hands_free") return;
    if (typeof navigator === "undefined" || navigator.webdriver) return;
    let cancelled = false;
    void navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (cancelled || autoArmedRef.current) return;
        if (status.state === "granted" && voice.phase === "idle") {
          autoArmedRef.current = true;
          voice.startListening();
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ritualDone, voiceMode, voiceInteractionMode, voice.supported, voice.phase, voice.startListening]);

  const clearBoard = useCallback(async () => {
    if (!sessionId) return;
    await fetch(`/api/sessions/${sessionId}/whiteboard`, { method: "DELETE" });
    useWhiteboardStore.getState().reset();
    knownOpIdsRef.current.clear();
    useWhiteboardStore.setState((state) => ({ ops: [...state.ops] }));
  }, [sessionId]);

  /** Upload a photo or PDF of study material at ANY time (ADR-0006). */
  const uploadDocumentData = useCallback(
    async (dataUrl: string, isPdf: boolean) => {
      if (!sessionId) return;
      setUploading(true);
      setUploadNote(null);
      try {
        const result = await api.uploadDocument(sessionId, dataUrl);
        setMaterial(result.text);
        setUploadNote(
          isPdf
            ? "PDF read — material added. Ask me anything about it!"
            : "Photo read — material added. Ask me anything about it!",
        );
        window.setTimeout(() => setUploadNote(null), 6000);

        // Load activities if document was processed with activities
        if (result.activities && result.activityChecklist) {
          setActivities(result.activities);
          setActivityChecklist(result.activityChecklist);
          setDocumentSummary(result.document);
          setActivityTrackerOpen(true);
        }

        // Let the tutor acknowledge the new material conversationally.
        void sendTurn(
          isPdf
            ? "I uploaded a PDF; please read it and teach me from it."
            : "I uploaded a photo of my material; please read it and teach me from it.",
        );
      } catch (err) {
        setUploadNote(err instanceof Error ? err.message : "Upload failed.");
      } finally {
        setUploading(false);
      }
    },
    [sessionId, sendTurn],
  );

  const uploadDocument = useCallback(
    async (file: File) => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read the file."));
        reader.readAsDataURL(file);
      });
      await uploadDocumentData(dataUrl, file.type === "application/pdf");
    },
    [uploadDocumentData],
  );

  // First-input handoff from the welcome board: bind the runners late (both
  // callbacks are defined by now) so the load effect can fire them.
  handoffRunnersRef.current = {
    sendText: (text) => void sendTurn(text),
    sendUpload: (upload) => {
      setUploadNote(`Reading ${upload.name}…`);
      void uploadDocumentData(upload.dataUrl, upload.name.toLowerCase().endsWith(".pdf"));
    },
  };

  /** Download compact, complete study notes (printable page — the browser
   *  renders every script, so Hindi notes are not stripped like the PDF). */
  const downloadLesson = useCallback(() => {
    if (!sessionId) return;
    window.open(`/api/sessions/${sessionId}/export.notes.html`, "_blank", "noopener,noreferrer");
  }, [sessionId]);

  // Mic interaction (user spec §4): pressing the mic must NOT swap the UI —
  // the student stays in the exact same learning context. Listening shows as
  // a calm amber ring on the SAME orb; the speech bubble keeps showing the
  // tutor's last line and shows the interim transcript as a gentle prefix
  // ("listening · …") instead of replacing it.
  const micOrbCompact =
    voice.supported ? (
      <button
        type="button"
        aria-label={isVoiceListening ? "Stop listening" : "Start voice"}
        aria-pressed={isVoiceListening}
        onClick={onMicClick}
        className={`flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border shadow [touch-action:manipulation] transition-colors ${
          isVoiceListening
            ? "mic-live border-[#F5B731] bg-[#F5B731] text-[#161412]"
            : "border-[#4A4238] bg-[#2B2620] text-[#F5F2EB] hover:border-[#F5B731]/60 hover:bg-[#352F27]"
        }`}
      >
        <MicIcon size={18} />
      </button>
    ) : (
      <button
        type="button"
        aria-label="Voice input is not available in this browser; use the type bar"
        title="Voice input needs Chrome or Edge (Web Speech API). Tap to dismiss."
        onClick={onMicClick}
        className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#4A4238] bg-[#2B2620]/70 text-[#C4BCB0] [touch-action:manipulation] hover:bg-[#352F27]"
      >
        <MicIcon size={18} />
      </button>
    );

  if (loadError) {
    return (
      <div className="p-6">
        <Banner tone="error">
          {loadError} — <Link to="/" className="underline">start a new session</Link>
        </Banner>
      </div>
    );
  }
  if (!session || !sessionId) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-soft">
        <Spinner /> Loading session…
      </div>
    );
  }

  const level = Math.floor((stats?.totalXp ?? session.xp) / 50) + 1;
  const xpIntoLevel = (stats?.totalXp ?? session.xp) % 50;
  const quizPct = session.quizScore[1] > 0 ? Math.round((session.quizScore[0] / session.quizScore[1]) * 100) : null;

  return (
    <div className="lesson-stage">
      {/* Full-bleed chalkboard: the lesson owns the whole viewport. */}
      <div
        className="board-green absolute inset-0"
        onPointerDownCapture={() => noteStudentInteraction("tapped")}
      >
        <WhiteboardPanel key={sessionId} sessionId={sessionId} onDrawingChange={setDrawingOnBoard} />
      </div>

      {/* Top overlay: identity and session links float over the board. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-40 flex flex-wrap items-start justify-between gap-2 p-3 sm:p-4">
        <div className="glass pointer-events-auto flex min-w-0 items-center gap-2.5 rounded-full py-1.5 pl-3 pr-3.5">
          <span className="mockup-title whitespace-nowrap text-sm sm:text-base">AI Teacher</span>
          <span className="hidden min-w-0 max-w-[26rem] truncate text-xs text-ink-soft lg:inline">
            {session.currentGoal ?? "Socratic voice and chalkboard tutor"}
          </span>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
          <div
            className="glass flex min-h-[36px] items-center gap-2 rounded-full px-3 py-1 text-xs font-medium text-[#FFE066] sm:text-sm"
            title={"Quiz score: ".concat(String(session.quizScore[0]), " of ", String(session.quizScore[1]))}
          >
            <ZapIcon size={14} className="text-[#F5B731]" />
            <span className="font-semibold">Lv {level}</span>
            <span className="h-1.5 w-10 overflow-hidden rounded-full bg-black/40 sm:w-12">
              <span
                className="block h-full rounded-full bg-[#F5B731]"
                style={{ width: `${(xpIntoLevel / 50) * 100}%` }}
              />
            </span>
            <span className="tabular-nums">{session.xp} XP</span>
            {quizPct !== null && <span className="hidden sm:inline">· {quizPct}%</span>}
            {(stats?.dailyStreak ?? 0) > 0 && (
              <span className="hidden sm:inline" title={`${stats?.dailyStreak ?? 0}-day study streak`}>
                · {stats?.dailyStreak}d
              </span>
            )}
            {xpToast !== null && (
              <span className="xp-toast absolute -top-8 right-0 rounded-full bg-[#F5B731] px-2 py-0.5 text-xs font-bold text-[#161412]">
                +{xpToast} XP
              </span>
            )}
            {levelUp !== null && (
              <span className="level-up absolute -top-10 right-0 rounded-xl bg-[#F5B731] px-3 py-1 text-sm font-extrabold text-[#161412] shadow-lg">
                LEVEL {levelUp}!
              </span>
            )}
            {badgeToast && (
              <span className="badge-toast absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-xl border border-[#F5B731]/60 bg-surface px-3 py-1 text-xs font-bold text-[#FFE066] shadow-lg">
                {badgeToast}
              </span>
            )}
          </div>
          <Link to="/history" className="glass-chip hidden sm:inline-flex">
            My learning
          </Link>
          <button type="button" className="glass-chip inline-flex" onClick={() => setDrawerOpen(true)}>
            Transcript
          </button>
          {hasRealLesson ? (
            <button
              type="button"
              data-testid="new-session-btn"
              className="glass-chip inline-flex"
              onClick={() => setExitFeedbackOpen(true)}
            >
              + New session
            </button>
          ) : (
            <Link to="/" className="glass-chip inline-flex">
              + New session
            </Link>
          )}
          <div className="glass rounded-full p-0.5">
            {lessonControl && lessonControl.status !== "running" ? (
              <span
                data-testid="lesson-control-chip"
                className="rounded-full border border-[#F5B731]/50 bg-[#F5B731]/15 px-2.5 py-1 text-[11px] font-semibold text-[#FFE066]"
              >
                {lessonControl.status === "paused"
                  ? "Paused"
                  : `Off the plan: ${lessonControl.topic}`}
              </span>
            ) : null}
            <LessonControlPopover
              subject={session.subject}
              gradeLevel={session.gradeLevel}
              helpLevel={session.helpLevel}
              disabled={thinking}
              persona={tutorPersona}
              voice={tutorVoicePref}
              language={lessonLanguage}
              mode={session.mode}
              approach={teachingMove?.approach}
              reflection={teachingMove?.reflection}
              teachingStyle={session.teachingStyle}
              explanationLevel={session.explanationLevel}
              explanationTwist={session.explanationTwist}
              levelInForce={levelInForce ?? undefined}
              styleSuggestion={styleSuggestion}
              pendingCheck={pendingCheck}
              prerequisiteFocus={prerequisiteFocus}
              connection={connection}
              control={lessonControl}
              onControl={(action, topic) => {
                void api
                  .setLessonControl(sessionId, { action, topic })
                  .then((result) => {
                    if (result.control) setLessonControl(result.control);
                  })
                  .catch(() => setUploadNote("Could not change the lesson control."));
              }}
              onStyleSuggestion={(action) => {
                void api
                  .respondToStyleSuggestion(sessionId, action)
                  .then((result) => {
                    if (result.session) applySession(result.session);
                    setStyleSuggestion(undefined);
                  })
                  .catch(() => undefined);
              }}
              updateSettings={(patch) => {
                applySession({ ...session, ...patch });
                void api
                  .updateSession(sessionId, patch)
                  .then(applySession)
                  .catch(() => setUploadNote("Could not save the lesson settings."));
              }}
              onChange={(patch) => {
                applySession({ ...session, ...patch });
                void api
                  .updateSession(sessionId, patch)
                  .then(applySession)
                  .catch(() => setUploadNote("Could not save the lesson settings."));
              }}
            />
          </div>
        </div>
      </header>

      {dialogueMode === "gemini_live" && !geminiKeyConfigured && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-40 flex justify-center px-3 sm:top-20">
          <div className="glass-strong pointer-events-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-ink">
            <span>Gemini Live voice needs an API key.</span>
            <button
              type="button"
              onClick={() => openGeminiKeyModal("missing")}
              className="min-h-[32px] rounded-lg bg-[#F5B731] px-3 py-1 text-xs font-semibold text-[#0B0E14] hover:bg-[#F7C552]"
            >
              Add key
            </button>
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

      {/* Right action rail: voice first, then every lesson action. */}
      <aside className="action-rail glass" aria-label="Lesson actions">
        <RailButton
          label={isVoiceListening ? "Listening" : "Talk"}
          icon={<MicIcon size={20} />}
          onClick={onMicClick}
          active={isVoiceListening}
          primary
        />
        <RailButton
          label="Hint"
          icon={<LightbulbIcon size={18} />}
          disabled={thinking || (!started && !greetingDelivered)}
          onClick={() => void sendTurn("I'm stuck. Give me a hint, please.")}
        />
        <RailButton
          label="Explain"
          icon={<MessageSquareIcon size={18} />}
          disabled={thinking || (!started && !greetingDelivered)}
          onClick={() => void sendTurn("Explain this completely so I really understand it.")}
        />
        <RailButton
          label="Quiz"
          icon={<CheckCircleIcon size={18} />}
          disabled={thinking || (!started && !greetingDelivered)}
          onClick={() => void sendTurn("Quiz me on what we just covered.")}
        />
        <RailButton
          label="Cards"
          icon={<LayersIcon size={18} />}
          disabled={thinking || (!started && !greetingDelivered)}
          onClick={() => void sendTurn("Please make me flashcards from this lesson.")}
        />
        <RailButton
          label="Coach"
          icon={<FileTextIcon size={18} />}
          active={writingOpen}
          onClick={() => setWritingOpen(true)}
        />
        <RailButton
          label="Practice"
          icon={<SparklesIcon size={18} />}
          active={practiceOpen}
          onClick={() => setPracticeOpen(true)}
        />
        <RailButton
          label="Write"
          icon={<PenToolIcon size={18} />}
          disabled={thinking}
          onClick={() =>
            setHandwriting(activeQuiz?.question ?? session?.extractedProblem?.slice(0, 150) ?? "")
          }
        />
        <RailButton
          label="Upload"
          icon={<PaperclipIcon size={18} />}
          disabled={uploading || thinking}
          onClick={() => {
            noteStudentInteraction("tapped");
            uploadInputRef.current?.click();
          }}
        />
        <RailButton
          label="Activities"
          icon={<BookOpenIcon size={18} />}
          active={activityTrackerOpen}
          onClick={() => setActivityTrackerOpen(!activityTrackerOpen)}
        />
        <RailDivider />
        <RailButton label="Save" icon={<DownloadIcon size={18} />} onClick={downloadLesson} />
        <RailButton
          label="Clear"
          icon={<EraserIcon size={18} />}
          tone="danger"
          onClick={() => void clearBoard()}
        />
      </aside>

      {note && (
        <div
          data-testid="encouragement-note"
          className="sticky-note pointer-events-none absolute right-4 top-24 z-30 max-w-[180px] px-3 py-2 lg:right-24"
        >
          <p className="text-xs font-bold">{note.title}</p>
          <p className="mt-1 text-[11px] leading-snug">{note.body}</p>
        </div>
      )}

      {/* Phase 16: reverse teaching, scored on six axes, never as a grade */}
      {teachBack ? (
        <section
          data-testid="teach-back-card"
          aria-label="Your explanation"
          className="absolute right-20 top-48 z-30 w-[min(340px,74vw)] rounded-xl border border-white/15 bg-[#141613]/95 p-3 text-[#f0ead9] shadow-xl"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#F5B731]">
            Your explanation
          </p>
          <p className="mt-0.5 text-sm font-semibold text-[#f8fafc]">
            {teachBack.verdict} ({teachBack.shown} of {teachBack.total})
          </p>
          <ul className="mt-1.5 space-y-1">
            {teachBack.axes.map((axis) => (
              <li key={axis.axis} className="break-words text-[11px] leading-snug">
                <span className="font-semibold text-[#f8fafc]">{axis.label}</span>{" "}
                <span
                  className={
                    axis.verdict === "shown"
                      ? "text-[#8fd6b4]"
                      : axis.verdict === "partial"
                        ? "text-[#F5B731]"
                        : "text-[#cfc6b8]"
                  }
                >
                  ({axis.verdict})
                </span>{" "}
                <span className="text-[#cfc6b8]">{axis.evidence}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] leading-snug text-[#FFE066]">
            Next: {teachBack.nextStep}
          </p>
        </section>
      ) : null}

      {/* Transparent conversation: caption plus a typing bar, bottom-left. */}
      <section
        className="chat-dock glass"
        aria-label="Talk with your tutor"
        data-collapsed={dockCollapsed ? "true" : "false"}
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink">
            <span
              className={`h-2 w-2 rounded-full ${
                isVoiceListening ? "bg-[#F5B731]" : thinking ? "bg-[#94a3b8]" : "bg-[#34d399]"
              }`}
              aria-hidden="true"
            />
            {isVoiceListening ? "Listening" : thinking ? "Tutor is thinking" : "Tutor is ready"}
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="min-h-[24px] rounded-full px-2 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-white/10 hover:text-ink"
          >
            Full transcript
          </button>
          <button
            type="button"
            onClick={() => setDockCollapsed((collapsed) => !collapsed)}
            aria-expanded={!dockCollapsed}
            aria-label={dockCollapsed ? "Show the tutor panel" : "Collapse the tutor panel to see the board"}
            data-testid="dock-toggle"
            title={dockCollapsed ? "Show the tutor panel" : "Collapse the tutor panel"}
            className="ml-auto flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center rounded-full border border-white/15 text-ink-soft transition-colors hover:bg-white/10 hover:text-ink"
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={dockCollapsed ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} />
            </svg>
          </button>
          {qualityReport ? (
            <button
              type="button"
              onClick={() => setQualityOpen((open) => !open)}
              aria-expanded={qualityOpen}
              title={qualityReport.passed
                ? "All ten teaching checks passed"
                : qualityReport.failed.map((check) => check.label).join(", ")}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FACC15] motion-reduce:transition-none ${
                qualityReport.passed
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-200"
              }`}
            >
              Quality {qualityReport.score}/{qualityReport.total}
            </button>
          ) : null}
          {teachingMove ? (
            <span
              title="The teaching move was chosen in code, before the model wrote a word"
              className="whitespace-nowrap rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-ink-soft"
            >
              Move: {teachingMove.strategy.replace(/_/g, " ")}
              {teachingMove.approach ? ` · ${teachingMove.approach.replace(/_/g, " ")}` : ""}
              {teachingMove.rung ? ` · ${teachingMove.rung.replace(/_/g, " ")}` : ""}
            </span>
          ) : null}
        </div>

        <div className="chat-dock-more">
        {qualityReport && qualityOpen ? (
          <ul className="mb-2 space-y-1 rounded-xl border border-paper-grid bg-black/50 p-2 text-[11px] text-ink-soft">
            {qualityReport.checks.map((check) => (
              <li key={check.id} className="flex items-start gap-1.5">
                <span
                  aria-hidden="true"
                  className={`mt-1 inline-block h-1.5 w-1.5 flex-shrink-0 rounded-full ${
                    check.passed ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                <span>
                  <span className={check.passed ? "text-ink" : "text-amber-200"}>
                    {check.label}
                  </span>
                  {check.passed ? "" : `: ${check.detail}`}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        </div>
        <div
          className="mb-2 line-clamp-3 overflow-hidden pr-1 text-sm leading-relaxed text-[#f1f5f9]"
          data-testid="speech-bubble"
          aria-live="polite"
          dir="auto"
        >
          <SparklesIcon size={15} className="mr-1.5 inline-block align-[-2px] text-[#F5B731]" />
          {voice.error ? (
            <span data-testid="voice-fallback" className="text-chalk-pink">
              {voice.error}
            </span>
          ) : voice.interim ? (
            <span>
              <span className="text-chalk-dim">{caption ? "listening · " : "listening · "}</span>
              <span className="text-chalk">{voice.interim}</span>
            </span>
          ) : (
            caption ??
            (thinking ? "The tutor is thinking…" : "Say hello and tell me what we're learning today!")
          )}
        </div>

        <div className="chat-dock-more">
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
                  void useSettingsStore.getState().update({ voiceMode: true }).catch(() => undefined);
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
                  void useSettingsStore.getState().update({ voiceMode: false }).catch(() => undefined);
                  voice.stopListening();
                }}
                className="rounded-md border border-white/15 px-2 py-0.5 font-medium text-ink-soft hover:bg-white/10 hover:text-ink"
              >
                Click to talk
              </button>
            </div>
          )}
        </div>

        {(started || greetingDelivered) && (
          <div className="answer-bar flex items-center gap-2 px-2 py-1.5">
            <label htmlFor="answer-input" className="sr-only">
              Ask anything or answer the tutor
            </label>
            <input
              id="answer-input"
              className="h-10 min-w-0 flex-1 bg-transparent px-1 text-sm text-chalk outline-none"
              placeholder="Ask anything…"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                noteStudentInteraction("typed");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && typed.trim()) {
                  void sendTurn(typed, false, "text");
                  setTyped("");
                }
              }}
              disabled={uploading || recapping}
              autoComplete="off"
              aria-describedby="answer-hint"
            />
            <span id="answer-hint" className="sr-only">
              Press Enter to send
            </span>
            <button
              type="button"
              aria-label="Upload a photo or PDF"
              disabled={uploading || thinking}
              onClick={() => {
                noteStudentInteraction("tapped");
                uploadInputRef.current?.click();
              }}
              className="flex h-9 w-9 min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-white/10 hover:text-ink disabled:opacity-45"
            >
              <PaperclipIcon size={17} />
            </button>
            <button
              type="button"
              aria-label="Send answer"
              disabled={uploading || recapping || typed.trim().length === 0}
              onClick={() => {
                void sendTurn(typed, false, "text");
                setTyped("");
              }}
              className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#F5B731] text-[#161412] shadow transition-colors [touch-action:manipulation] hover:bg-[#F7C552] disabled:opacity-45"
            >
              <SendIcon size={18} />
            </button>
          </div>
        )}

        {ritualDone && (
          <a
            href={`/api/sessions/${sessionId}/export.notes.html`}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="ritual-download"
            className="mt-2 flex items-center justify-center gap-2 rounded-lg border border-[#F5B731]/50 bg-[#F5B731]/15 px-3 py-2 text-sm font-semibold text-[#FFE066] transition-colors hover:bg-[#F5B731]/25"
          >
            <DownloadIcon size={16} /> Download study notes
          </a>
        )}
      </section>

      {/* First-run material confirmation sits above every overlay. */}
      {!started && material && !greetingDelivered && (
        <div className="absolute inset-0 z-50">
          <ProblemSetupOverlay
            session={session}
            onConfirmed={() => {
              setStarted(true);
              void api.getSession(sessionId).then(setSession);
              void openLesson();
            }}
          />
        </div>
      )}

      {/* Live quiz card. On phones it temporarily owns the bottom edge. */}
      {activeQuiz && !ritualDone && (
        <div
          data-testid="quiz-card"
          role="group"
          aria-label="Quiz question"
          dir="auto"
          className="glass-strong absolute inset-x-3 bottom-3 z-50 rounded-2xl border-[#F5B731]/50 p-4 shadow-xl lg:left-1/2 lg:right-auto lg:bottom-6 lg:w-[32rem] lg:-translate-x-1/2"
        >
          <p id="quiz-question" className="mb-3 flex items-start gap-2 text-sm font-semibold text-[#F5F2EB]">
            <CheckCircleIcon size={16} className="mt-0.5 text-[#F5B731]" />
            <span>{activeQuiz.question}</span>
          </p>
          {activeQuiz.choices?.length ? (
            <div role="group" aria-labelledby="quiz-question" className="flex flex-wrap gap-2.5">
              {activeQuiz.choices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  disabled={thinking}
                  onClick={() => {
                    noteStudentInteraction("tapped");
                    setActiveQuiz(null);
                    void sendTurn(choice);
                  }}
                  className="quiz-choice flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#F5B731]/50 bg-[#2B2620] px-4 py-2 text-sm font-semibold text-[#FFE066] transition-colors hover:bg-[#352F27] disabled:opacity-50 [touch-action:manipulation]"
                >
                  {choice}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs italic text-chalk/70">
              Speak or type your answer, or say “I don’t know” for a hint.
            </p>
          )}
        </div>
      )}

      {/* Hidden file input: images and PDFs. */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadDocument(file);
          e.target.value = "";
        }}
      />

      <TranscriptDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        sessionId={sessionId}
        entries={entries}
        onTurnComplete={() => {
          void handleTurnComplete();
        }}
        onStudentOps={() => undefined}
        pendingVoiceText={null}
        onVoiceTextConsumed={() => undefined}
        onFinishLesson={() => {
          setDrawerOpen(false);
          void finishLesson();
        }}
        finishing={recapping}
      />

      <FlashcardsModal cards={flashcards} onClose={() => setFlashcards(null)} />
      {activityTrackerOpen ? <EscapeToClose onClose={() => setActivityTrackerOpen(false)} /> : null}
      {activityTrackerOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-16"
          role="dialog"
          aria-modal="true"
          aria-label="Interactive activities"
          tabIndex={-1}
          autoFocus
          onKeyDown={(event) => {
            // A modal closes with Escape: WCAG 2.2, and the habit every learner
            // already has.
            if (event.key === "Escape") {
              event.stopPropagation();
              setActivityTrackerOpen(false);
            }
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) setActivityTrackerOpen(false);
          }}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-y-auto"
          >
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setActivityTrackerOpen(false)}
                className="min-h-[44px] rounded-xl border border-white/20 bg-black/50 px-4 text-sm font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FACC15] motion-reduce:transition-none"
              >
                Close activities
              </button>
            </div>
            <div className="mb-3 rounded-2xl border border-white/10 bg-[#2b2924] p-3">
              <ActivitySurface
                sessionId={sessionId}
                onAskTutor={(message) => {
                  setActivityTrackerOpen(false);
                  void sendTurn(message);
                }}
                onClose={() => setActivityTrackerOpen(false)}
                className="max-h-[56vh]"
              />
            </div>
            <ActivityProgressTracker
              sessionId={sessionId}
              activities={activities}
              checklist={activityChecklist ?? undefined}
              documentSummary={documentSummary}
              resumeAt={resumeAt}
              className="min-h-0 flex-1"
              onActivityToggle={async (activityId, completed) => {
                try {
                  await api.updateActivityProgress(sessionId, activityId, { completed });
                  setActivities((prev) =>
                    prev.map((activity) =>
                      activity.id === activityId
                        ? {
                            ...activity,
                            completed,
                            completedAt: completed
                              ? (activity.completedAt ?? new Date().toISOString())
                              : undefined,
                          }
                        : activity,
                    ),
                  );
                  setActivityChecklist((prev) =>
                    prev
                      ? buildActivityChecklist(
                          activities.map((activity) =>
                            activity.id === activityId
                              ? { ...activity, completed }
                              : activity,
                          ),
                        )
                      : prev,
                  );
                } catch (err) {
                  console.error("Failed to update activity progress:", err);
                }
              }}
              onActivitySelect={(activity) => {
                setActivityTrackerOpen(false);
                void sendTurn(
                  `Let's work on: ${activity.title}. ${activity.description}`,
                );
              }}
            />
          </div>
        </div>
      ) : null}

      {writingOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-16"
          role="dialog"
          aria-modal="true"
          aria-label="Writing coach"
          onClick={(event) => {
            if (event.target === event.currentTarget) setWritingOpen(false);
          }}
        >
          <WritingCoachPanel
            className="max-h-[80vh] w-full max-w-3xl"
            onClose={() => setWritingOpen(false)}
            onAskTutor={(message) => {
              setWritingOpen(false);
              void sendTurn(message);
            }}
          />
        </div>
      ) : null}

      {practiceOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-16"
          role="dialog"
          aria-modal="true"
          aria-label="Interactive practice"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPracticeOpen(false);
          }}
        >
          <ExercisePanel
            className="max-h-[80vh] w-full max-w-2xl"
            onClose={() => setPracticeOpen(false)}
            onAskTutor={(message) => {
              setPracticeOpen(false);
              void sendTurn(message);
            }}
          />
        </div>
      ) : null}
      {exitFeedbackOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Session feedback"
          onClick={(e) => {
            if (e.target === e.currentTarget) navigate("/");
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#2b2924] p-4 shadow-2xl">
            <FeedbackPrompt
              sessionId={sessionId ?? ""}
              onDismiss={() => navigate("/")}
              onDone={() => {
                window.setTimeout(() => navigate("/"), 2600);
              }}
            />
            <button
              type="button"
              onClick={() => navigate("/")}
              className="mt-3 w-full rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-[#cfc6b8] hover:bg-white/5"
            >
              Go to the welcome board
            </button>
          </div>
        </div>
      )}
      {handwriting !== null && (
        <HandwritingModal
          sessionId={sessionId ?? ""}
          initialPrompt={handwriting}
          onClose={() => setHandwriting(null)}
        />
      )}
    </div>
  );
}

/** Closes a modal with Escape, wherever focus currently sits. */
function EscapeToClose({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return null;
}
