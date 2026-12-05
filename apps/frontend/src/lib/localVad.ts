/**
 * Local Voice Activity Detector (Phase 1).
 * Runs synchronously on 16kHz 512-sample (32ms) PCM frames using adaptive
 * noise-floor tracking, RMS energy, and zero-crossing rate. Zero network round-trips.
 */

export type LocalVadConfig = {
  sampleRate?: number;
  frameSize?: number;
  minSpeechFrames?: number;
  minSilenceFrames?: number;
  speechRatioThreshold?: number;
};

export type LocalVadFrameResult = {
  isSpeech: boolean;
  probability: number;
  rms: number;
  noiseFloor: number;
  speechStart: boolean;
  speechEnd: boolean;
  speechDurationMs: number;
  silenceDurationMs: number;
};

export class LocalVad {
  private readonly sampleRate: number;
  private readonly frameSize: number;
  private readonly minSpeechFrames: number;
  private readonly minSilenceFrames: number;
  private readonly speechRatioThreshold: number;

  private noiseFloor = 0.004;
  private speechFrames = 0;
  private silenceFrames = 0;
  private inSpeech = false;
  private speechStartMs = 0;
  private silenceStartMs = 0;

  constructor(config: LocalVadConfig = {}) {
    this.sampleRate = config.sampleRate ?? 16000;
    this.frameSize = config.frameSize ?? 512;
    this.minSpeechFrames = config.minSpeechFrames ?? 3; // ~96ms
    this.minSilenceFrames = config.minSilenceFrames ?? 6; // ~192ms
    this.speechRatioThreshold = config.speechRatioThreshold ?? 2.6;
  }

  reset(): void {
    this.noiseFloor = 0.004;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.inSpeech = false;
    this.speechStartMs = 0;
    this.silenceStartMs = 0;
  }

  processFrame(frame: Float32Array, now = Date.now()): LocalVadFrameResult {
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = 0; i < frame.length; i++) {
      const s = frame[i] ?? 0;
      sumSq += s * s;
      if (i > 0) {
        const prev = frame[i - 1] ?? 0;
        if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zeroCrossings++;
      }
    }
    const rms = Math.sqrt(sumSq / Math.max(1, frame.length));
    const zcr = zeroCrossings / Math.max(1, frame.length - 1);

    // Speech typically has ZCR in [0.02, 0.35] and energy noticeably above noise floor.
    const dynamicThreshold = Math.max(0.008, this.noiseFloor * this.speechRatioThreshold);
    const zcrLikelySpeech = zcr >= 0.01 && zcr <= 0.45;
    const frameHasSpeech = rms >= dynamicThreshold && zcrLikelySpeech;

    if (!frameHasSpeech) {
      // Exponential moving average of background noise floor
      this.noiseFloor = Math.max(0.0015, Math.min(0.03, this.noiseFloor * 0.96 + rms * 0.04));
    }

    const ratio = rms / Math.max(0.001, dynamicThreshold);
    const probability = Math.max(0, Math.min(1, ratio / (ratio + 1)));

    let speechStart = false;
    let speechEnd = false;

    if (frameHasSpeech) {
      this.speechFrames++;
      this.silenceFrames = 0;
      if (!this.inSpeech && this.speechFrames >= this.minSpeechFrames) {
        this.inSpeech = true;
        this.speechStartMs = now;
        this.silenceStartMs = 0;
        speechStart = true;
      }
    } else {
      this.silenceFrames++;
      this.speechFrames = 0;
      if (this.inSpeech && this.silenceFrames >= this.minSilenceFrames) {
        this.inSpeech = false;
        this.silenceStartMs = now;
        speechEnd = true;
      } else if (!this.inSpeech && this.silenceStartMs === 0) {
        this.silenceStartMs = now;
      }
    }

    const speechDurationMs = this.inSpeech && this.speechStartMs > 0 ? now - this.speechStartMs : 0;
    const silenceDurationMs =
      !this.inSpeech && this.silenceStartMs > 0 ? now - this.silenceStartMs : 0;

    return {
      isSpeech: this.inSpeech,
      probability,
      rms,
      noiseFloor: this.noiseFloor,
      speechStart,
      speechEnd,
      speechDurationMs,
      silenceDurationMs,
    };
  }

  get frameDurationMs(): number {
    return (this.frameSize / this.sampleRate) * 1000;
  }
}

/** Converts normalized Float32 [-1, 1] PCM samples to Int16 little-endian bytes. */
export function float32ToPcm16(frame: Float32Array): Int16Array {
  const out = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const clamped = Math.max(-1, Math.min(1, frame[i] ?? 0));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}
