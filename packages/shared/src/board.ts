/**
 * Versioned Blackboard Contracts (Phase 3 & Phase 4).
 * Provides:
 * - Stable board object IDs (`objectId`)
 * - Object-ID-based model-facing board operations (replacing coordinate-only references)
 * - Versioned update transactions (`baseRevision`, `strictVersion`)
 * - Atomic server acknowledgements & revision history
 * - Structured board snapshots for the context builder
 */
import { z } from "zod";
<<<<<<< HEAD
import {
  annotatePayloadSchema,
  chalkKindSchema,
  figurePayloadSchema,
  graphPayloadSchema,
  reorderPayloadSchema,
  revealPayloadSchema,
  sectionPayloadSchema,
  tablePayloadSchema,
  type ChalkKind,
} from "./schemas.js";
=======
import { chalkKindSchema, type ChalkKind } from "./schemas.js";
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d

export const boardObjectIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/);

export type BoardObjectId = z.infer<typeof boardObjectIdSchema>;

export type BoardObject = {
  objectId: string;
  type:
    | "write"
    | "draw_equation"
    | "circle"
    | "underline"
    | "arrow"
    | "line"
    | "rectangle"
    | "highlight"
    | "image"
<<<<<<< HEAD
    | "draw"
    | "create_section"
    | "create_table"
    | "create_graph"
    | "create_figure";
=======
    | "draw";
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  actor: "student" | "tutor";
  kind?: ChalkKind;
  text?: string;
  latex?: string;
  label?: string;
  url?: string;
  credit?: string;
  targetObjectId?: string;
  fromObjectId?: string;
  toObjectId?: string;
  color?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  focus?: { x: number; y: number; w: number; h: number };
<<<<<<< HEAD
  /** Phase 5: the section this object belongs to. */
  sectionId?: string;
  /** Phase 5: semantic role ("step", "figure", "question", ...). */
  role?: string;
  /** Phase 5: created hidden, revealed when the tutor speaks it. */
  hidden?: boolean;
  revealStep?: number;
  /** Phase 5: table / graph / figure payload, rendered from data. */
  data?: Record<string, unknown>;
  /** Phase 5: annotations attached to this object (student work feedback). */
  annotations?: Array<{ text: string; kind?: string }>;
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  createdRevision: number;
  updatedRevision: number;
};

export type BoardSnapshot = {
  sessionId: string;
  revision: number;
  objects: BoardObject[];
  updatedAt: string;
};

const optionalCoord = z.number().int().min(0).max(1000).optional();
const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .optional();

/**
 * Model-facing board tool operations (Phase 3 & Phase 4).
 * Reference/annotation ops use `targetObjectId` / `fromObjectId` / `toObjectId`
 * instead of coordinate-only pointers.
 */
export const boardToolOpSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("write"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      objectId: boardObjectIdSchema.optional(),
      text: z.string().min(1).max(600),
      kind: chalkKindSchema.optional(),
      color: hexColor,
      x: optionalCoord,
      y: optionalCoord,
    }),
  }),
  z.object({
    type: z.literal("draw_equation"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      objectId: boardObjectIdSchema.optional(),
      latex: z.string().min(1).max(600),
      kind: chalkKindSchema.optional(),
      color: hexColor,
      x: optionalCoord,
      y: optionalCoord,
    }),
  }),
  z.object({
    type: z.literal("highlight"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      targetObjectId: boardObjectIdSchema.optional(),
      target: z.string().min(1).max(600).optional(),
      color: hexColor,
    }),
  }),
  z.object({
    type: z.literal("circle"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      targetObjectId: boardObjectIdSchema,
      label: z.string().max(300).optional(),
      color: hexColor,
    }),
  }),
  z.object({
    type: z.literal("underline"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      targetObjectId: boardObjectIdSchema,
      label: z.string().max(300).optional(),
      color: hexColor,
    }),
  }),
  z.object({
    type: z.literal("arrow"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      fromObjectId: boardObjectIdSchema,
      toObjectId: boardObjectIdSchema,
      label: z.string().max(300).optional(),
      color: hexColor,
    }),
  }),
  z.object({
    type: z.literal("update_object"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      targetObjectId: boardObjectIdSchema,
      text: z.string().min(1).max(600).optional(),
      latex: z.string().min(1).max(600).optional(),
      label: z.string().max(300).optional(),
      kind: chalkKindSchema.optional(),
      focus: z
        .object({
          x: z.number().min(0).max(1),
          y: z.number().min(0).max(1),
          w: z.number().min(0).max(1),
          h: z.number().min(0).max(1),
        })
        .optional(),
    }),
  }),
  z.object({
    type: z.literal("delete_object"),
    objectId: boardObjectIdSchema.optional(),
    payload: z.object({
      targetObjectId: boardObjectIdSchema,
      reason: z.string().max(200).optional(),
    }),
  }),
<<<<<<< HEAD
  // ---- Phase 5: semantic protocol v2 (data-first figures) ----
  z.object({
    type: z.literal("create_section"),
    objectId: boardObjectIdSchema.optional(),
    payload: sectionPayloadSchema,
  }),
  z.object({
    type: z.literal("create_table"),
    objectId: boardObjectIdSchema.optional(),
    payload: tablePayloadSchema,
  }),
  z.object({
    type: z.literal("create_graph"),
    objectId: boardObjectIdSchema.optional(),
    payload: graphPayloadSchema,
  }),
  z.object({
    type: z.literal("create_figure"),
    objectId: boardObjectIdSchema.optional(),
    payload: figurePayloadSchema,
  }),
  z.object({
    type: z.literal("reveal"),
    objectId: boardObjectIdSchema.optional(),
    payload: revealPayloadSchema,
  }),
  z.object({
    type: z.literal("hide"),
    objectId: boardObjectIdSchema.optional(),
    payload: revealPayloadSchema,
  }),
  z.object({
    type: z.literal("annotate"),
    objectId: boardObjectIdSchema.optional(),
    payload: annotatePayloadSchema,
  }),
  z.object({
    type: z.literal("reorder"),
    objectId: boardObjectIdSchema.optional(),
    payload: reorderPayloadSchema,
  }),
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
]);
export type BoardToolOp = z.infer<typeof boardToolOpSchema>;

export const boardTransactionInputSchema = z.object({
  txId: z.string().min(1).max(64).optional(),
  baseRevision: z.number().int().min(0).optional(),
  strictVersion: z.boolean().default(false),
  actor: z.enum(["tutor", "student", "system"]).default("tutor"),
  messageId: z.string().optional(),
  summary: z.string().max(300).optional(),
  operations: z.array(
    z.object({
      objectId: boardObjectIdSchema.optional(),
      type: z.string().min(1),
      payload: z.record(z.unknown()),
    }),
  ),
});
export type BoardTransactionInput = z.infer<typeof boardTransactionInputSchema>;

export type BoardTransactionAck =
  | {
      ok: true;
      txId: string;
      sessionId: string;
      baseRevision: number;
      newRevision: number;
      appliedCount: number;
      objectIds: string[];
      snapshot: BoardSnapshot;
    }
  | {
      ok: false;
      txId: string;
      sessionId: string;
      errorCode: "version_conflict" | "unknown_object_id" | "validation_error" | "rolled_back";
      expectedRevision: number;
      actualRevision: number;
      message: string;
      needsClarification: boolean;
      clarificationPrompt?: string;
    };

export type BoardRevisionRecord = {
  id: string;
  sessionId: string;
  revision: number;
  txId: string;
  actor: "tutor" | "student" | "system";
  summary: string | null;
  opsCount: number;
  snapshot: BoardSnapshot;
  createdAt: string;
};

export type BoardPlan = {
  planId: string;
  turnId: string;
  baseRevision?: number;
  strictVersion?: boolean;
  rationale?: string;
  operations: Array<{
    objectId?: string;
    type: string;
    payload: Record<string, unknown>;
  }>;
};
