/**
 * Whisper.cpp ASR Service — Local Automatic Speech Recognition
 *
 * Wraps whisper.cpp for real-time streaming transcription with
 * partial results and adaptive endpoint detection.
 */

import { spawn, ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import { Readable, Writable } from "stream";
import { createWriteStream, existsSync } from "fs";
import { join } from "path";

export type WhisperConfig = {
  /** Path to whisper.cpp main executable */
  executablePath: string;
  /** Path to model file (e.g., ggml-base.en.bin) */
  modelPath: string;
  /** Language (empty for auto-detect) */
  language?: string;
  /** Enable word-level timestamps */
  wordTimestamps?: boolean;
  /** Enable partial results during streaming */
  partialResults?: boolean;
  /** Number of threads */
  threads?: number;
  /** Temperature for sampling */
  temperature?: number;
  /** Beam size for beam search */
  beamSize?: number;
  /** Best of N candidates */
  bestOf?: number;
  /** Initial prompt for context */
  initialPrompt?: string;
  /** Suppress blank outputs */
  suppressBlank?: boolean;
  /** Suppress non-speech tokens */
  suppressNonSpeechTokens?: boolean;
  /** Log probability threshold */
  logprobThreshold?: number;
  /** No speech threshold */
  noSpeechThreshold?: number;
};

export type TranscriptionResult = {
  /** Complete transcribed text */
  text: string;
  /** Individual segments with timestamps */
  segments: WhisperSegment[];
  /** Language detected */
  language: string;
  /** Language probability */
  languageProbability: number;
  /** Processing time in ms */
  processingTimeMs: number;
};

export type WhisperSegment = {
  /** Segment start time in seconds */
  start: number;
  /** Segment end time in seconds */
  end: number;
  /** Transcribed text */
  text: string;
  /** Average log probability */
  avgLogprob: number;
  /** Compression ratio */
  compressionRatio: number;
  /** No speech probability */
  noSpeechProb: number;
  /** Word-level timestamps (if enabled) */
  words?: WhisperWord[];
};

export type WhisperWord = {
  word: string;
  start: number;
  end: number;
  probability: number;
};

export type PartialResult = {
  /** Partial text so far */
  text: string;
  /** Whether this is a final result */
  isFinal: boolean;
  /** Segment index */
  segmentIndex: number;
  /** Start time of current segment */
  segmentStart: number;
};

/**
 * Whisper.cpp ASR Service
 *
 * Manages whisper.cpp subprocess for streaming transcription.
 * Supports both file-based and streaming modes.
 */
export class WhisperAsrService extends EventEmitter {
  private config: Required<WhisperConfig>;
  private whisperProcess: ChildProcessWithoutNullStreams | null = null;
  private isRunning = false;
  private stdin: Writable | null = null;
  private audioBuffer: Buffer[] = [];
  private totalAudioBytes = 0;

  constructor(config: Partial<WhisperConfig> = {}) {
    super();

    this.config = {
      executablePath: config.executablePath || "./whisper.cpp/main",
      modelPath: config.modelPath || "./models/ggml-base.en.bin",
      language: config.language || "en",
      wordTimestamps: config.wordTimestamps ?? true,
      partialResults: config.partialResults ?? true,
      threads: config.threads || 4,
      temperature: config.temperature ?? 0.0,
      beamSize: config.beamSize ?? 5,
      bestOf: config.bestOf ?? 1,
      initialPrompt: config.initialPrompt || "",
      suppressBlank: config.suppressBlank ?? true,
      suppressNonSpeechTokens: config.suppressNonSpeechTokens ?? true,
      logprobThreshold: config.logprobThreshold ?? -1.0,
      noSpeechThreshold: config.noSpeechThreshold ?? 0.6,
    };

    // Validate paths
    if (!existsSync(this.config.executablePath)) {
      console.warn(`[WhisperASR] Executable not found at ${this.config.executablePath}`);
    }
    if (!existsSync(this.config.modelPath)) {
      console.warn(`[WhisperASR] Model not found at ${this.config.modelPath}`);
    }
  }

  /** Start whisper.cpp in streaming mode */
  async start(): Promise<void> {
    if (this.isRunning) return;

    const args = this.buildArgs();

    console.log("[WhisperASR] Starting:", this.config.executablePath, args.join(" "));

    this.whisperProcess = spawn(this.config.executablePath, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, OMP_NUM_THREADS: String(this.config.threads) },
    });

    this.isRunning = true;

    // Handle stdout (transcription results)
    this.whisperProcess.stdout?.on("data", (data: Buffer) => {
      this.handleStdout(data);
    });

    // Handle stderr (progress/logs)
    this.whisperProcess.stderr?.on("data", (data: Buffer) => {
      const text = data.toString();
      if (text.includes("[PROGRESS]") || text.includes("[PARTIAL]")) {
        this.handlePartialOutput(text);
      } else if (text.includes("[ERROR]") || text.includes("error")) {
        console.error("[WhisperASR]", text);
        this.emit("error", new Error(text));
      } else {
        console.log("[WhisperASR]", text.trim());
      }
    });

    this.whisperProcess.on("close", (code) => {
      this.isRunning = false;
      this.emit("close", code);
    });

    this.whisperProcess.on("error", (error) => {
      console.error("[WhisperASR] Process error:", error);
      this.emit("error", error);
    });

    this.stdin = this.whisperProcess.stdin!;

    // Wait for ready signal
    await this.waitForReady();
    console.log("[WhisperASR] Ready for audio");
  }

  /** Build command line arguments for whisper.cpp */
  private buildArgs(): string[] {
    const args = [
      "-m", this.config.modelPath,
      "-t", String(this.config.threads),
      "-l", this.config.language,
      "--output-txt",
      "--output-json",
      "--output-srt",
      "--output-vtt",
      "-t", String(this.config.threads),
      "--temperature", String(this.config.temperature),
      "--beam-size", String(this.config.beamSize),
      "--best-of", String(this.config.bestOf),
      "--logprob-threshold", String(this.config.logprobThreshold),
      "--no-speech-threshold", String(this.config.noSpeechThreshold),
    ];

    if (this.config.wordTimestamps) {
      args.push("--word-timestamps");
    }

    if (this.config.suppressBlank) {
      args.push("--suppress-blank");
    }

    if (this.config.suppressNonSpeechTokens) {
      args.push("--suppress-non-speech-tokens");
    }

    if (this.config.initialPrompt) {
      args.push("--prompt", this.config.initialPrompt);
    }

    // Streaming mode: read from stdin
    args.push("-f", "-");

    return args;
  }

  /** Send audio data to whisper.cpp stdin */
  writeAudio(audioData: Buffer | Float32Array): void {
    if (!this.isRunning || !this.stdin) {
      console.warn("[WhisperASR] Not running, dropping audio");
      return;
    }

    let buffer: Buffer;
    if (audioData instanceof Float32Array) {
      // Convert Float32Array [-1, 1] to 16-bit PCM
      buffer = Buffer.alloc(audioData.length * 2);
      for (let i = 0; i < audioData.length; i++) {
        const sample = Math.max(-1, Math.min(1, audioData[i]));
        buffer.writeInt16LE(sample < 0 ? sample * 0x8000 : sample * 0x7FFF, i * 2);
      }
    } else {
      buffer = audioData;
    }

    this.stdin.write(buffer);
  }

  /** Send raw PCM audio file for transcription */
  async transcribeFile(filePath: string): Promise<TranscriptionResult> {
    const args = [
      "-m", this.config.modelPath,
      "-f", filePath,
      "-l", this.config.language,
      "--output-json",
      "-t", String(this.config.threads),
    ];

    if (this.config.wordTimestamps) args.push("--word-timestamps");

    return new Promise((resolve, reject) => {
      const proc = spawn(this.config.executablePath, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";

      proc.stdout?.on("data", (d) => stdout += d.toString());
      proc.stderr?.on("data", (d) => stderr += d.toString());

      proc.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`whisper.cpp exited with code ${code}: ${stderr}`));
          return;
        }
        try {
          const result = JSON.parse(stdout);
          resolve(this.parseResult(record));
        } catch (e) {
          reject(new Error(`Failed to parse whisper output: ${e}`));
        }
      });

      proc.on("error", reject);
    });
  }

  /** Process a chunk of audio data (streaming mode) */
  processChunk(audioData: Float32Array): void {
    this.writeAudio(audioData);
  }

  /** Signal end of audio stream */
  async endStream(): Promise<TranscriptionResult> {
    if (!this.isRunning) {
      throw new Error("Not running");
    }

    // Close stdin to signal EOF
    this.stdin?.end();

    // Wait for final result
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Transcription timeout"));
      }, 30000);

      this.once("final-result", (result: TranscriptionResult) => {
        clearTimeout(timeout);
        resolve(result);
      });

      this.once("error", reject);
    });
  }

  /** Stop the service */
  async stop(): Promise<void> {
    if (!this.isRunning) return;

    this.stdin?.end();
    this.whisperProcess?.kill("SIGTERM");

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        this.whisperProcess?.kill("SIGKILL");
        resolve();
      }, 5000);

      this.whisperProcess?.on("close", () => {
        clearTimeout(timeout);
        resolve();
      });
    });

    this.isRunning = false;
  }

  private handleStdout(data: Buffer): void {
    const text = data.toString();

    // Parse JSON output from whisper.cpp
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;

      try {
        const result = JSON.parse(line);

        if (result.type === "partial" || result.partial) {
          this.emit("partial", {
            text: result.text,
            isFinal: false,
            segmentIndex: result.segmentIndex || 0,
            segmentStart: result.start || 0,
          });
        } else if (result.type === "final" || result.text) {
          this.emit("segment", {
            text: result.text,
            start: result.start || 0,
            end: result.end || 0,
            isFinal: true,
          });
        } else if (result.type === "complete" || result.complete) {
          this.emit("final-result", this.parseResult(record));
        }
      } catch {
        // Not JSON, might be progress output
      }
    }
  }

  private handlePartialOutput(text: string): void {
    // Parse whisper.cpp progress output
    const partialMatch = text.match(/\[PARTIAL\]\s*(.+)/);
    if (partialMatch) {
      this.emit("partial", {
        text: partialMatch[1].trim(),
        isFinal: false,
        segmentIndex: 0,
        segmentStart: 0,
      });
    }

    const progressMatch = text.match(/\[PROGRESS\]\s*(\d+)%/);
    if (progressMatch) {
      this.emit("progress", parseInt(progressMatch[1], 10));
    }
  }

  private parseResult(record: any): any {
    // Parse whisper.cpp JSON output into our result format
    return {
      text: record.text || "",
      segments: record.segments || [],
      language: record.language || "en",
      languageProbability: record.language_probability || 1.0,
      processingTimeMs: record.processing_time_ms || 0,
    };
  }

  private async waitForReady(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Whisper startup timeout"));
      }, 10000);

      const onData = (data: Buffer) => {
        const text = data.toString();
        if (text.includes("whisper_init") || text.includes("model loaded") || text.includes("ready")) {
          this.whisperProcess?.stdout?.off("data", onData);
          clearTimeout(timeout);
          resolve();
        }
      };

      this.whisperProcess?.stdout?.on("data", onData);
    });
  }
}

/**
 * Streaming transcription pipeline that combines VAD + ASR
 */
export class StreamingTranscriptionPipeline extends EventEmitter {
  private vad: any; // SileroVadService
  private asr: WhisperAsrService;
  private isRunning = false;
  private segmentBuffer: Float32Array[] = [];
  private isInSegment = false;

  constructor(vad: any, asrConfig: Partial<WhisperConfig> = {}) {
    super();
    this.vad = vad;
    this.asr = new WhisperAsrService(vad.config);
  }

  async start(): Promise<void> {
    await this.vad.initialize();
    await this.asr.start();

    // Connect VAD segment events to ASR
    this.vad.on("segment-start", () => {
      this.handleSegmentStart();
    });

    this.vad.on("segment-end", (data: any) => {
      this.handleSegmentEnd(data.audio);
    });

    this.vad.on("vad-result", (result: any) => {
      if (result.isSpeech) {
        // Forward audio to ASR during speech
      }
    });

    this.isRunning = true;
    this.emit("started");
  }

  private handleSegmentStart(): void {
    this.emit("segment-start", { timestamp: Date.now() });
  }

  private handleSegmentEnd(audio: Float32Array): void {
    // Send accumulated segment audio to Whisper for transcription
    this.transcribeSegment(audio);
  }

  private async transcribeSegment(audio: Float32Array): Promise<void> {
    try {
      // Write segment to ASR
      this.asr.writeAudio(audio);

      // For file-based approach, write to temp file and transcribe
      // In streaming mode, we'd use the stdin approach
      this.emit("transcribing", { timestamp: Date.now() });
    } catch (error) {
      console.error("[Pipeline] Transcription failed:", error);
      this.emit("error", error);
    }
  }

  async stop(): Promise<void> {
    await this.asr.stop();
    this.vad.reset();
    this.isRunning = false;
    this.emit("stopped");
  }
}

/**
 * Adaptive endpoint detector that combines VAD with semantic analysis
 */
export class AdaptiveEndpointDetector extends EventEmitter {
  private vad: any; // SileroVadService
  private pendingText = "";
  private silenceStart = 0;
  private lastPartialTime = 0;

  constructor(vad: any) {
    super();
    this.vad = vad;
  }

  processVadResult(result: any): void {
    const now = Date.now();

    if (result.isSpeech) {
      this.silenceStart = 0;
      this.lastPartialTime = now;
    } else {
      if (this.silenceStart === 0) {
        this.silenceStart = now;
      }

      const silenceDuration = now - this.silenceStart;

      // Adaptive timeout based on context
      const timeout = this.calculateAdaptiveTimeout();

      if (silenceDuration >= timeout) {
        this.emit("endpoint-detected", {
          timestamp: now,
          silenceDuration,
          adaptiveTimeout: timeout,
        });
        this.silenceStart = 0;
      }
    }
  }

  private calculateAdaptiveTimeout(): number {
    // Base timeout
    let timeout = 800; // ms

    // Adjust based on pending text length
    if (this.pendingText.length > 100) timeout += 300;
    if (this.pendingText.length > 300) timeout += 500;

    // Adjust based on sentence completeness
    if (this.pendingText.trim().endsWith(".") ||
        this.pendingText.trim().endsWith("?") ||
        this.pendingText.trim().endsWith("!")) {
      timeout = Math.min(timeout, 400);
    }

    // Adjust based on question words (users often pause mid-question)
    const questionWords = /\b(what|why|how|when|where|who|which|whose)\b/i;
    if (questionWords.test(this.pendingText)) {
      timeout += 500;
    }

    return Math.min(timeout, 3000); // Cap at 3 seconds
  }

  updatePartialText(text: string): void {
    this.pendingText = text;
  }

  reset(): void {
    this.pendingText = "";
    this.silenceStart = 0;
    this.lastPartialTime = 0;
  }
}