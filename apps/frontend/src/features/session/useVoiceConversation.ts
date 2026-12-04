/**
 * Real-Time Conversation Runtime Hook (Phase 1).
 * Combines:
 * - Continuous WebRTC microphone capture + local VAD (when mic is available)
 * - WebSocket runtime connection (/api/runtime/ws) for PCM + control events
 * - Partial/final ASR (browser SpeechRecognition or server Whisper sidecar)
 * - Semantic endpointing (evaluateEndpointing)
 * - Turn state machine (TurnSnapshot / transitionTurnState)
 * - Interruption classification (classifyInterruption): backchannels never
 *   cancel tutor generation; corrections/clarifications/barge-ins cancel immediately.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyInterruption,
  createInitialTurnSnapshot,
  evaluateEndpointing,
  normalizeSpokenMath,
  transitionTurnState,
  type InterruptionClassification,
  type SttProviderId,
  type TurnState,
} from "@local-live-tutor/shared";
import { isWebRtcCaptureSupported, WebRtcAudioCapture } from "../../lib/webrtcCapture";

export const COMMIT_DELAY_MS = 1200;

export type VoicePhase =
  | "unsupported"
  | "idle"
  | "listening"
  | "endpointing"
  | "thinking"
  | "speaking"
  | "interrupted"
  | "cancelling"
  | "paused"
  | "error";

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionResultEventLike = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
};

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function normalizeSpeechWords(text: string): string[] {
  return normalizeSpokenMath(text)
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/=/g, " equals ")
    .replace(/\*/g, " times ")
    .replace(/\//g, " divided by ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Filters acoustic speaker feedback when the browser's SpeechRecognition
 * picks up the tutor's own spoken output from speakers.
 */
export function tutorEchoOverlap(candidate: string, recentTutorText: string): number {
  const cWords = normalizeSpeechWords(candidate);
  const tWords = normalizeSpeechWords(recentTutorText).slice(-200);
  if (cWords.length === 0 || tWords.length === 0) return 0;
  // Verbatim phrase (echo is almost always an exact copy of the tutor).
  if (cWords.length >= 2 && tWords.join(" ").includes(cWords.join(" "))) return 1;
  const tutorSet = new Set(tWords);
  let hits = 0;
  for (const w of cWords) if (tutorSet.has(w)) hits++;
  return hits / cWords.length;
}

export function isLikelyTutorEcho(candidate: string, recentTutorText: string): boolean {
  return tutorEchoOverlap(candidate, recentTutorText) >= 0.45;
}

/**
 * Single decision for "is this transcript the tutor's own speaker output?"
 * Verified text is dropped at ANY distance (speaker echo arrives after the
 * TTS ended, which timing windows alone missed). A non-verbatim phrase needs
 * the post-speech window; a genuine short answer is never swallowed.
 */
export function shouldDropAsrEcho(params: {
  candidate: string;
  recentTutorText: string;
  tutorSpeaking: boolean;
  msSinceTutorSpoke: number;
  echoLockRemainingMs: number;
  bargedIn: boolean;
  windowMs?: number;
}): boolean {
  if (params.tutorSpeaking && !params.bargedIn) return true;
  const overlap = tutorEchoOverlap(params.candidate, params.recentTutorText);
  if (overlap >= 0.999) return true; // verbatim tutor sentence, any time
  const inEchoWindow =
    params.echoLockRemainingMs > 0 ||
    params.msSinceTutorSpoke < (params.windowMs ?? 4000);
  return inEchoWindow ? overlap >= 0.45 : overlap >= 0.85;
}

export function useVoiceConversation(options: {
  sessionId?: string;
  onCommit: (text: string) => void;
  tutorSpeaking: boolean;
  tutorThinking?: boolean;
  recentTutorText?: string;
  language?: string;
  sttProvider?: SttProviderId;
  allowBrowserFallback?: boolean;
  continuousTurns?: boolean;
  onBargeIn?: (classification?: InterruptionClassification) => void;
  onBackchannel?: (text: string) => void;
  onTutorBackchannel?: (text: string) => void;
  onInterim?: () => void;
}) {
  const {
    sessionId = "welcome",
    onCommit,
    tutorSpeaking,
    tutorThinking = false,
    recentTutorText = "",
    language = "en-US",
    sttProvider = "browser",
    allowBrowserFallback = true,
    continuousTurns = true,
    onBargeIn,
    onBackchannel,
    onTutorBackchannel,
    onInterim,
  } = options;

  const speechCtor = getSpeechRecognitionCtor();
  const webrtcSupported = isWebRtcCaptureSupported();
  const supported =
    sttProvider === "whisper_local"
      ? webrtcSupported || speechCtor !== null
      : sttProvider === "none"
        ? false
        : speechCtor !== null;

  const [phase, setPhase] = useState<VoicePhase>(supported ? "idle" : "unsupported");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [vadActive, setVadActive] = useState(false);
  const vadActiveRef = useRef(false);

  const turnSnapshotRef = useRef(createInitialTurnSnapshot(sessionId));
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recEndedWhilePausedRef = useRef(false);
  const webrtcRef = useRef<WebRtcAudioCapture | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wantListeningRef = useRef(false);
  const endpointTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const fatalErrorRef = useRef(false);
  const networkRetriesRef = useRef(0);
  const echoLockUntilRef = useRef(0);
  const finalBufferRef = useRef("");
  const interimBufferRef = useRef("");
  const lastVoiceActivityMsRef = useRef(0);
  const lastSpeechDurationMsRef = useRef(0);

  const tutorActive = tutorSpeaking || tutorThinking;
  const tutorActiveRef = useRef(tutorActive);
  tutorActiveRef.current = tutorActive;
  const tutorSpeakingRef = useRef(tutorSpeaking);
  tutorSpeakingRef.current = tutorSpeaking;
  const lastTutorSpokeMsRef = useRef(0);
  if (tutorSpeaking) {
    lastTutorSpokeMsRef.current = Date.now();
    echoLockUntilRef.current = Math.max(echoLockUntilRef.current, Date.now() + 1000);
  }
  const recentTutorTextRef = useRef(recentTutorText);
  recentTutorTextRef.current = recentTutorText;
  const bargedInThisTurnRef = useRef(false);

  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onBargeInRef = useRef(onBargeIn);
  onBargeInRef.current = onBargeIn;
  const onBackchannelRef = useRef(onBackchannel);
  onBackchannelRef.current = onBackchannel;
  const onTutorBackchannelRef = useRef(onTutorBackchannel);
  onTutorBackchannelRef.current = onTutorBackchannel;
  const onInterimRef = useRef(onInterim);
  onInterimRef.current = onInterim;

  const dispatchTurn = useCallback((event: Parameters<typeof transitionTurnState>[1]) => {
    const { snapshot } = transitionTurnState(turnSnapshotRef.current, event);
    turnSnapshotRef.current = snapshot;
    const mapped: VoicePhase = (snapshot.state as TurnState) satisfies VoicePhase;
    if (wantListeningRef.current || snapshot.state !== "idle") {
      setPhase(mapped);
    }
    return snapshot;
  }, []);

  const clearEndpointTimer = useCallback(() => {
    if (endpointTimerRef.current !== null) {
      window.clearTimeout(endpointTimerRef.current);
      endpointTimerRef.current = null;
    }
  }, []);

  const flushCommit = useCallback(() => {
    clearEndpointTimer();
    const combined = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
    if (!combined) return;
    finalBufferRef.current = "";
    interimBufferRef.current = "";
    setInterim("");

    // Speaker echo guard: server ASR (Whisper) also feeds this buffer, so the
    // check must live here rather than only in the browser onresult handler.
    // The tutor's own voice picked up by the mic is never a student turn.
    const echoNow = Date.now();
    const isEcho = shouldDropAsrEcho({
      candidate: combined,
      recentTutorText: recentTutorTextRef.current,
      tutorSpeaking: tutorSpeakingRef.current,
      msSinceTutorSpoke: echoNow - lastTutorSpokeMsRef.current,
      echoLockRemainingMs: echoLockUntilRef.current - echoNow,
      bargedIn: bargedInThisTurnRef.current,
    });
    if (isEcho) return;

    // Spoken maths ("three x minus four equals six") becomes notation before
    // it reaches the tutor or the board. Server ASR bypassed the browser-side
    // normalizer, which is why problems used to appear in words.
    const normalized = language.toLowerCase().startsWith("en")
      ? normalizeSpokenMath(combined)
      : combined;
    const turnId = crypto.randomUUID();
    dispatchTurn({ type: "endpoint.commit", turnId, text: normalized, inputSource: "voice" });
    onCommitRef.current(normalized);
    if (!continuousTurns) {
      // Push-to-talk mode: click mic to talk once, then stop after committing.
      wantListeningRef.current = false;
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (webrtcRef.current) {
        void webrtcRef.current.stop();
        webrtcRef.current = null;
      }
    }
  }, [clearEndpointTimer, continuousTurns, dispatchTurn, language]);

  const scheduleEndpointCheck = useCallback(
    (isSpeakingNow: boolean) => {
      clearEndpointTimer();
      const candidate = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
      if (!candidate) return;
      const silenceMs = Math.max(0, Date.now() - lastVoiceActivityMsRef.current);
      const decision = evaluateEndpointing({
        transcript: candidate,
        silenceMs,
        isSpeaking: isSpeakingNow,
        baseSilenceMs: COMMIT_DELAY_MS,
      });
      if (decision.shouldCommit) {
        flushCommit();
        return;
      }
      const waitMs = Math.max(80, decision.recommendedSilenceMs - silenceMs);
      dispatchTurn({ type: "endpoint.wait" });
      endpointTimerRef.current = window.setTimeout(() => {
        const nowSilence = Math.max(0, Date.now() - lastVoiceActivityMsRef.current);
        const recheck = evaluateEndpointing({
          transcript: `${finalBufferRef.current} ${interimBufferRef.current}`.trim(),
          silenceMs: nowSilence,
          isSpeaking: vadActiveRef.current,
          baseSilenceMs: COMMIT_DELAY_MS,
        });
        if (recheck.shouldCommit) {
          flushCommit();
        } else {
          scheduleEndpointCheck(false);
        }
      }, waitMs);
    },
    [clearEndpointTimer, dispatchTurn, flushCommit],
  );

  const stopListening = useCallback(() => {
    wantListeningRef.current = false;
    fatalErrorRef.current = false;
    clearEndpointTimer();
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    finalBufferRef.current = "";
    interimBufferRef.current = "";
    setInterim("");
    setVadActive(false);
    vadActiveRef.current = false;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "mic.stop" }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    if (webrtcRef.current) {
      void webrtcRef.current.stop();
      webrtcRef.current = null;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    recEndedWhilePausedRef.current = false;
    dispatchTurn({ type: "mic.stop" });
    setPhase(
      sttProvider === "whisper_local"
        ? isWebRtcCaptureSupported()
          ? "idle"
          : "unsupported"
        : sttProvider === "none"
          ? "unsupported"
          : getSpeechRecognitionCtor()
            ? "idle"
            : "unsupported",
    );
  }, [clearEndpointTimer, dispatchTurn, sttProvider]);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    const canWebRtc = isWebRtcCaptureSupported();
    if (
      sttProvider === "none" ||
      (sttProvider === "whisper_local" && !canWebRtc && !Ctor) ||
      (sttProvider === "browser" && !Ctor)
    ) {
      setPhase("unsupported");
      setError(
        sttProvider === "whisper_local"
          ? "Voice input needs microphone permission (WebRTC AudioWorklet). You can type below anytime."
          : "Voice input needs Chrome or Edge (Web Speech API) or local Whisper in Settings. You can type below anytime.",
      );
      return;
    }
    // Keep browser SpeechRecognition active when available on the welcome board
    // or as a resilient fallback when no local Whisper server is running.
    const useBrowserSpeech = Boolean(Ctor) && (sttProvider !== "whisper_local" || allowBrowserFallback);
    // Inside live lessons (not the homepage), run echo-cancelled WebRTC VAD
    // so genuine human barge-in can interrupt the AI while speaker output is
    // playing, without letting non-AEC SpeechRecognition transcribe speaker echo.
    const shouldStartWebRtc =
      canWebRtc && sessionId !== "welcome" && (useBrowserSpeech || sttProvider === "whisper_local");
    setError(null);
    fatalErrorRef.current = false;
    networkRetriesRef.current = 0;
    wantListeningRef.current = true;
    recEndedWhilePausedRef.current = false;
    dispatchTurn({ type: "mic.start" });

    // Connect runtime WebSocket for continuous PCM, server ASR, and state sync.
    if (typeof WebSocket !== "undefined" && sessionId !== "welcome") {
      try {
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        const ws = new WebSocket(
          `${proto}//${window.location.host}/api/runtime/ws?sessionId=${encodeURIComponent(sessionId)}`,
        );
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: "mic.start" }));
        };
        ws.onmessage = (msgEv) => {
          try {
            const payload = JSON.parse(String(msgEv.data)) as
              | { type: "asr.partial"; text: string; source: "server" | "client" }
              | { type: "asr.final"; text: string; source: "server" | "client" }
              | { type: "interruption.classified"; classification: InterruptionClassification }
              | { type: "tutor.backchannel"; text: string };
            if (payload.type === "asr.partial" && (!useBrowserSpeech || payload.source === "server")) {
              interimBufferRef.current = payload.text;
              const display = `${finalBufferRef.current} ${interimBufferRef.current}`.trim();
              setInterim(display);
              lastVoiceActivityMsRef.current = Date.now();
              if (display) onInterimRef.current?.();
            } else if (payload.type === "asr.final" && (!useBrowserSpeech || payload.source === "server")) {
              finalBufferRef.current = `${finalBufferRef.current} ${payload.text}`.trim();
              interimBufferRef.current = "";
              setInterim(finalBufferRef.current);
              lastVoiceActivityMsRef.current = Date.now();
              scheduleEndpointCheck(false);
            } else if (payload.type === "interruption.classified") {
              if (payload.classification.shouldCancelGeneration) {
                onBargeInRef.current?.(payload.classification);
              }
            } else if (payload.type === "tutor.backchannel") {
              onTutorBackchannelRef.current?.(payload.text);
            }
          } catch {
            // Ignore malformed runtime frames
          }
        };
        wsRef.current = ws;
      } catch {
        // WebSocket optional when running in unit tests / isolated environments.
      }
    }

    // Start continuous WebRTC microphone capture + local VAD inside active
    // runtime sessions (avoiding dual-mic contention on the welcome board).
    if (shouldStartWebRtc) {
      const capture = new WebRtcAudioCapture({
        onVadFrame: (vadRes, pcm16) => {
          vadActiveRef.current = vadRes.isSpeech;
          setVadActive(vadRes.isSpeech);
          if (vadRes.isSpeech) {
            lastVoiceActivityMsRef.current = Date.now();
            lastSpeechDurationMsRef.current = vadRes.speechDurationMs;
          }
          // Human-only acoustic barge-in: WebRTC runs with browser echoCancellation=true,
          // so sustained speech energy while tutorSpeaking is playing is real human speech.
          if (
            tutorSpeakingRef.current &&
            !bargedInThisTurnRef.current &&
            vadRes.isSpeech &&
            vadRes.speechDurationMs >= 280
          ) {
            bargedInThisTurnRef.current = true;
            echoLockUntilRef.current = Date.now() + 120;
            dispatchTurn({
              type: "interruption.detected",
              kind: "barge_in",
              shouldCancel: true,
              transcript: "",
            });
            if (wsRef.current?.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ type: "turn.cancel", reason: "barge_in" }));
            }
            onBargeInRef.current?.({
              kind: "barge_in",
              shouldCancelGeneration: true,
              shouldStopSpeech: true,
              preserveInterruptedContext: true,
              confidence: 0.9,
              reason: "Echo-cancelled human voice barge-in",
            });
          }
          if (vadRes.speechStart) {
            dispatchTurn({ type: "vad.speech_start" });
          } else if (vadRes.speechEnd) {
            dispatchTurn({ type: "vad.speech_end" });
            scheduleEndpointCheck(false);
          }
          if (wsRef.current?.readyState === WebSocket.OPEN && (vadRes.isSpeech || vadRes.speechEnd)) {
            wsRef.current.send(pcm16.buffer);
          }
        },
        onStateChange: () => undefined,
        onError: () => {
          // Graceful degradation: SpeechRecognition/typed bar keep working even
          // if getUserMedia permission is denied or unavailable.
        },
      });
      webrtcRef.current = capture;
      void capture.start();
    }

    if (!useBrowserSpeech || !Ctor) {
      recognitionRef.current = null;
      setPhase("listening");
      return;
    }

    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }

    const rec = new Ctor();
    rec.lang = language;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      networkRetriesRef.current = 0;
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res?.[0]?.transcript ?? "";
        if (res?.isFinal) finalChunk += transcript + " ";
        else interimChunk += transcript;
      }

      const candidateChunk = `${finalChunk} ${interimChunk}`.trim();
      const nowMs = Date.now();
      const inEchoWindow =
        tutorSpeakingRef.current || nowMs < echoLockUntilRef.current || nowMs - lastTutorSpokeMsRef.current < 4000;
      // Never transcribe the AI's own laptop-speaker audio as "You: ..."
      if (inEchoWindow && !bargedInThisTurnRef.current) {
        return;
      }
      // Speaker echo can arrive AFTER the timing window (long TTS, slow
      // recognition); a verbatim copy of the tutor is always echo.
      if (
        candidateChunk &&
        tutorEchoOverlap(candidateChunk, recentTutorTextRef.current) >= 0.999
      ) {
        return;
      }

      if (tutorActiveRef.current && candidateChunk) {
        const classification = classifyInterruption({
          text: candidateChunk,
          isTutorActive: true,
          inputSource: "voice",
          speechDurationMs: lastSpeechDurationMsRef.current,
        });
        if (!classification.shouldCancelGeneration) {
          onBackchannelRef.current?.(candidateChunk);
          return;
        }
        bargedInThisTurnRef.current = true;
        dispatchTurn({
          type: "interruption.detected",
          kind: classification.kind,
          shouldCancel: true,
          transcript: candidateChunk,
        });
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "turn.cancel", reason: classification.kind }));
        }
        onBargeInRef.current?.(classification);
      }

      const formatVoiceText = (rawText: string) =>
        language.toLowerCase().startsWith("en") ? normalizeSpokenMath(rawText) : rawText;

      if (finalChunk.trim()) {
        const normalizedFinal = formatVoiceText(finalChunk.trim());
        finalBufferRef.current = `${finalBufferRef.current} ${normalizedFinal}`.trim();
        dispatchTurn({ type: "asr.final", text: normalizedFinal });
      }
      interimBufferRef.current = formatVoiceText(interimChunk.trim());
      const display = formatVoiceText(`${finalBufferRef.current} ${interimBufferRef.current}`.trim());
      setInterim(display);
      lastVoiceActivityMsRef.current = Date.now();
      if (display) {
        if (!finalChunk.trim()) {
          dispatchTurn({ type: "asr.partial", text: display });
        }
        onInterimRef.current?.();
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "asr.transcript",
              text: display,
              isFinal: Boolean(finalChunk.trim() && !interimChunk.trim()),
              speechDurationMs: lastSpeechDurationMsRef.current,
            }),
          );
        }
      }

      if (finalBufferRef.current.trim() || interimBufferRef.current.trim()) {
        scheduleEndpointCheck(Boolean(interimChunk.trim()));
      }
    };

    rec.onerror = (evt) => {
      if (evt.error === "aborted" || evt.error === "no-speech") return;
      if (evt.error === "network" && continuousTurns && networkRetriesRef.current < 3) {
        networkRetriesRef.current += 1;
        return;
      }
      if (
        evt.error === "not-allowed" ||
        evt.error === "service-not-allowed" ||
        evt.error === "audio-capture"
      ) {
        fatalErrorRef.current = true;
        wantListeningRef.current = false;
        setPhase("error");
      }
      setError(`Voice input error (${evt.error ?? "unknown"}). You can type below anytime.`);
    };

    rec.onend = () => {
      if (wantListeningRef.current && !fatalErrorRef.current) {
        const delayMs = networkRetriesRef.current > 0 ? 1500 : 150;
        if (restartTimerRef.current !== null) {
          window.clearTimeout(restartTimerRef.current);
        }
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          if (!wantListeningRef.current || fatalErrorRef.current) return;
          try {
            rec.start();
          } catch {
            recEndedWhilePausedRef.current = true;
          }
        }, delayMs);
      } else if (!wantListeningRef.current) {
        setPhase("idle");
      }
    };

    recognitionRef.current = rec;
    setPhase("listening");
    try {
      rec.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start voice recognition.");
      setPhase("idle");
    }
  }, [allowBrowserFallback, language, sessionId, sttProvider, dispatchTurn, scheduleEndpointCheck]);

  useEffect(() => {
    if (tutorSpeaking) {
      bargedInThisTurnRef.current = false;
      finalBufferRef.current = "";
      interimBufferRef.current = "";
      setInterim("");
      clearEndpointTimer();
    }
  }, [tutorSpeaking, clearEndpointTimer]);

  useEffect(() => {
    if (!wantListeningRef.current) return;
    if (tutorSpeaking) {
      setPhase("speaking");
    } else if (tutorThinking) {
      setPhase("thinking");
    } else if (
      phase === "speaking" ||
      phase === "thinking" ||
      phase === "paused" ||
      phase === "interrupted" ||
      phase === "endpointing"
    ) {
      setPhase("listening");
      if (recEndedWhilePausedRef.current && recognitionRef.current && !fatalErrorRef.current) {
        recEndedWhilePausedRef.current = false;
        try {
          recognitionRef.current.start();
        } catch {
          // Ignore already-started errors
        }
      }
    }
  }, [tutorSpeaking, tutorThinking, phase]);

  const stopListeningRef = useRef(stopListening);
  stopListeningRef.current = stopListening;
  useEffect(() => () => stopListeningRef.current(), []);

  // Follow a language switch (auto-detect or a new pin) while the mic is
  // already listening: recognition was created with the old language tag, so
  // restart it once with the new one instead of transcribing in the wrong
  // language for the rest of the lesson.
  const startListeningRef = useRef(startListening);
  startListeningRef.current = startListening;
  const previousLanguageRef = useRef(language);
  useEffect(() => {
    if (previousLanguageRef.current === language) return;
    previousLanguageRef.current = language;
    if (!wantListeningRef.current || !recognitionRef.current) return;
    stopListeningRef.current();
    startListeningRef.current();
  }, [language]);

  return {
    phase,
    interim,
    error,
    vadActive,
    startListening,
    stopListening,
    supported,
  };
}
