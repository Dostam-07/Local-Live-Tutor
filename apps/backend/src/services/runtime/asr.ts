/**
 * Incremental Partial/Final ASR Adapter (Phase 1).
 * Encodes 16kHz mono Int16 PCM into WAV and dispatches to a configured
 * local Whisper sidecar (WHISPER_URL) when enabled. Reports unavailable
 * honestly when no server-side ASR is configured.
 */

export type AsrTranscriptEvent = {
  text: string;
  isFinal: boolean;
  confidence?: number;
  latencyMs: number;
};

export function encodePcm16ToWav(samples: Int16Array, sampleRate = 16000): Buffer {
  const dataBytes = samples.length * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(dataBytes, 40);

  const pcmBuf = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  return Buffer.concat([header, pcmBuf]);
}

export class IncrementalAsrService {
  private chunks: Int16Array[] = [];
  private totalSamples = 0;
  private lastPartialSampleCount = 0;

  constructor(private readonly whisperUrl?: string) {}

  get isServerAsrConfigured(): boolean {
    return Boolean(this.whisperUrl);
  }

  appendPcm16(samples: Int16Array): void {
    if (samples.length === 0) return;
    this.chunks.push(new Int16Array(samples));
    this.totalSamples += samples.length;
  }

  clear(): void {
    this.chunks = [];
    this.totalSamples = 0;
    this.lastPartialSampleCount = 0;
  }

  shouldEmitPartial(intervalSamples = 9600): boolean {
    // 9600 samples = 600ms at 16kHz
    return (
      this.isServerAsrConfigured &&
      this.totalSamples - this.lastPartialSampleCount >= intervalSamples
    );
  }

  private mergeSamples(): Int16Array {
    const merged = new Int16Array(this.totalSamples);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  }

  async transcribeBuffered(isFinal: boolean): Promise<AsrTranscriptEvent | null> {
    if (!this.whisperUrl || this.totalSamples === 0) return null;
    this.lastPartialSampleCount = this.totalSamples;
    const t0 = performance.now();
    const wav = encodePcm16ToWav(this.mergeSamples(), 16000);
    const response = await fetch(`${this.whisperUrl}/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "audio/wav" },
      body: new Uint8Array(wav),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new Error(`Whisper ASR returned HTTP ${response.status}`);
    }
    const json = (await response.json()) as { text?: string; confidence?: number };
    const text = (json.text ?? "").trim();
    if (isFinal) this.clear();
    return {
      text,
      isFinal,
      confidence: json.confidence,
      latencyMs: Math.round((performance.now() - t0) * 100) / 100,
    };
  }
}
