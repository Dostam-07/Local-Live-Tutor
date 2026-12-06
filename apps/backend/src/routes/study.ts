/**
 * Study routes (ADR-0006): document upload (photo / PDF of any study
 * material) and the downloadable lesson report.
 */
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  connectionsFor,
  engagementEventSchema,
  effectiveExplanationLevel,
  generateExercisesForDocument,
  extractWorksheetActivities,
  suggestTeachingStyle,
  verifierForLevel,
  handwritingGradeSchema,
  importLinkSchema,
  srsGradeSchema,
} from "@local-live-tutor/shared";

import { Errors } from "../errors.js";
import { extractDocument } from "../services/documents/documents.js";
import { buildChecklist } from "../services/documents/documentProcessor.js";
import { buildLessonExport } from "../services/documents/export.js";
import { renderLessonPdf } from "../services/documents/pdf.js";
import { buildStudyNotes, renderNotesHtml } from "../services/documents/notes.js";
import { fetchStudyMaterial } from "../services/documents/linkImport.js";
import { gradeHandwriting } from "../services/tutoring/handwriting.js";
import type { AppDeps } from "./index.js";

const IMAGE_MIMES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const documentSchema = z.object({
  /** Raw document as a data URL: image/* or application/pdf. */
  dataUrl: z.string().min(1),
});

const masteredSchema = z.object({
  fronts: z.array(z.string().min(1)).max(200),
});

function parseDataUrl(dataUrl: string): { base64: string; mime: string; ext: string } {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUrl);
  if (!match?.[1] || !match[2]) throw Errors.validation("Expected a base64 data URL.");
  const mime = match[1];
  const base64 = match[2];

  let ext: string;
  if (mime === "application/pdf") ext = "pdf";
  else if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") ext = "docx";
  else if (mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation") ext = "pptx";
  else ext = mime.split("/")[1] || "bin";

  if (!IMAGE_MIMES[ext]) {
    throw Errors.validation("Only PNG, JPEG, WebP images, PDF, DOCX, and PPTX documents are supported.");
  }
  return { base64, mime, ext };
}

const activityProgressSchema = z.object({
  completed: z.boolean(),
  response: z.string().max(20000).optional(),
  feedback: z.string().max(4000).optional(),
  score: z.number().min(0).max(100).optional(),
});

export async function registerStudyRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  /**
   * POST /document — upload a photo or PDF of study material. Extracts the
   * content (vision for images/scans, text for PDFs) and stores it as the
   * session's study material. The student still confirms before the lesson.
   */
  app.post("/api/sessions/:id/document", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const parsed = documentSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());

    const doc = parseDataUrl(parsed.data.dataUrl);
    const result = await extractDocument(deps, id, doc);
    const session = deps.sessions.update(id, {
      extractedProblem: result.text,
      originalImagePath: result.storagePath,
    });
    // Include activity checklist if document was processed
    const response: any = { session, text: result.text, kind: result.kind };
    if (result.processedDocument) {
      // Saved worksheet progress wins over the freshly extracted (all-clear)
      // state, so re-opening the same document does not erase ticks.
      const activities = deps.activityProgress.applyTo(
        id,
        result.processedDocument.activities,
      );
      response.activities = activities;
      response.activityChecklist = buildChecklist(activities);
      // Phase 1: the worksheet becomes the lesson plan, one task per activity.
      response.lesson = deps.lesson.planFromActivities(
        id,
        activities,
        session?.title ?? session?.extractedProblem,
      );
      const structured = result.processedDocument.structured;
      if (structured) {
        response.document = {
          pageCount: structured.pageCount,
          sectionCount: structured.sections.length,
          figureCount: structured.figures.length,
          blockCount: structured.blocks.length,
        };
      }
      response.documentTopics = result.processedDocument.topics;
      response.documentSubject = result.processedDocument.subject;
    }
    return response;
  });

  /**
   * GET /api/sessions/:id/activities — get the activity checklist for a session's document.
   */
  app.get("/api/sessions/:id/activities", async (request) => {
    const { id } = request.params as { id: string };
    const session = deps.sessions.getById(id);
    if (!session) throw Errors.notFound("Session");

    // The activity LIST is derived from the stored document. The student's
    // completion state is merged in from activity_progress, so a reload keeps
    // every tick. A cached structured document is read first; only an older
    // session without a cache re-parses the file.
    if (!session.originalImagePath) {
      return { activities: [], checklist: { total: 0, completed: 0, inProgress: 0, notStarted: 0 } };
    }

    const cached = deps.documents.load(id, session.originalImagePath);
    if (cached) {
      const activities = deps.activityProgress.applyTo(id, cached.activities);
      let lesson = deps.lesson.snapshot(id);
      if (lesson.tasks.length === 0 && activities.length > 0) {
        lesson = deps.lesson.planFromActivities(id, activities, session.title);
      }
      // Phase 20: the worksheet's own matching / fill-in / ordering questions,
      // rebuilt as interactive activities, plus a ledger that accounts for every
      // question on the sheet - including the ones that cannot be interactive.
      const worksheet = extractWorksheetActivities(cached.activities);
      return {
        activities,
        // Phase 7: exercises the document itself supports, each linked to the
        // activity it came from. Deterministic, no model call.
        exercises: generateExercisesForDocument(cached),
        interactiveActivities: worksheet.activities,
        interactiveCoverage: worksheet.coverage,
        checklist: buildChecklist(activities),
        topics: cached.topics,
        subject: cached.subject,
        document: {
          pageCount: cached.pageCount,
          sectionCount: cached.sections.length,
          figureCount: cached.figures.length,
          blockCount: cached.blocks.length,
        },
        lesson,
      };
    }

    try {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const buf = fs.readFileSync(session.originalImagePath);
      const ext = path.extname(session.originalImagePath).slice(1).toLowerCase();
      let mime: string;
      if (ext === "pdf") mime = "application/pdf";
      else if (ext === "docx") mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      else if (ext === "pptx") mime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
      else mime = "application/octet-stream";

      const { processDocument } = await import("../services/documents/documentProcessor.js");
      const processed = await processDocument(buf, path.basename(session.originalImagePath), mime);
      const activities = deps.activityProgress.applyTo(id, processed.activities);
      if (processed.structured) {
        deps.documents.save(id, processed.structured, session.originalImagePath);
      }
      // Lazily plan older sessions whose upload predates Phase 1.
      let lesson = deps.lesson.snapshot(id);
      if (lesson.tasks.length === 0 && activities.length > 0) {
        lesson = deps.lesson.planFromActivities(id, activities, session.title);
      }

      return {
        activities,
        checklist: buildChecklist(activities),
        topics: processed.topics,
        subject: processed.subject,
        lesson,
      };
    } catch {
      return { activities: [], checklist: { total: 0, completed: 0, inProgress: 0, notStarted: 0 } };
    }
  });

  /**
   * GET /api/sessions/:id/lesson — the plan, current task and coverage.
   * This is the orchestrator's state, not a derived UI summary.
   */
  app.get("/api/sessions/:id/lesson", async (request) => {
    const { id } = request.params as { id: string };
    const session = deps.sessions.getById(id);
    if (!session) throw Errors.notFound("Session");
    let lesson = deps.lesson.snapshot(id);
    // Build the plan for an older session whose document predates Phase 1.
    if (lesson.tasks.length === 0 && session.originalImagePath) {
      const cached = deps.documents.load(id, session.originalImagePath);
      if (cached) {
        const activities = deps.activityProgress.applyTo(id, cached.activities);
        if (activities.length > 0) {
          lesson = deps.lesson.planFromActivities(id, activities, session.title);
        }
      } else {
      try {
        const fs = await import("node:fs");
        const path = await import("node:path");
        const buf = fs.readFileSync(session.originalImagePath);
        const ext = path.extname(session.originalImagePath).slice(1).toLowerCase();
        const mime =
          ext === "pdf"
            ? "application/pdf"
            : ext === "docx"
              ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              : "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        const { processDocument } = await import("../services/documents/documentProcessor.js");
        const processed = await processDocument(
          buf,
          path.basename(session.originalImagePath),
          mime,
        );
        const activities = deps.activityProgress.applyTo(id, processed.activities);
        if (processed.structured) {
          deps.documents.save(id, processed.structured, session.originalImagePath);
        }
        if (activities.length > 0) {
          lesson = deps.lesson.planFromActivities(id, activities, session.title);
        }
      } catch {
        // Empty plan on a read failure; the student can re-upload.
      }
      }
    }
    // No document: a session with a title or extracted topic still gets a
    // one-task concept plan, so the position is always real.
    if (lesson.tasks.length === 0) {
      lesson = deps.lesson.ensurePlan(session);
    }
    // Phase 9: what the tutor concluded about its own last teaching move, so
    // the workspace can show it instead of the tutor silently repeating itself.
    const reflection = deps.lesson.reflectionSummary(id);
    // Phase 10: the learner's teaching settings plus the inferred depth, so the
    // UI can show what is actually in force rather than only what was selected.
    const level = effectiveExplanationLevel({
      explicit: session.explanationLevel,
      failures: deps.lesson.triedApproaches(id, session.profileId ?? "local").length,
    });
    const styleSuggestion = suggestTeachingStyle({
      current: session.teachingStyle,
      tried: deps.lesson.triedApproaches(id, session.profileId ?? "local"),
      dismissed: session.styleSuggestionDismissed,
    });
    // Phase 11: the check waiting for an answer, so the workspace can show it.
    const pendingSpec = lesson.state.verificationLevel
      ? verifierForLevel(lesson.state.verificationLevel)
      : undefined;
    const verification = pendingSpec
      ? {
          kind: pendingSpec.kind,
          level: pendingSpec.level,
          ask: pendingSpec.ask,
          concept: lesson.current?.concept ?? lesson.current?.title,
          failures: lesson.state.verificationFailures ?? 0,
        }
      : undefined;
    return {
      lesson,
      // Phase 15: pause / detour / return, and the trail of what was explored.
      control: lesson.state.control ?? {
        status: "running",
        sinceTurn: 0,
        trail: [],
      },
      // Phase 16: the last six-axis assessment of the student's explanation.
      teachBack: lesson.state.teachBack,
      // Phase 17: a seeded cross-subject link for the open concept, if any.
      connection: connectionsFor(
        lesson.current?.concept ?? lesson.current?.title ?? session.title,
      )[0],
      reflection,
      // Phase 12: when the tutor is working on an earlier concept first, say so.
      prerequisite: lesson.state.prerequisiteFocus
        ? {
            concept: lesson.state.prerequisiteFocus,
            reason: lesson.state.lastDecisionReason,
          }
        : undefined,
      verification,
      teachingStyle: session.teachingStyle,
      explanationLevel: {
        selected: session.explanationLevel,
        effective: level.level,
        inferred: level.inferred,
        reason: level.reason,
        twist: session.explanationTwist,
      },
      styleSuggestion,
    };
  });

  /**
   * POST /api/sessions/:id/lesson/control — pause, resume, take a detour, or
   * return to the plan. Phase 15 makes these first-class lesson state: a paused
   * lesson holds, a detour answers the tangent, and neither rewrites the plan.
   */
  app.post("/api/sessions/:id/lesson/control", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const body = (request.body ?? {}) as { action?: unknown; topic?: unknown };
    const action = String(body.action ?? "");
    if (!["pause", "resume", "explore", "return"].includes(action)) {
      throw Errors.validation({
        action: "action must be pause, resume, explore or return",
      });
    }
    if (action === "explore" && String(body.topic ?? "").trim().length < 2) {
      throw Errors.validation({ topic: "name the detour topic" });
    }
    const lesson = deps.lesson.applyControl(
      id,
      action as "pause" | "resume" | "explore" | "return",
      typeof body.topic === "string" ? body.topic : undefined,
    );
    return { lesson, control: lesson.state.control };
  });

  /**
   * POST /api/sessions/:id/activities/:activityId — update activity completion status.
   */
  app.post("/api/sessions/:id/activities/:activityId", async (request) => {
    const { id, activityId } = request.params as { id: string; activityId: string };
    const session = deps.sessions.getById(id);
    if (!session) throw Errors.notFound("Session");

    const parsed = activityProgressSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const body = parsed.data;

    // Persist the student's state (completed / attempt) keyed by session and
    // the stable activity id, so a reload or re-upload keeps the worksheet
    // progress instead of resetting it.
    const progress = deps.activityProgress.upsert({
      sessionId: id,
      activityId,
      completed: body.completed,
      attempt:
        body.response !== undefined
          ? {
              response: body.response,
              feedback: body.feedback,
              score: body.score,
              completed: body.completed,
            }
          : undefined,
    });

    return { success: true, activityId, progress, timestamp: new Date().toISOString() };
  });

  /**
   * GET /api/documents — list all real uploaded documents across sessions.
   */
  app.get("/api/documents", async () => {
    const all = deps.sessions.list(1000);
    const docs = all
      .filter((s) => Boolean(s.originalImagePath))
      .map((s) => {
        const filePath = s.originalImagePath!;
        const ext = path.extname(filePath).replace(".", "").toLowerCase();
        const mimeType = IMAGE_MIMES[ext] ?? "application/octet-stream";
        let sizeBytes = 0;
        try {
          if (fs.existsSync(filePath)) {
            sizeBytes = fs.statSync(filePath).size;
          }
        } catch {
          // ignore
        }
        return {
          id: s.id,
          sessionId: s.id,
          sessionTitle: s.title ?? (s.extractedProblem ? s.extractedProblem.slice(0, 60) : "Study Lesson"),
          subject: s.subject,
          fileName: path.basename(filePath),
          mimeType,
          sizeBytes,
          previewText: s.extractedProblem ?? null,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
        };
      });
    return { documents: docs };
  });

  /**
   * GET /api/sessions/:id/document/raw — safely view or download the uploaded document.
   */
  app.get("/api/sessions/:id/document/raw", async (request, reply) => {
    const { id } = request.params as { id: string };
    const session = deps.sessions.getById(id);
    if (!session || !session.originalImagePath) throw Errors.notFound("Document");
    if (!fs.existsSync(session.originalImagePath)) throw Errors.notFound("Document file");
    const ext = path.extname(session.originalImagePath).replace(".", "").toLowerCase();
    const mime = IMAGE_MIMES[ext] ?? "application/octet-stream";
    const bytes = fs.readFileSync(session.originalImagePath);
    reply.header("Content-Type", mime);
    reply.header(
      "Content-Disposition",
      `inline; filename="${path.basename(session.originalImagePath)}"`,
    );
    return reply.send(bytes);
  });

  /**
   * GET /export — the complete solved lesson as structured JSON (used for the
   * markdown and printable downloads on the frontend).
   */
  app.get("/api/sessions/:id/export", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    return buildLessonExport(deps, id);
  });

  /** GET /api/stats — cumulative study stats (streaks, badges, mastery). */
  app.get("/api/stats", async () => deps.studyStats.get());

  // ---------- Spaced repetition (roadmap) ----------

  /** GET /api/srs/due — the active profile's flashcards due for review. */
  app.get("/api/srs/due", async () => {
    const profileId = deps.profiles.getCurrent() ?? undefined;
    return { due: deps.srs.due(profileId), count: deps.srs.dueCount(profileId) };
  });

  /**
   * POST /api/srs/grade — record a flashcard review outcome from the modal
   * (0 forgot · 1 hard · 2 good · 3 easy) and move the schedule.
   */
  app.post("/api/srs/grade", async (request) => {
    const parsed = srsGradeSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const profileId = deps.profiles.getCurrent() ?? undefined;
    const card = deps.srs.grade(profileId, parsed.data.front, parsed.data.grade);
    if (!card) throw Errors.notFound("Flashcard");
    return { card, stats: deps.studyStats.get() };
  });

  /**
   * POST /api/stats/mastered — mark flashcards mastered (by front text).
   * Body: { fronts: string[] }. Idempotent; returns updated stats + badges.
   */
  app.post("/api/stats/mastered", async (request) => {
    const parsed = masteredSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    return deps.studyStats.markMastered(parsed.data.fronts);
  });

  /** GET /export.md — the same report rendered as a downloadable markdown file. */
  app.get("/api/sessions/:id/export.md", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const exportData = await buildLessonExport(deps, id);
    const md = renderMarkdown(exportData);
    reply.header("Content-Type", "text/markdown; charset=utf-8");
    reply.header(
      "Content-Disposition",
      `attachment; filename="lesson-${id.slice(0, 8)}.md"`,
    );
    return md;
  });

  app.get("/api/sessions/:id/export.notes.html", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const exportData = await buildLessonExport(deps, id);
    reply.header("Content-Type", "text/html; charset=utf-8");
    return reply.send(renderNotesHtml(exportData));
  });

  /**
   * GET /export.pdf — the solved lesson as a real PDF in the study format:
   * ① question overview ② answers with verdicts ③ step-by-step explanation,
   * then board log / conversation / quiz / flashcards / journey. (User spec:
   * downloads are PDF, not markdown.)
   */
  app.get("/api/sessions/:id/export.pdf", async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const exportData = await buildLessonExport(deps, id);
    const bytes = await renderLessonPdf(exportData);
    reply.header("Content-Type", "application/pdf");
    reply.header(
      "Content-Disposition",
      `attachment; filename="lesson-${id.slice(0, 8)}.pdf"`,
    );
    return reply.send(Buffer.from(bytes));
  });

  // ---------- Handwriting practice (roadmap: student chalks, tutor grades) ----------

  /**
   * POST /api/sessions/:id/handwriting — grade the student's board writing.
   * The frontend captures the board image (plus optional typed transcription
   * and ink text) and the tutor grades content + legibility. Vision-capable
   * providers read the image; text-only providers grade the transcription.
   */
  app.post("/api/sessions/:id/handwriting", async (request) => {
    const { id } = request.params as { id: string };
    const session = deps.sessions.getById(id);
    if (!session) throw Errors.notFound("Session");
    const parsed = handwritingGradeSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const result = await gradeHandwriting(deps, session, parsed.data);
    return { feedback: result };
  });

  // ---------- Study link import (roadmap: Classroom / Moodle / any URL) ----------

  /**
   * POST /api/import/link — fetch a study page (Google Classroom assignment,
   * Moodle course page, wiki, worksheet URL…) and extract the material for
   * the confirm gate. SSRF-guarded: only public http(s) hosts, size/time
   * capped, HTML reduced to readable text.
   */
  app.post("/api/import/link", async (request) => {
    const parsed = importLinkSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const material = await fetchStudyMaterial(parsed.data.url, deps.registry);
    return material;
  });

  // ---------- Engagement events (parent view: quiet/resume patterns) ----------

  /**
   * POST /api/engagement — the frontend records one nudge cycle: the tutor
   * fired a check-in (with quiet seconds + escalation rung) or the student
   * resumed (with how they came back). Local-only, family-owned data.
   */
  app.post("/api/engagement", async (request, reply) => {
    const parsed = engagementEventSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const session = deps.sessions.getById(parsed.data.sessionId);
    if (!session) throw Errors.notFound("Session");
    const event = deps.engagement.record({
      ...parsed.data,
      profileId: parsed.data.profileId ?? session.profileId ?? undefined,
      subject: parsed.data.subject ?? session.subject ?? undefined,
    });
    reply.code(201);
    return event;
  });

  /**
   * GET /api/engagement?weeks=N&profileId=… — aggregated quiet/resume
   * patterns (used by the parent view's engagement panel).
   */
  app.get("/api/engagement", async (request) => {
    const query = request.query as { weeks?: string; profileId?: string };
    const weeks = Math.max(1, Math.min(12, Number(query.weeks ?? "1") || 1));
    const since = new Date(Date.now() - weeks * 7 * 86_400_000).toISOString();
    return deps.engagement.summarize(since, query.profileId || undefined);
  });

  // ---------- Parent view (roadmap: weekly summary per student) ----------

  /**
   * GET /api/parent/summary?weeks=N — per-student weekly learning summary:
   * lessons, quiz accuracy, XP, streak, due flashcards, and engagement
   * patterns (quiet spells + resumes per subject).
   */
  app.get("/api/parent/summary", async (request) => {
    const query = request.query as { weeks?: string };
    const weeks = Math.max(1, Math.min(12, Number(query.weeks ?? "1") || 1));
    const since = new Date(Date.now() - weeks * 7 * 86_400_000).toISOString();

    const profiles = deps.profiles.list();
    const currentProfileId = deps.profiles.getCurrent();
    const rows: Array<{
      profileId: string | null;
      name: string;
      lessons: number;
      finished: number;
      quizCorrect: number;
      quizAsked: number;
      xp: number;
    }> = [];

    const summarize = (profileId: string | null, name: string) => {
      const sessions = deps.sessions
        .list(500, profileId ?? undefined)
        .filter((s) => s.createdAt >= since);
      const active = sessions.filter((s) => s.status !== "abandoned");
      rows.push({
        profileId,
        name,
        lessons: active.length,
        finished: sessions.filter((s) => s.status === "completed").length,
        quizCorrect: active.reduce((acc, s) => acc + s.quizScore[0], 0),
        quizAsked: active.reduce((acc, s) => acc + s.quizScore[1], 0),
        xp: active.reduce((acc, s) => acc + s.xp, 0),
      });
    };

    if (profiles.length === 0) {
      summarize(null, "Everyone (solo mode)");
    } else {
      for (const profile of profiles) summarize(profile.id, profile.name);
    }

    return {
      weeks,
      since,
      rows,
      stats: deps.studyStats.get(),
      dueCards: deps.srs.dueCount(currentProfileId ?? undefined),
      engagement: deps.engagement.summarize(since, currentProfileId ?? undefined),
    };
  });
}

function renderMarkdown(data: Awaited<ReturnType<typeof buildLessonExport>>): string {
  const lines: string[] = [];
  lines.push(`# ${data.title}`);
  lines.push("");
  lines.push(
    `**Subject:** ${data.session.subject} · **Level:** ${data.session.gradeLevel ?? "—"} · **XP earned:** ${data.xp} · **Quiz score:** ${data.quizScore[0]}/${data.quizScore[1]}`,
  );
  lines.push("");
  // Study journey (ADR-0007): streaks, badges, mastery.
  const badgeLabels: Record<string, string> = {
    first_correct: "🌟 First Win",
    streak_3: "🔥 On Fire (3 in a row)",
    streak_5: "⚡ Unstoppable (5 in a row)",
    quiz_5: "🎯 Quiz Regular (5 answered)",
    xp_100: "💯 Century (100 XP)",
    cards_10: "🃏 Card Shark (10 mastered)",
  };
  lines.push("## Study journey");
  lines.push("");
  lines.push(
    `- **Total XP:** ${data.stats.totalXp} · **Level:** ${Math.floor(data.stats.totalXp / 50) + 1}`,
  );
  lines.push(
    `- **Answer streak:** ${data.stats.answerStreak} (best ${data.stats.bestAnswerStreak}) · **Daily streak:** ${data.stats.dailyStreak} days (best ${data.stats.bestDailyStreak})`,
  );
  lines.push(`- **Hints taken this lesson:** ${data.hintsTaken}`);
  if (data.stats.badges.length > 0) {
    lines.push(
      `- **Badges:** ${data.stats.badges.map((b) => badgeLabels[b] ?? b).join(", ")}`,
    );
  }
  if (data.flashcards.some((c) => c.mastered)) {
    lines.push(
      `- **Flashcards mastered:** ${data.flashcards.filter((c) => c.mastered).length}/${data.flashcards.length}`,
    );
  }
  lines.push("");
  const notes = buildStudyNotes(data);
  lines.push("## Study notes");
  lines.push("");
  if (notes.problem) {
    lines.push(`**What you studied:** ${notes.problem}`);
    lines.push("");
  }
  if (notes.keyIdeas.length > 0) {
    lines.push("### Key ideas");
    lines.push("");
    for (const line of notes.keyIdeas) lines.push(`- ${line}`);
    lines.push("");
  }
  if (notes.explanation.length > 0) {
    lines.push("### Explained, step by step");
    lines.push("");
    for (const line of notes.explanation) lines.push(`- ${line}`);
    lines.push("");
  }
  if (notes.worked.length > 0) {
    lines.push("### Worked problem");
    lines.push("");
    for (const line of notes.worked) lines.push(`- ${line}`);
    lines.push("");
  }
  if (notes.images.length > 0) {
    lines.push("### Visuals");
    lines.push("");
    for (const image of notes.images) {
      lines.push(`![${image.label}](${image.url})`);
      lines.push("");
      lines.push(`*${image.label}*`);
      lines.push("");
    }
  }
  const noteSources = [...new Set(notes.images.map((i) => i.credit).filter(Boolean) as string[])];
  if (noteSources.length > 0) {
    lines.push(`_Image sources: ${noteSources.join("; ")}_`);
    lines.push("");
  }
  if (data.problem) {
    lines.push("## Study material");
    lines.push("");
    lines.push(data.problem);
    lines.push("");
  }
  if (data.boardLines.length > 0) {
    lines.push("## What was on the board");
    lines.push("");
    for (const line of data.boardLines) lines.push(`- ${line}`);
    lines.push("");
  }
  if (data.chalkLog.length > 0) {
    lines.push("## Chalk log (in order)");
    lines.push("");
    for (const entry of data.chalkLog) {
      if (entry.text) {
        lines.push(`- ${entry.actor === "tutor" ? "🧑‍🏫" : "🙋"} ${entry.type}: ${entry.text}`);
      }
    }
    lines.push("");
  }
  lines.push("## Conversation");
  lines.push("");
  for (const turn of data.transcript) {
    lines.push(`**${turn.role === "tutor" ? "Tutor" : "Student"}** (${turn.createdAt}):`);
    lines.push("");
    lines.push(turn.content);
    lines.push("");
  }
  if (data.quizResults.length > 0) {
    lines.push("## Quiz results");
    lines.push("");
    for (const q of data.quizResults) {
      lines.push(`- ${q.correct ? "✅" : "❌"} ${q.question} — ${q.feedback ?? ""}`);
    }
    lines.push("");
  }
  if (data.flashcards.length > 0) {
    lines.push("## Flashcards");
    lines.push("");
    for (const card of data.flashcards) {
      lines.push(`- ${card.mastered ? "✅" : "⬜"} **${card.front}** → ${card.back}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
