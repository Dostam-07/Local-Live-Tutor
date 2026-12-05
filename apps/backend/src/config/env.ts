/**
 * Environment configuration (PRD §5.7, §19). Zod-parsed with local-first
 * defaults; the OpenRouter key stays server-side only.
 *
 * A local `.env` file (apps/backend/.env) is loaded if present — simple
 * KEY=VALUE lines, no shell interpolation — so the app works without a
 * dotenv dependency. Real environment variables take precedence.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

function loadDotEnvIntoProcess(): void {
  // Tests provide their own environment; never leak developer .env into them.
  if (process.env.NODE_ENV === "test") return;
  const envFile = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

/** Treats empty-string env vars as unset (avoids PORT="" → 0). */
const emptyToUndefined = (value: unknown): unknown =>
  value === "" ? undefined : value;

const envSchema = z.object({
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().default(8787)).transform(
    (port) => (port === 0 ? 8787 : port),
  ),
  HOST: z.preprocess(emptyToUndefined, z.string().default("127.0.0.1")),
  CORS_ORIGIN: z.preprocess(emptyToUndefined, z.string().default("http://localhost:5173")),
  LLM_PROVIDER: z.preprocess(
    emptyToUndefined,
    // "mock" exists ONLY as internal test infrastructure (vitest, Playwright
    // E2E). It is never a default and never a valid user-facing choice: real
    // tutoring data comes from a real model — no mock data, ever (user policy).
    z.enum(["ollama", "openrouter", "nvidia", "mock"]).default("openrouter"),
  ),
  OLLAMA_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default("http://localhost:11434"),
  ),
  OLLAMA_MODEL: z.preprocess(emptyToUndefined, z.string().optional()),
  OLLAMA_VISION_MODEL: z.preprocess(emptyToUndefined, z.string().optional()),
  OPENROUTER_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default("https://openrouter.ai/api/v1"),
  ),
  OPENROUTER_MODEL: z.preprocess(emptyToUndefined, z.string().optional()),
  OPENROUTER_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  /** Comma-separated free-model allowlist; rotation order = preference order. */
  OPENROUTER_FREE_MODELS: z.preprocess(emptyToUndefined, z.string().optional()),
  /** NVIDIA NIM OpenAI-compatible inference (server-side API key only). */
  NVIDIA_BASE_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default("https://integrate.api.nvidia.com/v1"),
  ),
  NVIDIA_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  NVIDIA_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().default("meta/llama-3.3-70b-instruct"),
  ),
  /** Gemini Live multimodal dialogue adapter (Phase 2, server-side key only). */
  GEMINI_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  GEMINI_LIVE_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().default("models/gemini-2.5-flash-native-audio-preview-12-2025"),
  ),
  DIALOGUE_MODE: z.preprocess(
    emptyToUndefined,
    z.enum(["local_cascade", "gemini_live"]).default("local_cascade"),
  ),
  ALLOW_PROVIDER_FALLBACK: z
    .preprocess(emptyToUndefined, z.string().default("false"))
    .transform((v) => v === "true"),
  DATABASE_URL: z.preprocess(emptyToUndefined, z.string().default("./data/tutor.sqlite")),
  UPLOAD_DIR: z.preprocess(emptyToUndefined, z.string().default("./data/uploads")),
  /**
   * Piper local TTS (roadmap: language-accurate offline voices). PIPER_TTS_URL
   * is the running Piper HTTP server (python -m piper.http_server); unset =
   * the feature is off and the app uses browser voices. PIPER_VOICES_DIR is
   * the voice-model directory used for per-language availability listing.
   */
  PIPER_TTS_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  PIPER_VOICES_DIR: z.preprocess(emptyToUndefined, z.string().default("./data/piper-voices")),
  /** Abandoned-session sweep grace period in minutes (0 disables the sweep). */
  SWEEP_ABANDONED_MINUTES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).default(60),
  ),
  /**
   * Idle auto-save (user spec): lessons silent this many minutes are gently
   * closed as "completed · paused" (History stays tidy, nothing is deleted).
   * 0 disables. Default 10 minutes.
   */
  AUTO_SAVE_IDLE_MINUTES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).default(10),
  ),
  /**
   * Educational image sourcing (user spec §6–§11): where lesson visuals come
   * from. "auto" = real educational sources (Wikipedia/Wikimedia Commons)
   * first, generated illustration as fallback. "web" = real sources only (no
   * fallback). "generated" = generated only. "off" = no images.
   */
  IMAGE_SOURCE_MODE: z.preprocess(
    emptyToUndefined,
    z.enum(["auto", "web", "generated", "off"]).default("auto"),
  ),
  /** Timeout in ms for educational image lookups (never block a turn long). */
  IMAGE_LOOKUP_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(500).max(15000).default(4000),
  ),

  /** WebRTC/WebSocket signaling server */
  SIGNALING_HOST: z.preprocess(emptyToUndefined, z.string().default("0.0.0.0")),
  SIGNALING_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().default(8788)),

  /** WebRTC ICE servers (STUN/TURN) */
  ICE_SERVERS: z.preprocess(
    emptyToUndefined,
    z.string().default("stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302"),
  ),

  /** Opus audio encoding settings */
  OPUS_SAMPLE_RATE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(48000)),
  OPUS_CHANNELS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(1)),
  OPUS_FRAME_DURATION: z.preprocess(emptyToUndefined, z.coerce.number().int().default(20)),
  OPUS_BITRATE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(32000)),

  /** Silero VAD settings */
  VAD_MODEL_PATH: z.preprocess(emptyToUndefined, z.string().default("./models/silero_vad.onnx")),
  VAD_SAMPLE_RATE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(16000)),
  VAD_CHUNK_SIZE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(512)),
  VAD_THRESHOLD: z.preprocess(emptyToUndefined, z.coerce.number().default(0.5)),
  VAD_MIN_SPEECH_FRAMES: z.preprocess(emptyToUndefined, z.coerce.number().int().default(3)),
  VAD_MIN_SILENCE_FRAMES: z.preprocess(emptyToUndefined, z.coerce.number().int().default(10)),

  /** Whisper.cpp ASR settings */
  WHISPER_EXECUTABLE: z.preprocess(emptyToUndefined, z.string().default("./whisper.cpp/build/bin/main")),
  WHISPER_MODEL_PATH: z.preprocess(emptyToUndefined, z.string().default("./models/ggml-base.en.bin")),
  WHISPER_LANGUAGE: z.preprocess(emptyToUndefined, z.string().default("en")),
  WHISPER_THREADS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(4)),

  /** Piper TTS settings */
  PIPER_EXECUTABLE: z.preprocess(emptyToUndefined, z.string().default("./piper/piper")),
  PIPER_MODEL_PATH: z.preprocess(emptyToUndefined, z.string().default("./models/en_US-lessac-medium.onnx")),
  PIPER_CONFIG_PATH: z.preprocess(emptyToUndefined, z.string().default("./models/en_US-lessac-medium.onnx.json")),
  PIPER_SPEAKER: z.preprocess(emptyToUndefined, z.coerce.number().int().default(0)),
  PIPER_LENGTH_SCALE: z.preprocess(emptyToUndefined, z.coerce.number().default(1.0)),
  PIPER_NOISE_SCALE: z.preprocess(emptyToUndefined, z.coerce.number().default(0.667)),
  PIPER_NOISE_W: z.preprocess(emptyToUndefined, z.coerce.number().default(0.8)),

  /** Streaming LLM settings */
  LLM_STREAMING_ENABLED: z.preprocess(emptyToUndefined, z.string().default("true")).transform(v => v === "true"),
  LLM_MAX_TOKENS_PER_SENTENCE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(30)),
  LLM_TEMPERATURE: z.preprocess(emptyToUndefined, z.coerce.number().default(0.7)),

  /** Backchannel model settings */
  BACKCHANNEL_ENABLED: z.preprocess(emptyToUndefined, z.string().default("true")).transform(v => v === "true"),
  BACKCHANNEL_MIN_INTERVAL_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(2000)),
  BACKCHANNEL_MAX_INTERVAL_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(8000)),
  BACKCHANNEL_CONFIDENCE_THRESHOLD: z.preprocess(emptyToUndefined, z.coerce.number().default(0.6)),

  /** Blackboard streaming settings */
  BLACKBOARD_STREAMING_ENABLED: z.preprocess(emptyToUndefined, z.string().default("true")).transform(v => v === "true"),
  BLACKBOARD_MAX_BUFFER_SIZE: z.preprocess(emptyToUndefined, z.coerce.number().int().default(50)),
  BLACKBOARD_CONFIRMATION_TIMEOUT_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(5000)),
  BLACKBOARD_OPTIMISTIC_RENDERING: z.preprocess(emptyToUndefined, z.string().default("true")).transform(v => v === "true"),
  BLACKBOARD_ANIMATION_DURATION_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(300)),
  BLACKBOARD_MAX_OPS_PER_SECOND: z.preprocess(emptyToUndefined, z.coerce.number().int().default(30)),

  /** Conversation timing */
  COMMIT_DELAY_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(800)),
  INTERRUPTION_CANCEL_LATENCY_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(50)),
  AUDIO_TEXT_SYNC_TOLERANCE_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(200)),
  BLACKBOARD_OP_LATENCY_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(100)),

  /** Monitoring & benchmarking */
  ENABLE_BENCHMARKS: z.preprocess(emptyToUndefined, z.string().default("false")).transform(v => v === "true"),
  BENCHMARK_LATENCY_TARGET_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().default(1500)),
  BENCHMARK_FPR_TARGET: z.preprocess(emptyToUndefined, z.coerce.number().default(0.03)),
  BENCHMARK_MISSED_BARGE_IN_TARGET: z.preprocess(emptyToUndefined, z.coerce.number().default(0.02)),
});

export type Env = z.infer<typeof envSchema> & {
  databaseFile: string;
  uploadDir: string;
};

let cached: Env | null = null;

export function loadEnv(): Env {
  if (cached) return cached;
  loadDotEnvIntoProcess();
  const parsed = envSchema.parse(process.env);
  cached = {
    ...parsed,
    databaseFile: path.resolve(parsed.DATABASE_URL),
    uploadDir: path.resolve(parsed.UPLOAD_DIR),
  };
  return cached;
}

/**
 * Persists a server-side API key into `.env` (outside tests) and refreshes the
 * in-memory `loadEnv()` cache immediately without requiring a server restart.
 */
export function setServerEnvSecret(
  key: "GEMINI_API_KEY" | "NVIDIA_API_KEY" | "OPENROUTER_API_KEY",
  value: string,
): void {
  const trimmed = value.trim();
  if (trimmed) {
    process.env[key] = trimmed;
  } else {
    delete process.env[key];
  }
  cached = null;

  if (process.env.NODE_ENV === "test") return;
  const envFile = path.resolve(process.cwd(), ".env");
  const lines = fs.existsSync(envFile)
    ? fs.readFileSync(envFile, "utf8").split(/\r?\n/)
    : [];
  const prefix = `${key}=`;
  let updated = false;
  const nextLines = lines
    .map((line) => {
      if (line.trim().startsWith(prefix) || line.trim().startsWith(`${key} =`)) {
        updated = true;
        return trimmed ? `${key}=${trimmed}` : "";
      }
      return line;
    })
    .filter((l, idx, arr) => !(l === "" && idx === arr.length - 1));
  if (!updated && trimmed) {
    nextLines.push(`${key}=${trimmed}`);
  }
  fs.writeFileSync(envFile, `${nextLines.join("\n")}\n`, "utf8");
}

/** Test helper: resets the cached env. */
export function resetEnvCache(): void {
  cached = null;
}
