/**
 * Phase 3 pedagogy: the assistance ladder and the reasoning probe, exercised
 * through the real HTTP surface (mock LLM, real SQLite).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase3-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase3-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function createSession(overrides: Record<string, unknown> = {}) {
  const created = await json("POST", "/api/sessions", {
    subject: "science",
    helpLevel: "socratic",
    ...overrides,
  });
  return created.body.id as string;
}

async function send(id: string, content: string) {
  return json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });
}

async function lessonState(id: string) {
  const result = await json("GET", `/api/sessions/${id}/lesson`);
  return result.body.lesson.state as {
    strategy: string;
    assistanceRung?: string;
    rephraseCount?: number;
    probeCount?: number;
    modality?: string;
  };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("assistance ladder through the API", () => {
  it("climbs from a hint to a representation change, never repeating", async () => {
    const id = await createSession();
    await send(id, "teach me photosynthesis");

    await send(id, "hint please");
    const first = await lessonState(id);
    expect(first.strategy).toBe("hint");
    expect(first.assistanceRung).toBe("contextual_hint");
    expect(first.rephraseCount).toBe(1);

    await send(id, "hint again please");
    const second = await lessonState(id);
    expect(second.strategy).toBe("hint");
    expect(second.rephraseCount).toBe(2);

    await send(id, "hint, I still don't understand");
    const third = await lessonState(id);
    expect(third.strategy).toBe("demonstrate");
    expect(third.modality).toBe("visual");
    expect(third.assistanceRung).toBe("similar_example");
    expect(third.rephraseCount).toBe(3);
  });

  it("respects the help-level ceiling for a socratic session", async () => {
    const id = await createSession({ helpLevel: "socratic" });
    await send(id, "teach me the water cycle");
    await send(id, "hint please");
    const state = await lessonState(id);
    expect(["contextual_hint", "similar_example"]).toContain(state.assistanceRung);
  });
});

describe("reasoning probe", () => {
  it("does not close a task on a correct answer with no working", async () => {
    const id = await createSession();
    await send(id, "teach me photosynthesis");
    await send(id, "quiz me on photosynthesis");
    const answered = await send(id, "sunlight");
    expect(answered.status).toBe(201);

    const afterAnswer = await lessonState(id);
    expect(afterAnswer.probeCount).toBe(1);

    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.lesson.current?.status).not.toBe("done");

    // Justifying the answer releases the probe and closes the task.
    await send(id, "I remembered it because leaves need light to make food");
    const afterReasoning = await lessonState(id);
    expect(afterReasoning.probeCount).toBe(0);
    const closed = await json("GET", `/api/sessions/${id}/lesson`);
    expect([undefined, "done"]).toContain(closed.body.lesson.current?.status);
  });
});

describe("persona parity", () => {
  it("gives two personas the same strategy sequence for the same learner script", async () => {
    const script = [
      "teach me photosynthesis",
      "hint please",
      "hint again please",
      "hint, I still don't understand",
    ];
    const sequences: string[][] = [];

    for (const persona of ["friendly", "strict"] as const) {
      const id = await createSession({ persona });
      const sequence: string[] = [];
      for (const message of script) {
        await send(id, message);
        sequence.push((await lessonState(id)).strategy);
      }
      sequences.push(sequence);
    }

    expect(sequences[0]).toEqual(sequences[1]);
    expect(sequences[0]).toEqual(["explain", "hint", "hint", "demonstrate"]);
  });
});
