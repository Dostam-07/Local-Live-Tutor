/**
 * Interactive activity engine routes (Phase 20).
 *
 * One pipeline: plan -> author -> validate -> persist -> render -> submit ->
 * evaluate -> teach. Every value the learner sees is computed here or in the
 * shared evaluator; the model is only asked to teach, never to grade.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ACTIVITY_KINDS,
  DIFFICULTIES,
  adaptDifficulty,
  authorActivity,
  authorLabelActivity,
  bankEntryFor,
  evaluateActivity,
  followUps,
  nextHint,
  planActivity,
  revealSolution,
  validateActivitySpec,
  type ActivityEvaluation,
  type ActivitySpec,
  type ActivitySubmission,
  type Difficulty,
} from "@local-live-tutor/shared";

import { AppError, Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const kindSchema = z.enum(ACTIVITY_KINDS);
const difficultySchema = z.enum(DIFFICULTIES);

const generateBodySchema = z.object({
  kind: kindSchema.optional(),
  difficulty: difficultySchema.optional(),
  /** Practise this concept instead of the lesson's current one. */
  concept: z.string().min(1).max(160).optional(),
  /** Author without a session (used by the practice panel and the tests). */
  subject: z.string().min(1).max(60).optional(),
});

const submitBodySchema = z.object({
  matches: z.record(z.string().max(200)).optional(),
  cells: z.record(z.string().max(200)).optional(),
  labels: z.record(z.string().max(200)).optional(),
  order: z.array(z.string().max(120)).max(60).optional(),
  groups: z.record(z.string().max(200)).optional(),
  notes: z.string().max(2000).optional(),
});

const draftBodySchema = submitBodySchema;

/**
 * Pick the concept to practise.
 *
 * The lesson's own task is the most specific answer, but a plan task can be
 * narrower than the curated bank (or phrased as a worksheet instruction), so the
 * session title is a legitimate fallback. Only when nothing in the chain has an
 * authored activity does the request fail, and it says so.
 */
function resolveConcept(
  deps: AppDeps,
  sessionId: string | undefined,
  explicit?: string,
): { concept: string; subject?: string } | null {
  if (explicit) return { concept: explicit };
  if (!sessionId) return null;
  const session = deps.sessions.getById(sessionId);
  if (!session) return null;
  const snapshot = deps.lesson.snapshot(sessionId);
  const candidates = [
    snapshot.current?.concept,
    snapshot.current?.title,
    session.title,
  ]
    .map((value) => (value ?? "").trim())
    .filter((value) => value.length > 0);
  for (const candidate of candidates) {
    if (bankEntryFor(candidate, session.subject)) {
      return { concept: candidate, subject: session.subject };
    }
  }
  const first = candidates[0];
  return first ? { concept: first, subject: session.subject } : null;
}

/**
 * Evidence rules for activities: only a fully correct run counts as a
 * correct answer. A partial or wrong run records an attempt, which carries zero
 * weight, so finishing an activity badly can never raise mastery.
 */
function evidenceFor(evaluation: ActivityEvaluation): {
  kind: "correct_answer" | "attempt";
  correct: boolean;
} {
  if (evaluation.state === "correct") return { kind: "correct_answer", correct: true };
  return { kind: "attempt", correct: false };
}

export async function registerActivityRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  /**
   * POST /api/sessions/:id/activity-runs - generate the next activity for this
   * lesson. The format is chosen by planActivity from the concept and the
   * misconception history; the caller may request one.
   */
  app.post("/api/sessions/:id/activity-runs", async (request, reply) => {
    const { id: sessionId } = request.params as { id: string };
    const parsed = generateBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const session = deps.sessions.getById(sessionId);
    if (!session) throw Errors.notFound("Session");

    const resolved = resolveConcept(deps, sessionId, parsed.data.concept);
    if (!resolved) {
      throw new AppError(
        "validation_error",
        "This lesson has no concept to practise yet. Start the lesson first, then ask for an activity.",
        409,
      );
    }

    const profileId = session.profileId ?? deps.profiles.getCurrent() ?? "local";
    const history = deps.activityRuns
      .historyFor(profileId, resolved.concept, 4)
      .map((run) => ({
        state: (run.lastState ?? "incorrect") as ActivityEvaluation["state"],
        percent: run.lastPercent ?? 0,
      }));
    const base = (history.at(-1)?.state === "correct" ? "core" : undefined) as Difficulty | undefined;
    const adapted = adaptDifficulty(parsed.data.difficulty ?? base ?? "core", history);

    const context = {
      concept: resolved.concept,
      subject: resolved.subject ?? session.subject,
      difficulty: adapted.difficulty,
      // The objective comes from the concept bank: a lesson objective is prose
      // written for the plan, not a one-line statement of what to practise.
      misconception: deps.activityRuns.listBySession(sessionId).find((run) => run.concept === resolved.concept)
        ?.lastState === "incorrect"
        ? "confusion between the items in this set"
        : undefined,
      ...(parsed.data.kind ? { preferredKind: parsed.data.kind } : {}),
    };

    let spec: ActivitySpec | null = authorActivity(context);
    if (!spec && (parsed.data.kind === "label_diagram" || !parsed.data.kind)) {
      spec = authorLabelActivity(context);
    }
    if (!spec) {
      throw new AppError(
        "validation_error",
        `No interactive activity has been written for "${resolved.concept}" yet. Nothing was invented to fill the gap.`,
        422,
      );
    }

    const issues = validateActivitySpec(spec);
    if (issues.length > 0) {
      throw new AppError(
        "invalid_model_response",
        `The generated activity failed validation: ${issues[0]!.message}`,
        422,
      );
    }

    const run = deps.activityRuns.create({ spec, sessionId, profileId, reuseId: true });
    reply.status(201);
    return {
      activity: run.spec,
      run: {
        id: run.id,
        attempts: run.attempts,
        hintsShown: run.hintsShown,
        draft: run.draft,
        state: run.lastState ?? null,
        revealed: run.revealed,
      },
      plan: {
        kind: spec.kind,
        difficulty: spec.difficulty,
        reason: planActivity(context)?.reason ?? "",
        adaptation: adapted.reason,
      },
    };
  });

  /** POST /api/activities/author - author without a session (practice panel). */
  app.post("/api/activities/author", async (request, reply) => {
    const parsed = generateBodySchema
      .extend({
        concept: z.string().min(1).max(160),
        subject: z.string().min(1).max(60),
      })
      .safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const context = {
      concept: parsed.data.concept,
      subject: parsed.data.subject,
      difficulty: parsed.data.difficulty ?? ("core" as Difficulty),
      ...(parsed.data.kind ? { preferredKind: parsed.data.kind } : {}),
    };
    let spec: ActivitySpec | null = authorActivity(context);
    if (!spec && (parsed.data.kind === "label_diagram" || !parsed.data.kind)) {
      spec = authorLabelActivity(context);
    }
    if (!spec) {
      throw new AppError(
        "validation_error",
        `No interactive activity has been written for "${parsed.data.concept}" yet.`,
        404,
      );
    }
    const issues = validateActivitySpec(spec);
    if (issues.length > 0) throw Errors.validation(issues[0]!.message);
    reply.status(201);
    return { activity: spec, plan: planActivity(context) };
  });

  /** GET /api/sessions/:id/activity-runs - resume list for this lesson. */
  app.get("/api/sessions/:id/activity-runs", async (request) => {
    const { id: sessionId } = request.params as { id: string };
    if (!deps.sessions.getById(sessionId)) throw Errors.notFound("Session");
    return {
      activities: deps.activityRuns.listBySession(sessionId).map((run) => ({
        id: run.id,
        kind: run.kind,
        concept: run.concept,
        difficulty: run.difficulty,
        state: run.lastState ?? null,
        percent: run.lastPercent ?? null,
        attempts: run.attempts,
        hintsShown: run.hintsShown,
        revealed: run.revealed,
        draft: run.draft,
        activity: run.spec,
        updatedAt: run.updatedAt,
      })),
    };
  });

  /** The concepts with authored activities, for the practice picker. */
  app.get("/api/activities/catalog", async () => {
    const concepts = [
      "fractions",
      "angles",
      "photosynthesis",
      "plant cell",
      "water cycle",
      "parts of speech",
      "capitals",
    ];
    return {
      concepts: concepts.flatMap((concept) => {
        const entry = bankEntryFor(concept);
        return entry ? [{ concept, subject: entry.subject, objective: entry.objective }] : [];
      }),
    };
  });

  app.get("/api/activities/:id", async (request) => {
    const { id } = request.params as { id: string };
    const run = deps.activityRuns.get(id);
    if (!run) throw Errors.notFound("Activity");
    return {
      activity: run.spec,
      run: {
        id: run.id,
        sessionId: run.sessionId,
        attempts: run.attempts,
        hintsShown: run.hintsShown,
        draft: run.draft,
        state: run.lastState ?? null,
        percent: run.lastPercent ?? null,
        revealed: run.revealed,
      },
    };
  });

  /** PATCH /api/activities/:id - save work in progress (resume support). */
  app.patch("/api/activities/:id", async (request) => {
    const { id } = request.params as { id: string };
    const parsed = draftBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const run = deps.activityRuns.saveDraft(id, parsed.data as ActivitySubmission);
    if (!run) throw Errors.notFound("Activity");
    return { ok: true, updatedAt: run.updatedAt };
  });

  /**
   * POST /api/activities/:id/submit - grade, persist, and pass evidence to the
   * learner model. Rounds: attempt count comes from the stored run, so the same
   * submission twice is two attempts, not two successes.
   */
  app.post("/api/activities/:id/submit", async (request) => {
    const { id } = request.params as { id: string };
    const parsed = submitBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const run = deps.activityRuns.get(id);
    if (!run) throw Errors.notFound("Activity");

    const evaluation = evaluateActivity(run.spec, parsed.data as ActivitySubmission, {
      attempt: run.attempts + 1,
    });
    const saved = deps.activityRuns.recordSubmission(id, evaluation);

    // Learner evidence: only a clean run is a correct answer; anything else is a
    // zero-weight attempt, so a wrong activity cannot raise mastery.
    const session = deps.sessions.getById(run.sessionId);
    const profileId = run.profileId ?? session?.profileId ?? deps.profiles.getCurrent() ?? "local";
    // The evidence ledger keys on the concept ROW id, so the concept has to
    // exist first; otherwise the write is orphaned and the learner model learns
    // nothing from a completed activity.
    const concept = deps.learner.ensureConcept(run.concept, session?.subject);
    const evidence = evidenceFor(evaluation);
    deps.learner.recordEvidence({
      profileId,
      conceptId: concept.id,
      sessionId: run.sessionId,
      kind: evidence.kind,
      correct: evidence.correct,
      detail: `${run.spec.kind} activity: ${evaluation.state} (${evaluation.points}/${evaluation.total})`,
    });
    for (const misconception of evaluation.misconceptions) {
      deps.learner.recordMisconception(
        profileId,
        concept.id,
        {
          rule: misconception.summary,
          concept: concept.name,
          source: "deterministic",
        },
        run.sessionId,
      );
    }

    return {
      evaluation,
      followUps: followUps(run.spec, evaluation),
      attempts: saved?.attempts ?? run.attempts + 1,
      progress:
        deps.learner
          .snapshot(profileId)
          .concepts.find((entry) => entry.concept.id === concept.id)?.state ?? null,
    };
  });

  /** POST /api/activities/:id/hint - next rung of the ladder, counted. */
  app.post("/api/activities/:id/hint", async (request) => {
    const { id } = request.params as { id: string };
    const run = deps.activityRuns.get(id);
    if (!run) throw Errors.notFound("Activity");
    const evaluation = evaluateActivity(run.spec, run.draft, { attempt: run.attempts + 1 });
    const text = nextHint(run.spec, run.hintsShown, evaluation);
    const saved = deps.activityRuns.recordHint(id);
    return { hint: text, hintsShown: saved?.hintsShown ?? run.hintsShown + 1 };
  });

  /** POST /api/activities/:id/reveal - show the mapping, once, on request. */
  app.post("/api/activities/:id/reveal", async (request) => {
    const { id } = request.params as { id: string };
    const run = deps.activityRuns.get(id);
    if (!run) throw Errors.notFound("Activity");
    const saved = deps.activityRuns.markRevealed(id);
    return { solution: revealSolution(run.spec), revealed: saved?.revealed ?? true };
  });
}
