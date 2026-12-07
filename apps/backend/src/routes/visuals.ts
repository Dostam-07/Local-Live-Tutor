/**
 * Visual Intelligence routes (Phase 21).
 *
 * The teaching side of the visual engine: decide the medium, put it on the board,
 * and let the tutor move the scene while it talks.
 *
 * Safety: the client and the model only ever name an asset id and one of the
 * fifteen validated scene actions. Every action is parsed, checked against the
 * scene's real component ids, applied to the shared reducer, and only then
 * appended to the append-only board log. A rejected action is reported with the
 * reason; nothing is silently ignored and nothing executes.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  ASSET_REGISTRY,
  ILLUSTRATION_IDS,
  SIMULATION_IDS,
  applySceneAction,
  auditPlanAssets,
  checkRelevance,
  evaluateVisualQuality,
  illustrationById,
  initialSceneState,
  knownSceneIds,
  planVisual,
  sceneById,
  sceneLegend,
  sceneSummary,
  validateVisualPlan,
  visualFitsLesson,
  type SceneAction,
  type SceneSpec,
  type SceneState,
  parseSceneAction,
  VISUAL_PACKS,
} from "@local-live-tutor/shared";

import { AppError, Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

const levelSchema = z.enum(["eli5", "beginner", "school", "exam", "advanced"]);
const goalSchema = z.enum(["recognise", "understand", "practise", "explore", "compare"]);
const kindSchema = z.enum(["illustration", "model3d", "scene3d", "simulation", "chart"]);

const planBodySchema = z.object({
  concept: z.string().min(1).max(200),
  level: levelSchema.optional(),
  goal: goalSchema.optional(),
  compact: z.boolean().optional(),
  no3d: z.boolean().optional(),
  wantsInteraction: z.boolean().optional(),
});

const createBodySchema = planBodySchema.partial().extend({
  concept: z.string().min(1).max(200).optional(),
  kind: kindSchema.optional(),
  id: z.string().min(1).max(64).optional(),
});

const actionsBodySchema = z.object({
  actions: z.array(z.object({ type: z.string().min(1).max(40), payload: z.record(z.unknown()).optional() })).min(1).max(24),
});

function resolveConcept(deps: AppDeps, sessionId: string): string {
  const session = deps.sessions.getById(sessionId);
  if (!session) throw Errors.notFound("Session");
  const snapshot = deps.lesson.snapshot(sessionId);
  return [snapshot.current?.concept, snapshot.current?.title, session.title, ""]
    .map((value) => (value ?? "").trim())
    .find((value) => value.length > 0) ?? "";
}

/** Which library a piece comes from, so a stray id cannot be rendered. */
function assetExists(id: string): boolean {
  return (
    (ILLUSTRATION_IDS as readonly string[]).includes(id) ||
    knownSceneIds().includes(id) ||
    (SIMULATION_IDS as readonly string[]).includes(id) ||
    id === "quadratic"
  );
}

/** Replay the board's visual actions to the current scene state. */
export function replayScene(
  spec: SceneSpec,
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>,
  objectId: string,
): SceneState {
  let state = initialSceneState(spec);
  for (const op of ops) {
    if (op.type !== "visual_action") continue;
    if (String(op.payload.targetObjectId) !== objectId) continue;
    const parsed = parseSceneAction(op.payload.action);
    if (!parsed.ok) continue;
    const result = applySceneAction(spec, state, parsed.action);
    if (!result.rejected) state = result.state;
  }
  return state;
}

export async function registerVisualRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  /** Everything the visual library can teach with; used by the picker and tests. */
  app.get("/api/visuals/catalog", async () => ({
    packs: VISUAL_PACKS.map((pack) => ({
      concept: pack.concept,
      aliases: pack.aliases,
      subject: pack.subject,
      assets: pack.assets.map((asset) => ({ medium: asset.medium, id: asset.id, label: asset.label })),
      teachingPoint: pack.teachingPoint,
    })),
    scenes: knownSceneIds(),
    illustrations: [...ILLUSTRATION_IDS],
    simulations: [...SIMULATION_IDS],
    assets: ASSET_REGISTRY.length,
  }));

  /** Plan only: what would teach this concept, and why. */
  app.post("/api/visuals/plan", async (request, reply) => {
    const parsed = planBodySchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const plan = planVisual({
      concept: parsed.data.concept,
      level: parsed.data.level,
      goal: parsed.data.goal,
      compact: parsed.data.compact,
      no3d: parsed.data.no3d,
      wantsInteraction: parsed.data.wantsInteraction,
    });
    const issues = [...validateVisualPlan(plan), ...auditPlanAssets(plan)];
    if (plan.missing) {
      reply.status(422);
      return {
        plan,
        issues,
        message: "No visual has been authored for that concept yet. Nothing was invented to fill the gap.",
      };
    }
    return { plan, issues };
  });

  /**
   * Put a visual on the board.
   *
   * With no `id`, the planner chooses. With an `id`, the caller has picked a
   * specific piece (the picker in the UI, or a tutor that knows what it wants) and
   * the asset has to exist in the library.
   */
  app.post("/api/sessions/:id/visuals", async (request, reply) => {
    const { id: sessionId } = request.params as { id: string };
    if (!deps.sessions.getById(sessionId)) throw Errors.notFound("Session");
    const parsed = createBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const concept = parsed.data.concept ?? resolveConcept(deps, sessionId);
    if (!concept) throw Errors.validation("A concept is required to choose a visual.");

    let kind: "illustration" | "model3d" | "scene3d" | "simulation" | "chart" | undefined = parsed.data.kind;
    let assetId = parsed.data.id;
    let why: string | undefined;
    let plan = planVisual({
      concept,
      level: parsed.data.level,
      goal: parsed.data.goal,
      compact: parsed.data.compact,
      no3d: parsed.data.no3d,
      wantsInteraction: parsed.data.wantsInteraction,
    });

    if (assetId) {
      if (!assetExists(assetId)) {
        throw Errors.validation(`There is no visual asset called "${assetId}".`);
      }
      // Relevance, enforced: a visual that is not about this lesson is refused
      // here rather than shown and explained away.
      const lessonText = [concept, deps.lesson.snapshot(sessionId).current?.title ?? "", deps.sessions.getById(sessionId)?.title ?? ""].join(" ");
      const fit = visualFitsLesson(assetId, lessonText);
      if (!fit.fits) {
        reply.status(422);
        return { plan, message: `That visual does not belong to this lesson. ${fit.why}.` };
      }
      why = fit.why;
      // An explicit id chooses the piece; the plan still explains the concept.
      const planned = plan.pieces.find((piece) => piece.id === assetId)?.medium;
      kind = kind ?? (asBoardKind(planned) ?? guessKind(assetId));
      // A medium outside the five board visual kinds (a photograph, a flowchart)
      // still renders: the renderer dispatches on the asset, not on this label.
      why = plan.pieces.find((piece) => piece.id === assetId)?.why ?? "chosen by the learner";
    } else {
      if (plan.missing) {
        reply.status(422);
        return {
          plan,
          message: "No visual has been authored for that concept yet. Nothing was invented to fill the gap.",
        };
      }
      const first = plan.pieces[0]!;
      assetId = first.id;
      kind = asBoardKind(first.medium) ?? guessKind(first.id);
      why = first.why;
    }

    const objectId = `visual-${assetId}-${Math.random().toString(36).slice(2, 6)}`;
    const payload: Record<string, unknown> = {
      objectId,
      kind,
      id: assetId,
      title: illustrationById(assetId)?.title ?? sceneById(assetId)?.title ?? plan.concept,
      caption: illustrationById(assetId)?.caption ?? sceneById(assetId)?.caption,
      why,
    };
    const { ack } = deps.ops.applyTransaction(sessionId, {
      summary: `visual: ${assetId}`,
      operations: [
        {
          objectId,
          actor: "tutor",
          type: "create_visual",
          payload,
        },
      ],
    });
    if (!ack.ok) throw Errors.validation(ack.message ?? "The visual could not be placed on the board.");

    reply.status(201);
    return {
      plan,
      asset: { id: assetId, kind, objectId, why },
      scene: kind === "model3d" || kind === "scene3d" ? sceneById(assetId) ?? null : null,
      revision: deps.ops.getSnapshot(sessionId).revision,
    };
  });

  /** The tutor (or the learner) moves the scene. */
  app.post("/api/sessions/:id/visuals/:objectId/actions", async (request, reply) => {
    const { id: sessionId, objectId } = request.params as { id: string; objectId: string };
    if (!deps.sessions.getById(sessionId)) throw Errors.notFound("Session");
    const parsed = actionsBodySchema.safeParse(request.body ?? {});
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());

    const ops = deps.ops.listBySession(sessionId);
    const create = ops.find(
      (op) => op.type === "create_visual" && String((op.payload as Record<string, unknown>).objectId) === objectId,
    );
    if (!create) throw Errors.notFound("Visual");
    const assetId = String((create.payload as Record<string, unknown>).id ?? "");
    const spec = sceneById(assetId);
    if (!spec) {
      throw new AppError(
        "validation_error",
        `"${assetId}" is a picture, not a scene: it has no components to act on.`,
        422,
      );
    }

    let state = replayScene(spec, ops, objectId);
    const accepted: SceneAction[] = [];
    const rejected: Array<{ type: string; reason: string }> = [];
    for (const raw of parsed.data.actions) {
      const action = parseSceneAction(raw);
      if (!action.ok) {
        rejected.push({ type: raw.type, reason: action.issues.join("; ") });
        continue;
      }
      const result = applySceneAction(spec, state, action.action);
      if (result.rejected) {
        rejected.push({ type: action.action.type, reason: result.rejected });
        continue;
      }
      state = result.state;
      accepted.push(action.action);
    }

    if (accepted.length > 0) {
      const { ack } = deps.ops.applyTransaction(sessionId, {
        summary: `scene: ${accepted.map((action) => action.type).join(", ")}`,
        operations: accepted.map((action, index) => ({
          objectId: `${objectId}-action-${Date.now()}-${index}`,
          actor: "tutor" as const,
          type: "visual_action" as const,
          payload: { targetObjectId: objectId, action },
        })),
      });
      if (!ack.ok) throw Errors.validation(ack.message ?? "The scene action could not be recorded.");
    }

    if (accepted.length === 0) {
      reply.status(422);
      return { accepted: [], rejected, state, summary: sceneSummary(spec, state) };
    }
    return {
      accepted: accepted.map((action) => action.type),
      rejected,
      state,
      summary: sceneSummary(spec, state),
      legend: sceneLegend(spec),
      revision: deps.ops.getSnapshot(sessionId).revision,
    };
  });

  /** The scene, its state and its honest caption. */
  app.get("/api/sessions/:id/visuals/:objectId", async (request) => {
    const { id: sessionId, objectId } = request.params as { id: string; objectId: string };
    if (!deps.sessions.getById(sessionId)) throw Errors.notFound("Session");
    const ops = deps.ops.listBySession(sessionId);
    const create = ops.find(
      (op) => op.type === "create_visual" && String((op.payload as Record<string, unknown>).objectId) === objectId,
    );
    if (!create) throw Errors.notFound("Visual");
    const assetId = String((create.payload as Record<string, unknown>).id ?? "");
    const spec = sceneById(assetId);
    if (spec) {
      return {
        kind: "scene",
        spec,
        state: replayScene(spec, ops, objectId),
        summary: sceneSummary(spec, replayScene(spec, ops, objectId)),
      };
    }
    const illustration = illustrationById(assetId);
    if (illustration) return { kind: "illustration", illustration };
    return { kind: "other", id: assetId };
  });

  /**
   * The quality gate, fed with measured inputs.
   *
   * The client posts what it actually observed (label collisions, overlaps, frame
   * rate, rendered pieces). Anything it did not observe is reported as
   * "not measured" rather than passed.
   */
  app.post("/api/visuals/quality", async (request, reply) => {
    const parsed = z
      .object({
        subject: z.string().min(1).max(120),
        blockOverlaps: z.number().int().min(0).optional(),
        clippedShapes: z.number().int().min(0).optional(),
        labelCollisions: z.number().int().min(0).optional(),
        smallestLabelPx: z.number().min(0).optional(),
        widthShare: z.number().min(0).max(1).optional(),
        interactiveByPointer: z.boolean().optional(),
        interactiveByKeyboard: z.boolean().optional(),
        firstFrameMs: z.number().min(0).optional(),
        framesPerSecond: z.number().min(0).optional(),
        relevanceFailures: z.number().int().min(0).optional(),
        piecesExpected: z.number().int().min(0).optional(),
        piecesRendered: z.number().int().min(0).optional(),
        validationIssues: z.number().int().min(0).optional(),
      })
      .safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const report = evaluateVisualQuality(parsed.data);
    if (!report.passed) reply.status(422);
    return report;
  });

  /** Relevance of a specific asset to a specific concept. */
  app.get("/api/visuals/relevance", async (request) => {
    const query = request.query as { asset?: string; concept?: string };
    const asset = ASSET_REGISTRY.find((entry) => entry.id === query.asset);
    if (!asset) throw Errors.notFound("Asset");
    return checkRelevance(asset, query.concept ?? "");
  });
}

/** Map a planner medium onto one of the five board visual kinds. */
function asBoardKind(medium: string | undefined): "illustration" | "model3d" | "scene3d" | "simulation" | "chart" | undefined {
  if (medium === "diagram" || medium === "vector" || medium === "infographic" || medium === "flowchart" || medium === "animation") {
    return "illustration";
  }
  if (medium === "photograph") return "illustration";
  if (medium === "model3d" || medium === "scene3d" || medium === "simulation" || medium === "chart" || medium === "illustration" || medium === "lab") {
    return medium === "lab" ? "simulation" : medium;
  }
  return undefined;
}

function guessKind(assetId: string): "illustration" | "model3d" | "scene3d" | "simulation" | "chart" {
  if ((SIMULATION_IDS as readonly string[]).includes(assetId)) return "simulation";
  if (assetId === "quadratic") return "chart";
  const scene = sceneById(assetId);
  if (scene) return assetId === "solar-system-3d" ? "scene3d" : "model3d";
  return "illustration";
}
