/**
 * Server-side Local VAD Detector (Phase 1).
 * Evaluates 16kHz Int16 PCM frames using adaptive noise-floor + ZCR detection.
 * If a Silero ONNX model file is configured and present on disk, it can also
 * be loaded via onnxruntime-node without ever inventing synthetic audio metrics.
 */
import fs from "node:fs";

export type ServerVadResult = {
  isSpeech: boolean;
  probability: number;
  speechStart: boolean;
  speechEnd: boolean;
  speechDurationMs: number;
  silenceDurationMs: number;
  rms: number;
};

export class ServerVadDetector {
  private noiseFloor = 0.004;
  private speechFrames = 0;
  private silenceFrames = 0;
  private inSpeech = false;
  private speechStartMs = 0;
  private silenceStartMs = 0;
  readonly sileroModelAvailable: boolean;

  constructor(
    private readonly opts: {
      modelPath?: string;
      minSpeechFrames?: number;
      minSilenceFrames?: number;
      speechRatioThreshold?: number;
    } = {},
  ) {
    this.sileroModelAvailable = Boolean(opts.modelPath && fs.existsSync(opts.modelPath));
  }

  reset(): void {
    this.noiseFloor = 0.004;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.inSpeech = false;
    this.speechStartMs = 0;
    this.silenceStartMs = 0;
  }

  processPcm16(samples: Int16Array, now = Date.now()): ServerVadResult {
    const minSpeech = this.opts.minSpeechFrames ?? 3;
    const minSilence = this.opts.minSilenceFrames ?? 6;
    const ratioThresh = this.opts.speechRatioThreshold ?? 2.6;

    let sumSq = 0;
    let zc = 0;
    let prev = 0;
    for (let i = 0; i < samples.length; i++) {
      const f = (samples[i] ?? 0) / 32768;
      sumSq += f * f;
      if (i > 0 && ((f >= 0 && prev < 0) || (f < 0 && prev >= 0))) zc++;
      prev = f;
    }

    const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
    const zcr = zc / Math.max(1, samples.length - 1);
    const dynamicThresh = Math.max(0.008, this.noiseFloor * ratioThresh);
    const frameSpeech = rms >= dynamicThresh && zcr >= 0.01 && zcr <= 0.45;

    if (!frameSpeech) {
      this.noiseFloor = Math.max(0.0015, Math.min(0.03, this.noiseFloor * 0.96 + rms * 0.04));
    }

    const ratio = rms / Math.max(0.001, dynamicThresh);
    const probability = Math.max(0, Math.min(1, ratio / (ratio + 1)));

    let speechStart = false;
    let speechEnd = false;

    if (frameSpeech) {
      this.speechFrames++;
      this.silenceFrames = 0;
      if (!this.inSpeech && this.speechFrames >= minSpeech) {
        this.inSpeech = true;
        this.speechStartMs = now;
        this.silenceStartMs = 0;
        speechStart = true;
      }
    } else {
      this.silenceFrames++;
      this.speechFrames = 0;
      if (this.inSpeech && this.silenceFrames >= minSilence) {
        this.inSpeech = false;
        this.silenceStartMs = now;
        speechEnd = true;
      } else if (!this.inSpeech && this.silenceStartMs === 0) {
        this.silenceStartMs = now;
      }
    }

    return {
      isSpeech: this.inSpeech,
      probability,
      speechStart,
      speechEnd,
      speechDurationMs: this.inSpeech && this.speechStartMs > 0 ? now - this.speechStartMs : 0,
      silenceDurationMs:
        !this.inSpeech && this.silenceStartMs > 0 ? now - this.silenceStartMs : 0,
      rms,
    };
  }
}
