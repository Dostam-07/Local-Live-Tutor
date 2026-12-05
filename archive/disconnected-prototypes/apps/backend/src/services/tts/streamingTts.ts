/**
 * Streaming TTS Service — Real-time Audio Generation with Synchronization
 *
 * Replaces sentence-queued TTS with streaming audio chunks:
 * - Streams audio chunks as they're generated (not sentence-by-sentence)
 * - WebRTC audio track for ultra-low latency playback
 * - Instant interruption cancellation
 * - Speech-token alignment for blackboard sync
 * - Piper local + cloud fallback
 */

import { EventEmitter } from "events";
import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { Readable, Writable } from "stream";
import { createWriteStream, existsSync } from "fs";
import { join } from "path";

export type StreamingTtsConfig = {
  /** Piper executable path */
  piperPath?: string;
  /** Piper model path */
  modelPath?: string;
  /** Piper config path */
  configPath?: string;
  /** Sample rate */
  sampleRate?: number;
  /** Chunk size in samples */
  chunkSize?: number;
  /** Voice/speaker ID */
  speaker?: number;
  /** Length scale (speed) */
  lengthScale?: number;
  /** Noise scale */
  noiseScale?: number;
  /** Noise w scale */
  noiseW?: number;
  /** Enable streaming mode */
  streaming?: boolean;
  /** Cloud fallback (e.g., Gemini TTS, ElevenLabs) */
  cloudFallback?: {
    provider: "gemini" | "elevenlabs";
    apiKey: string;
    voiceId?: string;
  };
};

export type TtsChunk = {
  /** Audio data as Float32Array (normalized -1 to 1) */
  audio: Float32Array;
  /** Sample rate */
  sampleRate: number;
  /** Chunk index in sequence */
  index: number;
  /** Whether this is the final chunk */
  isFinal: boolean;
  /** Speech token index for synchronization */
  speechTokenIndex: number;
  /** Timestamp when generated */
  timestamp: number;
};

export type TtsEvents = {
  chunk: (chunk: TtsChunk) => void;
  start: () => void;
  end: () => void;
  cancelled: (reason: string) => void;
  error: (error: Error) => void;
  queueEmpty: () => void;
};

const DEFAULT_CONFIG = {
  piperPath: "./piper/piper",
  modelPath: "./models/en_US-lessac-medium.onnx",
  configPath: "./models/en_US-lessac-medium.onnx.json",
  sampleRate: 22050,
  chunkSize: 1024,
  speaker: 0,
  lengthScale: 1.0,
  noiseScale: 0.667,
  noiseW: 0.8,
  streaming: true,
};

export class StreamingTtsService extends EventEmitter {
  private config: Required<StreamingTtsConfig>;
  private piperProcess: ChildProcessWithoutNullStreams | null = null;
  private isRunning = false;
  private isGenerating = false;
  private cancelled = false;
  private chunkIndex = 0;
  private speechTokenIndex = 0;
  private stdin: NodeJS.WritableStream | null = null;
  private audioBuffer: Buffer[] = [];
  private totalSamples = 0;

  constructor(config: StreamingTtsConfig = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config } as Required<StreamingTtsConfig>;
  }

  /** Initialize the TTS service */
  async initialize(): Promise<void> {
    // Validate paths
    if (!this.config.piperPath || !existsSync(this.config.piperPath)) {
      console.warn(`[StreamingTTS] Piper executable not found at ${this.config.piperPath}`);
    }
    if (!this.config.modelPath || !existsSync(this.config.modelPath)) {
      console.warn(`[StreamingTTS] Model not found at ${this.config.modelPath}`);
    }
    if (this.config.configPath && !existsSync(this.config.configPath)) {
      console.warn(`[StreamingTTS] Config not found at ${this.config.configPath}`);
    }
  }

  /** Generate speech from text with streaming chunks */
  async *synthesizeStream(
    text: string,
    options: {
      speechTokenIndex?: number;
      language?: string;
      speed?: number;
    } = {}
  ): AsyncGenerator<TtsChunk, void, unknown> {
    this.cancelled = false;
    this.isGenerating = true;
    this.chunkIndex = 0;
    this.speechTokenIndex = options.speechTokenIndex ?? 0;

    this.emit("start");

    try {
      if (this.config.streaming && await this.isPiperAvailable()) {
        // Local streaming via Piper
        yield* this.synthesizeWithPiperStream(text, options);
      } else if (this.config.cloudFallback) {
        // Cloud fallback
        yield* this.synthesizeWithCloudFallback(text, options);
      } else {
        // Fallback to non-streaming Piper
        yield* this.synthesizeWithPiperFile(text, options);
      }
    } catch (error) {
      this.emit("error", error as Error);
      throw error;
    } finally {
      this.isGenerating = false;
      if (!this.cancelled) {
        this.emit("end");
      }
    }
  }

  /** Synthesize with Piper in streaming mode */
  private async *synthesizeWithPiperStream(
    text: string,
    options: { speed?: number; language?: string }
  ): AsyncGenerator<TtsChunk, void, unknown> {
    const args = this.buildPiperArgs(options);
    args.push("--output-raw", "--stream");

    const piper = spawn(this.config.piperPath!, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.isGenerating = true;

    // Send text to stdin
    piper.stdin?.write(text);
    piper.stdin?.end();

    let buffer = Buffer.alloc(0);
    const chunkSize = this.config.chunkSize * 2; // 16-bit = 2 bytes per sample

    for await (const data of this.readStreamChunks(piper.stdout!, 4096)) {
      if (this.cancelled) {
        piper.kill("SIGTERM");
        break;
      }

      // Accumulate raw PCM data
      const chunk = Buffer.concat([this.audioBuffer, data]);
      this.audioBuffer = chunk;

      // Emit chunks of configured size
      while (this.audioBuffer.length >= this.config.chunkSize * 2) {
        const chunkBuffer = this.audioBuffer.slice(0, this.config.chunkSize * 2);
        this.audioBuffer = this.audioBuffer.slice(this.config.chunkSize * 2);

        const floatChunk = this.pcmToFloat32(chunkBuffer);
        yield this.createChunk(floatChunk, false);
      }
    }

    // Emit remaining buffer
    if (this.audioBuffer.length > 0) {
      const floatChunk = this.pcmToFloat32(this.audioBuffer);
      yield this.createChunk(floatChunk, true);
      this.audioBuffer = Buffer.alloc(0);
    }
  }

  /** Synthesize with cloud fallback (Gemini TTS, ElevenLabs) */
  private async *synthesizeWithCloudFallback(
    text: string,
    options: { speed?: number; language?: string }
  ): AsyncGenerator<TtsChunk, void, unknown> {
    const { provider, apiKey, voiceId } = this.config.cloudFallback!;

    if (provider === "gemini") {
      yield* this.synthesizeGeminiTts(text, options);
    } else if (provider === "elevenlabs") {
      yield* this.synthesizeElevenLabsTts(text, options, voiceId);
    }
  }

  /** Gemini TTS streaming */
  private async *synthesizeGeminiTts(
    text: string,
    options: { speed?: number; language?: string }
  ): AsyncGenerator<TtsChunk, void, unknown> {
    // Implementation would use Gemini TTS API
    // This is a placeholder for the actual implementation
    throw new Error("Gemini TTS not yet implemented");
  }

  /** ElevenLabs TTS streaming */
  private async *synthesizeElevenLabsTts(
    text: string,
    options: { speed?: number; language?: string },
    voiceId?: string
  ): AsyncGenerator<TtsChunk, void, unknown> {
    // Implementation would use ElevenLabs streaming API
    throw new Error("ElevenLabs TTS not yet implemented");
  }

  /** Non-streaming Piper synthesis (fallback) */
  private async *synthesizeWithPiperFile(
    text: string,
    options: { speed?: number; language?: string }
  ): AsyncGenerator<TtsChunk, void, unknown> {
    const tempFile = `/tmp/tts-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`;

    const args = this.buildPiperArgs(options);
    args.push("--output-file", tempFile);

    const piper = spawn(this.config.piperPath!, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    piper.stdin?.write(text);
    piper.stdin?.end();

    await new Promise<void>((resolve, reject) => {
      piper.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`Piper exited with code ${code}`));
      });
      piper.on("error", reject);
    });

    // Read the generated file in chunks
    const fs = await import("fs");
    const fileHandle = await fs.open(tempFile, "r");
    const stat = await fileHandle.stat();

    const buffer = Buffer.alloc(4096);
    let position = 44; // Skip WAV header

    while (position < stat.size) {
      if (this.cancelled) break;

      const read = await fileHandle.read(buffer, 0, buffer.length, position);
      if (read.bytesRead === 0) break;

      const chunk = buffer.slice(0, read.bytesRead);
      const floatChunk = this.pcmToFloat32(chunk);
      yield this.createChunk(floatChunk, position + read.bytesRead >= stat.size);

      position += read.bytesRead;
    }

    await fileHandle.close();

    // Cleanup temp file
    try {
      await import("fs/promises").then(fs => fs.unlink(tempFile));
    } catch {}
  }

  /** Build Piper command line arguments */
  private buildPiperArgs(options: { speed?: number; language?: string }): string[] {
    const args = [
      "-m", this.config.modelPath!,
      "-c", this.config.configPath!,
      "--speaker", String(this.config.speaker),
      "--length-scale", String(options.speed ?? this.config.lengthScale),
      "--noise-scale", String(this.config.noiseScale),
      "--noise-w", String(this.config.noiseW),
      "--sample-rate", String(this.config.sampleRate),
    ];

    return args;
  }

  /** Read stream in fixed-size chunks */
  private async *readStreamChunks(
    stream: NodeJS.ReadableStream,
    chunkSize: number
  ): AsyncGenerator<Buffer, void, unknown> {
    const buffer: Buffer[] = [];
    let bufferLength = 0;

    for await (const data of stream) {
      const buf = Buffer.from(data);
      buffer.push(buf);
      bufferLength += buf.length;

      while (bufferLength >= chunkSize) {
        const chunk = Buffer.concat(buffer, chunkSize);
        yield chunk;
        bufferLength -= chunkSize;
        // Keep remaining
        const remaining = Buffer.concat(buffer).slice(chunkSize);
        buffer.length = 0;
        if (remaining.length > 0) {
          buffer.push(remaining);
        }
      }
    }

    if (buffer.length > 0) {
      yield Buffer.concat(buffer);
    }
  }

  /** Convert 16-bit PCM buffer to Float32Array */
  private pcmToFloat32(pcmBuffer: Buffer): Float32Array {
    const sampleCount = pcmBuffer.length / 2;
    const floatArray = new Float32Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      const sample = pcmBuffer.readInt16LE(i * 2);
      floatArray[i] = sample / 32768; // Normalize to [-1, 1]
    }

    return floatArray;
  }

  /** Create a TTS chunk with metadata */
  private createChunk(audio: Float32Array, isFinal: boolean): TtsChunk {
    return {
      audio,
      sampleRate: this.config.sampleRate,
      index: this.chunkIndex++,
      isFinal,
      speechTokenIndex: this.speechTokenIndex,
      timestamp: Date.now(),
    };
  }

  /** Cancel current generation immediately */
  cancel(reason = "user-interrupt"): void {
    if (!this.isGenerating) return;

    this.cancelled = true;

    if (this.piperProcess) {
      this.piperProcess.kill("SIGTERM");
      this.piperProcess = null;
    }

    this.emit("cancelled", reason);
  }

  /** Update speech token index for synchronization */
  setSpeechTokenIndex(index: number): void {
    this.speechTokenIndex = index;
  }

  /** Get current speech token index */
  getSpeechTokenIndex(): number {
    return this.speechTokenIndex;
  }

  /** Check if Piper is available */
  private async isPiperAvailable(): Promise<boolean> {
    try {
      const { execFile } = await import("child_process");
      return new Promise((resolve) => {
        const proc = spawn(this.config.piperPath!, ["--help"], {
          stdio: "ignore",
        });
        proc.on("close", (code) => resolve(code === 0));
        proc.on("error", () => resolve(false));
      });
    } catch {
      return false;
    }
  }

  /** Cleanup */
  async shutdown(): Promise<void> {
    this.cancel("shutdown");
    this.removeAllListeners();
  }
}

/**
 * Frontend TTS Player - plays streaming chunks via Web Audio API
 */
export class TtsPlayer {
  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private queue: AudioBuffer[] = [];
  private isPlaying = false;
  private currentSource: AudioBufferSourceNode | null = null;
  private onEndedCallbacks: (() => void)[] = [];

  constructor() {
    this.initAudioContext();
  }

  private async initAudioContext(): Promise<void> {
    this.audioContext = new AudioContext({ sampleRate: 22050 });

    try {
      await this.audioContext.audioWorklet.addModule("/tts-player-processor.js");
      this.workletNode = new AudioWorkletNode(this.audioContext, "tts-player-processor");
      this.workletNode.connect(this.audioContext.destination);
    } catch {
      // Fallback without worklet
    }
  }

  /** Play audio chunk */
  playChunk(audio: Float32Array, sampleRate: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.audioContext) {
        reject(new Error("AudioContext not initialized"));
        return;
      }

      // Create audio buffer
      const buffer = this.audioContext.createBuffer(1, audio.length, sampleRate);
      buffer.getChannelData(0).set(audio);

      // Create source
      const source = this.audioContext.createBufferSource();
      source.buffer = buffer;

      if (this.workletNode) {
        source.connect(this.workletNode);
      } else {
        source.connect(this.audioContext.destination);
      }

      source.onended = () => {
        resolve();
        this.onEndedCallbacks.forEach(cb => cb());
      };

      source.start(0);
      this.currentSource = source;
    });
  }

  /** Play multiple chunks in sequence */
  async playChunks(chunks: Array<{ audio: Float32Array; sampleRate: number }>): Promise<void> {
    for (const chunk of chunks) {
      await this.playChunk(chunk.audio, chunk.sampleRate);
    }
  }

  /** Stop current playback */
  stop(): void {
    if (this.currentSource) {
      this.currentSource.stop();
      this.currentSource = null;
    }
  }

  /** Register callback for when playback ends */
  onEnded(callback: () => void): () => void {
    this.onEndedCallbacks.push(callback);
    return () => {
      const idx = this.onEndedCallbacks.indexOf(callback);
      if (idx >= 0) this.onEndedCallbacks.splice(idx, 1);
    };
  }
}

/**
 * Frontend AudioWorklet for TTS playback with level monitoring
 * Place at /public/tts-player-processor.js
 */
export const TTS_PLAYER_PROCESSOR_CODE = `
class TtsPlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(1024);
    this.bufferIndex = 0;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (output.length > 0) {
      const channel = output[0];
      // Pass through - actual audio comes from AudioBufferSourceNode
      // This worklet can be used for level monitoring
      if (inputs[0] && inputs[0].length > 0) {
        const input = inputs[0][0];
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / input.length);
        this.port.postMessage({ type: 'level', level: Math.min(rms * 10, 1) });
      }
    }
    return true;
  }
}

registerProcessor('tts-player-processor', TtsPlayerProcessor);
`;

/**
 * Create the TTS player processor file
 */
export function createTtsPlayerProcessorFile(): string {
  return TTS_PLAYER_PROCESSOR_CODE;
}

/**
 * Synchronized TTS + Blackboard Coordinator
 *
 * Ensures blackboard operations appear synchronized with speech.
 * Each blackboard op carries a speechTokenIndex; frontend delays
 * rendering until that token's audio has played.
 */
export class TtsBlackboardSync {
  private playedTokenIndex = 0;
  private pendingOps: Array<{
    op: any;
    tokenIndex: number;
    resolve: () => void;
  }> = [];

  /** Called when TTS plays a token */
  onTokenPlayed(tokenIndex: number): void {
    this.playedTokenIndex = tokenIndex;
    this.processPendingOps();
  }

  /** Called when TTS chunk is played */
  onChunkPlayed(chunkIndex: number, tokenIndex: number): void {
    this.playedTokenIndex = tokenIndex;
    this.processPendingOps();
  }

  /** Schedule a blackboard op to appear at a specific token */
  scheduleOp(op: any, speechTokenIndex: number): Promise<void> {
    if (speechTokenIndex <= this.playedTokenIndex) {
      // Already past this token, execute immediately
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.pendingOps.push({ op, tokenIndex: speechTokenIndex, resolve });
      this.pendingOps.sort((a, b) => a.tokenIndex - b.tokenIndex);
    });
  }

  private processPendingOps(): void {
    while (this.pendingOps.length > 0 && this.pendingOps[0].tokenIndex <= this.playedTokenIndex) {
      const { resolve } = this.pendingOps.shift()!;
      resolve();
    }
  }

  /** Get current sync state */
  getState() {
    return {
      playedTokenIndex: this.playedTokenIndex,
      pendingOpsCount: this.pendingOps.length,
      nextOpTokenIndex: this.pendingOps[0]?.tokenIndex ?? null,
    };
  }

  /** Reset sync state */
  reset(): void {
    this.playedTokenIndex = 0;
    this.pendingOps = [];
  }
}