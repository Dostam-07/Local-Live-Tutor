/**
 * Conversation Runtime WebSocket & Control Routes (Phase 1).
 * Handles continuous PCM audio ingestion, partial/final ASR forwarding,
 * WebRTC SDP/ICE signaling relay, turn state inspection, and cancellation.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loadEnv } from "../config/env.js";
import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const controlMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("mic.start") }),
  z.object({ type: z.literal("mic.stop") }),
  z.object({
    type: z.literal("asr.transcript"),
    text: z.string().max(4000),
    isFinal: z.boolean(),
    speechDurationMs: z.number().nonnegative().optional(),
  }),
  z.object({
    type: z.literal("text.turn"),
    text: z.string().min(1).max(4000),
  }),
  z.object({
    type: z.literal("turn.cancel"),
    reason: z.string().max(200).optional(),
  }),
  z.object({
    type: z.literal("webrtc.signal"),
    kind: z.enum(["offer", "answer", "ice-candidate"]),
    payload: z.unknown(),
  }),
  z.object({ type: z.literal("ping") }),
]);

export async function registerRuntimeRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  const env = loadEnv();

  app.get("/api/runtime/sessions/:id/state", async (request) => {
    const { id } = request.params as { id: string };
    const rt = deps.runtimes.getOrCreate(id, {
      vadModelPath: env.VAD_MODEL_PATH,
      whisperUrl: process.env.WHISPER_URL,
    });
    return rt.getSnapshot();
  });

  app.post("/api/runtime/sessions/:id/cancel", async (request) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { reason?: string };
    const rt = deps.runtimes.getOrCreate(id);
    const cancelled = rt.abortActiveGeneration(body.reason ?? "client_cancel");
    return { cancelled, snapshot: rt.getSnapshot() };
  });

  app.get("/api/runtime/ws", { websocket: true }, (socket, request) => {
    const query = (request.query ?? {}) as { sessionId?: string };
    const sessionId = query.sessionId || "default";
    const rt = deps.runtimes.getOrCreate(sessionId, {
      vadModelPath: env.VAD_MODEL_PATH,
      whisperUrl: process.env.WHISPER_URL,
      backchannelEnabled: env.BACKCHANNEL_ENABLED,
      backchannelMinIntervalMs: env.BACKCHANNEL_MIN_INTERVAL_MS,
      backchannelCooldownMs: env.BACKCHANNEL_MAX_INTERVAL_MS,
    });

    const unsubscribe = rt.subscribe((event) => {
      if (socket.readyState === 1) {
        socket.send(JSON.stringify(event));
      }
    });

    // Send initial runtime snapshot
    socket.send(
      JSON.stringify({
        type: "turn.state",
        snapshot: rt.getSnapshot(),
        actions: [],
      }),
    );

    socket.on("message", async (raw: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(raw)
          ? raw
          : Array.isArray(raw)
            ? Buffer.concat(raw)
            : Buffer.from(raw);
        const usableBytes = buf.byteLength - (buf.byteLength % 2);
        const samples = new Int16Array(buf.buffer, buf.byteOffset, usableBytes / 2);
        await rt.ingestPcm16(samples);
        if (deps.settings.get().dialogueMode === "gemini_live") {
          deps.dialogue.resolve("gemini_live").sendRealtimeAudio?.(sessionId, samples);
        }
        return;
      }

      try {
        const parsed = controlMessageSchema.safeParse(JSON.parse(raw.toString()));
        if (!parsed.success) {
          socket.send(JSON.stringify({ type: "error", message: "Invalid runtime control message." }));
          return;
        }
        const msg = parsed.data;
        switch (msg.type) {
          case "mic.start":
            rt.dispatch({ type: "mic.start" });
            break;
          case "mic.stop":
            rt.dispatch({ type: "mic.stop" });
            break;
          case "asr.transcript":
            rt.ingestTranscript(msg.text, msg.isFinal, "client", msg.speechDurationMs ?? 0);
            break;
          case "text.turn":
            rt.submitTypedTurn(msg.text);
            break;
          case "turn.cancel":
            rt.abortActiveGeneration(msg.reason ?? "ws_cancel");
            break;
          case "webrtc.signal":
            socket.send(
              JSON.stringify({
                type: "webrtc.ack",
                kind: msg.kind,
                sessionId,
              }),
            );
            break;
          case "ping":
            socket.send(JSON.stringify({ type: "pong" }));
            break;
        }
      } catch (err) {
        socket.send(
          JSON.stringify({
            type: "error",
            message: err instanceof Error ? err.message : "Malformed runtime message",
          }),
        );
      }
    });

    socket.on("close", () => {
      unsubscribe();
    });
  });

  void Errors;
}
