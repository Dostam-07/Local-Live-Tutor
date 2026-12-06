/**
 * Versioned Whiteboard Operation Repository (Phase 3).
 * Owns:
 * - Stable board object IDs (`objectId`)
 * - Monotonic per-session revisions + `board_revisions` history
 * - Atomic SQLite transactions with optimistic concurrency (`baseRevision`, `strictVersion`)
 * - Server acknowledgements (`BoardTransactionAck`) and rollback to prior revisions
 */
import { and, asc, desc, eq } from "drizzle-orm";
import {
  studentOpSchema,
  whiteboardOpSchema,
  type BoardObject,
  type BoardRevisionRecord,
  type BoardSnapshot,
  type BoardTransactionAck,
  type ChalkKind,
  type WhiteboardOperation,
  type WhiteboardOpType,
} from "@local-live-tutor/shared";

import {
  addEnvironmentEntry,
  applyInteraction,
  createInteractive,
  normalizeEnvironment,
  type Environment,
  type InteractiveSpec,
} from "@local-live-tutor/shared";

import type { Db } from "../client.js";
import { boardRevisions as revTable, whiteboardOps as opsTable } from "../schema.js";

type OpRow = typeof opsTable.$inferSelect;
type RevRow = typeof revTable.$inferSelect;

function rowToOp(row: OpRow): WhiteboardOperation {
  return {
    id: row.id,
    sessionId: row.sessionId,
    messageId: row.messageId ?? undefined,
    objectId: row.objectId ?? undefined,
    revision: row.revision ?? 0,
    actor: row.actor as WhiteboardOperation["actor"],
    type: row.type as WhiteboardOperation["type"],
    payload: (row.payload ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt,
  };
}

class TxRollbackError extends Error {
  constructor(
    readonly errorCode: "version_conflict" | "unknown_object_id" | "validation_error" | "rolled_back",
    readonly expectedRevision: number,
    readonly actualRevision: number,
    message: string,
    readonly clarificationPrompt?: string,
  ) {
    super(message);
  }
}

function nextObjectId(prefix = "obj"): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Resolves a model-supplied board reference to a real object id. Models often
 * quote the visible text ("the 3x - 4 line") or a stale id instead of the
 * current objectId; matching text/label keeps the update applicable instead of
 * failing the whole transaction with a clarification prompt.
 */
function resolveBoardObjectId(objects: BoardObject[], rawTarget: unknown): string | undefined {
  const target = typeof rawTarget === "string" ? rawTarget.replace(/^["']+|["']+$/g, "").trim() : "";
  if (!target) return undefined;
  if (objects.some((o) => o.objectId === target)) return target;
  const needle = target.toLowerCase();
  if (needle.length < 2) return undefined;
  const textOf = (o: BoardObject) =>
    [o.text, o.latex, o.label].filter((v): v is string => typeof v === "string").join(" ").trim().toLowerCase();
  const exact = objects.find((o) => textOf(o) === needle);
  if (exact) return exact.objectId;
  const partial = objects.find((o) => {
    const hay = textOf(o);
    return hay.length >= 2 && (hay.includes(needle) || needle.includes(hay));
  });
  return partial?.objectId;
}

function applySingleOpToObjects(
  objects: BoardObject[],
  op: {
    objectId: string;
    actor: "student" | "tutor";
    type: WhiteboardOpType;
    payload: Record<string, unknown>;
  },
  revision: number,
): BoardObject[] {
  const p = op.payload;
  switch (op.type) {
    case "clear_region": {
      const region = String(p.region ?? "all");
      if (region === "all") return [];
      return objects.filter((o) => o.actor !== region);
    }

    case "delete_object": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot delete unknown board object "${targetId}".`,
          `I tried to remove "${targetId}", which isn't on the board right now. Which item did you mean?`,
        );
      }
      return [...objects.slice(0, idx), ...objects.slice(idx + 1)];
    }

    case "update_object": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot update unknown board object "${targetId}".`,
          `I tried to update "${targetId}", which isn't on the board right now. Could you clarify which step to update?`,
        );
      }
      const existing = objects[idx]!;
      const updated: BoardObject = {
        ...existing,
        ...(typeof p.text === "string" ? { text: p.text } : {}),
        ...(typeof p.latex === "string" ? { latex: p.latex } : {}),
        ...(typeof p.label === "string" ? { label: p.label } : {}),
        ...(typeof p.kind === "string" ? { kind: p.kind as ChalkKind } : {}),
        ...(p.focus && typeof p.focus === "object"
          ? { focus: p.focus as BoardObject["focus"] }
          : {}),
        updatedRevision: revision,
      };
      return [...objects.slice(0, idx), updated, ...objects.slice(idx + 1)];
    }

    case "highlight":
    case "circle":
    case "underline": {
      const targetObjectId = typeof p.targetObjectId === "string" ? p.targetObjectId : undefined;
      if (targetObjectId && !objects.some((o) => o.objectId === targetObjectId)) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot ${op.type} unknown board object "${targetObjectId}".`,
          `I tried to point to "${targetObjectId}", which isn't on the board. Let me know which item you want highlighted.`,
        );
      }
      const obj: BoardObject = {
        objectId: op.objectId,
        type: op.type,
        actor: op.actor,
        targetObjectId,
        label: typeof p.label === "string" ? p.label : typeof p.target === "string" ? p.target : undefined,
        color: typeof p.color === "string" ? p.color : undefined,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "arrow": {
      const fromObjectId = typeof p.fromObjectId === "string" ? p.fromObjectId : undefined;
      const toObjectId = typeof p.toObjectId === "string" ? p.toObjectId : undefined;
      if (fromObjectId && !objects.some((o) => o.objectId === fromObjectId)) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot draw arrow from unknown board object "${fromObjectId}".`,
          `I couldn't find "${fromObjectId}" on the board to start the arrow.`,
        );
      }
      if (toObjectId && !objects.some((o) => o.objectId === toObjectId)) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot draw arrow to unknown board object "${toObjectId}".`,
          `I couldn't find "${toObjectId}" on the board to point the arrow at.`,
        );
      }
      const obj: BoardObject = {
        objectId: op.objectId,
        type: "arrow",
        actor: op.actor,
        fromObjectId,
        toObjectId,
        label: typeof p.label === "string" ? p.label : undefined,
        color: typeof p.color === "string" ? p.color : undefined,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "create_section": {
      const obj: BoardObject = {
        objectId: op.objectId,
        type: "create_section",
        actor: op.actor,
        text: typeof p.title === "string" ? p.title.slice(0, 80) : "Section",
        label: typeof p.subtitle === "string" ? p.subtitle.slice(0, 120) : undefined,
        role: "section",
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "create_table":
    case "create_graph":
    case "create_figure": {
      const obj: BoardObject = {
        objectId: op.objectId,
        type: op.type,
        actor: op.actor,
        sectionId: typeof p.sectionId === "string" ? p.sectionId : undefined,
        text: typeof p.title === "string" ? p.title.slice(0, 80) : undefined,
        role: op.type === "create_figure" ? String(p.kind ?? "diagram") : op.type.slice("create_".length),
        data: p as Record<string, unknown>,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "create_interactive": {
      // Phase 13: the object's numbers are computed here, from its parameters.
      // A model supplies the starting values, never the results.
      const spec = createInteractive(
        String(p.kind) as Parameters<typeof createInteractive>[0],
        (p.params ?? {}) as Record<string, number>,
        typeof p.title === "string" ? p.title : undefined,
      );
      const obj: BoardObject = {
        objectId: op.objectId,
        type: op.type,
        actor: op.actor,
        sectionId: typeof p.sectionId === "string" ? p.sectionId : undefined,
        text: spec.title,
        role: spec.kind,
        x: typeof p.x === "number" ? p.x : undefined,
        y: typeof p.y === "number" ? p.y : undefined,
        data: { interactive: spec } as Record<string, unknown>,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "interact": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot interact with unknown board object "${targetId}".`,
          `I couldn't find that object on the board.`,
        );
      }
      const existing = objects[idx]!;
      const spec = (existing.data as { interactive?: InteractiveSpec } | undefined)?.interactive;
      if (!spec) {
        throw new TxRollbackError(
          "validation_error",
          revision - 1,
          revision - 1,
          `Board object "${targetId}" is not interactive.`,
          `That is not something you can drag.`,
        );
      }
      const applied = applyInteraction(spec, String(p.property ?? ""), p.value);
      if (!applied.ok) {
        throw new TxRollbackError(
          "validation_error",
          revision - 1,
          revision - 1,
          applied.problem,
          applied.problem,
        );
      }
      const next: BoardObject = {
        ...existing,
        data: { ...(existing.data ?? {}), interactive: applied.spec } as Record<string, unknown>,
        annotations: [
          ...(existing.annotations ?? []),
          { text: applied.summary.slice(0, 300), kind: "interaction" },
        ].slice(-4),
        updatedRevision: revision,
      };
      const copy = [...objects];
      copy[idx] = next;
      return copy;
    }

    case "create_environment": {
      // Phase 17: a map, a cell or a timeline is data the lesson grows. Entries
      // are validated here; the board never stores an environment it could not
      // render.
      const environment = normalizeEnvironment({
        kind: p.kind,
        title: p.title,
        caption: typeof p.caption === "string" ? p.caption : undefined,
        entries: (Array.isArray(p.entries) ? p.entries : []).map(
          (entry: Record<string, unknown>, index: number) => ({
            id: `entry-${index}`,
            label: String(entry.label ?? ""),
            detail: typeof entry.detail === "string" ? entry.detail : undefined,
            x: typeof entry.x === "number" ? entry.x : undefined,
            y: typeof entry.y === "number" ? entry.y : undefined,
            at: typeof entry.at === "string" ? entry.at : undefined,
          }),
        ),
      });
      if (!environment) {
        throw new TxRollbackError(
          "validation_error",
          revision - 1,
          revision - 1,
          `Unknown environment kind "${String(p.kind)}".`,
          "I could not build that environment.",
        );
      }
      const obj: BoardObject = {
        objectId: op.objectId,
        type: op.type,
        actor: op.actor,
        sectionId: typeof p.sectionId === "string" ? p.sectionId : undefined,
        text: environment.title,
        role: environment.kind,
        data: { environment } as unknown as Record<string, unknown>,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }

    case "environment_entry": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot add to unknown environment "${targetId}".`,
          "I could not find that environment on the board.",
        );
      }
      const existing = objects[idx]!;
      const current = normalizeEnvironment(
        (existing.data as { environment?: unknown } | undefined)?.environment,
      );
      if (!current) {
        throw new TxRollbackError(
          "validation_error",
          revision - 1,
          revision - 1,
          `Board object "${targetId}" is not an environment.`,
          "That is not an environment you can add to.",
        );
      }
      const next: Environment = addEnvironmentEntry(current, {
        label: String(p.label ?? ""),
        detail: typeof p.detail === "string" ? p.detail : undefined,
        x: typeof p.x === "number" ? p.x : undefined,
        y: typeof p.y === "number" ? p.y : undefined,
        at: typeof p.at === "string" ? p.at : undefined,
      });
      const copy = [...objects];
      copy[idx] = {
        ...existing,
        data: { environment: next } as unknown as Record<string, unknown>,
        text: next.title,
        updatedRevision: revision,
      };
      return copy;
    }

    case "reveal":
    case "hide": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot ${op.type} unknown board object "${targetId}".`,
          `I tried to ${op.type} "${targetId}", which isn't on the board. Which item did you mean?`,
        );
      }
      const updated: BoardObject = {
        ...objects[idx]!,
        hidden: op.type === "hide",
        ...(typeof p.step === "number" ? { revealStep: p.step } : {}),
        updatedRevision: revision,
      };
      return [...objects.slice(0, idx), updated, ...objects.slice(idx + 1)];
    }

    case "annotate": {
      const targetId = String(p.targetObjectId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot annotate unknown board object "${targetId}".`,
          `I couldn't find "${targetId}" on the board to write feedback next to.`,
        );
      }
      const existing = objects[idx]!;
      const annotations = [
        ...(existing.annotations ?? []),
        {
          text: String(p.text ?? "").slice(0, 300),
          kind: typeof p.kind === "string" ? p.kind : undefined,
        },
      ].slice(-4);
      return [
        ...objects.slice(0, idx),
        { ...existing, annotations, updatedRevision: revision },
        ...objects.slice(idx + 1),
      ];
    }

    case "reorder": {
      const targetId = String(p.targetObjectId ?? "");
      const sectionId = String(p.sectionId ?? "");
      const idx = objects.findIndex((o) => o.objectId === targetId);
      if (idx === -1) {
        throw new TxRollbackError(
          "unknown_object_id",
          revision - 1,
          revision - 1,
          `Cannot reorder unknown board object "${targetId}".`,
          `I couldn't find "${targetId}" on the board to move it.`,
        );
      }
      const moving = objects[idx]!;
      const rest = objects.filter((_, index) => index !== idx);
      const inSection = rest
        .map((object, index) => ({ object, index }))
        .filter((entry) => entry.object.sectionId === sectionId);
      const position = Number(p.position ?? 0);
      const anchor = inSection[Math.min(position, Math.max(0, inSection.length - 1))];
      const insertAt = anchor ? anchor.index : rest.length;
      return [
        ...rest.slice(0, insertAt),
        { ...moving, sectionId, updatedRevision: revision },
        ...rest.slice(insertAt),
      ];
    }

    default: {
      const obj: BoardObject = {
        objectId: op.objectId,
        type: op.type as BoardObject["type"],
        actor: op.actor,
        kind: typeof p.kind === "string" ? (p.kind as ChalkKind) : undefined,
        text: typeof p.text === "string" ? p.text : undefined,
        latex: typeof p.latex === "string" ? p.latex : undefined,
        label: typeof p.label === "string" ? p.label : undefined,
        url: typeof p.url === "string" ? p.url : undefined,
        credit: typeof p.credit === "string" ? p.credit : undefined,
        color: typeof p.color === "string" ? p.color : undefined,
        x: typeof p.x === "number" ? p.x : undefined,
        y: typeof p.y === "number" ? p.y : undefined,
        w: typeof p.w === "number" ? p.w : undefined,
        h: typeof p.h === "number" ? p.h : undefined,
        focus:
          p.focus && typeof p.focus === "object"
            ? (p.focus as BoardObject["focus"])
            : undefined,
        sectionId: typeof p.sectionId === "string" ? p.sectionId : undefined,
        role: typeof p.role === "string" ? p.role : undefined,
        hidden: p.hidden === true ? true : undefined,
        revealStep: typeof p.revealStep === "number" ? p.revealStep : undefined,
        data:
          p.data && typeof p.data === "object"
            ? (p.data as Record<string, unknown>)
            : undefined,
        createdRevision: revision,
        updatedRevision: revision,
      };
      return [...objects, obj];
    }
  }
}

export type ApplyBoardTxInput = {
  txId?: string;
  baseRevision?: number;
  strictVersion?: boolean;
  messageId?: string;
  summary?: string;
  /**
   * Explicit, user-initiated erase (the Clear orb / legacy evaluation). Model
   * and tool plans never set this: the board is the session's permanent
   * record and must never be cleared by a tutor turn.
   */
  allowClear?: boolean;
  operations: Array<{
    objectId?: string;
    actor: "student" | "tutor";
    type: string;
    payload: Record<string, unknown>;
  }>;
};

export class WhiteboardRepo {
  constructor(private readonly db: Db) {}

  getCurrentRevision(sessionId: string): number {
    const latest = this.db
      .select({ revision: revTable.revision })
      .from(revTable)
      .where(eq(revTable.sessionId, sessionId))
      .orderBy(desc(revTable.revision))
      .limit(1)
      .get();
    return latest?.revision ?? 0;
  }

  getSnapshot(sessionId: string): BoardSnapshot {
    const latest = this.db
      .select()
      .from(revTable)
      .where(eq(revTable.sessionId, sessionId))
      .orderBy(desc(revTable.revision))
      .limit(1)
      .get();
    if (latest) {
      return latest.snapshotJson as BoardSnapshot;
    }
    return {
      sessionId,
      revision: 0,
      objects: [],
      updatedAt: new Date().toISOString(),
    };
  }

  listRevisions(sessionId: string, limit = 100): BoardRevisionRecord[] {
    const rows = this.db
      .select()
      .from(revTable)
      .where(eq(revTable.sessionId, sessionId))
      .orderBy(asc(revTable.revision))
      .limit(limit)
      .all();
    return rows.map((r: RevRow) => ({
      id: r.id,
      sessionId: r.sessionId,
      revision: r.revision,
      txId: r.txId,
      actor: r.actor as BoardRevisionRecord["actor"],
      summary: r.summary,
      opsCount: Array.isArray(r.opsJson) ? r.opsJson.length : 0,
      snapshot: r.snapshotJson as BoardSnapshot,
      createdAt: r.createdAt,
    }));
  }

  /**
   * Executes a versioned, atomic board transaction. Either every operation
   * validates and applies cleanly, or the entire transaction rolls back.
   */
  applyTransaction(
    sessionId: string,
    input: ApplyBoardTxInput,
  ): { ack: BoardTransactionAck; operations: WhiteboardOperation[] } {
    const txId = input.txId ?? crypto.randomUUID();
    const now = new Date().toISOString();

    try {
      const outcome = this.db.transaction(() => {
        const currentSnapshot = this.getSnapshot(sessionId);
        const currentRevision = currentSnapshot.revision;

        if (
          input.strictVersion &&
          input.baseRevision !== undefined &&
          input.baseRevision !== currentRevision
        ) {
          throw new TxRollbackError(
            "version_conflict",
            input.baseRevision,
            currentRevision,
            `Version conflict: expected revision ${input.baseRevision}, actual revision is ${currentRevision}.`,
            "The board changed while I was planning an update. Let me refresh and confirm what to write next.",
          );
        }

        const newRevision = currentRevision + 1;
        const maxRow = this.db
          .select({ seq: opsTable.seq })
          .from(opsTable)
          .where(eq(opsTable.sessionId, sessionId))
          .all();
        let nextSeq = maxRow.length > 0 ? Math.max(...maxRow.map((r) => r.seq)) + 1 : 1;

        let workingObjects = [...currentSnapshot.objects];
        const insertedOps: WhiteboardOperation[] = [];
        const assignedObjectIds: string[] = [];

        for (const rawOp of input.operations) {
          // Validate schema
          let validatedType: WhiteboardOpType;
          let validatedPayload: Record<string, unknown>;

          if (rawOp.type === "draw" && rawOp.actor === "student") {
            const stParsed = studentOpSchema.safeParse(rawOp);
            if (!stParsed.success) {
              throw new TxRollbackError(
                "validation_error",
                currentRevision,
                currentRevision,
                `Invalid student draw op: ${stParsed.error.message}`,
              );
            }
            validatedType = "draw";
            validatedPayload = { ...(stParsed.data.payload ?? {}) };
          } else {
            const parsed = whiteboardOpSchema.safeParse({
              type: rawOp.type,
              payload: rawOp.payload,
            });
            if (!parsed.success) {
              throw new TxRollbackError(
                "validation_error",
                currentRevision,
                currentRevision,
                `Invalid board operation "${rawOp.type}": ${parsed.error.issues[0]?.message ?? "validation failed"}`,
                `I couldn't apply that "${rawOp.type}" board update cleanly. Could you clarify what you'd like shown?`,
              );
            }
            validatedType = parsed.data.type;
            validatedPayload = { ...(parsed.data.payload as Record<string, unknown>) };
          }

          // Append-only board (user spec): a model/tutor plan cannot wipe the
          // session record. Only the explicit Clear action sets allowClear.
          if (validatedType === "clear_region" && !input.allowClear) {
            continue;
          }

          // Update/delete targets are resolved by objectId first, then by the
          // quoted text or label the model referred to. An unresolvable target
          // is skipped silently: one stale reference must not roll back the
          // whole board plan or leak a confusing clarification into speech.
          if (validatedType === "update_object" || validatedType === "delete_object") {
            const resolved =
              resolveBoardObjectId(workingObjects, validatedPayload.targetObjectId) ??
              resolveBoardObjectId(workingObjects, validatedPayload.target) ??
              resolveBoardObjectId(workingObjects, validatedPayload.objectId);
            if (!resolved) continue;
            validatedPayload.targetObjectId = resolved;
          }

          // One useful picture per subject: repeated model requests for the
          // same image must not stack duplicates down the board.
          if (validatedType === "image") {
            const url = typeof validatedPayload.url === "string" ? validatedPayload.url : "";
            const base = (value: string) => (value.split("?")[0] ?? "").toLowerCase();
            const seen = workingObjects.some(
              (o) =>
                o.type === "image" &&
                (base(String((o as { url?: string }).url ?? "")) === base(url) ||
                  base(String((o as { payload?: { url?: string } }).payload?.url ?? "")) ===
                    base(url)),
            );
            if (url && seen) continue;
          }

          const explicitId =
            rawOp.objectId ??
            (typeof validatedPayload.objectId === "string" ? validatedPayload.objectId : undefined) ??
            (typeof validatedPayload.targetObjectId === "string"
              ? validatedPayload.targetObjectId
              : undefined);

          const stableId =
            validatedType === "update_object" || validatedType === "delete_object"
              ? String(validatedPayload.targetObjectId)
              : explicitId && validatedType !== "highlight" && validatedType !== "circle" && validatedType !== "underline"
                ? explicitId
                : nextObjectId(validatedType === "image" ? "img" : "obj");

          if (
            validatedType !== "clear_region" &&
            validatedType !== "update_object" &&
            validatedType !== "delete_object"
          ) {
            validatedPayload.objectId = stableId;
          }

          workingObjects = applySingleOpToObjects(
            workingObjects,
            {
              objectId: stableId,
              actor: rawOp.actor,
              type: validatedType,
              payload: validatedPayload,
            },
            newRevision,
          );

          const row = {
            id: crypto.randomUUID(),
            sessionId,
            messageId: input.messageId ?? null,
            objectId: stableId,
            revision: newRevision,
            actor: rawOp.actor,
            type: validatedType,
            payload: validatedPayload,
            seq: nextSeq++,
            createdAt: now,
          };
          this.db.insert(opsTable).values(row).run();
          insertedOps.push(rowToOp(row as unknown as OpRow));
          assignedObjectIds.push(stableId);
        }

        const nextSnapshot: BoardSnapshot = {
          sessionId,
          revision: newRevision,
          objects: workingObjects,
          updatedAt: now,
        };

        this.db
          .insert(revTable)
          .values({
            id: crypto.randomUUID(),
            sessionId,
            revision: newRevision,
            txId,
            actor: input.operations[0]?.actor ?? "tutor",
            summary: input.summary ?? `Applied ${insertedOps.length} operation(s)`,
            opsJson: insertedOps,
            snapshotJson: nextSnapshot,
            createdAt: now,
          })
          .run();

        const ack: BoardTransactionAck = {
          ok: true,
          txId,
          sessionId,
          baseRevision: currentRevision,
          newRevision,
          appliedCount: insertedOps.length,
          objectIds: assignedObjectIds,
          snapshot: nextSnapshot,
        };

        return { ack, operations: insertedOps };
      });

      return outcome;
    } catch (err) {
      if (err instanceof TxRollbackError) {
        return {
          ack: {
            ok: false,
            txId,
            sessionId,
            errorCode: err.errorCode,
            expectedRevision: err.expectedRevision,
            actualRevision: err.actualRevision,
            message: err.message,
            needsClarification: true,
            clarificationPrompt: err.clarificationPrompt,
          },
          operations: [],
        };
      }
      throw err;
    }
  }

  /**
   * Atomically restores the board snapshot to a historical revision by
   * appending a rollback revision (preserving full revision history).
   */
  rollbackToRevision(sessionId: string, targetRevision: number): BoardTransactionAck {
    const txId = crypto.randomUUID();
    const now = new Date().toISOString();

    return this.db.transaction(() => {
      const currentRevision = this.getCurrentRevision(sessionId);
      const targetRow = this.db
        .select()
        .from(revTable)
        .where(and(eq(revTable.sessionId, sessionId), eq(revTable.revision, targetRevision)))
        .get();

      if (!targetRow && targetRevision !== 0) {
        return {
          ok: false,
          txId,
          sessionId,
          errorCode: "rolled_back" as const,
          expectedRevision: targetRevision,
          actualRevision: currentRevision,
          message: `Revision ${targetRevision} does not exist for session ${sessionId}.`,
          needsClarification: false,
        };
      }

      const restoredObjects = targetRow
        ? ((targetRow.snapshotJson as BoardSnapshot).objects ?? [])
        : [];
      const newRevision = currentRevision + 1;
      const snapshot: BoardSnapshot = {
        sessionId,
        revision: newRevision,
        objects: restoredObjects.map((obj) => ({ ...obj, updatedRevision: newRevision })),
        updatedAt: now,
      };

      const maxRow = this.db
        .select({ seq: opsTable.seq })
        .from(opsTable)
        .where(eq(opsTable.sessionId, sessionId))
        .all();
      let nextSeq = maxRow.length > 0 ? Math.max(...maxRow.map((r) => r.seq)) + 1 : 1;

      // Record clear + restore ops in opsTable so reload/export sees the exact restored state
      const clearRow = {
        id: crypto.randomUUID(),
        sessionId,
        messageId: null,
        objectId: null,
        revision: newRevision,
        actor: "tutor",
        type: "clear_region",
        payload: { region: "all" },
        seq: nextSeq++,
        createdAt: now,
      };
      this.db.insert(opsTable).values(clearRow).run();

      const restoredOps: WhiteboardOperation[] = [];
      for (const obj of restoredObjects) {
        const payload: Record<string, unknown> = {
          objectId: obj.objectId,
          ...(obj.text ? { text: obj.text } : {}),
          ...(obj.latex ? { latex: obj.latex } : {}),
          ...(obj.label ? { label: obj.label } : {}),
          ...(obj.kind ? { kind: obj.kind } : {}),
          ...(obj.color ? { color: obj.color } : {}),
          ...(obj.targetObjectId ? { targetObjectId: obj.targetObjectId } : {}),
          ...(obj.fromObjectId ? { fromObjectId: obj.fromObjectId } : {}),
          ...(obj.toObjectId ? { toObjectId: obj.toObjectId } : {}),
          ...(obj.url ? { url: obj.url } : {}),
          ...(obj.credit ? { credit: obj.credit } : {}),
          ...(obj.x !== undefined ? { x: obj.x } : {}),
          ...(obj.y !== undefined ? { y: obj.y } : {}),
          ...(obj.w !== undefined ? { w: obj.w } : {}),
          ...(obj.h !== undefined ? { h: obj.h } : {}),
        };
        const row = {
          id: crypto.randomUUID(),
          sessionId,
          messageId: null,
          objectId: obj.objectId,
          revision: newRevision,
          actor: obj.actor,
          type: obj.type,
          payload,
          seq: nextSeq++,
          createdAt: now,
        };
        this.db.insert(opsTable).values(row).run();
        restoredOps.push(rowToOp(row as unknown as OpRow));
      }

      this.db
        .insert(revTable)
        .values({
          id: crypto.randomUUID(),
          sessionId,
          revision: newRevision,
          txId,
          actor: "system",
          summary: `Rollback to revision ${targetRevision}`,
          opsJson: restoredOps,
          snapshotJson: snapshot,
          createdAt: now,
        })
        .run();

      return {
        ok: true as const,
        txId,
        sessionId,
        baseRevision: currentRevision,
        newRevision,
        appliedCount: restoredOps.length,
        objectIds: restoredObjects.map((o) => o.objectId),
        snapshot,
      };
    });
  }

  append(input: {
    sessionId: string;
    messageId?: string;
    objectId?: string;
    actor: "student" | "tutor";
    type: WhiteboardOperation["type"];
    payload: Record<string, unknown>;
  }): WhiteboardOperation {
    const { operations, ack } = this.applyTransaction(input.sessionId, {
      messageId: input.messageId,
      operations: [
        {
          objectId: input.objectId,
          actor: input.actor,
          type: input.type,
          payload: input.payload,
        },
      ],
    });
    if (!ack.ok || operations.length === 0) {
      throw new Error(ack.ok ? "Empty transaction" : ack.message);
    }
    return operations[0]!;
  }

  appendMany(ops: Array<Parameters<WhiteboardRepo["append"]>[0]>): WhiteboardOperation[] {
    if (ops.length === 0) return [];
    const sessionId = ops[0]!.sessionId;
    const messageId = ops[0]!.messageId;
    const { operations, ack } = this.applyTransaction(sessionId, {
      messageId,
      operations: ops.map((op) => ({
        objectId: op.objectId,
        actor: op.actor,
        type: op.type,
        payload: op.payload,
      })),
    });
    if (!ack.ok) {
      throw new Error(ack.message);
    }
    return operations;
  }

  listBySession(sessionId: string, limit = 2000): WhiteboardOperation[] {
    const rows = this.db
      .select()
      .from(opsTable)
      .where(eq(opsTable.sessionId, sessionId))
      .orderBy(asc(opsTable.seq))
      .limit(limit)
      .all();
    return rows.map(rowToOp);
  }

  deleteBySession(sessionId: string): number {
    this.db.delete(revTable).where(eq(revTable.sessionId, sessionId)).run();
    return this.db
      .delete(opsTable)
      .where(eq(opsTable.sessionId, sessionId))
      .run().changes;
  }
}
