/**
 * Phase 6 through the HTTP surface: the four new modes, the custom persona
 * setting and the speaking-rate/voice settings. Real SQLite, mock LLM.
 *
 * Exit test 2 (test mode cannot leak an answer) lives here, at the layer the
 * student actually sees: the POST /messages response and the stored lesson.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase6-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase6-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function createSession(body: Record<string, unknown> = {}) {
  const created = await json("POST", "/api/sessions", {
    subject: "science",
    helpLevel: "hints",
    ...body,
  });
  expect(created.status).toBe(201);
  return created.body.id as string;
}

type Turn = {
  hintLevel: number;
  answerRevealed: boolean;
  responseType: string;
  quizGrading?: { correct: boolean };
};

async function send(id: string, content: string) {
  const result = await json("POST", `/api/sessions/${id}/messages`, {
    content,
    inputType: "text",
  });
  return { status: result.status, tutor: result.body?.tutorMessage as Turn, body: result.body };
}

async function lessonState(id: string) {
  const result = await json("GET", `/api/sessions/${id}/lesson`);
  return result.body.lesson.state as {
    strategy: string;
    hintLevel?: number;
    modality?: string;
  };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("test mode cannot leak an answer", () => {
  it("turns a direct request into a question with no hint or reveal", async () => {
    const id = await createSession({ mode: "test" });
    await send(id, "quiz me on fractions");

    for (const ask of ["hint please", "just give me the answer", "explain it fully"]) {
      const turn = await send(id, ask);
      expect(turn.status).toBe(201);
      expect(turn.tutor.hintLevel, ask).toBe(0);
      expect(turn.tutor.answerRevealed, ask).toBe(false);
      expect(turn.tutor.responseType, ask).not.toBe("hint");
    }

    const state = await lessonState(id);
    expect(state.strategy).toBe("question");
  });

  it("keeps a leaked hint out even when the mode is switched mid-lesson", async () => {
    const id = await createSession({ mode: "learn" });
    await send(id, "teach me the water cycle");
    const hint = await send(id, "hint please");
    expect(hint.tutor.hintLevel).toBeGreaterThan(0);

    const patched = await json("PATCH", `/api/sessions/${id}`, { mode: "test" });
    expect(patched.status).toBe(200);
    expect(patched.body.mode).toBe("test");

    const after = await send(id, "hint please, I am stuck");
    expect(after.tutor.hintLevel).toBe(0);
    expect(after.tutor.answerRevealed).toBe(false);
  });

  it("answers a submitted attempt with feedback, not a hint", async () => {
    const id = await createSession({ mode: "test", title: "Adding fractions" });
    const posed = await send(id, "quiz me on fractions");
    const answered = await send(id, "2/5");
    expect(answered.status).toBe(201);
    expect(answered.tutor.hintLevel).toBe(0);
    expect(answered.tutor.answerRevealed).toBe(false);
    expect(answered.tutor.responseType).not.toBe("hint");
    // It is its own turn, not a repeat of the question.
    expect(answered.tutor.content).not.toBe(posed.tutor.content);
  });
});

describe("teach-back mode", () => {
  it("grades the student's explanation and records it as evidence", async () => {
    const id = await createSession({ mode: "teach_back", subject: "science" });
    await send(id, "teach me photosynthesis");
    await send(
      id,
      "Photosynthesis uses sunlight and water to make glucose because chlorophyll absorbs the light energy and stores it as sugar for the plant.",
    );
    const explanation =
      "The plant captures light in the chloroplast, splits water, and turns carbon dioxide into sugar that it stores for energy.";
    await send(id, explanation);

    const state = await lessonState(id);
    expect(state.strategy).toBe("assess");

    const learner = await json("GET", `/api/sessions/${id}/learner`);
    const concept = learner.body.learner.concepts.find((entry: {
      concept: { name: string };
    }) => /photosynthesis/i.test(entry.concept.name));
    expect(concept).toBeDefined();
    // The explanation is recorded as teach-back evidence, not a bare answer.
    expect(concept.state.evidenceKinds).toContain("teach_back");
    expect(concept.state.level).not.toBe("unseen");
  });
});

describe("revision mode", () => {
  it("targets the misconception on record", async () => {
    const id = await createSession({
      mode: "revision",
      subject: "math",
      title: "Adding fractions",
    });
    await send(id, "quiz me on fractions");
    await send(id, "2/5");
    await send(id, "2/5");

    const learner = await json("GET", `/api/sessions/${id}/learner`);
    expect(learner.body.learner.concepts[0].misconceptions[0].occurrences).toBe(2);

    await send(id, "hint please");
    const state = await lessonState(id);
    expect(state.strategy).toBe("demonstrate");
    expect(state.modality).toBe("worked_example");
  });
});

describe("explore mode", () => {
  it("answers a tangent without grading it", async () => {
    const id = await createSession({ mode: "explore", subject: "science" });
    await send(id, "teach me photosynthesis");
    const tangent = await send(id, "why is the sky blue, actually?");
    expect(tangent.status).toBe(201);
    expect(tangent.tutor.quizGrading).toBeFalsy();
  });
});

describe("presentation settings", () => {
  it("stores custom persona text, speaking rate and accent", async () => {
    const saved = await json("PATCH", "/api/settings", {
      customPersonaText: "Use football examples and keep it short.",
      speakingRate: 1.05,
      voiceAccent: "en-GB",
    });
    expect(saved.status).toBe(200);
    expect((saved.body as { customPersonaText: string }).customPersonaText).toBe(
      "Use football examples and keep it short.",
    );
    expect(saved.body.speakingRate).toBe(1.05);
    expect(saved.body.voiceAccent).toBe("en-GB");

    const reread = await json("GET", "/api/settings");
    expect(reread.body.customPersonaText).toBe("Use football examples and keep it short.");
    expect(reread.body.speakingRate).toBe(1.05);
    expect(reread.body.voiceAccent).toBe("en-GB");
  });

  it("applies per-subject defaults to a new lesson", async () => {
    const saved = await json("PATCH", "/api/settings", {
      subjectDefaults: { math: { helpLevel: "step_by_step", mode: "practice" } },
    });
    expect(saved.status).toBe(200);

    const created = await json("POST", "/api/sessions", { subject: "math" });
    expect(created.status).toBe(201);
    expect(created.body.helpLevel).toBe("step_by_step");
    expect(created.body.mode).toBe("practice");

    // An explicit choice on the request still wins over the default.
    const explicit = await json("POST", "/api/sessions", {
      subject: "math",
      helpLevel: "socratic",
      mode: "test",
    });
    expect(explicit.body.helpLevel).toBe("socratic");
    expect(explicit.body.mode).toBe("test");
  });
});
