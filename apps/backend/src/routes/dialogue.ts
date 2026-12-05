/**
 * Unified Dialogue Streaming Routes (Phase 2 & Phase 4).
 * Exposes `POST /api/sessions/:id/dialogue/stream` which streams provider-agnostic
 * `DialogueSessionEvent` SSE frames (`session.started`, `turn.started`,
 * `tutor.delta`, `tutor.sentence`, `board.plan`, `board.ack`, `board.failed`,
 * `audio.chunk`, `turn.completed`, `turn.cancelled`, `turn.error`).
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { DIALOGUE_PROVIDER_IDS } from "@local-live-tutor/shared";
import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const dialogueTurnSchema = z.object({
  content: z.string().min(1).max(4000),
  inputSource: z.enum(["voice", "text", "system"]).default("text"),
  providerId: z.enum(DIALOGUE_PROVIDER_IDS).optional(),
  forceDirectAnswer: z.boolean().default(false),
  returnedAfterAbsence: z.boolean().default(false),
});

export async function registerDialogueRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get("/api/dialogue/health", async () => {
    const mode = deps.settings.get().dialogueMode ?? "local_cascade";
    const providers = await deps.dialogue.healthAll();
    return { activeMode: mode, providers };
  });

  app.post("/api/sessions/:id/dialogue/stream", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const parsed = dialogueTurnSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());

    const adapter = deps.dialogue.resolve(parsed.data.providerId);
    const turnId = crypto.randomUUID();
    const generationId = crypto.randomUUID();
    const rt = deps.runtimes.getOrCreate(id);
    const controller = rt.registerGeneration(turnId, generationId);

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const sendEvent = (eventName: string, payload: unknown) => {
      if (!reply.raw.writableEnded) {
        reply.raw.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    reply.raw.on("close", () => {
      if (!reply.raw.writableEnded) {
        controller.abort();
        void adapter.cancelTurn(turnId, "client_disconnect");
      }
    });

    try {
      await adapter.startSession(id, (ev) => sendEvent(ev.type, ev));
      await adapter.sendTurn(
        {
          sessionId: id,
          turnId,
          generationId,
          content: parsed.data.content,
          inputSource: parsed.data.inputSource,
          forceDirectAnswer: parsed.data.forceDirectAnswer,
          returnedAfterAbsence: parsed.data.returnedAfterAbsence,
          signal: controller.signal,
        },
        (ev) => sendEvent(ev.type, ev),
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        sendEvent("turn.error", {
          type: "turn.error",
          turnId,
          code: "internal_error",
          message: err instanceof Error ? err.message : "Dialogue error",
          recoverable: true,
          timestamp: Date.now(),
        });
      }
    } finally {
      if (!reply.raw.writableEnded) {
        reply.raw.end();
      }
    }

    return reply;
  });
}
