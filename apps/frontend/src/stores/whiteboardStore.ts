/**
 * Whiteboard store — owns the validated op log + versioned board snapshot
 * (Phase 3 + ADR-0002).
 */
import { create } from "zustand";

import { api } from "../lib/api";
import type {
  BoardSnapshot,
  BoardTransactionAck,
  WhiteboardOperation,
} from "@local-live-tutor/shared";

type WhiteboardState = {
  ops: WhiteboardOperation[];
  revision: number;
  snapshot: BoardSnapshot | null;
  lastAck: BoardTransactionAck | null;
  dirty: number; // ops not yet persisted (student drawing)
  undoStack: WhiteboardOperation[];
  redoStack: WhiteboardOperation[];
  appendLocal: (op: Omit<WhiteboardOperation, "id" | "createdAt">) => void;
  /** Appends already-persisted server ops without marking them dirty (chalk reveal). */
  appendServerOps: (ops: WhiteboardOperation[]) => void;
  applyAck: (ack: BoardTransactionAck) => void;
  replaceFromServer: (ops: WhiteboardOperation[], revision?: number, snapshot?: BoardSnapshot | null) => void;
  loadSession: (sessionId: string) => Promise<void>;
  flush: (sessionId: string) => Promise<void>;
  rollback: (sessionId: string, targetRevision: number) => Promise<BoardTransactionAck>;
  undo: () => WhiteboardOperation | undefined;
  redo: () => WhiteboardOperation | undefined;
  reset: () => void;
};

export const useWhiteboardStore = create<WhiteboardState>((set, get) => ({
  ops: [],
  revision: 0,
  snapshot: null,
  lastAck: null,
  dirty: 0,
  undoStack: [],
  redoStack: [],

  appendLocal: (op) => {
    const created: WhiteboardOperation = {
      ...op,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      ops: [...state.ops, created],
      dirty: state.dirty + 1,
      redoStack: [],
    }));
  },

  appendServerOps: (ops) => {
    if (ops.length === 0) return;
    const maxRev = ops.reduce((m, o) => Math.max(m, o.revision ?? m), get().revision);
    set((state) => ({ ops: [...state.ops, ...ops], revision: maxRev }));
  },

  applyAck: (ack) => {
    if (ack.ok) {
      set({ revision: ack.newRevision, snapshot: ack.snapshot, lastAck: ack });
    } else {
      set({ lastAck: ack });
    }
  },

  replaceFromServer: (ops, revision, snapshot) =>
    set((state) => ({
      ops,
      revision: revision ?? state.revision,
      snapshot: snapshot === undefined ? state.snapshot : snapshot,
      dirty: 0,
    })),

  loadSession: async (sessionId) => {
    const res = await api.getWhiteboard(sessionId);
    set({
      ops: res.operations,
      revision: res.revision ?? 0,
      snapshot: res.snapshot ?? null,
      dirty: 0,
      undoStack: [],
      redoStack: [],
    });
  },

  flush: async (sessionId) => {
    const { ops, dirty, revision } = get();
    if (dirty === 0) return;
    const pending = ops.slice(-dirty);
    const res = await api.pushStudentOps(
      sessionId,
      pending.map((op) => ({ type: op.type, payload: op.payload })),
      revision,
    );
    set((state) => ({
      ops: res.operations,
      revision: res.revision ?? state.revision,
      snapshot: res.ack?.ok ? res.ack.snapshot : state.snapshot,
      lastAck: res.ack ?? state.lastAck,
      dirty: 0,
    }));
  },

  rollback: async (sessionId, targetRevision) => {
    const res = await api.rollbackWhiteboard(sessionId, targetRevision);
    set((state) => ({
      ops: res.operations,
      revision: res.ack.ok ? res.ack.newRevision : state.revision,
      snapshot: res.ack.ok ? res.ack.snapshot : state.snapshot,
      lastAck: res.ack,
      dirty: 0,
    }));
    return res.ack;
  },

  undo: () => {
    const { ops, undoStack } = get();
    const last = ops.at(-1);
    if (!last) return undefined;
    set({
      ops: ops.slice(0, -1),
      undoStack: [...undoStack, last],
      dirty: Math.max(0, get().dirty - 1),
    });
    return last;
  },

  redo: () => {
    const { undoStack, redoStack } = get();
    const op = undoStack.at(-1);
    if (!op) return undefined;
    set({
      ops: [...get().ops, op],
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, op],
      dirty: get().dirty + 1,
    });
    return op;
  },

  reset: () =>
    set({
      ops: [],
      revision: 0,
      snapshot: null,
      lastAck: null,
      dirty: 0,
      undoStack: [],
      redoStack: [],
    }),
}));
