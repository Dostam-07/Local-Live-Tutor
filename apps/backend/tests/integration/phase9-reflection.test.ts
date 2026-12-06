/**
 * Phase 9 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - a learner who says "I still don't understand" twice is taught with two
 *    DIFFERENT approaches, and the API reports which ones were tried;
 *  - the turn that judges a failed explanation carries the reflection block;
 *  - a correct, justified answer clears the ban list;
 *  - the plan still climbs the same assistance ladder as Phase 3.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase9-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase9-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function createSession(title: string) {
  const created = await json("POST", "/api/sessions", {
    subject: "science",
    helpLevel: "socratic",
    title,
  });
  return created.body.id as string;
}

async function send(id: string, content: string) {
  return json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });
}

async function lesson(id: string) {
  const result = await json("GET", `/api/sessions/${id}/lesson`);
  return result.body as {
    lesson: { state: { strategy: string; approach?: string; assistanceRung?: string } };
    reflection: {
      landed: string;
      summary?: string;
      tried: string[];
      nextApproach?: string;
      attempts: number;
    };
  };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("teaching reflection through the API", () => {
  it("starts with an empty ledger and no verdict", async () => {
    const id = await createSession("Reflection: empty");
    await send(id, "teach me photosynthesis");
    const first = await lesson(id);
    expect(first.reflection.landed).toBe("unknown");
    expect(first.reflection.tried).toEqual([]);
    expect(first.reflection.attempts).toBe(0);
  });

  it("switches approach instead of repeating, and reports what it tried", async () => {
    const id = await createSession("Reflection: switch");
    await send(id, "teach me photosynthesis");
    const first = await lesson(id);
    expect(first.lesson.state.approach).toBeDefined();

    await send(id, "I'm sorry, I still don't understand that explanation");
    const second = await lesson(id);
    expect(second.reflection.landed).toBe("failed");
    expect(second.reflection.tried.length).toBeGreaterThanOrEqual(1);
    expect(second.lesson.state.approach).toBeDefined();
    expect(second.lesson.state.approach).not.toBe(first.lesson.state.approach);

    await send(id, "I'm still confused about this");
    const third = await lesson(id);
    expect(third.reflection.tried.length).toBeGreaterThanOrEqual(2);
    expect(third.lesson.state.approach).not.toBe(second.lesson.state.approach);
    expect(third.reflection.summary ?? "").toMatch(/did not land|prerequisite/);
  });

  it("keeps the Phase 3 hint ladder intact for hint requests", async () => {
    const id = await createSession("Reflection: ladder");
    await send(id, "teach me the water cycle");
    await send(id, "hint please");
    const first = await lesson(id);
    expect(first.lesson.state.strategy).toBe("hint");
    await send(id, "hint again please");
    const second = await lesson(id);
    expect(second.lesson.state.strategy).toBe("hint");
    await send(id, "hint, I still don't understand");
    const third = await lesson(id);
    expect(third.lesson.state.strategy).toBe("demonstrate");
  });

  it("clears the ledger on a correct, justified answer", async () => {
    const id = await createSession("Reflection: clear");
    await send(id, "teach me photosynthesis");
    await send(id, "I don't understand");
    const failed = await lesson(id);
    expect(failed.reflection.landed).toBe("failed");

    await send(id, "quiz me on photosynthesis");
    await send(id, "sunlight");
    await send(id, "I know because leaves need light to make their food");
    const cleared = await lesson(id);
    expect(cleared.reflection.landed).toBe("landed");
    expect(cleared.reflection.tried).toEqual([]);
  });
});
