/**
 * Phase 16 acceptance:
 *
 *  - a repeated wrong rule lands in the museum with a resurfacing date;
 *  - a due rule is raised again on the next turn, and raising it reschedules it;
 *  - only a correct, reasoned answer retires a rule (the HTTP guard refuses the rest);
 *  - the forecast names the next concept and its evidenced blocker;
 *  - a teach-back explanation is scored on six axes and kept on the lesson.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase16-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase16-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function session(title: string, mode?: string) {
  const created = await json("POST", "/api/sessions", {
    subject: "math",
    helpLevel: "socratic",
    title,
    ...(mode ? { mode } : {}),
  });
  return created.body.id as string;
}

const send = (id: string, content: string) =>
  json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("the mistake museum", () => {
  it("records a repeated wrong rule with a resurfacing date", async () => {
    const id = await session("Equivalent fractions");
    await send(id, "quiz me on fractions");
    await send(id, "2/5");
    await send(id, "2/5");

    const museum = await json("GET", "/api/learner/museum");
    expect(museum.status).toBe(200);
    const record = (museum.body.records as Array<{ rule: string; status: string; nextDueAt?: string; occurrences: number }>).find(
      (entry) => entry.rule.includes("common denominator"),
    );
    expect(record).toBeDefined();
    expect(record!.status).toBe("active");
    expect(record!.occurrences).toBeGreaterThanOrEqual(1);
    expect(record!.nextDueAt).toBeTruthy();
  });

  it("refuses to retire a rule without a correct, reasoned answer", async () => {
    const museum = await json("GET", "/api/learner/museum");
    const record = (museum.body.records as Array<{ id: string }>)[0]!;

    const wrong = await json("POST", `/api/learner/museum/${record.id}/overcome`, {
      answer: "you just add the denominators",
      correct: false,
    });
    expect(wrong.status).toBe(400);

    const bare = await json("POST", `/api/learner/museum/${record.id}/overcome`, {
      answer: "5/6",
      correct: true,
    });
    expect(bare.status).toBe(400);

    const good = await json("POST", `/api/learner/museum/${record.id}/overcome`, {
      answer: "you need a common denominator because the pieces are different sizes",
      correct: true,
    });
    expect(good.status).toBe(200);
    expect(good.body.record.status).toBe("overcome");
    expect(good.body.record.overcomeEvidence).toContain("common denominator");

    const after = await json("GET", "/api/learner/museum");
    const retired = (after.body.records as Array<{ id: string; status: string }>).find(
      (entry) => entry.id === record.id,
    );
    expect(retired?.status).toBe("overcome");
    expect(after.body.summary.overcome).toBeGreaterThanOrEqual(1);
  });

  it("raises a due rule on the next turn and reschedules it", async () => {
    // Arrange a due date directly: the schedule is a date, and waiting a day in
    // a test is not evidence. The record itself still came from the ledger.
    const { createDb } = await import("../../src/db/client.js");
    const { misconceptions } = await import("../../src/db/schema.js");
    const database = createDb(process.env.DATABASE_URL!);

    // A fresh wrong rule, so this case does not depend on the previous one.
    const seed = await session("Fraction addition");
    await send(seed, "quiz me on fractions");
    await send(seed, "2/5");
    await send(seed, "2/5");

    const before = await json("GET", "/api/learner/museum");
    const record = (before.body.records as Array<{ id: string; conceptKey: string; status: string }>).find(
      (entry) => entry.status === "active",
    );
    expect(record).toBeDefined();
    database
      .update(misconceptions)
      .set({ nextDueAt: "2020-01-01T00:00:00.000Z" })
      .where(eq(misconceptions.id, record!.id))
      .run();

    const id = await session(record!.conceptKey);
    await send(id, "teach me this again");

    // The rule was raised: its count moved and its next check is in the future.
    const afterMuseum = await json("GET", "/api/learner/museum");
    const after = (afterMuseum.body.records as Array<{ id: string; resurfacedCount: number; nextDueAt?: string }>).find(
      (entry) => entry.id === record!.id,
    )!;
    expect(after.resurfacedCount).toBeGreaterThanOrEqual(1);
    expect(new Date(after.nextDueAt ?? 0).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("the forecast", () => {
  it("names the next concept and the evidenced blocker", async () => {
    const forecast = await json("GET", "/api/learner/forecast");
    expect(forecast.status).toBe(200);
    expect(forecast.body.forecast.entries.length).toBeGreaterThan(0);
    expect(String(forecast.body.forecast.summary).length).toBeGreaterThan(10);
    const addition = (forecast.body.forecast.entries as Array<{ concept: string; readiness: string; blockers: unknown[] }>).find(
      (entry) => entry.concept === "fraction addition",
    );
    if (addition) {
      expect(["ready", "practise", "needs-prerequisite"]).toContain(addition.readiness);
      if (addition.readiness === "needs-prerequisite") {
        expect(addition.blockers.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("reverse teaching", () => {
  it("scores the student's explanation on six axes and keeps it", async () => {
    const id = await session("Photosynthesis", "teach_back");
    await send(id, "teach me photosynthesis");
    const explanation =
      "Photosynthesis first captures light in chlorophyll, then uses that energy because it splits water and builds glucose, for example in a leaf.";
    const reply = await send(id, explanation);
    expect(reply.status).toBe(201);
    const assessment = reply.body.teachBack;
    expect(assessment).toBeDefined();
    expect(assessment.axes).toHaveLength(6);
    expect(assessment.total).toBe(6);
    expect(typeof assessment.nextStep).toBe("string");

    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.body.teachBack).toBeDefined();
    expect(lesson.body.teachBack.total).toBe(6);
  });

  it("does not claim accuracy that was never graded", async () => {
    const id = await session("Photosynthesis axes", "teach_back");
    await send(id, "teach me photosynthesis");
    const reply = await send(
      id,
      "Photosynthesis is the process where light energy becomes chemical energy because chlorophyll absorbs it and stores it in glucose molecules.",
    );
    const accuracy = reply.body.teachBack.axes.find(
      (axis: { axis: string }) => axis.axis === "accuracy",
    );
    expect(["unverified", "shown", "missing"]).toContain(accuracy.verdict);
    if (accuracy.verdict === "unverified") {
      expect(accuracy.evidence).toContain("not graded");
    }
  });
});
