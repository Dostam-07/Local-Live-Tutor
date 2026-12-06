/**
 * Phase 15 acceptance through the real HTTP surface:
 *
 *  - pause is first-class: the lesson holds, and it survives later turns;
 *  - a detour answers the tangent while the plan keeps its place;
 *  - returning closes the trail and resumes the same task;
 *  - test mode still wins after a control action;
 *  - the control state is persisted with the lesson.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase15-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase15-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function newSession(title = "Fractions") {
  const created = await json("POST", "/api/sessions", {
    subject: "math",
    helpLevel: "socratic",
    title,
  });
  return created.body.id as string;
}

async function control(id: string, action: string, topic?: string) {
  return json("POST", `/api/sessions/${id}/lesson/control`, { action, topic });
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("learner control as lesson state", () => {
  it("pauses the lesson and holds the next turn", async () => {
    const id = await newSession("Fractions: pause");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    const before = await json("GET", `/api/sessions/${id}/lesson`);
    const taskBefore = before.body.lesson.current?.id;

    const paused = await control(id, "pause");
    expect(paused.status).toBe(200);
    expect(paused.body.control.status).toBe("paused");

    const reply = await json("POST", `/api/sessions/${id}/messages`, {
      content: "ok",
      inputType: "text",
    });
    expect(reply.status).toBe(201);

    const after = await json("GET", `/api/sessions/${id}/lesson`);
    expect(after.body.lesson.state.strategy).toBe("pause");
    expect(after.body.control.status).toBe("paused");
    // The plan did not move while the lesson was paused.
    expect(after.body.lesson.current?.id).toBe(taskBefore);
    expect(after.body.lesson.current?.attempts).toBe(0);
  });

  it("resumes into the same task", async () => {
    const id = await newSession("Fractions: resume");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    const before = await json("GET", `/api/sessions/${id}/lesson`);
    await control(id, "pause");
    await control(id, "resume");
    const after = await json("GET", `/api/sessions/${id}/lesson`);
    expect(after.body.control.status).toBe("running");
    expect(after.body.lesson.current?.id).toBe(before.body.lesson.current?.id);
  });

  it("answers a detour without rewriting the plan", async () => {
    const id = await newSession("Fractions: detour");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    const before = await json("GET", `/api/sessions/${id}/lesson`);

    const detour = await control(id, "explore", "why the sky is blue");
    expect(detour.status).toBe(200);
    expect(detour.body.control.status).toBe("exploring");
    expect(detour.body.control.topic).toBe("why the sky is blue");

    const reply = await json("POST", `/api/sessions/${id}/messages`, {
      content: "So why is the sky blue?",
      inputType: "text",
    });
    expect(reply.status).toBe(201);

    const during = await json("GET", `/api/sessions/${id}/lesson`);
    expect(during.body.lesson.state.strategy).toBe("explain");
    expect(String(during.body.lesson.state.lastDecisionReason)).toContain("sky is blue");
    // The plan's position and coverage are untouched by the tangent.
    expect(during.body.lesson.current?.id).toBe(before.body.lesson.current?.id);
    expect(during.body.lesson.coverage).toEqual(before.body.lesson.coverage);
    expect(during.body.lesson.tasks).toHaveLength(before.body.lesson.tasks.length);
  });

  it("returns to the plan and closes the trail", async () => {
    const id = await newSession("Fractions: return");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    await control(id, "explore", "why the sky is blue");
    const returned = await control(id, "return");
    expect(returned.body.control.status).toBe("running");
    expect(returned.body.control.trail).toHaveLength(1);
    expect(returned.body.control.trail[0].status).toBe("closed");

    const response = await json("POST", `/api/sessions/${id}/messages`, {
      content: "ok, back to fractions",
      inputType: "text",
    });
    expect(response.status).toBe(201);
    const after = await json("GET", `/api/sessions/${id}/lesson`);
    expect(after.body.control.status).toBe("running");
  });

  it("persists the control state with the lesson and survives more turns", async () => {
    const id = await newSession("Fractions: persistence");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    await control(id, "explore", "magnets");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "tell me about magnets",
      inputType: "text",
    });
    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.control.status).toBe("exploring");
    expect(lesson.body.control.trail[0].concept).toBe("magnets");
    // The trail is on the lesson state, not only in the response envelope.
    expect(lesson.body.lesson.state.control.trail).toHaveLength(1);
  });

  it("keeps test mode authoritative for a paused lesson that resumes", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "math",
      mode: "test",
      title: "Fractions: test",
    });
    const id = created.body.id as string;
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me how to add fractions.",
      inputType: "text",
    });
    await control(id, "pause");
    await control(id, "resume");
    await json("POST", `/api/sessions/${id}/messages`, {
      content: "just tell me the answer",
      inputType: "text",
    });
    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.lesson.state.strategy).toBe("question");
    expect(lesson.body.lesson.state.hintLevel ?? 0).toBe(0);
  });

  it("refuses an unknown action and an unnamed detour", async () => {
    const id = await newSession("Fractions: validation");
    expect((await control(id, "teleport")).status).toBe(400);
    expect((await control(id, "explore")).status).toBe(400);
    expect((await control("no-such-session", "pause")).status).toBe(404);
  });
});
