/**
 * Gapless Streaming PCM16 Audio Player (Phase 5).
 * Plays streaming PCM16 audio chunks from `/api/tts/stream` or `GeminiLiveAdapter`
 * through Web Audio API with instant barge-in cancellation.
 */

export function decodeBase64Pcm16(base64: string): Float32Array {
  if (!base64) return new Float32Array(0);
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export class StreamingAudioPlayer {
  private ctx: AudioContext | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private abortController: AbortController | null = null;
  private playing = false;
  private stopGraceTimer: number | null = null;

  constructor(private readonly onPlayingChange?: (playing: boolean) => void) {}

  get isPlaying(): boolean {
    return this.playing;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  enqueuePcm16Base64(pcm16Base64: string, sampleRate = 22050): void {
    const samples = decodeBase64Pcm16(pcm16Base64);
    if (samples.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(new Float32Array(samples), 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.03, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    if (this.stopGraceTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.stopGraceTimer);
      this.stopGraceTimer = null;
    }
    if (!this.playing) {
      this.playing = true;
      this.onPlayingChange?.(true);
    }
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0 && this.playing) {
        // Hold `playing = true` across brief ~350ms network chunk gaps so
        // `tutorSpeaking` does not flicker off mid-sentence and break turns.
        if (typeof window !== "undefined") {
          if (this.stopGraceTimer !== null) window.clearTimeout(this.stopGraceTimer);
          this.stopGraceTimer = window.setTimeout(() => {
            this.stopGraceTimer = null;
            if (this.activeSources.size === 0 && this.playing) {
              this.playing = false;
              this.onPlayingChange?.(false);
            }
          }, 350);
        } else {
          this.playing = false;
          this.onPlayingChange?.(false);
        }
      }
    };
    src.start(startAt);
  }

  /**
   * Streams text from `/api/tts/stream`. Returns true if streaming TTS served
   * audio; false if streaming TTS is unavailable (caller should fall back).
   */
  async streamFromBackend(text: string, language: string): Promise<boolean> {
    if (typeof window === "undefined" || typeof fetch === "undefined") return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.abortController?.abort();
    const ctrl = new AbortController();
    this.abortController = ctrl;

    try {
      const response = await fetch("/api/tts/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language }),
        signal: ctrl.signal,
      });
      if (!response.ok || !response.body) return false;

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let gotAudio = false;

      while (true) {
        if (ctrl.signal.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep = buffer.indexOf("\n\n");
        while (sep !== -1) {
          const block = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          let evt = "message";
          let data = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) evt = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (evt === "audio" && data) {
            const chunk = JSON.parse(data) as {
              pcm16Base64?: string;
              sampleRate?: number;
            };
            if (chunk.pcm16Base64) {
              gotAudio = true;
              this.enqueuePcm16Base64(chunk.pcm16Base64, chunk.sampleRate ?? 22050);
            }
          }
          sep = buffer.indexOf("\n\n");
        }
      }
      return gotAudio;
    } catch {
      return false;
    }
  }

  stop(): void {
    if (this.stopGraceTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.stopGraceTimer);
      this.stopGraceTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (this.playing) {
      this.playing = false;
      this.onPlayingChange?.(false);
    }
  }
}
