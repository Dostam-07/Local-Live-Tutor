/**
 * Phase 7 through the HTTP surface: a 25-activity worksheet, the exercises the
 * document itself supports, and the resume point the plan reports.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase7-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase7-uploads-"));

const { createApp } = await import("../../src/app.js");

const FIXTURES = path.resolve(__dirname, "../fixtures/documents");
const PDF_MIME = "application/pdf";
const dataUrl = (name: string) =>
  `data:${PDF_MIME};base64,${fs.readFileSync(path.join(FIXTURES, name)).toString("base64")}`;

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function send(id: string, content: string) {
  return json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("a 25-activity worksheet", () => {
  it("plans one task per activity and starts at activity 1", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "math",
      title: "Fractions worksheet",
    });
    const id = created.body.id as string;

    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-25.pdf"),
      fileName: "worksheet-25.pdf",
    });
    expect(uploaded.status).toBe(200);

    const listing = await json("GET", `/api/sessions/${id}/activities`);
    expect(listing.status).toBe(200);
    expect(listing.body.activities).toHaveLength(25);
    expect(listing.body.checklist.total).toBe(25);

    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.lesson.tasks).toHaveLength(25);
    expect(lesson.body.lesson.resumeAt).toBe(1);
    expect(lesson.body.lesson.complete).toBe(false);
    expect(String(lesson.body.lesson.current?.sourceRef)).toMatch(/^act-0-/);
  });

  it("serves exercises generated from the worksheet's own text", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;
    await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-25.pdf"),
      fileName: "worksheet-25.pdf",
    });

    const listing = await json("GET", `/api/sessions/${id}/activities`);
    const exercises = listing.body.exercises as Array<{
      source: string;
      activityId?: string;
      exercise: { kind: string; id: string };
    }>;
    expect(Array.isArray(exercises)).toBe(true);
    expect(exercises.length).toBeGreaterThan(0);

    // The worksheet contains "2/3 + 1/4", so a multi-step numeric exercise is
    // generated from it, linked to the activity that asked for it.
    const numeric = exercises.find((entry) => entry.exercise.kind === "numeric_steps");
    expect(numeric).toBeDefined();
    expect(numeric?.source).toBe("arithmetic");
    expect(numeric?.activityId).toBeTruthy();

    // Every generated exercise is a real exercise shape with a stable id.
    for (const entry of exercises) {
      expect(entry.exercise.id.startsWith("gen-")).toBe(true);
    }
  });

  it("moves the resume point to the next activity after a correct answer", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;
    await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-5.pdf"),
      fileName: "worksheet-5.pdf",
    });

    // A graded correct answer, then the reasoning the probe asks for: the
    // task closes and the plan advances.
    await send(id, "quiz me on photosynthesis");
    await send(id, "sunlight");
    await send(id, "I know because leaves need light to make food, which is the energy source");

    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    const tasks = lesson.body.lesson.tasks as Array<{ status: string }>;
    const done = tasks.filter((task) => task.status === "done").length;
    expect(done).toBeGreaterThanOrEqual(1);
    expect(lesson.body.lesson.resumeAt).toBe(done + 1);
  });
});
