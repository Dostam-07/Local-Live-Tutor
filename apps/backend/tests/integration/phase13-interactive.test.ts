/**
 * Phase 13 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - the tutor can place an interactive object and its values are computed by
 *    the server, not by the model;
 *  - the student changes one control, the server recomputes and appends an op;
 *  - an out-of-range value or an unknown property is refused with a reason;
 *  - the tutor's next turn carries the new values (and never invents them).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase13-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase13-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function sessionWithObject() {
  const created = await json("POST", "/api/sessions", {
    subject: "science",
    helpLevel: "socratic",
    title: "Forces on a trolley",
  });
  const id = created.body.id as string;
  const tx = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: [
      {
        objectId: "obj-interactive-1",
        type: "create_interactive",
        payload: {
          objectId: "obj-interactive-1",
          kind: "force_diagram",
          title: "Trolley",
          params: { mass: 5, force: 20 },
        },
      },
    ],
  });
  return { id, tx };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("interactive blackboard", () => {
  it("computes the object's values on the server", async () => {
    const { id, tx } = await sessionWithObject();
    expect(tx.status).toBe(201);
    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const object = board.body.snapshot.objects.find(
      (entry: { objectId: string }) => entry.objectId === "obj-interactive-1",
    );
    expect(object.type).toBe("create_interactive");
    expect(object.data.interactive.computed.acceleration).toBe(4);
    expect(object.data.interactive.params.force).toBe(20);
  });

  it("recomputes when the student changes a control, and appends an op", async () => {
    const { id } = await sessionWithObject();
    const before = await json("GET", `/api/sessions/${id}/whiteboard`);

    const moved = await json("POST", `/api/sessions/${id}/board/interaction`, {
      objectId: "obj-interactive-1",
      property: "force",
      value: 40,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.spec.computed.acceleration).toBe(8);
    expect(moved.body.summary).toContain("changed");

    const after = await json("GET", `/api/sessions/${id}/whiteboard`);
    const ops = after.body.operations as Array<{ type: string; actor: string }>;
    const interactOp = ops.filter((op) => op.type === "interact").at(-1);
    expect(interactOp).toBeDefined();
    expect(interactOp!.actor).toBe("student");
    const object = after.body.snapshot.objects.find(
      (entry: { objectId: string }) => entry.objectId === "obj-interactive-1",
    );
    expect(object.data.interactive.computed.acceleration).toBe(8);
    expect(object.data.interactive.params.force).toBe(40);
    // Append-only: the create op is still there.
    expect(ops.filter((op) => op.type === "create_interactive")).toHaveLength(1);
  });

  it("refuses a value outside the control's range, and says why", async () => {
    const { id } = await sessionWithObject();
    const refused = await json("POST", `/api/sessions/${id}/board/interaction`, {
      objectId: "obj-interactive-1",
      property: "mass",
      value: 5000,
    });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("between");
    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const object = board.body.snapshot.objects.find(
      (entry: { objectId: string }) => entry.objectId === "obj-interactive-1",
    );
    expect(object.data.interactive.params.mass).toBe(5);
  });

  it("refuses an unknown property and a non-interactive object", async () => {
    const { id } = await sessionWithObject();
    const wrongProperty = await json("POST", `/api/sessions/${id}/board/interaction`, {
      objectId: "obj-interactive-1",
      property: "colour",
      value: 1,
    });
    expect(wrongProperty.status).toBe(400);

    const ghost = await json("POST", `/api/sessions/${id}/board/interaction`, {
      objectId: "nope",
      property: "force",
      value: 1,
    });
    expect(ghost.status).toBe(400);
  });

  it("puts the new values in the tutor's next context", async () => {
    const { id } = await sessionWithObject();
    await json("POST", `/api/sessions/${id}/board/interaction`, {
      objectId: "obj-interactive-1",
      property: "force",
      value: 40,
    });
    const reply = await json("POST", `/api/sessions/${id}/messages`, {
      content: "What happened to the acceleration when I changed that?",
      inputType: "text",
    });
    expect(reply.status).toBe(201);
    const text = String(reply.body.tutorMessage.content);
    expect(text).toContain("8");
    expect(text).toMatch(/not from me|rule/i);
  });
});

describe("topic coherence (the reason this phase was requested)", () => {
  it("teaches the topic the student named instead of reusing the fractions script", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "science",
      helpLevel: "socratic",
      title: "Photosynthesis",
    });
    const id = created.body.id as string;
    const reply = await json("POST", `/api/sessions/${id}/messages`, {
      content: "Explain photosynthesis",
      inputType: "text",
    });
    expect(reply.status).toBe(201);
    const text = String(reply.body.tutorMessage.content).toLowerCase();
    expect(text).toContain("photosynthesis");
    expect(text).not.toContain("3/4");
    expect(text).not.toContain("denominator");
    const ops = (reply.body.whiteboardOps ?? reply.body.tutorMessage.whiteboardOps ?? []) as Array<{
      type: string;
      payload: Record<string, unknown>;
    }>;
    const written = ops
      .map((op) => String(op.payload.text ?? ""))
      .join(" ")
      .toLowerCase();
    expect(written).toContain("photosynthesis");
    expect(written).not.toContain("3/4");
  });
});
