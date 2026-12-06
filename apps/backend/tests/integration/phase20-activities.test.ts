/**
 * Phase 20 acceptance through the real HTTP surface:
 *
 *  - the lesson generates a meaningful activity for its concept, validated
 *    before it reaches the client;
 *  - a submission is graded deterministically, with partial and clarification
 *    states, and the outcome is persisted for resume;
 *  - hints escalate without leaking the answer, and a reveal is explicit;
 *  - evidence rules: only a clean run counts as a correct answer, so a wrong
 *    activity can never raise mastery;
 *  - an interrupted activity resumes with its draft intact.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase20-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase20-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function sessionWithConcept(title: string, subject = "science") {
  const created = await json("POST", "/api/sessions", {
    subject,
    helpLevel: "socratic",
    title,
  });
  const id = created.body.id as string;
  // Ask the lesson about the concept so the lesson state names it.
  await json("POST", `/api/sessions/${id}/messages`, {
    content: `teach me ${title}`,
    inputType: "text",
  });
  return id;
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("activity generation", () => {
  it("authors a validated activity for the lesson's concept", async () => {
    const sessionId = await sessionWithConcept("photosynthesis");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {});
    expect(generated.status).toBe(201);
    expect(generated.body.activity.kind).toBe("ordering");
    expect(generated.body.activity.concept).toBe("photosynthesis");
    expect(generated.body.activity.instructions.length).toBeGreaterThan(10);
    expect(generated.body.activity.hints.length).toBeGreaterThan(0);
    expect(generated.body.plan.reason.length).toBeGreaterThan(10);
  });

  it("honours a requested format and difficulty", async () => {
    const sessionId = await sessionWithConcept("plant cell");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    expect(generated.status).toBe(201);
    expect(generated.body.activity.kind).toBe("matching");
    expect(generated.body.activity.difficulty).toBe("foundation");
    expect(generated.body.activity.left).toHaveLength(3);
  });

  it("refuses honestly when no activity exists for the concept", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "science",
      helpLevel: "socratic",
      title: "quantum spin networks",
    });
    const generated = await json("POST", `/api/sessions/${created.body.id}/activity-runs`, {
      concept: "quantum spin networks",
    });
    expect(generated.status).toBe(422);
    expect(generated.body.error.message).toContain("Nothing was invented");
  });

  it("serves the authored concepts for the practice picker", async () => {
    const catalog = await json("GET", "/api/activities/catalog");
    expect(catalog.status).toBe(200);
    expect(catalog.body.concepts.length).toBeGreaterThanOrEqual(7);
    expect(catalog.body.concepts.map((entry: { concept: string }) => entry.concept)).toContain(
      "photosynthesis",
    );
  });
});

describe("evaluation, feedback and persistence", () => {
  it("grades every pair and reports a clean run", async () => {
    const sessionId = await sessionWithConcept("plant cell");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const matches: Record<string, string> = {};
    for (const [left, accepts] of Object.entries(activity.answers as Record<string, string[]>)) {
      matches[left] = accepts[0]!;
    }
    const submitted = await json("POST", `/api/activities/${runId}/submit`, { matches });
    expect(submitted.status).toBe(200);
    expect(submitted.body.evaluation.state).toBe("correct");
    expect(submitted.body.evaluation.points).toBe(activity.left.length);
    expect(submitted.body.attempts).toBe(1);
    expect(submitted.body.followUps.map((action: { id: string }) => action.id)).toContain("harder");
  });

  it("marks one wrong pair partial and explains it", async () => {
    const sessionId = await sessionWithConcept("capitals", "geography");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const entries = Object.entries(activity.answers as Record<string, string[]>);
    const matches: Record<string, string> = {};
    // Swap the first two answers: both are now wrong but every answer is used
    // once, so this is a real mistake rather than an unclear submission.
    entries.forEach(([left, accepts], index) => {
      if (index === 0) matches[left] = entries[1]![1]![0]!;
      else if (index === 1) matches[left] = entries[0]![1]![0]!;
      else matches[left] = accepts[0]!;
    });
    const submitted = await json("POST", `/api/activities/${runId}/submit`, { matches });
    expect(submitted.body.evaluation.state).toBe("partial");
    const wrong = submitted.body.evaluation.items.find(
      (item: { state: string }) => item.state !== "correct",
    );
    expect(wrong.expected.length).toBeGreaterThan(0);
    expect(wrong.feedback).toContain("belongs with");
    expect(submitted.body.followUps.map((action: { id: string }) => action.id)).toContain(
      "explain_again",
    );
  });

  it("asks for clarification instead of grading an impossible match", async () => {
    const sessionId = await sessionWithConcept("plant cell");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const first = activity.left[0].id as string;
    const second = activity.left[1].id as string;
    const submitted = await json("POST", `/api/activities/${runId}/submit`, {
      matches: { [first]: "r1", [second]: "r1" },
    });
    expect(submitted.body.evaluation.state).toBe("needs_clarification");
    expect(submitted.body.evaluation.summary).toContain("could not be read");
  });

  it("climbs the hint ladder without revealing the answer", async () => {
    const sessionId = await sessionWithConcept("fractions", "math");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const first = await json("POST", `/api/activities/${runId}/hint`, {});
    const second = await json("POST", `/api/activities/${runId}/hint`, {});
    expect(first.body.hint).toBe(activity.hints[0]);
    expect(second.body.hint).toBe(activity.hints[1]);
    expect(second.body.hintsShown).toBe(2);
    for (const hint of [first.body.hint, second.body.hint]) {
      const rightTexts = activity.right.map((option: { text: string }) => option.text);
      const leaks = rightTexts.some((text: string) => hint.includes(`"${text}"`));
      expect(leaks).toBe(false);
    }
  });

  it("reveals the mapping only when asked", async () => {
    const sessionId = await sessionWithConcept("angles", "math");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const revealed = await json("POST", `/api/activities/${runId}/reveal`, {});
    expect(revealed.body.solution).toHaveLength(activity.left.length);
    const run = await json("GET", `/api/activities/${runId}`);
    expect(run.body.run.revealed).toBe(true);
  });

  it("resumes an interrupted activity with the draft intact", async () => {
    const sessionId = await sessionWithConcept("parts of speech", "english");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const draft = { [activity.left[0].id]: activity.answers[activity.left[0].id][0] };
    const saved = await json("PATCH", `/api/activities/${runId}`, { matches: draft });
    expect(saved.status).toBe(200);

    const list = await json("GET", `/api/sessions/${sessionId}/activity-runs`);
    const resumed = list.body.activities.find((entry: { id: string }) => entry.id === runId);
    expect(resumed.draft.matches).toEqual(draft);
    expect(resumed.state).toBeNull();
    expect(resumed.attempts).toBe(0);
  });

  it("never lets a wrong activity raise mastery", async () => {
    const sessionId = await sessionWithConcept("fractions", "math");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;

    // Two entirely wrong submissions.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const matches: Record<string, string> = {};
      for (const left of activity.left) {
        const correct = activity.answers[left.id][0];
        matches[left.id] = activity.right.find(
          (option: { id: string }) => option.id !== correct,
        ).id;
      }
      const submitted = await json("POST", `/api/activities/${runId}/submit`, { matches });
      expect(submitted.body.evaluation.state).not.toBe("correct");
    }

    const learner = await json("GET", "/api/learner");
    const entry = learner.body.learner.concepts.find(
      (concept: { concept: { name: string } }) => concept.concept.name === "fractions",
    );
    // Attempt evidence carries zero weight: the concept may be introduced by
    // the lesson, but it cannot be proficient from wrong answers.
    if (entry) {
      expect(["unseen", "introduced", "practicing"]).toContain(entry.state.level);
      expect(entry.state.correctCount).toBe(0);
    }
  });

  it("records a clean run as correct-answer evidence", async () => {
    const sessionId = await sessionWithConcept("angles", "math");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {
      kind: "matching",
      difficulty: "foundation",
    });
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const matches: Record<string, string> = {};
    for (const [left, accepts] of Object.entries(activity.answers as Record<string, string[]>)) {
      matches[left] = accepts[0]!;
    }
    await json("POST", `/api/activities/${runId}/submit`, { matches });
    const learner = await json("GET", "/api/learner");
    const entry = learner.body.learner.concepts.find(
      (concept: { concept: { name: string } }) => concept.concept.name === "angles",
    );
    expect(entry).toBeTruthy();
    expect(entry.state.correctCount).toBeGreaterThanOrEqual(1);
  });

  it("counts attempts across submissions and stays resumable", async () => {
    const sessionId = await sessionWithConcept("water cycle");
    const generated = await json("POST", `/api/sessions/${sessionId}/activity-runs`, {});
    const activity = generated.body.activity;
    const runId = generated.body.run.id as string;
    const blank = await json("POST", `/api/activities/${runId}/submit`, {});
    expect(blank.body.evaluation.state).toBe("incomplete");
    const again = await json("POST", `/api/activities/${runId}/submit`, {});
    expect(again.body.attempts).toBe(2);
    const run = await json("GET", `/api/activities/${runId}`);
    expect(run.body.run.attempts).toBe(2);
  });
});

describe("worksheet extraction and coverage", () => {
  const FIXTURES = path.resolve(__dirname, "../fixtures/documents");
  const dataUrl = (name: string) =>
    `data:application/pdf;base64,${fs.readFileSync(path.join(FIXTURES, name)).toString("base64")}`;

  it("rebuilds the upload's matching question and accounts for the written one", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "geography",
      title: "Geography revision",
    });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("activities-worksheet.pdf"),
      fileName: "activities-worksheet.pdf",
    });
    expect(uploaded.status).toBe(200);

    const listing = await json("GET", `/api/sessions/${id}/activities`);
    expect(listing.status).toBe(200);
    const activities = listing.body.interactiveActivities as Array<{ kind: string; left?: unknown[] }>;
    expect(activities.length).toBeGreaterThanOrEqual(1);
    const matching = activities.find((activity) => activity.kind === "matching");
    expect(matching).toBeTruthy();
    expect(matching!.left!.length).toBeGreaterThanOrEqual(3);

    const coverage = listing.body.interactiveCoverage as Array<{
      extraction: string;
      limitation?: string;
      detected: string;
    }>;
    expect(coverage.length).toBeGreaterThanOrEqual(2);
    expect(coverage.some((row) => row.extraction === "interactive")).toBe(true);
    const written = coverage.find((row) => row.extraction === "unsupported");
    expect(written?.limitation).toBeTruthy();
  });

  it("accounts for all 25 questions on a worksheet with no interactive formats", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "math",
      title: "Fractions revision",
    });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-25.pdf"),
      fileName: "worksheet-25.pdf",
    });
    expect(uploaded.status).toBe(200);
    const listing = await json("GET", `/api/sessions/${id}/activities`);
    const coverage = listing.body.interactiveCoverage as Array<{
      activityId: string;
      extraction: string;
      limitation?: string;
    }>;
    expect(listing.body.activities).toHaveLength(25);
    expect(coverage).toHaveLength(25);
    for (const row of coverage) {
      expect(["interactive", "unsupported", "ambiguous"]).toContain(row.extraction);
      if (row.extraction !== "interactive") expect(row.limitation?.length ?? 0).toBeGreaterThan(10);
    }
  });
});
