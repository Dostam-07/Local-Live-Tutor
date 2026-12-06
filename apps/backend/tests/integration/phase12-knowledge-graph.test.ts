/**
 * Phase 12 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - a weak prerequisite is detected from evidence and taught first;
 *  - a prerequisite with no evidence is reported as unknown, never as a gap;
 *  - the graph endpoint exposes prerequisites, retention and calibration;
 *  - the learner can wipe their own history, and only with confirmation.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase12-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase12-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function createSession(title: string) {
  const created = await json("POST", "/api/sessions", {
    subject: "math",
    helpLevel: "socratic",
    title,
  });
  return created.body.id as string;
}

const send = (id: string, content: string) =>
  json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

/** Two wrong attempts on the fraction quiz: evidence, but no success. */
async function weaken(sessionId: string) {
  await send(sessionId, "Quiz me on fractions");
  await send(sessionId, "2/5");
  await send(sessionId, "2/5");
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("prerequisite knowledge", () => {
  it("teaches the weak prerequisite before the advanced concept", async () => {
    const weak = await createSession("Equivalent fractions");
    await weaken(weak);

    const advanced = await createSession("Fraction addition");
    await send(advanced, "Teach me how to add fractions.");
    const lesson = await json("GET", `/api/sessions/${advanced}/lesson`);
    expect(lesson.body.prerequisite?.concept?.toLowerCase()).toBe("equivalent fractions");
    expect(lesson.body.prerequisite?.reason ?? "").toMatch(/prerequisite|weak/i);
    expect(lesson.body.lesson.state.prerequisiteFocus?.toLowerCase()).toBe(
      "equivalent fractions",
    );
    expect(lesson.body.lesson.state.strategy).toBe("question");
  });

  it("never invents a gap for a prerequisite with no evidence", async () => {
    // "Balancing equations" depends on atoms and chemical reactions, neither of
    // which this learner has ever touched.
    const fresh = await createSession("Balancing equations");
    await send(fresh, "Teach me how to balance equations.");
    const lesson = await json("GET", `/api/sessions/${fresh}/lesson`);
    expect(lesson.body.prerequisite).toBeUndefined();
  });

  it("reports the graph with evidence flags and retention", async () => {
    const graph = await json("GET", "/api/learner/graph?concept=Fraction%20addition");
    expect(graph.status).toBe(200);
    const chain = graph.body.chains.find((entry: { concept: string }) =>
      entry.concept.toLowerCase().includes("fraction addition"),
    );
    expect(chain).toBeDefined();
    const equivalent = chain.prerequisites.find(
      (entry: { concept: string }) => entry.concept.toLowerCase() === "equivalent fractions",
    );
    expect(equivalent.hasEvidence).toBe(true);
    expect(equivalent.level).not.toBe("unseen");
    expect(typeof equivalent.retention.retained).toBe("number");
    // A prerequisite nobody has touched is unknown, not weak.
    const fractions = chain.prerequisites.find(
      (entry: { concept: string }) => entry.concept.toLowerCase() === "fractions",
    );
    expect(fractions?.hasEvidence).toBe(false);
    if (!fractions?.hasEvidence) expect(fractions?.level).toBe("unseen");
  });

  it("keeps a root cause out unless the evidence supports it", async () => {
    const graph = await json("GET", "/api/learner/graph?concept=Fraction%20addition");
    const chain = graph.body.chains.find((entry: { concept: string }) =>
      entry.concept.toLowerCase().includes("fraction addition"),
    );
    if (chain.rootCause) {
      expect(chain.rootCause.evidence.length).toBeGreaterThan(0);
      expect(chain.rootCause.why).toContain("prerequisite");
    }
  });
});

describe("learner history control", () => {
  it("refuses to delete without confirmation", async () => {
    const refused = await json("DELETE", "/api/learner/history");
    expect(refused.status).toBe(400);
    const still = await json("GET", "/api/learner");
    expect(still.body.learner.concepts.length).toBeGreaterThan(0);
  });

  it("deletes the whole learning history when asked", async () => {
    const deleted = await json("DELETE", "/api/learner/history?confirm=true");
    expect(deleted.status).toBe(200);
    expect(deleted.body.removedEvidence).toBeGreaterThan(0);
    const after = await json("GET", "/api/learner");
    expect(after.body.learner.concepts).toEqual([]);
    const graph = await json("GET", "/api/learner/graph?concept=Fraction%20addition");
    // The seeded prerequisite names remain (they are curriculum), but none of
    // them carries this learner's evidence any more.
    expect(
      graph.body.chains.every(
        (chain: { prerequisites: Array<{ hasEvidence: boolean }> }) =>
          chain.prerequisites.every((prereq) => !prereq.hasEvidence),
      ),
    ).toBe(true);
  });
});
