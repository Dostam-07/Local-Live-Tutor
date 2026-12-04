import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildContextPack,
  type BoardPlan,
  type DialogueSessionEvent,
} from "@local-live-tutor/shared";
import { createDb } from "../../src/db/client.js";
import { SessionRepo } from "../../src/db/repos/session.js";
import { WhiteboardRepo } from "../../src/db/repos/whiteboard.js";
import { ConnectedBoardTool } from "../../src/services/blackboard/boardTool.js";
import { BoardPlanExtractor } from "../../src/services/blackboard/boardPlanExtractor.js";

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "llt-board-"));
  const db = createDb(path.join(dir, "board.sqlite"));
  const sessions = new SessionRepo(db);
  const ops = new WhiteboardRepo(db);
  const session = sessions.create({
    subject: "math",
    mode: "homework",
    helpLevel: "socratic",
    provider: "mock",
    model: "mock-socratic-1",
  });
  return { session, ops };
}

describe("Phase 3 & 4 versioned blackboard and connected tool correctness", () => {
  it("assigns stable objectIds, increments revisions, and updates/references by objectId", () => {
    const { session, ops } = makeRepo();

    const tx1 = ops.applyTransaction(session.id, {
      baseRevision: 0,
      strictVersion: true,
      operations: [
        {
          objectId: "eq_1",
          actor: "tutor",
          type: "draw_equation",
          payload: { latex: "2x + 4 = 10", kind: "question" },
        },
        {
          objectId: "hint_1",
          actor: "tutor",
          type: "write",
          payload: { text: "Subtract 4 from both sides", kind: "explanation" },
        },
      ],
    });

    expect(tx1.ack.ok).toBe(true);
    if (!tx1.ack.ok) return;
    expect(tx1.ack.newRevision).toBe(1);
    expect(tx1.ack.objectIds).toEqual(["eq_1", "hint_1"]);
    expect(tx1.ack.snapshot.objects).toHaveLength(2);

    // Reference by objectId (no coordinates required) + update_object
    const tx2 = ops.applyTransaction(session.id, {
      baseRevision: 1,
      strictVersion: true,
      operations: [
        {
          actor: "tutor",
          type: "arrow",
          payload: { fromObjectId: "eq_1", toObjectId: "hint_1", label: "step 1" },
        },
        {
          actor: "tutor",
          type: "update_object",
          payload: { targetObjectId: "eq_1", latex: "2x = 6" },
        },
      ],
    });

    expect(tx2.ack.ok).toBe(true);
    if (!tx2.ack.ok) return;
    expect(tx2.ack.newRevision).toBe(2);
    const updatedEq = tx2.ack.snapshot.objects.find((o) => o.objectId === "eq_1");
    expect(updatedEq?.latex).toBe("2x = 6");
  });

  it("rejects stale baseRevision when strictVersion=true and performs zero writes", () => {
    const { session, ops } = makeRepo();

    ops.applyTransaction(session.id, {
      operations: [
        { objectId: "obj_a", actor: "tutor", type: "write", payload: { text: "Step 1" } },
      ],
    });

    const stale = ops.applyTransaction(session.id, {
      baseRevision: 0,
      strictVersion: true,
      operations: [
        { objectId: "obj_b", actor: "tutor", type: "write", payload: { text: "Should fail" } },
      ],
    });

    expect(stale.ack.ok).toBe(false);
    if (stale.ack.ok) return;
    expect(stale.ack.errorCode).toBe("version_conflict");
    expect(stale.ack.actualRevision).toBe(1);
    expect(ops.getSnapshot(session.id).objects).toHaveLength(1);
  });

  it("rolls back the entire multi-op transaction atomically if one op fails", () => {
    const { session, ops } = makeRepo();

    ops.applyTransaction(session.id, {
      operations: [
        { objectId: "keep_1", actor: "tutor", type: "write", payload: { text: "Original" } },
      ],
    });

    // Op 1 is valid, Op 2 references a non-existent objectId -> entire tx must roll back
    const failed = ops.applyTransaction(session.id, {
      baseRevision: 1,
      strictVersion: true,
      operations: [
        { objectId: "temp_1", actor: "tutor", type: "write", payload: { text: "Must roll back" } },
        {
          actor: "tutor",
          type: "circle",
          payload: { targetObjectId: "does_not_exist" },
        },
      ],
    });

    expect(failed.ack.ok).toBe(false);
    if (failed.ack.ok) return;
    expect(failed.ack.errorCode).toBe("unknown_object_id");
    expect(failed.ack.needsClarification).toBe(true);
    expect(ops.getCurrentRevision(session.id)).toBe(1);
    expect(ops.getSnapshot(session.id).objects.map((o) => o.objectId)).toEqual(["keep_1"]);
  });

  it("preserves revision history and atomically rolls back to a prior revision", () => {
    const { session, ops } = makeRepo();

    ops.applyTransaction(session.id, {
      summary: "Add problem",
      operations: [{ objectId: "p1", actor: "tutor", type: "write", payload: { text: "2 + 2 = ?" } }],
    });
    ops.applyTransaction(session.id, {
      summary: "Add mistake",
      operations: [{ objectId: "p2", actor: "tutor", type: "write", payload: { text: "2 + 2 = 5" } }],
    });

    expect(ops.listRevisions(session.id)).toHaveLength(2);
    const rb = ops.rollbackToRevision(session.id, 1);
    expect(rb.ok).toBe(true);
    if (!rb.ok) return;
    expect(rb.newRevision).toBe(3);
    expect(rb.snapshot.objects.map((o) => o.objectId)).toEqual(["p1"]);
    expect(ops.listRevisions(session.id)).toHaveLength(3);
  });

  it("streams concurrent board plans, waits for ack, and passes structured snapshot to context builder", async () => {
    const { session, ops } = makeRepo();
    const extractor = new BoardPlanExtractor();
    const jsonDeltas = [
      '{"message":"Watch the board.",',
      '"whiteboard_operations":[',
      '{"type":"write","objectId":"step_a","payload":{"text":"3x = 15"}}',
      ',{"type":"highlight","payload":{"targetObjectId":"step_a"}}',
      "]}",
    ];
    const extracted: Array<{ objectId?: string; type: string; payload: Record<string, unknown> }> = [];
    for (const d of jsonDeltas) {
      extracted.push(...extractor.push(d));
    }
    expect(extracted).toHaveLength(2);

    const tool = new ConnectedBoardTool(ops);
    const events: DialogueSessionEvent[] = [];
    const plan: BoardPlan = {
      planId: "plan-1",
      turnId: "turn-1",
      baseRevision: 0,
      strictVersion: true,
      operations: extracted,
    };

    const pending = tool.dispatchPlan(session.id, plan, (e) => {
      events.push(e);
    });
    const turnState = await tool.awaitTurnCompletion("turn-1");
    await pending;

    expect(turnState.acks).toHaveLength(1);
    expect(turnState.acks[0]?.ok).toBe(true);
    expect(events.map((e) => e.type)).toEqual(["board.plan", "board.ack"]);

    const snapshot = ops.getSnapshot(session.id);
    const pack = buildContextPack({
      subject: "math",
      helpLevel: "socratic",
      mode: "homework",
      history: [],
      boardSnapshot: snapshot,
    });
    expect(pack).toContain("Current board revision: 1");
    expect(pack).toContain("[step_a]");
  });
});

describe("tolerant delete_object resolution (user-reported board update)", () => {
  it("deletes the object the model referred to by its visible text", () => {
    const { session, ops } = makeRepo();
    ops.applyTransaction(session.id, {
      operations: [
        { objectId: "eq_1", actor: "tutor", type: "write", payload: { text: "2x + 4 = 10" } },
        { objectId: "hint_1", actor: "tutor", type: "write", payload: { text: "Subtract 4" } },
      ],
    });

    const tx = ops.applyTransaction(session.id, {
      baseRevision: 1,
      operations: [
        {
          actor: "tutor",
          type: "delete_object",
          payload: { targetObjectId: "2x + 4 = 10" },
        },
      ],
    });

    expect(tx.ack.ok).toBe(true);
    if (!tx.ack.ok) return;
    expect(tx.ack.objectIds).toEqual(["eq_1"]);
    expect(ops.getSnapshot(session.id).objects.map((o) => o.objectId)).toEqual(["hint_1"]);
  });

  it("skips an unresolvable delete instead of failing the whole plan", () => {
    const { session, ops } = makeRepo();
    ops.applyTransaction(session.id, {
      operations: [{ objectId: "keep_1", actor: "tutor", type: "write", payload: { text: "Keep" } }],
    });

    const tx = ops.applyTransaction(session.id, {
      baseRevision: 1,
      operations: [
        { actor: "tutor", type: "write", payload: { text: "Keep this too" } },
        {
          actor: "tutor",
          type: "delete_object",
          payload: { targetObjectId: "obj_that_never_existed" },
        },
      ],
    });

    expect(tx.ack.ok).toBe(true);
    expect(ops.getSnapshot(session.id).objects.map((o) => o.text)).toEqual(["Keep", "Keep this too"]);
  });
});

describe("append-only board (nothing is erased by a tutor turn)", () => {
  it("ignores a clear_region from a model/tool plan", () => {
    const { session, ops } = makeRepo();
    ops.applyTransaction(session.id, {
      operations: [
        { objectId: "keep_1", actor: "tutor", type: "write", payload: { text: "Earlier step" } },
      ],
    });

    const tx = ops.applyTransaction(session.id, {
      baseRevision: 1,
      operations: [
        { actor: "tutor", type: "clear_region", payload: { region: "all" } },
        { actor: "tutor", type: "write", payload: { text: "New question" } },
      ],
    });

    expect(tx.ack.ok).toBe(true);
    expect(ops.getSnapshot(session.id).objects.map((o) => o.text)).toEqual([
      "Earlier step",
      "New question",
    ]);
  });

  it("still allows an explicit clear when the user asks for it", () => {
    const { session, ops } = makeRepo();
    ops.applyTransaction(session.id, {
      operations: [
        { objectId: "keep_1", actor: "tutor", type: "write", payload: { text: "Earlier step" } },
      ],
    });
    const tx = ops.applyTransaction(session.id, {
      baseRevision: 1,
      allowClear: true,
      operations: [{ actor: "tutor", type: "clear_region", payload: { region: "all" } }],
    });
    expect(tx.ack.ok).toBe(true);
    expect(ops.getSnapshot(session.id).objects).toHaveLength(0);
  });
});

describe("useful visuals only", () => {
  it("does not stack the same image twice when a model asks again", () => {
    const { session, ops } = makeRepo();
    const image = {
      actor: "tutor",
      type: "image",
      payload: { url: "https://upload.wikimedia.org/recursion.png", label: "Recursion", x: 0, y: 0, w: 420 },
    };
    ops.applyTransaction(session.id, { operations: [image] });
    ops.applyTransaction(session.id, {
      baseRevision: 1,
      operations: [
        {
          ...image,
          payload: { ...image.payload, url: "https://upload.wikimedia.org/recursion.png?utm_source=wiki" },
        },
      ],
    });
    const snapshot = ops.getSnapshot(session.id);
    expect(snapshot.objects.filter((o) => o.type === "image")).toHaveLength(1);
  });
});
