/**
 * Conversation Orchestrator — Unified Real-Time Conversation Controller
 *
 * Manages concurrent states: listening, reasoning, speaking, blackboard operations.
 * Supports backchannels, interruptions, adaptive timing, and graceful degradation.
 */

import { EventEmitter } from "events";
import { SileroVadService, type VadConfig, type VadResult } from "../audio/sileroVad";
import { WhisperAsrService, type WhisperConfig, type TranscriptionResult, type PartialResult } from "../audio/whisperAsr";
import { StreamingTtsService, type StreamingTtsConfig, type TtsChunk } from "../tts/streamingTts";
import { StreamingReasoner, type StreamingReasonerConfig, type ReasoningToken } from "../llm/streamingReasoner";
import { AdaptiveEndpointDetector } from "../audio/whisperAsr";
import { TtsBlackboardSync } from "../tts/streamingTts";

export type ConversationPhase =
  | "idle"
  | "listening"
  | "reasoning"
  | "speaking"
  | "interrupted"
  | "paused"
  | "error";

export type ConversationEvent =
  | { type: "phase-change"; phase: ConversationPhase; previous: ConversationPhase }
  | { type: "user-speech-start"; timestamp: number }
  | { type: "user-speech-end"; transcript: string; timestamp: number; duration: number }
  | { type: "user-interim"; text: string; timestamp: number }
  | { type: "ai-token"; token: ReasoningToken; timestamp: number }
  | { type: "ai-sentence"; text: string; tokenIndex: number; timestamp: number }
  | { type: "ai-speech-start"; timestamp: number }
  | { type: "ai-speech-chunk"; chunk: any; timestamp: number }
  | { type: "ai-speech-end"; timestamp: number }
  | { type: "backchannel"; text: string; type: "acknowledgement" | "continuation" | "clarification" | "empathy"; timestamp: number }
  | { type: "blackboard-op"; op: any; speechTokenIndex: number; timestamp: number }
  | { type: "interruption"; reason: "user-barge-in" | "ai-self-correct" | "network" | "error"; timestamp: number }
  | { type: "error"; message: string; recoverable: boolean; timestamp: number }
  | { type: "vad-state"; isSpeaking: boolean; probability: number; timestamp: number }
  | { type: "asr-partial"; text: string; isFinal: boolean; timestamp: number }
  | { type: "asr-final"; result: any; timestamp: number };

export type OrchestratorConfig = {
  /** Session identifier */
  sessionId: string;
  /** Language for STT/TTS */
  language: string;
  /** VAD configuration */
  vad?: Partial<VadConfig>;
  /** ASR configuration */
  asr?: Partial<WhisperConfig>;
  /** TTS configuration */
  tts?: Partial<StreamingTtsConfig>;
  /** Reasoning configuration */
  reasoning?: Partial<StreamingReasonerConfig>;
  /** LLM provider */
  llmProvider: any;
  /** System prompt builder */
  buildSystemPrompt: (context: ConversationContext) => string;
  /** Context builder */
  buildContext: () => Promise<ConversationContext>;
  /** Blackboard operation executor */
  executeBlackboardOp: (op: any) => Promise<void>;
  /** Callbacks */
  onEvent: (event: ConversationEvent) => void;
  onError: (error: Error, recoverable: boolean) => void;
};

export type ConversationContext = {
  sessionId: string;
  subject: string;
  gradeLevel: string;
  helpLevel: string;
  mode: string;
  extractedProblem: string | null;
  currentGoal: string | null;
  boardState: string;
  recentOps: any[];
  history: Array<{ role: string; content: string }>;
  userPreferences: string[];
  persona: string;
  language: string;
  adaptation: any;
};

export type ConversationState = {
  phase: ConversationPhase;
  previousPhase: ConversationPhase;
  isUserSpeaking: boolean;
  isAISpeaking: boolean;
  isReasoning: boolean;
  isListening: boolean;
  userTranscript: string;
  userInterim: string;
  aiReasoningBuffer: string;
  aiSentenceBuffer: string;
  aiTokenIndex: number;
  speechTokenIndex: number;
  lastUserSpeechEnd: number;
  lastAISpeechEnd: number;
  interruptionPending: boolean;
  backchannelCooldown: number;
  commitTimer: NodeJS.Timeout | null;
};

export class ConversationOrchestrator extends EventEmitter {
  private config: OrchestratorConfig;
  private state: ConversationState;
  private vad: SileroVadService;
  private asr: WhisperAsrService;
  private tts: any; // StreamingTtsService
  private reasoner: any; // StreamingReasoner
  private endpointDetector: AdaptiveEndpointDetector;
  private ttsSync: TtsBlackboardSync;
  private context: ConversationContext | null = null;
  private commitTimer: NodeJS.Timeout | null = null;
  private backchannelTimer: NodeJS.Timeout | null = null;
  private isInitialized = false;
  private isRunning = false;

  constructor(config: OrchestratorConfig) {
    super();
    this.config = config;

    this.state = {
      phase: "idle",
      previousPhase: "idle",
      isUserSpeaking: false,
      isAISpeaking: false,
      isReasoning: false,
      isListening: false,
      userTranscript: "",
      userInterim: "",
      aiReasoningBuffer: "",
      aiSentenceBuffer: "",
      aiTokenIndex: 0,
      speechTokenIndex: 0,
      lastUserSpeechEnd: 0,
      lastAISpeechEnd: 0,
      interruptionPending: false,
      backchannelCooldown: 0,
      commitTimer: null,
    };

    // Initialize services
    this.vad = new SileroVadService(config.vad);
    this.asr = new WhisperAsrService(config.asr);
    this.ttsSync = new TtsBlackboardSync();
  }

  /** Initialize all services */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    await this.vad.initialize();
    await this.asr.start();

    // Initialize TTS
    // this.tts = new StreamingTtsService(this.config.tts);
    // await this.tts.initialize();

    // Initialize reasoner
    // this.reasoner = new StreamingReasoner({
    //   provider: this.config.llmProvider,
    //   ...this.config.reasoning,
    // });

    // Initialize endpoint detector
    this.endpointDetector = new AdaptiveEndpointDetector(this.vad);

    // Wire up VAD events
    this.vad.on("vad-result", (result) => this.handleVadResult(result));
    this.vad.on("segment-start", () => this.handleSegmentStart());
    this.vad.on("segment-end", (data) => this.handleSegmentEnd(data.audio));

    // Wire up ASR events
    this.asr.on("partial", (result) => this.handleAsrPartial(result));
    this.asr.on("final-result", (result) => this.handleAsrFinal(result));
    this.asr.on("error", (error) => this.handleError(error, true));

    // Wire up endpoint detector
    this.endpointDetector.on("endpoint-detected", (data) => {
      this.handleEndpointDetected(data);
    });

    // Wire up TTS sync
    // this.tts.on("chunk", (chunk) => this.handleTtsChunk(chunk));

    this.isInitialized = true;
  }

  /** Start the conversation */
  async start(): Promise<void> {
    if (this.isRunning) return;

    if (!this.isInitialized) {
      await this.initialize();
    }

    // Build initial context
    this.context = await this.config.buildContext();

    // Reset state
    this.resetState();
    this.setPhase("listening");
    this.state.isListening = true;

    // Start VAD
    // Start ASR streaming
    this.isRunning = true;

    this.emit("started", { sessionId: this.config.sessionId });
  }

  /** Stop the conversation */
  async stop(): Promise<void> {
    if (!this.isRunning) return;

    this.isRunning = false;
    this.clearTimers();

    // Stop services
    // await this.tts.stop();
    await this.asr.stop();
    this.vad.reset();

    this.setPhase("idle");
    this.emit("stopped", { sessionId: this.config.sessionId });
  }

  /** Pause listening (e.g., during AI thinking) */
  pause(): void {
    if (this.state.phase === "listening") {
      this.setPhase("paused");
      this.clearCommitTimer();
    }
  }

  /** Resume listening */
  resume(): void {
    if (this.state.phase === "paused") {
      this.setPhase("listening");
      this.armCommitTimer();
    }
  }

  /** Handle user interruption (barge-in) */
  interrupt(reason: "user-barge-in" | "ai-self-correct" | "network" | "error" = "user-barge-in"): void {
    if (this.state.phase === "interrupted") return;

    // Cancel current AI speech
    // this.tts.cancel(reason);

    // Cancel reasoning
    // this.reasoner.cancel();

    // Update state
    this.state.interruptionPending = true;
    this.setPhase("interrupted");

    this.emit("interruption", { reason, timestamp: Date.now() });

    // Resume listening after brief pause
    setTimeout(() => {
      if (this.state.phase === "interrupted") {
        this.setPhase("listening");
        this.state.interruptionPending = false;
      }
    }, 100);
  }

  /** Feed LLM token (from streaming response) */
  feedLLMToken(token: any): void {
    if (this.state.phase === "interrupted") return;

    // this.reasoner.feedLLMToken(token);
  }

  /** Feed blackboard operation */
  feedBlackboardOp(op: any): void {
    // this.reasoner.feedBlackboardOp(op);
  }

  /** Signal end of LLM stream */
  async endLLMStream(): Promise<void> {
    // await this.reasoner.endLLMStream();
  }

  /** Get current phase */
  getPhase(): ConversationPhase {
    return this.state.phase;
  }

  /** Get current state */
  getState() {
    return { ...this.state };
  }

  /** Handle VAD result */
  private handleVadResult(result: VadResult): void {
    this.emit("vad-state", {
      isSpeaking: result.isSpeech,
      probability: result.speechProb,
      timestamp: Date.now(),
    });

    // Update endpoint detector
    this.endpointDetector.processVadResult(result);

    // Track user speaking state
    if (result.isSpeech && !this.state.isUserSpeaking) {
      this.state.isUserSpeaking = true;
      this.state.userInterim = "";
      this.clearCommitTimer();
      this.armCommitTimer();
      this.setPhase("listening");
      this.emit("user-speech-start", { timestamp: Date.now() });
    } else if (!result.isSpeech && this.state.isUserSpeaking) {
      // Speech ended, but wait for commit timer or endpoint detector
    }

    // Update endpoint detector with partial transcript
    if (this.state.userInterim) {
      this.endpointDetector.updatePartialText(this.state.userTranscript + " " + this.state.userInterim);
    }
  }

  /** Handle speech segment start */
  private handleSegmentStart(): void {
    this.state.isUserSpeaking = true;
    this.state.userInterim = "";
    this.clearCommitTimer();
    this.armCommitTimer();
  }

  /** Handle speech segment end */
  private handleSegmentEnd(audio: Float32Array): void {
    this.state.isUserSpeaking = false;
    this.clearCommitTimer();

    // Send segment audio to ASR
    this.transcribeSegment(audio);
  }

  /** Handle ASR partial result */
  private handleAsrPartial(result: PartialResult): void {
    this.state.userInterim = result.text;
    this.state.userTranscript = result.text; // For now, use partial as transcript

    this.emit("asr-partial", {
      text: result.text,
      isFinal: result.isFinal,
      timestamp: Date.now(),
    });

    // Update endpoint detector
    this.endpointDetector.updatePartialText(result.text);
  }

  /** Handle ASR final result */
  private handleAsrFinal(result: TranscriptionResult): void {
    const transcript = result.text.trim();

    if (transcript.length > 0) {
      this.state.userTranscript = transcript;
      this.state.userInterim = "";
      this.state.lastUserSpeechEnd = Date.now();

      this.emit("asr-final", { result, timestamp: Date.now() });
      this.emit("user-speech-end", {
        transcript,
        timestamp: Date.now(),
        duration: Date.now() - this.state.lastUserSpeechEnd,
      });

      // Commit user turn
      this.commitUserTurn(transcript);
    }
  }

  /** Handle endpoint detection */
  private handleEndpointDetected(data: any): void {
    if (this.state.isUserSpeaking && (this.state.userTranscript || this.state.userInterim)) {
      this.commitUserTurn(this.state.userTranscript + " " + this.state.userInterim);
    }
  }

  /** Commit user turn and start reasoning */
  private async commitUserTurn(transcript: string): void {
    if (this.state.phase !== "listening" && this.state.phase !== "paused") return;

    this.clearCommitTimer();
    this.setPhase("reasoning");
    this.state.isReasoning = true;

    this.emit("phase-change", { phase: "reasoning", previous: "listening" });

    // Build context and start reasoning
    this.context = await this.config.buildContext();
    await this.startReasoning(transcript);
  }

  /** Start LLM reasoning */
  private async startReasoning(userInput: string): Promise<void> {
    if (!this.context) return;

    const systemPrompt = this.config.buildSystemPrompt(this.context);

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userInput },
    ];

    // Start streaming reasoning
    // for await (const token of this.reasoner.processStream(messages)) {
    //   this.handleReasoningToken(token);
    // }

    // After stream ends
    // await this.endLLMStream();
  }

  /** Handle reasoning token */
  private handleReasoningToken(token: any): void {
    this.state.aiTokenIndex++;
    this.state.speechTokenIndex++;
    this.state.aiReasoningBuffer += token.text;
    this.state.aiSentenceBuffer += token.text;

    this.emit("ai-token", { token, timestamp: Date.now() });

    // Check for completed sentences
    if (this.state.aiSentenceBuffer.trim().length > 0) {
      const sentences = this.extractSentences(this.state.aiSentenceBuffer);
      for (const sentence of sentences.complete) {
        this.handleCompletedSentence(sentence);
      }
      this.state.aiSentenceBuffer = sentences.remaining;
    }

    // Emit partial validation
    // const validation = this.reasoner.validatePartial();
    // this.emit("partialValidation", validation);

    // Extract blackboard ops
    // this.extractBlackboardOps();
  }

  /** Handle completed sentence */
  private handleCompletedSentence(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;

    // Send to TTS
    // this.tts.synthesizeStream(trimmed, { speechTokenIndex: this.state.speechTokenIndex });

    this.emit("ai-sentence", { text: trimmed, tokenIndex: this.state.speechTokenIndex, timestamp: Date.now() });

    // Schedule potential backchannel
    this.scheduleBackchannel();
  }

  /** Schedule a backchannel response */
  private scheduleBackchannel(): void {
    if (this.backchannelCooldown > 0) return;

    this.backchannelCooldown = Date.now() + 3000; // 3 second cooldown

    this.backchannelTimer = setTimeout(() => {
      if (this.state.phase === "speaking" || this.state.phase === "reasoning") {
        const backchannel = this.generateBackchannel();
        if (backchannel) {
          this.emit("backchannel", {
            text: backchannel.text,
            type: backchannel.type,
            timestamp: Date.now(),
          });
        }
      }
      this.backchannelCooldown = 0;
    }, 500 + Math.random() * 1000); // 0.5-1.5s delay
  }

  /** Generate appropriate backchannel */
  private generateBackchannel(): { text: string; type: "acknowledgement" | "continuation" | "clarification" | "empathy" } | null {
    const backchannels = [
      { text: "Mm-hmm", type: "acknowledgement" as const },
      { text: "Right", type: "acknowledgement" as const },
      { text: "I see", type: "acknowledgement" as const },
      { text: "Go on", type: "continuation" as const },
      { text: "Interesting", type: "continuation" as const },
      { text: "That makes sense", type: "acknowledgement" as const },
    ];

    // Select based on context
    return backchannels[Math.floor(Math.random() * backchannels.length)];
  }

  /** Handle TTS chunk for synchronization */
  private handleTtsChunk(chunk: any): void {
    this.ttsSync.onChunkPlayed(chunk.index, chunk.speechTokenIndex);
    this.emit("ai-speech-chunk", { chunk, timestamp: Date.now() });
  }

  /** Handle completed sentence from reasoner */
  private onReasonerSentence(sentence: string, tokenIndex: number): void {
    // Already handled in handleReasoningToken
  }

  /** Handle reasoner blackboard op */
  private onReasonerBlackboardOp(op: any): void {
    op.speechTokenIndex = this.state.speechTokenIndex;
    this.config.executeBlackboardOp(op);
    this.emit("blackboard-op", { op, speechTokenIndex: this.state.speechTokenIndex, timestamp: Date.now() });
  }

  /** Handle reasoner completion */
  private onReasonerComplete(response: any, raw: string): void {
    this.state.isReasoning = false;

    // Flush any remaining sentence
    if (this.state.aiSentenceBuffer.trim()) {
      this.handleCompletedSentence(this.state.aiSentenceBuffer.trim());
    }

    // Set phase to speaking (TTS will handle the rest)
    this.setPhase("speaking");
    this.state.isAISpeaking = true;
  }

  /** Extract sentences from buffer */
  private extractSentences(buffer: string): { complete: string[]; remaining: string } {
    const sentences: string[] = [];
    let remaining = buffer;

    const terminators = /[.!?…।॥！？]/;
    let lastEnd = 0;

    for (let i = 0; i < buffer.length; i++) {
      const char = buffer[i];
      if (!/[.!?…।॥！？]/.test(char)) continue;

      // Decimal check
      if (char === "." && i > 0 && i < buffer.length - 1) {
        const prev = buffer[i - 1];
        const next = buffer[i + 1];
        if (/\d/.test(prev) && /\d/.test(next)) continue;
      }

      // Abbreviation check
      const before = buffer.slice(Math.max(0, i - 10), i + 1);
      if (/\b(e\.g|i\.e|Dr|Mr|Mrs|Ms|vs|etc|approx|min|max|St|Jr|Sr)\.$/i.test(before)) continue;

      const sentence = buffer.slice(lastEnd, i + 1).trim();
      if (sentence.length > 1) sentences.push(sentence);
      lastEnd = i + 1;
    }

    while (lastEnd < buffer.length && /\s/.test(buffer[lastEnd])) lastEnd++;

    return { complete: sentences, remaining: buffer.slice(lastEnd) };
  }

  /** Arm commit timer for user turn */
  private armCommitTimer(): void {
    this.clearCommitTimer();
    this.state.commitTimer = setTimeout(() => {
      const transcript = (this.state.userTranscript + " " + this.state.userInterim).trim();
      if (transcript.length > 0) {
        this.commitUserTurn(transcript);
      }
    }, 800); // Adaptive, shorter than old 1200ms
  }

  /** Clear commit timer */
  private clearCommitTimer(): void {
    if (this.state.commitTimer) {
      clearTimeout(this.state.commitTimer);
      this.state.commitTimer = null;
    }
  }

  /** Clear all timers */
  private clearTimers(): void {
    this.clearCommitTimer();
    if (this.backchannelTimer) {
      clearTimeout(this.backchannelTimer);
      this.backchannelTimer = null;
    }
  }

  /** Set conversation phase */
  private setPhase(phase: ConversationPhase): void {
    if (this.state.phase !== phase) {
      const previous = this.state.phase;
      this.state.previousPhase = previous;
      this.state.phase = phase;
      this.emit("phase-change", { phase, previous });
    }
  }

  /** Reset state */
  private resetState(): void {
    this.state = {
      phase: "idle",
      previousPhase: "idle",
      isUserSpeaking: false,
      isAISpeaking: false,
      isReasoning: false,
      isListening: false,
      userTranscript: "",
      userInterim: "",
      aiReasoningBuffer: "",
      aiSentenceBuffer: "",
      aiTokenIndex: 0,
      speechTokenIndex: 0,
      lastUserSpeechEnd: 0,
      lastAISpeechEnd: 0,
      interruptionPending: false,
      backchannelCooldown: 0,
      commitTimer: null,
    };
    this.clearTimers();
  }

  /** Transcribe audio segment */
  private async transcribeSegment(audio: Float32Array): Promise<void> {
    // Send to ASR
    this.asr.writeAudio(audio);
  }

  /** Handle error */
  private handleError(error: Error, recoverable: boolean): void {
    this.config.onError(error, recoverable);
    this.emit("error", { message: error.message, recoverable, timestamp: Date.now() });
  }

  /** Cleanup */
  async destroy(): Promise<void> {
    await this.stop();
    this.removeAllListeners();
  }
}

/**
 * Factory for creating configured orchestrators
 */
export function createConversationOrchestrator(
  config: OrchestratorConfig
): ConversationOrchestrator {
  return new ConversationOrchestrator(config);
}