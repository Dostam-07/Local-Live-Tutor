/**
 * React hook for the Conversation Orchestrator
 *
 * Provides a clean React interface to the real-time conversation system.
 * Manages lifecycle, state, and event handling.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ConversationOrchestrator, type ConversationConfig, type ConversationEvent, type ConversationPhase, type BlackboardOp } from "../lib/conversationOrchestrator";
import type { LessonLanguage } from "@local-live-tutor/shared";
import type { TutorVoicePref } from "../lib/tutorVoice";
import { useSettingsStore } from "../stores/settingsStore";
import { useProfilesStore } from "../stores/profilesStore";
import { sttLangTag } from "../lib/lessonLanguage";

export type UseConversationOrchestratorOptions = {
  /** Session ID */
  sessionId: string;
  /** Language for STT/TTS */
  language?: LessonLanguage;
  /** TTS voice preference */
  voicePref?: TutorVoicePref;
  /** API endpoint for streaming LLM */
  llmEndpoint?: string;
  /** Signaling server URL */
  signalingUrl?: string;
  /** Called when conversation phase changes */
  onPhaseChange?: (phase: ConversationPhase) => void;
  /** Called when user speech is committed */
  onUserSpeechEnd?: (transcript: string) => void;
  /** Called when AI produces a sentence */
  onAISentence?: (text: string) => void;
  /** Called when blackboard operation arrives */
  onBlackboardOp?: (op: BlackboardOp) => void;
  /** Called on error */
  onError?: (message: string) => void;
};

export type UseConversationOrchestratorReturn = {
  /** Current conversation phase */
  phase: ConversationPhase;
  /** Whether the orchestrator is connected and ready */
  isConnected: boolean;
  /** Whether user is currently speaking */
  isUserSpeaking: boolean;
  /** Whether AI is currently speaking */
  isAISpeaking: boolean;
  /** Start the conversation */
  start: () => Promise<void>;
  /** Stop the conversation */
  stop: () => Promise<void>;
  /** Pause listening */
  pause: () => void;
  /** Resume listening */
  resume: () => void;
  /** Interrupt AI (barge-in) */
  interrupt: (reason?: "user-barge-in" | "ai-self-correct") => void;
  /** Feed LLM token (for streaming from server) */
  feedLLMToken: (token: string) => void;
  /** Feed blackboard operation */
  feedBlackboardOp: (op: BlackboardOp) => void;
  /** Signal end of LLM stream */
  endLLMStream: () => Promise<void>;
};

export function useConversationOrchestrator(
  options: UseConversationOrchestratorOptions
): UseConversationOrchestratorReturn {
  const {
    sessionId,
    language = "auto",
    voicePref = "auto",
    llmEndpoint = "/api/sessions/stream",
    signalingUrl = "/api/webrtc/signaling",
    onPhaseChange,
    onUserSpeechEnd,
    onAISentence,
    onBlackboardOp,
    onError,
  } = options;

  const savedLanguage = useSettingsStore((s) => s.settings?.lessonLanguage ?? "auto");
  const savedVoice = useSettingsStore((s) => s.settings?.tutorVoice ?? "auto");
  const currentProfileId = useProfilesStore((s) => s.currentProfileId);
  const profiles = useProfilesStore((s) => s.profiles);
  const profile = profiles.find((p) => p.id === currentProfileId) ?? null;

  const effectiveLanguage = language ?? profile?.defaultLanguage ?? savedLanguage;
  const effectiveVoice = voicePref ?? profile?.defaultVoice ?? savedVoice;

  const [phase, setPhase] = useState<ConversationPhase>("idle");
  const [isConnected, setIsConnected] = useState(false);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isAISpeaking, setIsAISpeaking] = useState(false);

  const orchestratorRef = useRef<ReturnType<typeof ConversationOrchestrator> | null>(null);
  const initializedRef = useRef(false);

  // Initialize orchestrator
  useEffect(() => {
    if (initializedRef.current) return;

    const config: ConversationConfig = {
      audioTransport: {
        signalingUrl,
        onStateChange: (state) => {
          setIsConnected(state === "connected");
        },
        onAudioLevel: () => {}, // Could expose audio level for UI
        onIncomingAudio: () => {},
        onError: (error) => onError?.(error.message),
      },
      language: effectiveLanguage,
      voicePref: effectiveVoice,
      sessionId,
      llmEndpoint,
      onEvent: (event) => {
        switch (event.type) {
          case "phase-change":
            setPhase(event.phase);
            onPhaseChange?.(event.phase);
            break;
          case "user-speech-start":
            setIsUserSpeaking(true);
            break;
          case "user-speech-end":
            setIsUserSpeaking(false);
            onUserSpeechEnd?.(event.transcript);
            break;
          case "ai-speech-start":
            setIsAISpeaking(true);
            break;
          case "ai-speech-end":
            setIsAISpeaking(false);
            break;
          case "ai-sentence":
            onAISentence?.(event.text);
            break;
          case "blackboard-op":
            onBlackboardOp?.(event.op);
            break;
          case "interruption":
            // Handle interruption UI feedback
            break;
          case "error":
            onError?.(event.message);
            break;
        }
      },
      onBlackboardOp: (op) => {
        onBlackboardOp?.(op);
      },
      onTranscript: () => {},
    };

    orchestratorRef.current = new ConversationOrchestrator(config);
    initializedRef.current = true;

    return () => {
      orchestratorRef.current?.stop();
      initializedRef.current = false;
    };
  }, [sessionId, effectiveLanguage, effectiveVoice, signalingUrl, llmEndpoint, onPhaseChange, onUserSpeechEnd, onAISentence, onBlackboardOp, onError]);

  const start = useCallback(async () => {
    await orchestratorRef.current?.start();
  }, []);

  const stop = useCallback(async () => {
    await orchestratorRef.current?.stop();
  }, []);

  const pause = useCallback(() => {
    orchestratorRef.current?.pause();
  }, []);

  const resume = useCallback(() => {
    orchestratorRef.current?.resume();
  }, []);

  const interrupt = useCallback((reason?: "user-barge-in" | "ai-self-correct") => {
    orchestratorRef.current?.interrupt(reason);
  }, []);

  const feedLLMToken = useCallback((token: string) => {
    orchestratorRef.current?.feedLLMToken(token);
  }, []);

  const feedBlackboardOp = useCallback((op: BlackboardOp) => {
    orchestratorRef.current?.feedBlackboardOp(op);
  }, []);

  const endLLMStream = useCallback(async () => {
    await orchestratorRef.current?.endLLMStream();
  }, []);

  return {
    phase,
    isConnected,
    isUserSpeaking,
    isAISpeaking,
    start,
    stop,
    pause,
    resume,
    interrupt,
    feedLLMToken,
    feedBlackboardOp,
    endLLMStream,
  };
}

// Type imports needed
import type { ConversationPhase, BlackboardOp } from "../lib/conversationOrchestrator";