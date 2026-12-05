/**
 * Conversation Orchestrator — the brain of the real-time conversational AI.
 *
 * This manages the concurrent states of listening, reasoning, speaking, and
 * blackboard operations. Unlike the old rigid state machine, this supports
 * overlapping operations: we can listen while speaking (barge-in), reason
 * while listening (incremental), and update the blackboard while speaking.
 *
 * Architecture:
 * - AudioTransport handles WebRTC audio I/O
 * - Silero VAD (via AudioWorklet) provides voice activity detection
 * - Incremental ASR feeds partial transcripts
 * - Streaming LLM produces tokens incrementally
 * - Streaming TTS (Piper) produces audio chunks
 * - Blackboard ops stream alongside speech tokens
 * - Backchannel model runs in parallel for acknowledgements
 */

import { AudioTransport, type AudioTransportConfig } from "./audioTransport";
import { LiveSpeechExtractor, completedSentences } from "./liveSpeech";
import { SpeechQueue } from "./speechQueue";
import { scanSentences } from "./liveSpeech";
import { toSpeechChunks } from "./speechText";
import type { LessonLanguage } from "@local-live-tutor/shared";
import type { TutorVoicePref } from "./tutorVoice";

export type ConversationPhase =
  | "idle"
  | "listening"
  | "reasoning"
  | "speaking"
  | "interrupted"
  | "paused";

export type ConversationEvent =
  | { type: "phase-change"; phase: ConversationPhase }
  | { type: "user-speech-start" }
  | { type: "user-speech-end"; transcript: string }
  | { type: "user-interim"; text: string }
  | { type: "ai-token"; token: string }
  | { type: "ai-sentence"; text: string }
  | { type: "ai-speech-start" }
  | { type: "ai-speech-chunk"; audio: Float32Array }
  | { type: "ai-speech-end" }
  | { type: "blackboard-op"; op: BlackboardOp }
  | { type: "backchannel"; text: string }
  | { type: "interruption"; reason: "user-barge-in" | "ai-self-correct" }
  | { type: "error"; message: string };

export type BlackboardOp = {
  type: string;
  payload: Record<string, unknown>;
  speechTokenIndex?: number; // For sync with speech
};

export type ConversationConfig = {
  /** Audio transport configuration */
  audioTransport: AudioTransportConfig;
  /** Language for STT/TTS */
  language: LessonLanguage;
  /** TTS voice preference */
  voicePref: TutorVoicePref;
  /** Session ID for context */
  sessionId: string;
  /** API endpoint for streaming LLM */
  llmEndpoint: string;
  /** Callbacks */
  onEvent: (event: ConversationEvent) => void;
  onBlackboardOp: (op: BlackboardOp) => void;
  onTranscript: (text: string, isFinal: boolean) => void;
};

export class ConversationOrchestrator {
  private config: ConversationConfig;
  private audioTransport: AudioTransport;
  private liveSpeechExtractor: LiveSpeechExtractor;
  private speechQueue: SpeechQueue;
  private phase: ConversationPhase = "idle";
  private isUserSpeaking = false;
  private userTranscript = "";
  private userInterim = "";
  private aiReasoningBuffer = "";
  private aiSentenceBuffer = "";
  private aiTokensSinceSentence = 0;
  private speechTokenIndex = 0;
  private interruptionToken: { cancel: () => void } | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly COMMIT_DELAY_MS = 800; // Adaptive, shorter than old 1200ms
  private readonly MAX_SENTENCE_TOKENS = 30; // Rough token count before forcing sentence

  constructor(config: ConversationConfig) {
    this.config = config;

    // Initialize audio transport
    this.audioTransport = new AudioTransport({
      signalingUrl: config.audioTransport.signalingUrl,
      onStateChange: (state) => this.handleTransportStateChange(state),
      onAudioLevel: (level) => this.handleAudioLevel(level),
      onIncomingAudio: (audio) => this.handleIncomingAudio(audio),
      onError: (error) => this.emit({ type: "error", message: error.message }),
    });

    // Initialize speech processing
    this.liveSpeechExtractor = new LiveSpeechExtractor("message");
    this.speechQueue = new SpeechQueue({
      language: config.language,
      voicePref: config.voicePref,
      onSpeakingChange: (speaking) => {
        if (speaking) {
          this.setPhase("speaking");
          this.emit({ type: "ai-speech-start" });
        } else {
          this.emit({ type: "ai-speech-end" });
          if (this.phase === "speaking") {
            this.setPhase(this.isUserSpeaking ? "listening" : "idle");
          }
        }
      },
    });
  }

  /** Current conversation phase */
  get currentPhase(): ConversationPhase {
    return this.phase;
  }

  /** Connect and start the conversation */
  async start(): Promise<void> {
    await this.audioTransport.connect();
    await this.audioTransport.startCapture();
    this.setPhase("listening");
    this.emit({ type: "phase-change", phase: "listening" });
  }

  /** Stop the conversation */
  async stop(): Promise<void> {
    await this.audioTransport.stopCapture();
    await this.audioTransport.disconnect();
    this.clearSilenceTimer();
    this.setPhase("idle");
    this.emit({ type: "phase-change", phase: "idle" });
  }

  /** Pause listening (e.g., during AI thinking) */
  pause(): void {
    this.setPhase("paused");
    this.clearSilenceTimer();
  }

  /** Resume listening */
  resume(): void {
    if (this.phase === "paused") {
      this.setPhase("listening");
    }
  }

  /** Handle user interruption (barge-in) */
  interrupt(reason: "user-barge-in" | "ai-self-correct" = "user-barge-in"): void {
    // 1. Stop current AI speech immediately
    this.speechQueue.stop();
    this.interruptionToken?.cancel?.();

    // 2. Clear AI buffers
    this.aiReasoningBuffer = "";
    this.aiSentenceBuffer = "";
    this.aiTokensSinceSentence = 0;

    // 3. Emit interruption event
    this.emit({ type: "interruption", reason });
    this.setPhase("interrupted");

    // 4. Resume listening after brief pause
    setTimeout(() => {
      if (this.phase === "interrupted") {
        this.setPhase("listening");
      }
    }, 100);
  }

  /** Feed LLM token (streaming) */
  feedLLMToken(token: string): void {
    if (this.phase === "interrupted") return;

    this.aiReasoningBuffer += token;
    this.aiSentenceBuffer += token;
    this.aiTokensSinceSentence++;
    this.speechTokenIndex++;

    this.emit({ type: "ai-token", token });

    // Check for sentence boundaries
    const sentences = scanSentences(this.aiSentenceBuffer);
    const completed = sentences.slice(0, -1); // All but potentially incomplete last
    const lastIncomplete = sentences[sentences.length - 1];

    for (const s of completed) {
      this.handleCompletedSentence(s.text);
    }

    // Keep incomplete buffer
    if (lastIncomplete) {
      this.aiSentenceBuffer = lastIncomplete.text;
    } else {
      this.aiSentenceBuffer = "";
    }

    // Force sentence if too many tokens without boundary
    if (this.aiTokensSinceSentence >= this.MAX_SENTENCE_TOKENS && this.aiSentenceBuffer.length > 0) {
      this.handleCompletedSentence(this.aiSentenceBuffer);
      this.aiSentenceBuffer = "";
      this.aiTokensSinceSentence = 0;
    }
  }

  /** Feed blackboard operation (from LLM stream) */
  feedBlackboardOp(op: BlackboardOp): void {
    op.speechTokenIndex = this.speechTokenIndex;
    this.config.onBlackboardOp(op);
    this.emit({ type: "blackboard-op", op });
  }

  /** Signal end of LLM stream */
  async endLLMStream(): Promise<void> {
    // Flush any remaining sentence
    if (this.aiSentenceBuffer.trim().length > 0) {
      this.handleCompletedSentence(this.aiSentenceBuffer.trim());
    }
    const flush = this.liveSpeechExtractor.flush();
    if (flush) {
      this.handleCompletedSentence(flush);
    }
    await this.speechQueue.drain(); // Wait for TTS to finish
  }

  private handleCompletedSentence(text: string): void {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;

    this.aiTokensSinceSentence = 0;

    // Send to TTS queue
    const chunks = toSpeechChunks(trimmed, 180, this.config.language);
    this.speechQueue.enqueue(chunks);

    this.emit({ type: "ai-sentence", text: trimmed });
  }

  private handleTransportStateChange(state: AudioTransportState): void {
    // Handle transport-level state changes
  }

  private handleAudioLevel(level: number): void {
    // Could use for VAD visualization
  }

  private handleIncomingAudio(audio: Float32Array): void {
    // Process incoming TTS audio from server (if using server TTS)
    // For now, we use local Piper TTS via SpeechQueue
  }

  private handleAudioLevelFromVAD(level: number): void {
    // VAD-based audio level for UI
  }

  private setPhase(phase: ConversationPhase): void {
    if (this.phase !== phase) {
      this.phase = phase;
      this.emit({ type: "phase-change", phase });
    }
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private armSilenceTimer(): void {
    this.clearSilenceTimer();
    this.silenceTimer = setTimeout(() => {
      this.commitUserTurn();
    }, this.COMMIT_DELAY_MS);
  }

  private commitUserTurn(): void {
    const text = `${this.userTranscript} ${this.userInterim}`.trim();
    if (text.length > 0) {
      this.userTranscript = "";
      this.userInterim = "";
      this.setPhase("reasoning");
      this.emit({ type: "user-speech-end", transcript: text });
      this.emit({ type: "phase-change", phase: "reasoning" });

      // Here we would start the LLM stream
      // For now, this is a placeholder - the actual LLM streaming
      // would be initiated by the consumer of this class
    }
  }

  private emit(event: ConversationEvent): void {
    this.config.onEvent(event);
  }
}

/**
 * Hook for using the conversation orchestrator in React components
 */
export function useConversationOrchestrator(config: ConversationConfig) {
  // This would be implemented as a React hook
  // For now, returning the class for direct use
  return { ConversationOrchestrator };
}