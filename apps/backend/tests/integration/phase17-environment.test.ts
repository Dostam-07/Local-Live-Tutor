/**
 * Phase 17 acceptance through the real HTTP surface:
 *
 *  - the tutor can place a map, a cell or a timeline and grow it one entry at a
 *    time; the board keeps the whole history and the newest state is readable;
 *  - an unknown environment kind and a bad target are refused;
 *  - the cross-subject map is served, matched, and briefed exactly once per
 *    lesson.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase17-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase17-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function session(title: string, subject = "science") {
  const created = await json("POST", "/api/sessions", {
    subject,
    helpLevel: "socratic",
    title,
  });
  return created.body.id as string;
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("living environments", () => {
  it("creates a cell and grows it, keeping the append-only history", async () => {
    const id = await session("Plant cell");
    const created = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      actor: "tutor",
      strictVersion: false,
      baseRevision: 0,
      operations: [
        {
          objectId: "env-cell",
          type: "create_environment",
          payload: {
            objectId: "env-cell",
            kind: "cell",
            title: "Plant cell",
            entries: [
              { label: "nucleus", detail: "holds the DNA", x: 0.5, y: 0.4 },
              { label: "chloroplast", detail: "captures light", x: 0.2, y: 0.7 },
            ],
          },
        },
      ],
    });
    expect(created.status).toBe(201);

    const grown = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      actor: "tutor",
      strictVersion: false,
      baseRevision: created.body.ack.newRevision,
      operations: [
        {
          objectId: "env-cell",
          type: "environment_entry",
          payload: { targetObjectId: "env-cell", label: "vacuole", detail: "stores water", x: 0.7, y: 0.7 },
        },
      ],
    });
    expect(grown.status).toBe(201);

    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const object = (board.body.snapshot.objects as Array<{ objectId: string; data: { environment: { entries: Array<{ label: string }> } } }>).find(
      (entry) => entry.objectId === "env-cell",
    );
    expect(object?.data.environment.entries.map((entry) => entry.label)).toEqual([
      "nucleus",
      "chloroplast",
      "vacuole",
    ]);
    const ops = board.body.operations as Array<{ type: string }>;
    expect(ops.filter((op) => op.type === "environment_entry")).toHaveLength(1);
    expect(ops.filter((op) => op.type === "create_environment")).toHaveLength(1);
  });

  it("orders a timeline by date, not by the order it was written", async () => {
    const id = await session("Timeline of flight");
    await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      actor: "tutor",
      strictVersion: false,
      baseRevision: 0,
      operations: [
        {
          objectId: "env-time",
          type: "create_environment",
          payload: {
            objectId: "env-time",
            kind: "timeline",
            title: "Flight",
            entries: [
              { at: "1903", label: "Wright brothers" },
              { at: "1783", label: "Montgolfier balloon" },
            ],
          },
        },
      ],
    });
    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const object = (board.body.snapshot.objects as Array<{ objectId: string; data: { environment: { entries: Array<{ at: string }> } } }>).find(
      (entry) => entry.objectId === "env-time",
    );
    expect(object?.data.environment.entries.map((entry) => entry.at)).toEqual(["1783", "1903"]);
  });

  it("refuses an unknown environment kind and a bad target", async () => {
    const id = await session("Bad environment");
    const unknown = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      actor: "tutor",
      strictVersion: false,
      baseRevision: 0,
      operations: [
        {
          objectId: "env-bad",
          type: "create_environment",
          payload: { objectId: "env-bad", kind: "volcano", title: "Nope" },
        },
      ],
    });
    expect(unknown.status).toBe(400);

    const missing = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      actor: "tutor",
      strictVersion: false,
      baseRevision: 0,
      operations: [
        {
          objectId: "env-ghost",
          type: "environment_entry",
          payload: { targetObjectId: "env-ghost", label: "x" },
        },
      ],
    });
    expect(missing.status).toBe(400);
  });
});

describe("cross-subject connections", () => {
  it("serves the seeded map and matches a query", async () => {
    const all = await json("GET", "/api/connections");
    expect(all.status).toBe(200);
    expect((all.body.connections as unknown[]).length).toBeGreaterThan(10);

    const music = await json("GET", "/api/connections?q=music");
    expect((music.body.connections as Array<{ subject: string }>).every((c) => c.subject === "music")).toBe(
      true,
    );

    const none = await json("GET", "/api/connections?q=quantum%20chromodynamics");
    expect(none.body.connections).toEqual([]);
  });

  it("gives a lesson its seeded connection once, and not again", async () => {
    const id = await session("Photosynthesis", "science");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me photosynthesis.",
      inputType: "text",
    });
    const first = await json("GET", `/api/sessions/${id}/lesson`);
    expect(first.body.connection?.from ?? first.body.connection?.to).toBeTruthy();
    expect(first.body.connection.subject).toBeTruthy();

    // A second turn must not repeat the same connection briefing.
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Tell me more about it.",
      inputType: "text",
    });
    const second = await json("GET", `/api/sessions/${id}/lesson`);
    expect(second.body.lesson.state.connectionSeen).toBeTruthy();
  });
});
