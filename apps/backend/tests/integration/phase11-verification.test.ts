/**
 * Phase 11 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - "I get it" buys a comprehension check, not an assessment, and records no
 *    reasoning evidence;
 *  - answering the check with a real explanation clears it and records
 *    comprehension evidence;
 *  - two failed checks drop the ask back to application instead of repeating;
 *  - claiming understanding repeatedly never reaches mastery.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase11-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase11-uploads-"));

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

async function lessonState(id: string) {
  const result = await json("GET", `/api/sessions/${id}/lesson`);
  return result.body as {
    lesson: {
      state: {
        strategy: string;
        verificationKind?: string;
        verificationLevel?: string;
        verificationFailures?: number;
      };
    };
    verification?: { kind: string; level: string; ask: string; concept?: string };
  };
}

async function learnerEntry(id: string) {
  const result = await json("GET", `/api/sessions/${id}/learner`);
  return result.body.learner.concepts[0] as
    | { state: { level: string; evidenceKinds: string[]; correctCount: number } }
    | undefined;
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("understanding verification", () => {
  it("turns a claim into a check, and records no evidence for the claim", async () => {
    const id = await createSession("Check: claim");
    await send(id, "Explain photosynthesis to me.");
    const before = await learnerEntry(id);

    const turn = await send(id, "I get it");
    expect(turn.status).toBe(201);
    const after = await lessonState(id);
    expect(after.lesson.state.strategy).toBe("question");
    expect(after.verification).toBeDefined();
    expect(after.verification!.level).toBe("comprehension");
    expect(after.verification!.ask.length).toBeGreaterThan(20);

    const claimEntry = await learnerEntry(id);
    const beforeKinds = before?.state.evidenceKinds ?? [];
    const afterKinds = claimEntry?.state.evidenceKinds ?? [];
    expect(afterKinds).not.toContain("reasoning");
    expect(afterKinds).not.toContain("teach_back");
    expect(afterKinds.length).toBe(beforeKinds.length);
  });

  it("clears the check and records comprehension evidence when the answer explains", async () => {
    const id = await createSession("Check: answered");
    await send(id, "Explain photosynthesis to me.");
    await send(id, "I get it");
    expect((await lessonState(id)).verification).toBeDefined();

    const answer = await send(
      id,
      "Photosynthesis works because chlorophyll captures light energy, and the plant uses that energy to turn water and carbon dioxide into sugar.",
    );
    expect(answer.status).toBe(201);
    const after = await lessonState(id);
    expect(after.verification).toBeUndefined();
    const entry = await learnerEntry(id);
    expect(entry?.state.evidenceKinds).toContain("reasoning");
  });

  it("does not accept the claim just because the check is pending", async () => {
    const id = await createSession("Check: still a claim");
    await send(id, "Explain photosynthesis to me.");
    await send(id, "I get it");
    // A second bare confirmation while a check is pending is another claim.
    await send(id, "yes I understand it now");
    const entry = await learnerEntry(id);
    expect(entry?.state.evidenceKinds ?? []).not.toContain("reasoning");
  });

  it("drops to an application check after two failed checks", async () => {
    const id = await createSession("Check: repeated fails");
    await send(id, "Explain photosynthesis to me.");
    await send(id, "I get it");
    await send(id, "it is about light");
    await send(id, "I understand now");
    await send(id, "light");
    await send(id, "I get it");
    const after = await lessonState(id);
    expect(after.verification).toBeDefined();
    expect(after.verification!.level).toBe("application");
    expect(after.lesson.state.verificationFailures ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("never reaches mastery by claiming understanding", async () => {
    const id = await createSession("Check: no mastery by claim");
    await send(id, "Explain photosynthesis to me.");
    for (let i = 0; i < 4; i += 1) {
      await send(id, "I get it");
      await send(id, "yes");
    }
    const entry = await learnerEntry(id);
    expect(entry).toBeDefined();
    expect(entry!.state.level).not.toBe("mastered");
    expect(entry!.state.level).not.toBe("proficient");
    expect(entry!.state.evidenceKinds).not.toContain("reasoning");
  });
});
