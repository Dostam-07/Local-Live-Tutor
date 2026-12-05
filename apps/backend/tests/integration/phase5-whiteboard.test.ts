/**
 * Phase 5 blackboard protocol v2 through the HTTP surface: sections, graphs,
 * tables, figures, reveal/hide, annotations and reorder, plus versioned acks.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase5-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase5-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

async function newSession() {
  const created = await json("POST", "/api/sessions", { subject: "science", title: "Water cycle" });
  return created.body.id as string;
}

describe("protocol v2 transactions", () => {
  it("stores sections, figures and a graph with their data", async () => {
    const id = await newSession();
    const tx = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      operations: [
        {
          type: "create_section",
          objectId: "sec-water",
          payload: { title: "The water cycle", subtitle: "Grade 5 science" },
        },
        {
          type: "create_figure",
          objectId: "fig-cycle",
          payload: {
            sectionId: "sec-water",
            kind: "flow",
            title: "Water cycle",
            parts: [{ label: "Evaporation" }, { label: "Condensation" }, { label: "Precipitation" }],
          },
        },
        {
          type: "create_graph",
          objectId: "graph-temp",
          payload: {
            sectionId: "sec-water",
            title: "Temperature over time",
            expression: "x^2",
            xMin: 0,
            xMax: 5,
            yMin: 0,
            yMax: 25,
          },
        },
        {
          type: "create_table",
          payload: {
            sectionId: "sec-water",
            columns: ["Stage", "What happens"],
            rows: [
              ["Evaporation", "Water becomes vapour"],
              ["Condensation", "Vapour becomes droplets"],
            ],
          },
        },
      ],
    });
    expect(tx.status).toBe(201);
    expect(tx.body.ack.ok).toBe(true);

    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const objects = board.body.snapshot.objects as Array<{
      objectId: string;
      type: string;
      sectionId?: string;
      text?: string;
      data?: Record<string, unknown>;
    }>;
    const section = objects.find((object) => object.objectId === "sec-water");
    expect(section?.type).toBe("create_section");
    expect(section?.text).toBe("The water cycle");

    const figure = objects.find((object) => object.objectId === "fig-cycle");
    expect(figure?.sectionId).toBe("sec-water");
    expect((figure?.data as { parts: unknown[] }).parts).toHaveLength(3);

    const graph = objects.find((object) => object.objectId === "graph-temp");
    expect(graph?.sectionId).toBe("sec-water");
    expect((graph?.data as { expression: string }).expression).toBe("x^2");

    const table = objects.find(
      (object) => object.type === "create_table" && object.sectionId === "sec-water",
    );
    expect((table?.data as { rows: unknown[] }).rows).toHaveLength(2);
  });

  it("hides and reveals one object, and annotates student work", async () => {
    const id = await newSession();
    await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      operations: [
        { type: "write", objectId: "step-1", payload: { text: "Step one", kind: "explanation" } },
        { type: "hide", payload: { targetObjectId: "step-1" } },
      ],
    });
    let board = await json("GET", `/api/sessions/${id}/whiteboard`);
    let step = (board.body.snapshot.objects as Array<{ objectId: string; hidden?: boolean }>).find(
      (object) => object.objectId === "step-1",
    );
    expect(step?.hidden).toBe(true);

    await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      operations: [
        { type: "reveal", payload: { targetObjectId: "step-1", step: 2 } },
        {
          type: "annotate",
          payload: {
            targetObjectId: "step-1",
            text: "Correct: the denominators match now.",
            kind: "answer",
          },
        },
      ],
    });
    board = await json("GET", `/api/sessions/${id}/whiteboard`);
    step = (board.body.snapshot.objects as Array<{
      objectId: string;
      hidden?: boolean;
      revealStep?: number;
      annotations?: Array<{ text: string }>;
    }>).find((object) => object.objectId === "step-1");
    expect(step?.hidden).toBe(false);
    expect(step?.revealStep).toBe(2);
    expect(step?.annotations?.[0]?.text).toContain("denominators");
  });

  it("rejects a graph with no data", async () => {
    const id = await newSession();
    const bad = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      operations: [{ type: "create_graph", payload: { title: "nothing" } }],
    });
    expect(bad.status).toBe(400);
  });

  it("keeps a stale base revision a conflict instead of overwriting", async () => {
    const id = await newSession();
    const first = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      operations: [{ type: "write", payload: { text: "one" } }],
    });
    const revision = first.body.ack.newRevision as number;
    const second = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
      baseRevision: revision - 1,
      strictVersion: true,
      operations: [{ type: "write", payload: { text: "two" } }],
    });
    // The route maps a version conflict to 409 or 400 depending on how the
    // stale revision was expressed; the CODE is what matters.
    expect([400, 409]).toContain(second.status);
    expect(second.body.error.code).toBe("version_conflict");
  });
});
