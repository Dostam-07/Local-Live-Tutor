/**
 * Document intake baseline (Phase 0).
 *
 * These tests pin down what the current document pipeline actually does with
 * real files, not synthetic strings:
 *  - a text PDF with a full worksheet,
 *  - a DOCX,
 *  - a PPTX with three slides (one containing diagram shapes),
 *  - a scanned PDF with no text layer.
 *
 * They also pin the KNOWN LIMIT that Phase 2 must fix: numbered questions are
 * not segmented into separate activities yet, so a 20-activity worksheet
 * currently yields one activity. The assertion records the current behaviour
 * rather than pretending otherwise; Phase 2 tightens it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-docs-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-docs-uploads-"));

const { createApp } = await import("../../src/app.js");
const { extractPdfText } = await import("../../src/services/documents/pdfText.js");
const { processDocument } = await import("../../src/services/documents/documentProcessor.js");

const FIXTURES = path.resolve(__dirname, "../fixtures/documents");
const fixture = (name: string) => fs.readFileSync(path.join(FIXTURES, name));
const dataUrl = (name: string, mime: string) =>
  `data:${mime};base64,${fixture(name).toString("base64")}`;

const PDF_MIME = "application/pdf";
const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

/** Numbered prompts in the fixture ("1. Calculate ..."). Guards fixture drift. */
function numberedPrompts(text: string): number[] {
  const found = [...text.matchAll(/(?:^|\s)(\d{1,2})\.\s+[A-Z]/g)].map((match) =>
    Number(match[1]),
  );
  return [...new Set(found)].sort((a, b) => a - b);
}

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("PDF text layer", () => {
  it("reads the whole worksheet text", () => {
    const { text } = extractPdfText(fixture("worksheet-20.pdf"));
    expect(text.length).toBeGreaterThan(1500);
    expect(text).toContain("Fractions and Decimals Worksheet");
    expect(text).toContain("Learning objective");
    // Fixture integrity: exactly the 20 numbered prompts, 1..20.
    expect(numberedPrompts(text)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("keeps the small worksheet at exactly five prompts", () => {
    const { text } = extractPdfText(fixture("worksheet-5.pdf"));
    expect(numberedPrompts(text)).toEqual([1, 2, 3, 4, 5]);
  });

  it("finds no text in the scanned fixture", () => {
    const { text } = extractPdfText(fixture("scanned-no-text.pdf"));
    expect(text.trim()).toHaveLength(0);
  });
});

describe("processDocument on real files", () => {
  it("extracts the PDF worksheet and its metadata", async () => {
    const doc = await processDocument(fixture("worksheet-20.pdf"), "worksheet-20.pdf", PDF_MIME);
    expect(doc.subject).toBe("math");
    expect(doc.wordCount).toBeGreaterThan(200);
    expect(doc.topics.length).toBeGreaterThan(0);
    // Phase 2: numbered questions segment into one activity each.
    expect(doc.activities).toHaveLength(20);
    expect(doc.pageCount).toBe(4);
    expect(doc.activities[0]?.pageNumber).toBe(1);
    expect(doc.activities[19]?.pageNumber).toBe(4);
    expect(doc.structured?.activities).toHaveLength(20);
    expect(doc.activities[0]?.content.length).toBeGreaterThan(10);
  });

  it("extracts a DOCX worksheet", async () => {
    const doc = await processDocument(fixture("worksheet-3.docx"), "worksheet-3.docx", DOCX_MIME);
    expect(doc.fullText).toContain("Equivalent Fractions");
    expect(doc.fullText).toContain("pizza");
    expect(doc.activities).toHaveLength(3);
  });

  it("extracts every PPTX slide in order", async () => {
    const doc = await processDocument(
      fixture("lesson-with-diagram.pptx"),
      "lesson-with-diagram.pptx",
      PPTX_MIME,
    );
    expect(doc.pages.map((page) => page.number)).toEqual([1, 2, 3]);
    expect(doc.pages[0]?.text).toContain("The Water Cycle");
    expect(doc.pages[1]?.text).toContain("Evaporation");
    expect(doc.pages[2]?.text).toContain("Check your understanding");
    // The regression this fixture caught: the PPTX parser was called as a
    // function instead of a class, so every deck failed at runtime.
    expect(doc.pages.length).toBe(3);
    expect(doc.activities).toHaveLength(3);
    expect(doc.structured?.figures).toHaveLength(1);
    expect(doc.structured?.figures[0]?.slide).toBe(2);
  });
});

describe("document upload through the API", () => {
  it("returns the extracted worksheet and a checklist", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;

    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-20.pdf", PDF_MIME),
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.kind).toBe("pdf");
    expect(uploaded.body.text).toContain("Fractions");
    expect(Array.isArray(uploaded.body.activities)).toBe(true);
    expect(uploaded.body.activityChecklist.total).toBe(uploaded.body.activities.length);

    // The list endpoint reads the cached structured document and merges saved
    // progress (no re-parse).
    const listed = await json("GET", `/api/sessions/${id}/activities`);
    expect(listed.status).toBe(200);
    expect(listed.body.activities.length).toBe(uploaded.body.activities.length);
    expect(listed.body.document).toEqual(uploaded.body.document);
    expect(listed.body.activities[0].pageNumber).toBe(1);
  });

  it("persists a completion toggle across a reload", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-5.pdf", PDF_MIME),
    });
    const activityId = uploaded.body.activities[0].id as string;

    const toggled = await json("POST", `/api/sessions/${id}/activities/${activityId}`, {
      completed: true,
      response: "3/4 + 1/2 = 5/4",
    });
    expect(toggled.status).toBe(200);
    expect(toggled.body.progress.completed).toBe(true);
    expect(toggled.body.progress.attempts[0].response).toBe("3/4 + 1/2 = 5/4");

    const listed = await json("GET", `/api/sessions/${id}/activities`);
    const persisted = listed.body.activities.find(
      (activity: { id: string }) => activity.id === activityId,
    );
    expect(persisted.completed).toBe(true);
    expect(persisted.attempts).toHaveLength(1);
    expect(listed.body.checklist.completed).toBe(1);
  });

  it("reads a scanned PDF with vision instead of rejecting it", async () => {
    const created = await json("POST", "/api/sessions", { subject: "science" });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("scanned-no-text.pdf", PDF_MIME),
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body.kind).toBe("pdf");
    expect(uploaded.body.text.length).toBeGreaterThan(0);
  });

  it("returns a session with no document as an empty checklist", async () => {
    const created = await json("POST", "/api/sessions", {});
    const id = created.body.id as string;
    const listed = await json("GET", `/api/sessions/${id}/activities`);
    expect(listed.status).toBe(200);
    expect(listed.body.activities).toEqual([]);
    expect(listed.body.checklist.total).toBe(0);
  });
});

describe("lesson plan orchestration (Phase 1)", () => {
  it("builds a task per worksheet activity and exposes the position", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-5.pdf", PDF_MIME),
    });

    expect(uploaded.status).toBe(200);
    const activities = uploaded.body.activities as Array<{ id: string; title: string }>;
    const lesson = uploaded.body.lesson;
    expect(lesson.tasks).toHaveLength(activities.length);
    expect(lesson.current.id).toBe(lesson.tasks[0].id);
    expect(lesson.tasks[0].sourceRef).toBe(activities[0].id);
    expect(lesson.coverage.total).toBe(activities.length);

    const fetched = await json("GET", `/api/sessions/${id}/lesson`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.lesson.current.id).toBe(lesson.current.id);
    expect(fetched.body.lesson.coverage.pending).toBe(activities.length);
  });

  it("pins each tutor turn to the open task and persists the position", async () => {
    const created = await json("POST", "/api/sessions", { subject: "math" });
    const id = created.body.id as string;
    const uploaded = await json("POST", `/api/sessions/${id}/document`, {
      dataUrl: dataUrl("worksheet-5.pdf", PDF_MIME),
    });
    const taskId = uploaded.body.lesson.current.id as string;

    const turn = await json("POST", `/api/sessions/${id}/messages`, {
      content: "Teach me this task.",
      inputType: "text",
    });
    expect(turn.status).toBe(201);
    expect(turn.body.decision).toBeDefined();
    expect(turn.body.decision.strategy).toBe("explain");
    expect(turn.body.decision.taskId).toBe(taskId);
    expect(turn.body.lesson.current.id).toBe(taskId);
    // Teaching the task starts it.
    expect(turn.body.lesson.tasks[0].status).toBe("in_progress");

    const reloaded = await json("GET", `/api/sessions/${id}/lesson`);
    expect(reloaded.body.lesson.current.id).toBe(taskId);
    expect(reloaded.body.lesson.coverage.inProgress).toBe(1);
  });

  it("creates a one-task plan from a session topic with no worksheet", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "science",
      title: "Photosynthesis",
    });
    const id = created.body.id as string;
    const lesson = await json("GET", `/api/sessions/${id}/lesson`);
    expect(lesson.status).toBe(200);
    expect(lesson.body.lesson.tasks).toHaveLength(1);
    expect(lesson.body.lesson.tasks[0].kind).toBe("concept");
    expect(lesson.body.lesson.tasks[0].prompt).toContain("Photosynthesis");
  });
});
