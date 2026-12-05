/**
 * Streaming Local & Cloud TTS Service (Phase 5).
 * Streams raw PCM16 audio chunks from:
 * 1) Local Piper executable (`PIPER_EXECUTABLE` + model `.onnx`) in `--output-raw` mode,
 * 2) Local Piper HTTP server (`PIPER_TTS_URL`) sliced into progressive PCM16 chunks, or
 * 3) Configured cloud streaming TTS endpoint (`CLOUD_TTS_URL` / Gemini TTS).
 * Reports unavailable honestly when none is configured — never synthesizes fake audio.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { loadEnv } from "../../config/env.js";
import { pickPiperVoice, scanPiperVoices, synthesizePiper } from "./piper.js";

export type StreamedAudioChunk = {
  index: number;
  pcm16Base64: string;
  sampleRate: number;
  isFinal: boolean;
};

export type StreamingTtsStatus = {
  available: boolean;
  backend: "piper_cli" | "piper_http" | "cloud_tts" | "none";
  sampleRate: number;
  detail?: string;
};

export function inspectStreamingTtsStatus(): StreamingTtsStatus {
  const env = loadEnv();
  if (
    env.PIPER_EXECUTABLE &&
    env.PIPER_MODEL_PATH &&
    fs.existsSync(env.PIPER_EXECUTABLE) &&
    fs.existsSync(env.PIPER_MODEL_PATH)
  ) {
    return { available: true, backend: "piper_cli", sampleRate: 22050 };
  }
  if (env.PIPER_TTS_URL) {
    return { available: true, backend: "piper_http", sampleRate: 22050 };
  }
  if (process.env.CLOUD_TTS_URL) {
    return { available: true, backend: "cloud_tts", sampleRate: 24000 };
  }
  return {
    available: false,
    backend: "none",
    sampleRate: 22050,
    detail:
      "No streaming TTS backend configured (set PIPER_TTS_URL, PIPER_EXECUTABLE+PIPER_MODEL_PATH, or CLOUD_TTS_URL).",
  };
}

/** Strips 44-byte RIFF/WAV header when present and extracts sampleRate. */
export function extractWavPcm16(wav: Buffer): { pcm: Buffer; sampleRate: number } {
  if (
    wav.byteLength >= 44 &&
    wav.subarray(0, 4).toString("ascii") === "RIFF" &&
    wav.subarray(8, 12).toString("ascii") === "WAVE"
  ) {
    const sampleRate = wav.readUInt32LE(24) || 22050;
    return { pcm: wav.subarray(44), sampleRate };
  }
  return { pcm: wav, sampleRate: 22050 };
}

export async function* streamTtsAudio(
  text: string,
  opts: { language?: string; signal?: AbortSignal; chunkBytes?: number } = {},
): AsyncGenerator<StreamedAudioChunk> {
  const env = loadEnv();
  const status = inspectStreamingTtsStatus();
  const chunkBytes = opts.chunkBytes ?? 4096;

  if (status.backend === "piper_cli") {
    const args = [
      "--model",
      env.PIPER_MODEL_PATH,
      "--output-raw",
      "--length_scale",
      String(env.PIPER_LENGTH_SCALE),
    ];
    if (env.PIPER_CONFIG_PATH && fs.existsSync(env.PIPER_CONFIG_PATH)) {
      args.push("--config", env.PIPER_CONFIG_PATH);
    }

    const child = spawn(env.PIPER_EXECUTABLE, args, { stdio: ["pipe", "pipe", "pipe"] });
    const abortHandler = () => {
      child.kill("SIGTERM");
    };
    opts.signal?.addEventListener("abort", abortHandler, { once: true });

    child.stdin.write(text);
    child.stdin.end();

    let pending = Buffer.alloc(0);
    let idx = 0;
    try {
      for await (const raw of child.stdout) {
        if (opts.signal?.aborted) break;
        pending = Buffer.concat([pending, raw as Buffer]);
        while (pending.byteLength >= chunkBytes) {
          const slice = pending.subarray(0, chunkBytes);
          pending = pending.subarray(chunkBytes);
          yield {
            index: idx++,
            pcm16Base64: slice.toString("base64"),
            sampleRate: status.sampleRate,
            isFinal: false,
          };
        }
      }
      if (!opts.signal?.aborted && pending.byteLength > 0) {
        yield {
          index: idx++,
          pcm16Base64: pending.toString("base64"),
          sampleRate: status.sampleRate,
          isFinal: true,
        };
      }
    } finally {
      opts.signal?.removeEventListener("abort", abortHandler);
    }
    return;
  }

  if (status.backend === "piper_http" && env.PIPER_TTS_URL) {
    const voices = scanPiperVoices(env.PIPER_VOICES_DIR);
    const voice = pickPiperVoice(voices, opts.language ?? "en");
    if (!voice) {
      throw new Error(`No Piper voice installed for "${opts.language ?? "en"}".`);
    }
    const wav = await synthesizePiper(env.PIPER_TTS_URL, text);
    const { pcm, sampleRate } = extractWavPcm16(Buffer.from(wav));
    let idx = 0;
    for (let offset = 0; offset < pcm.byteLength; offset += chunkBytes) {
      if (opts.signal?.aborted) break;
      const slice = pcm.subarray(offset, Math.min(offset + chunkBytes, pcm.byteLength));
      const isFinal = offset + chunkBytes >= pcm.byteLength;
      yield {
        index: idx++,
        pcm16Base64: slice.toString("base64"),
        sampleRate,
        isFinal,
      };
    }
    return;
  }

  if (status.backend === "cloud_tts" && process.env.CLOUD_TTS_URL) {
    const response = await fetch(process.env.CLOUD_TTS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.CLOUD_TTS_API_KEY
          ? { Authorization: `Bearer ${process.env.CLOUD_TTS_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({ text, language: opts.language ?? "en", format: "pcm16" }),
      signal: opts.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Cloud TTS returned HTTP ${response.status}`);
    }
    const reader = response.body.getReader();
    let idx = 0;
    while (true) {
      if (opts.signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        break;
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        yield {
          index: idx++,
          pcm16Base64: Buffer.from(value as Uint8Array).toString("base64"),
          sampleRate: status.sampleRate,
          isFinal: false,
        };
      }
    }
    yield {
      index: idx,
      pcm16Base64: "",
      sampleRate: status.sampleRate,
      isFinal: true,
    };
    return;
  }

  throw new Error(status.detail ?? "Streaming TTS is unavailable.");
}
