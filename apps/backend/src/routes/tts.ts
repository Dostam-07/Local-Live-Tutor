/**
 * TTS routes (roadmap: language-accurate offline voices). Read-only listing
 * of the Piper voices installed on THIS machine per language, plus WAV
 * synthesis against the local Piper HTTP server. No auth (local-only app),
 * no mock audio — errors state exactly what is missing.
 */
import type { FastifyInstance } from "fastify";

import { loadEnv } from "../config/env.js";
import { Errors } from "../errors.js";
import {
  piperHealth,
  pickPiperVoice,
  scanPiperVoices,
  synthesizePiper,
} from "../services/tts/piper.js";
import {
  inspectStreamingTtsStatus,
  streamTtsAudio,
} from "../services/tts/streamingAudioTts.js";
import type { AppDeps } from "./index.js";

export async function registerTtsRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  /**
   * GET /api/tts/voices — which languages have an offline voice installed?
   * Powers the Settings "offline voices" status and the frontend fallback
   * decision (a pinned Arabic lesson with `ar` in this list knows Piper can
   * voice it even when no browser voice pack exists).
   */
  app.get("/api/tts/voices", async () => {
    const env = loadEnv();
    const baseUrl = env.PIPER_TTS_URL;
    const voices = baseUrl ? scanPiperVoices(env.PIPER_VOICES_DIR) : [];
    const languages = Array.from(new Set(voices.map((v) => v.language))).sort();
    return {
      configured: Boolean(baseUrl),
      serverUp: baseUrl ? await piperHealth(baseUrl) : false,
      languages,
      voices: voices.map((v) => ({
        tag: v.tag,
        language: v.language,
        name: v.name,
        healthy: v.configPath !== null,
      })),
      detail: baseUrl
        ? undefined
        : "Set PIPER_TTS_URL in apps/backend/.env to enable offline voices.",
    };
  });

  /**
   * POST /api/tts { text, language } → audio/wav. Synthesizes through the
   * local Piper server when it is up AND a voice for the language exists;
   * 503 with a precise reason otherwise (the frontend then falls back to
   * browser voices — never silence, never fake audio).
   */
  app.post("/api/tts", async (request, reply) => {
    const env = loadEnv();
    const baseUrl = env.PIPER_TTS_URL;
    if (!baseUrl) {
      throw Errors.unavailable("Offline voices are not configured (PIPER_TTS_URL is unset).");
    }
    const body = (request.body ?? {}) as { text?: unknown; language?: unknown };
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const language = typeof body.language === "string" ? body.language : "en";
    if (!text) throw Errors.validation("text is required");
    if (text.length > 4000) throw Errors.validation("text too long (max 4000 chars)");

    const voice = pickPiperVoice(scanPiperVoices(env.PIPER_VOICES_DIR), language);
    if (!voice) {
      throw Errors.unavailable(`No Piper voice installed for "${language}".`);
    }
    if (!(await piperHealth(baseUrl))) {
      throw Errors.unavailable("The Piper server is not running (PIPER_TTS_URL unreachable).");
    }
    const wav = await synthesizePiper(baseUrl, text);
    reply.header("Content-Type", "audio/wav");
    reply.header("Content-Length", String(wav.byteLength));
    reply.header("X-Piper-Voice", voice.tag);
    return reply.send(wav);
  });

  /**
   * POST /api/tts/stream — Streaming local/cloud TTS (Phase 5).
   * Streams SSE `audio` events containing base64 PCM16 chunks, ending with
   * `done`. Returns 503 honestly when no streaming TTS backend is configured.
   */
  app.post("/api/tts/stream", async (request, reply) => {
    const status = inspectStreamingTtsStatus();
    if (!status.available) {
      throw Errors.unavailable(status.detail ?? "Streaming TTS is unavailable.");
    }
    const body = (request.body ?? {}) as { text?: unknown; language?: unknown };
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const language = typeof body.language === "string" ? body.language : "en";
    if (!text) throw Errors.validation("text is required");
    if (text.length > 4000) throw Errors.validation("text too long (max 4000 chars)");

    const abortController = new AbortController();
    request.raw.on("close", () => {
      if (!reply.raw.writableEnded) abortController.abort();
    });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    try {
      for await (const chunk of streamTtsAudio(text, {
        language,
        signal: abortController.signal,
      })) {
        if (abortController.signal.aborted || reply.raw.writableEnded) break;
        reply.raw.write(`event: audio\ndata: ${JSON.stringify(chunk)}\n\n`);
      }
      if (!reply.raw.writableEnded) {
        reply.raw.write(`event: done\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        reply.raw.end();
      }
    } catch (err) {
      if (!reply.raw.writableEnded) {
        reply.raw.write(
          `event: error\ndata: ${JSON.stringify({
            error: {
              code: "tts_unavailable",
              message: err instanceof Error ? err.message : "Streaming TTS failed",
            },
          })}\n\n`,
        );
        reply.raw.end();
      }
    }
    return reply;
  });
  void deps;
}
