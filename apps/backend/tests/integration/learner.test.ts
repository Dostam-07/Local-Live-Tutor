/**
 * Phase 4 through the HTTP surface: evidence, recurrence, mastery and the
 * learner API. Real SQLite, mock LLM.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase4-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase4-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function send(id: string, content: string) {
  return json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });
}

async function createSession(body: Record<string, unknown>) {
  const created = await json("POST", "/api/sessions", body);
  return created.body.id as string;
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("misconception records", () => {
  it("detects, stores and counts a repeated wrong rule, then confronts it", async () => {
    const id = await createSession({ subject: "math", title: "Adding fractions" });
    await send(id, "quiz me on fractions");
    await send(id, "2/5");

    const first = await json("GET", `/api/sessions/${id}/learner`);
    const entry = first.body.learner.concepts[0];
    expect(entry).toBeDefined();
    expect(entry.state.level).toBe("introduced");
    expect(entry.misconceptions[0].rule).toContain("common denominator");
    expect(entry.misconceptions[0].occurrences).toBe(1);

    await send(id, "2/5");
    const second = await json("GET", `/api/sessions/${id}/learner`);
    expect(second.body.learner.concepts[0].misconceptions[0].occurrences).toBe(2);
    expect(second.body.learner.summary.activeMisconceptions).toBe(1);

    // A recurring wrong rule changes the next action in code.
    await send(id, "hint please");
    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.lesson.state.strategy).toBe("demonstrate");
    expect(lesson.body.lesson.state.modality).toBe("worked_example");
  });
});

describe("mastery evidence", () => {
  it("does not master one lucky answer, but does master reasoning across sessions", async () => {
    const reasoning =
      "Sunlight is the energy source because chlorophyll absorbs light in the chloroplast, and that energy splits water and builds glucose for the plant.";

    for (const sessionIndex of [1, 2]) {
      const id = await createSession({ subject: "science", title: "Photosynthesis" });
      await send(id, "quiz me on photosynthesis");
      await send(id, "sunlight");
      await send(id, reasoning);

      const learner = await json("GET", `/api/learner?profileId=local`);
      const entry = learner.body.learner.concepts.find(
        (candidate: { concept: { name: string } }) => candidate.concept.name === "Photosynthesis",
      );
      expect(entry).toBeDefined();
      if (sessionIndex === 1) {
        // One correct answer plus reasoning in one session is not mastery.
        expect(entry.state.level).not.toBe("mastered");
        expect(entry.state.sessionCount).toBe(1);
      } else {
        expect(entry.state.level).toBe("mastered");
        expect(entry.state.sessionCount).toBe(2);
        expect(entry.state.evidenceKinds).toEqual(
          expect.arrayContaining(["correct_answer", "reasoning", "teach_back"]),
        );
      }
    }
  });
});

describe("learner API", () => {
  it("returns an empty model for a profile that never studied", async () => {
    const empty = await json("GET", "/api/learner?profileId=never-studied");
    expect(empty.status).toBe(200);
    expect(empty.body.learner.concepts).toEqual([]);
    expect(empty.body.learner.summary.tracked).toBe(0);
  });
});
