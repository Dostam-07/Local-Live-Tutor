/**
 * Coaching routes: writing analysis, interactive exercise scoring, and the
 * quality checklist.
 *
 * All three are pure functions from `@local-live-tutor/shared`. They live behind
 * routes so the browser panel, the tutoring pipeline and any future client read
 * exactly the same rules, and so a session can ask for them without shipping a
 * second copy of the logic.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import {
  analyzeWriting,
  BUILT_IN_EXERCISES,
  compareRevisions,
  evaluateTutorResponseQuality,
  findRewriteLeak,
  getBuiltInExercise,
  QUALITY_CHECKLIST,
  scoreExercise,
  type Exercise,
  type ExerciseSubmission,
} from "@local-live-tutor/shared";

import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const focusSchema = z.enum(["all", "clarity", "structure", "grammar", "evidence"]);
const gradeLevelSchema = z.enum(["elementary", "middle_school", "high_school", "college"]);

const analyzeWritingSchema = z.object({
  text: z.string().min(1).max(20000),
  focus: focusSchema.optional(),
  gradeLevel: gradeLevelSchema.optional(),
  maxFindings: z.number().int().min(1).max(20).optional(),
});

const revisionSchema = z.object({
  before: z.string().min(1).max(20000),
  after: z.string().min(1).max(20000),
});

const submissionSchema = z.object({
  placements: z.record(z.string()).optional(),
  values: z.record(z.number()).optional(),
  taskAnswers: z.record(z.number()).optional(),
  choices: z.record(z.string()).optional(),
});

const scoreBodySchema = z.object({
  exerciseId: z.string().min(1).max(120),
  submission: submissionSchema.default({}),
});

const exerciseBodySchema = z.object({
  exercise: z.record(z.unknown()),
  submission: submissionSchema.default({}),
});

const evaluateBodySchema = z.object({
  response: z.record(z.unknown()),
  maxHintLevel: z.number().int().min(0).max(5).optional(),
  previousHintLevel: z.number().int().min(0).max(5).optional(),
  pendingQuizQuestion: z.string().max(600).optional(),
  studentAskedDirectly: z.boolean().optional(),
  boardOps: z
    .array(z.object({ type: z.string(), payload: z.record(z.unknown()) }))
    .max(200)
    .optional(),
});

export async function registerCoachingRoutes(
  app: FastifyInstance,
  _deps: AppDeps,
): Promise<void> {
  /**
   * POST /api/writing/analyze
   * Diagnose a draft. The response contains explanations, guiding questions and
   * revision moves. It never contains replacement prose.
   */
  app.post("/api/writing/analyze", async (request) => {
    const parsed = analyzeWritingSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const analysis = analyzeWriting(parsed.data.text, {
      focus: parsed.data.focus,
      gradeLevel: parsed.data.gradeLevel,
      maxFindings: parsed.data.maxFindings,
    });
    const leak = findRewriteLeak(analysis);
    if (leak) {
      // Unreachable by construction; kept as a guard so a future change to the
      // analyser cannot silently start handing students rewritten text.
      throw Errors.validation(`Writing analysis tried to return rewritten text at ${leak}.`);
    }
    return { analysis };
  });

  /**
   * POST /api/writing/revision
   * Compare two drafts of the student's OWN work and report what changed.
   */
  app.post("/api/writing/revision", async (request) => {
    const parsed = revisionSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    return { comparison: compareRevisions(parsed.data.before, parsed.data.after) };
  });

  /**
   * GET /api/writing/prompt
   * The coach prompt block, so the UI can show exactly what rule is in force.
   */
  app.get("/api/writing/prompt", async () => {
    const { isWritingAssistanceRequest, WRITING_COACH_PROMPT } = await import(
      "@local-live-tutor/shared"
    );
    return {
      prompt: WRITING_COACH_PROMPT,
      detectsRequest: [
        "Review my essay",
        "How can I improve this paragraph?",
        "Give me feedback on my writing",
      ].map((sample) => ({ sample, detected: isWritingAssistanceRequest(sample) })),
    };
  });

  /** GET /api/exercises — the built-in catalog. */
  app.get("/api/exercises", async () => ({ exercises: BUILT_IN_EXERCISES }));

  /** GET /api/exercises/:id — one exercise by id. */
  app.get("/api/exercises/:id", async (request) => {
    const { id } = request.params as { id: string };
    const exercise = getBuiltInExercise(id);
    if (!exercise) throw Errors.notFound("Exercise");
    return { exercise };
  });

  /**
   * POST /api/exercises/score — score a submission against a catalog exercise.
   * Deterministic: the same submission always scores the same.
   */
  app.post("/api/exercises/score", async (request) => {
    const parsed = scoreBodySchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const exercise = getBuiltInExercise(parsed.data.exerciseId);
    if (!exercise) throw Errors.notFound("Exercise");
    const score = scoreExercise(exercise, parsed.data.submission as ExerciseSubmission);
    return { score };
  });

  /**
   * POST /api/exercises/score-custom — score a submission against an exercise
   * definition supplied by the caller. Used by generated exercises; the shape
   * is validated by the scorer's switch, and unknown kinds are rejected.
   */
  app.post("/api/exercises/score-custom", async (request) => {
    const parsed = exerciseBodySchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const exercise = parsed.data.exercise as unknown as Exercise;
    if (!["label_diagram", "manipulate_math", "scenario"].includes(exercise.kind)) {
      throw Errors.validation("Unknown exercise kind.");
    }
    try {
      const score = scoreExercise(exercise, parsed.data.submission as ExerciseSubmission);
      return { score };
    } catch {
      throw Errors.validation("That exercise definition could not be scored.");
    }
  });

  /** GET /api/quality/checklist — the ten rules, for the UI and for tests. */
  app.get("/api/quality/checklist", async () => ({ checklist: QUALITY_CHECKLIST }));

  /**
   * POST /api/quality/evaluate — run the gate against a candidate response.
   * Pure and side-effect free: it does not call a model and does not persist.
   */
  app.post("/api/quality/evaluate", async (request) => {
    const parsed = evaluateBodySchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const report = evaluateTutorResponseQuality({
      response: parsed.data.response,
      maxHintLevel: parsed.data.maxHintLevel,
      previousHintLevel: parsed.data.previousHintLevel,
      pendingQuizQuestion: parsed.data.pendingQuizQuestion,
      studentAskedDirectly: parsed.data.studentAskedDirectly,
      boardOps: parsed.data.boardOps,
    });
    return { report };
  });
}
