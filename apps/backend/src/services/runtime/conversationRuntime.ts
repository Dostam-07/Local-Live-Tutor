/**
 * Session Conversation Runtime (Phase 1).
 * Owns per-session TurnSnapshot state, continuous PCM VAD + incremental ASR,
 * semantic endpointing, interruption classification, and active generation
 * AbortController cancellation.
 */
import {
  classifyInterruption,
  createInitialTurnSnapshot,
  evaluateEndpointing,
  isTutorTurnActive,
  transitionTurnState,
  type InputSource,
  type InterruptionClassification,
  type TurnAction,
  type TurnRuntimeEvent,
  type TurnSnapshot,
} from "@local-live-tutor/shared";
import { IncrementalAsrService } from "./asr.js";
import { ServerVadDetector } from "./vad.js";

export type RuntimeOutboundEvent =
  | { type: "turn.state"; snapshot: TurnSnapshot; actions: TurnAction[] }
  | { type: "vad.state"; isSpeech: boolean; probability: number; speechDurationMs: number; silenceDurationMs: number }
  | { type: "asr.partial"; text: string; source: "server" | "client" }
  | { type: "asr.final"; text: string; source: "server" | "client" }
  | { type: "endpoint.decision"; shouldCommit: boolean; reason: string; recommendedSilenceMs: number }
  | { type: "interruption.classified"; classification: InterruptionClassification }
  | { type: "tutor.backchannel"; text: string; timestamp: number }
  | { type: "generation.cancelled"; generationId: string | null; reason: string }
  | { type: "error"; message: string };

const TUTOR_BACKCHANNELS = ["Mm-hmm.", "Go on.", "I see, keep going."] as const;

export class SessionConversationRuntime {
  private snapshot: TurnSnapshot;
  private readonly vad: ServerVadDetector;
  private readonly asr: IncrementalAsrService;
  private activeAbort: AbortController | null = null;
  private listeners = new Set<(event: RuntimeOutboundEvent) => void>();
  private audioFrameListeners = new Set<(samples: Int16Array) => void>();
  private lastBackchannelAt = 0;
  private backchannelIndex = 0;
  private readonly backchannelEnabled: boolean;
  private readonly backchannelMinIntervalMs: number;
  private readonly backchannelCooldownMs: number;

  constructor(
    readonly sessionId: string,
    opts: {
      vadModelPath?: string;
      whisperUrl?: string;
      backchannelEnabled?: boolean;
      backchannelMinIntervalMs?: number;
      backchannelCooldownMs?: number;
    } = {},
  ) {
    this.snapshot = createInitialTurnSnapshot(sessionId);
    this.vad = new ServerVadDetector({ modelPath: opts.vadModelPath });
    this.asr = new IncrementalAsrService(opts.whisperUrl);
    this.backchannelEnabled = opts.backchannelEnabled ?? true;
    this.backchannelMinIntervalMs = opts.backchannelMinIntervalMs ?? 2600;
    this.backchannelCooldownMs = opts.backchannelCooldownMs ?? 6000;
  }

  subscribeAudioFrames(listener: (samples: Int16Array) => void): () => void {
    this.audioFrameListeners.add(listener);
    return () => this.audioFrameListeners.delete(listener);
  }

  getSnapshot(): TurnSnapshot {
    return { ...this.snapshot };
  }

  subscribe(listener: (event: RuntimeOutboundEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: RuntimeOutboundEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  dispatch(event: TurnRuntimeEvent): { snapshot: TurnSnapshot; actions: TurnAction[] } {
    const { snapshot, actions } = transitionTurnState(this.snapshot, event);
    this.snapshot = snapshot;
    for (const action of actions) {
      if (action.type === "cancel_generation") {
        this.abortActiveGeneration(action.reason);
      }
    }
    this.emit({ type: "turn.state", snapshot, actions });
    return { snapshot, actions };
  }

  registerGeneration(turnId: string, generationId: string): AbortController {
    this.abortActiveGeneration("superseded");
    const controller = new AbortController();
    this.activeAbort = controller;
    this.dispatch({ type: "generation.start", turnId, generationId });
    return controller;
  }

  abortActiveGeneration(reason = "user_cancelled"): boolean {
    if (!this.activeAbort) return false;
    const genId = this.snapshot.generationId;
    this.activeAbort.abort(reason);
    this.activeAbort = null;
    this.dispatch({ type: "generation.cancelled", generationId: genId ?? undefined });
    this.emit({ type: "generation.cancelled", generationId: genId, reason });
    return true;
  }

  /**
   * Handles incoming audio PCM16 frames from WebRTC/WebSocket capture.
   */
  async ingestPcm16(samples: Int16Array, now = Date.now()): Promise<void> {
    for (const audioListener of this.audioFrameListeners) {
      audioListener(samples);
    }
    const vadRes = this.vad.processPcm16(samples, now);
    this.emit({
      type: "vad.state",
      isSpeech: vadRes.isSpeech,
      probability: vadRes.probability,
      speechDurationMs: vadRes.speechDurationMs,
      silenceDurationMs: vadRes.silenceDurationMs,
    });

    if (vadRes.speechStart) {
      if (isTutorTurnActive(this.snapshot.state)) {
        const classification = classifyInterruption({
          text: this.snapshot.partialTranscript,
          isTutorActive: true,
          inputSource: "voice",
          speechDurationMs: vadRes.speechDurationMs,
        });
        this.emit({ type: "interruption.classified", classification });
        if (classification.shouldCancelGeneration) {
          this.dispatch({
            type: "interruption.detected",
            kind: classification.kind,
            shouldCancel: true,
            transcript: this.snapshot.partialTranscript,
          });
        }
      } else {
        this.dispatch({ type: "vad.speech_start" });
      }
    }

    if (vadRes.isSpeech) {
      if (
        this.backchannelEnabled &&
        !isTutorTurnActive(this.snapshot.state) &&
        vadRes.speechDurationMs >= this.backchannelMinIntervalMs &&
        Date.now() - this.lastBackchannelAt >= this.backchannelCooldownMs
      ) {
        this.lastBackchannelAt = Date.now();
        const cue = TUTOR_BACKCHANNELS[this.backchannelIndex % TUTOR_BACKCHANNELS.length]!;
        this.backchannelIndex += 1;
        this.emit({ type: "tutor.backchannel", text: cue, timestamp: Date.now() });
      }
      this.asr.appendPcm16(samples);
      if (this.asr.shouldEmitPartial()) {
        try {
          const partial = await this.asr.transcribeBuffered(false);
          if (partial?.text) {
            this.ingestTranscript(partial.text, false, "server", vadRes.speechDurationMs);
          }
        } catch (err) {
          this.emit({
            type: "error",
            message: err instanceof Error ? err.message : "ASR partial error",
          });
        }
      }
    } else if (vadRes.speechEnd) {
      this.dispatch({ type: "vad.speech_end" });
      if (this.asr.isServerAsrConfigured) {
        try {
          const finalRes = await this.asr.transcribeBuffered(true);
          if (finalRes?.text) {
            this.ingestTranscript(finalRes.text, true, "server", 0);
          }
        } catch (err) {
          this.emit({
            type: "error",
            message: err instanceof Error ? err.message : "ASR final error",
          });
        }
      }
    }

    // Evaluate semantic endpointing on silence frames when transcript exists
    const candidateText = [this.snapshot.finalTranscript, this.snapshot.partialTranscript]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (!vadRes.isSpeech && candidateText && this.snapshot.state === "endpointing") {
      const decision = evaluateEndpointing({
        transcript: candidateText,
        silenceMs: vadRes.silenceDurationMs,
        isSpeaking: false,
      });
      this.emit({
        type: "endpoint.decision",
        shouldCommit: decision.shouldCommit,
        reason: decision.reason,
        recommendedSilenceMs: decision.recommendedSilenceMs,
      });
      if (decision.shouldCommit) {
        this.dispatch({
          type: "endpoint.commit",
          turnId: crypto.randomUUID(),
          text: candidateText,
          inputSource: "voice",
        });
      }
    }
  }

  /**
   * Handles partial or final transcript text (from server Whisper or client Web Speech).
   */
  ingestTranscript(
    text: string,
    isFinal: boolean,
    source: "server" | "client",
    speechDurationMs = 0,
  ): InterruptionClassification | null {
    const clean = text.trim();
    if (!clean) return null;

    if (isTutorTurnActive(this.snapshot.state)) {
      const classification = classifyInterruption({
        text: clean,
        isTutorActive: true,
        inputSource: "voice",
        speechDurationMs,
      });
      this.emit({ type: "interruption.classified", classification });
      this.dispatch({
        type: "interruption.detected",
        kind: classification.kind,
        shouldCancel: classification.shouldCancelGeneration,
        transcript: clean,
      });
      if (!classification.shouldCancelGeneration) {
        return classification;
      }
    }

    if (isFinal) {
      this.dispatch({ type: "asr.final", text: clean });
      this.emit({ type: "asr.final", text: clean, source });
    } else {
      this.dispatch({ type: "asr.partial", text: clean });
      this.emit({ type: "asr.partial", text: clean, source });
    }
    return null;
  }

  /**
   * Handles typed conversation turn — always available regardless of voice state.
   */
  submitTypedTurn(text: string): { turnId: string; snapshot: TurnSnapshot } {
    const turnId = crypto.randomUUID();
    const { snapshot } = this.dispatch({
      type: "text.submit",
      turnId,
      text,
    });
    return { turnId, snapshot };
  }
}

export class RuntimeRegistry {
  private readonly runtimes = new Map<string, SessionConversationRuntime>();

  getOrCreate(
    sessionId: string,
    opts: {
      vadModelPath?: string;
      whisperUrl?: string;
      backchannelEnabled?: boolean;
      backchannelMinIntervalMs?: number;
      backchannelCooldownMs?: number;
    } = {},
  ): SessionConversationRuntime {
    let rt = this.runtimes.get(sessionId);
    if (!rt) {
      rt = new SessionConversationRuntime(sessionId, opts);
      this.runtimes.set(sessionId, rt);
    }
    return rt;
  }

  get(sessionId: string): SessionConversationRuntime | undefined {
    return this.runtimes.get(sessionId);
  }
}
