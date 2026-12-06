/**
 * Versioned Whiteboard routes (Phase 3 + PRD §11 Whiteboard).
 * Every op — tutor- or student-originated — is schema-validated and
 * committed inside an atomic, versioned SQLite transaction with stable
 * object IDs and server acknowledgements.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  applyInteraction,
  boardTransactionInputSchema,
  type InteractiveSpec,
} from "@local-live-tutor/shared";

import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const rollbackSchema = z.object({
  targetRevision: z.number().int().min(0),
});

export async function registerWhiteboardRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get("/api/sessions/:id/whiteboard", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const snapshot = deps.ops.getSnapshot(id);
    return {
      operations: deps.ops.listBySession(id),
      revision: snapshot.revision,
      snapshot,
    };
  });

  app.get("/api/sessions/:id/whiteboard/revisions", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const revisions = deps.ops.listRevisions(id);
    return {
      currentRevision: deps.ops.getCurrentRevision(id),
      revisions,
    };
  });

  /**
   * Phase 13: change one control on an interactive board object.
   *
   * The server recomputes and appends a normal `interact` op, so the board stays
   * append-only and the tutor sees the change in its next context. An invalid
   * property or an out-of-range value is refused with the reason, never snapped.
   */
  app.post("/api/sessions/:id/board/interaction", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const body = (request.body ?? {}) as {
      objectId?: unknown;
      property?: unknown;
      value?: unknown;
    };
    if (typeof body.objectId !== "string" || typeof body.property !== "string") {
      throw Errors.validation({ objectId: "objectId and property are required" });
    }
    const snapshot = deps.ops.getSnapshot(id);
    const object = snapshot.objects.find((entry) => entry.objectId === body.objectId);
    if (!object) throw Errors.validation({ objectId: "unknown board object" });
    const spec = (object.data as { interactive?: InteractiveSpec } | undefined)?.interactive;
    if (!spec) {
      throw Errors.validation({ objectId: "that object is not interactive" });
    }
    const applied = applyInteraction(spec, body.property, body.value);
    if (!applied.ok) throw Errors.validation({ value: applied.problem });

    const { ack } = deps.ops.applyTransaction(id, {
      baseRevision: snapshot.revision,
      strictVersion: false,
      operations: [
        {
          objectId: `interaction-${object.objectId}`,
          actor: "student",
          type: "interact",
          payload: {
            targetObjectId: object.objectId,
            property: body.property,
            value: body.value,
          },
        },
      ],
    });
    if (!ack.ok) throw Errors.validation({ value: "the board changed while you were moving it" });
    return {
      objectId: object.objectId,
      spec: applied.spec,
      summary: applied.summary,
      revision: deps.ops.getSnapshot(id).revision,
    };
  });

  app.post("/api/sessions/:id/whiteboard/transactions", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const parsed = boardTransactionInputSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    if (parsed.data.operations.length === 0) {
      throw Errors.validation("operations[] is required.");
    }

    const { ack, operations } = deps.ops.applyTransaction(id, {
      txId: parsed.data.txId,
      baseRevision: parsed.data.baseRevision,
      strictVersion: parsed.data.strictVersion,
      messageId: parsed.data.messageId,
      summary: parsed.data.summary,
      operations: parsed.data.operations.map((op) => ({
        objectId: op.objectId,
        actor: parsed.data.actor === "student" ? "student" : "tutor",
        type: op.type,
        payload: op.payload,
      })),
    });

    if (!ack.ok) {
      const status = ack.errorCode === "version_conflict" ? 409 : 400;
      reply.status(status).send({ ack, error: { code: ack.errorCode, message: ack.message } });
      return reply;
    }

    reply.status(201).send({ ack, operations });
    return reply;
  });

  app.post("/api/sessions/:id/whiteboard/rollback", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const parsed = rollbackSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const ack = deps.ops.rollbackToRevision(id, parsed.data.targetRevision);
    if (!ack.ok) {
      throw Errors.validation(ack.message);
    }
    reply.status(200).send({ ack, operations: deps.ops.listBySession(id) });
    return reply;
  });

  app.post("/api/sessions/:id/whiteboard/operations", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const body = request.body as {
      operations?: unknown;
      baseRevision?: number;
      strictVersion?: boolean;
    };
    const rawOps = Array.isArray(body?.operations) ? body.operations : [];
    if (rawOps.length === 0) throw Errors.validation("operations[] is required.");

    const normalized = rawOps.map((raw) => {
      const rec = (raw ?? {}) as { type?: unknown; payload?: unknown; objectId?: unknown };
      if (typeof rec.type !== "string" || !rec.payload || typeof rec.payload !== "object") {
        throw Errors.validation("Each operation must have type and payload.");
      }
      return {
        objectId: typeof rec.objectId === "string" ? rec.objectId : undefined,
        actor: "student" as const,
        type: rec.type,
        payload: rec.payload as Record<string, unknown>,
      };
    });

    const { ack, operations } = deps.ops.applyTransaction(id, {
      baseRevision: body.baseRevision,
      strictVersion: Boolean(body.strictVersion),
      operations: normalized,
    });

    if (!ack.ok) {
      if (ack.errorCode === "version_conflict") {
        reply.status(409).send({ ack, error: { code: "version_conflict", message: ack.message } });
        return reply;
      }
      throw Errors.validation(ack.message);
    }

    reply.status(201).send({
      operations,
      revision: ack.newRevision,
      ack,
    });
    return reply;
  });

  app.delete("/api/sessions/:id/whiteboard", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const deleted = deps.ops.deleteBySession(id);
    return { deleted };
  });
}
