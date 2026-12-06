/**
 * Phase 10 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - a learner can choose the explanation depth and the teaching style, and the
 *    lesson reports what is actually in force;
 *  - with no explicit depth, the level steps down as explanations fail;
 *  - the level never changes a grade (fact invariance);
 *  - a style suggestion is offered, can be refused, and never applies itself;
 *  - a style changes WHICH explanation comes first, never the teaching sequence.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase10-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase10-uploads-"));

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

async function lesson(id: string) {
  const result = await json("GET", `/api/sessions/${id}/lesson`);
  return result.body as {
    reflection: { landed: string; tried: string[] };
    teachingStyle?: string;
    explanationLevel: {
      selected?: string;
      effective: string;
      inferred: boolean;
      reason: string;
      twist?: string;
    };
    styleSuggestion?: string;
  };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("learner-selected depth and style", () => {
  it("stores the choice and reports what is in force", async () => {
    const id = await createSession({ title: "Depth: explicit" });
    const patched = await json("PATCH", `/api/sessions/${id}`, {
      explanationLevel: "advanced",
      explanationTwist: "deeper",
      teachingStyle: "visual_thinker",
    });
    expect(patched.status).toBe(200);
    expect(patched.body.explanationLevel).toBe("advanced");
    expect(patched.body.teachingStyle).toBe("visual_thinker");

    const after = await lesson(id);
    expect(after.explanationLevel.effective).toBe("advanced");
    expect(after.explanationLevel.inferred).toBe(false);
    expect(after.explanationLevel.twist).toBe("deeper");
    expect(after.teachingStyle).toBe("visual_thinker");
  });

  it("accepts the settings at lesson creation too", async () => {
    const id = await createSession({
      title: "Depth: at creation",
      teachingStyle: "explorer",
      explanationLevel: "beginner",
    });
    const session = await json("GET", `/api/sessions/${id}`);
    expect(session.body.teachingStyle).toBe("explorer");
    expect(session.body.explanationLevel).toBe("beginner");
    const after = await lesson(id);
    expect(after.explanationLevel.effective).toBe("beginner");
    expect(after.teachingStyle).toBe("explorer");
  });

  it("steps the depth down when explanations fail, without touching a chosen one", async () => {
    const automatic = await createSession({ title: "Depth: inferred" });
    await send(automatic, "Explain photosynthesis to me.");
    await send(automatic, "I'm sorry, I still don't understand that explanation.");
    const stepped = await lesson(automatic);
    expect(stepped.explanationLevel.inferred).toBe(true);
    expect(stepped.explanationLevel.effective).toBe("beginner");

    const chosen = await createSession({ title: "Depth: pinned" });
    await json("PATCH", `/api/sessions/${chosen}`, { explanationLevel: "advanced" });
    await send(chosen, "Explain photosynthesis to me.");
    await send(chosen, "I still don't understand that explanation.");
    const pinned = await lesson(chosen);
    expect(pinned.explanationLevel.effective).toBe("advanced");
    expect(pinned.explanationLevel.inferred).toBe(false);
  });

  it("never changes a grade because of the explanation level", async () => {
    const low = await createSession({ title: "Facts: eli5", subject: "math" });
    const high = await createSession({ title: "Facts: exam", subject: "math" });
    await json("PATCH", `/api/sessions/${low}`, { explanationLevel: "eli5" });
    await json("PATCH", `/api/sessions/${high}`, { explanationLevel: "exam" });

    for (const id of [low, high]) {
      const posed = await send(id, "Quiz me on fractions");
      expect(posed.body?.tutorMessage?.quiz?.question).toBeTruthy();
    }
    // The mock provider grades a scripted set of answers, so the claim under
    // test is invariance: whatever it decides, it decides the same at both
    // depths. "2/5" is the wrong choice on the fraction quiz by construction.
    const wrongLow = await send(low, "2/5");
    const wrongHigh = await send(high, "2/5");
    expect(wrongLow.body?.tutorMessage?.quizGrading?.correct).toBe(false);
    expect(wrongHigh.body?.tutorMessage?.quizGrading?.correct).toBe(false);

    const retryLow = await send(low, "sunlight");
    const retryHigh = await send(high, "sunlight");
    expect(retryLow.body?.tutorMessage?.quizGrading?.correct).toBe(
      retryHigh.body?.tutorMessage?.quizGrading?.correct,
    );
  });
});

describe("teaching style suggestions", () => {
  it("offers a style after two failed explanations, and never applies it itself", async () => {
    const id = await createSession({ title: "Style: offered" });
    await send(id, "Explain photosynthesis to me.");
    await send(id, "I don't understand that explanation.");
    await send(id, "I'm still confused.");
    const suggestion = (await lesson(id)).styleSuggestion;
    expect(suggestion).toBeDefined();
    const session = await json("GET", `/api/sessions/${id}`);
    expect(session.body.teachingStyle ?? "balanced").toBe("balanced");
  });

  it("silences the suggestion when the learner says no", async () => {
    const id = await createSession({ title: "Style: refused" });
    await send(id, "Explain photosynthesis to me.");
    await send(id, "I don't understand that explanation.");
    await send(id, "I'm still confused.");
    expect((await lesson(id)).styleSuggestion).toBeDefined();

    const dismissed = await json("POST", `/api/sessions/${id}/style-suggestion`, {
      action: "dismiss",
    });
    expect(dismissed.status).toBe(200);
    expect((await lesson(id)).styleSuggestion).toBeUndefined();
    const session = await json("GET", `/api/sessions/${id}`);
    expect(session.body.styleSuggestionDismissed).toBe(true);
  });

  it("accepts a suggestion only when one exists", async () => {
    const id = await createSession({ title: "Style: accepted" });
    const tooEarly = await json("POST", `/api/sessions/${id}/style-suggestion`, {
      action: "accept",
    });
    expect(tooEarly.status).toBe(400);

    await send(id, "Explain photosynthesis to me.");
    await send(id, "I don't understand that explanation.");
    await send(id, "I'm still confused.");
    const offered = (await lesson(id)).styleSuggestion;
    const accepted = await json("POST", `/api/sessions/${id}/style-suggestion`, {
      action: "accept",
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.session.teachingStyle).toBe(offered);
    expect((await lesson(id)).teachingStyle).toBe(offered);
  });
});

describe("style parity through the API", () => {
  it("keeps the same teaching sequence under two styles", async () => {
    const script = [
      "Explain photosynthesis to me.",
      "I don't understand that explanation.",
      "I'm still confused.",
      "ok",
    ];
    const sequences: string[] = [];
    for (const style of ["storyteller", "visual_thinker"] as const) {
      const id = await createSession({ title: `Parity: ${style}`, teachingStyle: style });
      const sequence: string[] = [];
      for (const message of script) {
        await send(id, message);
        const state = await json("GET", `/api/sessions/${id}/lesson`);
        sequence.push(state.body.lesson.state.strategy);
      }
      sequences.push(sequence.join(","));
    }
    expect(sequences[0]).toBe(sequences[1]);
  });

  it("keeps test mode ahead of any style", async () => {
    const id = await createSession({
      title: "Style: test mode",
      mode: "test",
      teachingStyle: "storyteller",
    });
    await send(id, "Explain photosynthesis to me.");
    const state = await json("GET", `/api/sessions/${id}/lesson`);
    expect(state.body.lesson.state.strategy).not.toBe("explain");
  });
});
