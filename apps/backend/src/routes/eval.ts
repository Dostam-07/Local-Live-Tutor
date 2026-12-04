/**
 * Evaluation & Human A/B Study Routes (Phase 5).
 * Records real human participant Likert ratings for Condition A vs Condition B
 * and computes aggregate summaries without synthetic participants.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Errors } from "../errors.js";
import { abStudyRatings } from "../db/schema.js";
import type { Db } from "../db/client.js";
import type { AppDeps } from "./index.js";

const likert = z.number().int().min(1).max(5);

const abRatingInputSchema = z.object({
  participantId: z.string().min(1).max(64),
  sessionId: z.string().max(64).optional(),
  condition: z.enum(["A_baseline", "B_live_runtime"]),
  naturalness: likert,
  responsiveness: likert,
  interruptionHandling: likert,
  blackboardUsefulness: likert,
  speechQuality: likert,
  timing: likert,
  preferredCondition: z.enum(["A_baseline", "B_live_runtime", "no_preference"]).optional(),
  notes: z.string().max(2000).optional(),
});

function summarizeCondition(rows: Array<typeof abStudyRatings.$inferSelect>) {
  if (rows.length === 0) {
    return {
      count: 0,
      means: {
        naturalness: null,
        responsiveness: null,
        interruptionHandling: null,
        blackboardUsefulness: null,
        speechQuality: null,
        timing: null,
      },
    };
  }
  const avg = (pick: (r: typeof abStudyRatings.$inferSelect) => number) =>
    Math.round((rows.reduce((s, r) => s + pick(r), 0) / rows.length) * 100) / 100;
  return {
    count: rows.length,
    means: {
      naturalness: avg((r) => r.naturalness),
      responsiveness: avg((r) => r.responsiveness),
      interruptionHandling: avg((r) => r.interruptionHandling),
      blackboardUsefulness: avg((r) => r.blackboardUsefulness),
      speechQuality: avg((r) => r.speechQuality),
      timing: avg((r) => r.timing),
    },
  };
}

export async function registerEvalRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  const db: Db = deps.db;

  app.post("/api/eval/ab-study", async (request, reply) => {
    const parsed = abRatingInputSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());
    const row = {
      id: crypto.randomUUID(),
      participantId: parsed.data.participantId,
      sessionId: parsed.data.sessionId ?? null,
      condition: parsed.data.condition,
      naturalness: parsed.data.naturalness,
      responsiveness: parsed.data.responsiveness,
      interruptionHandling: parsed.data.interruptionHandling,
      blackboardUsefulness: parsed.data.blackboardUsefulness,
      speechQuality: parsed.data.speechQuality,
      timing: parsed.data.timing,
      preferredCondition: parsed.data.preferredCondition ?? null,
      notes: parsed.data.notes ?? null,
      createdAt: new Date().toISOString(),
    };
    db.insert(abStudyRatings).values(row).run();
    reply.status(201).send(row);
    return reply;
  });

  app.get("/api/eval/ab-study/summary", async () => {
    const all = db.select().from(abStudyRatings).all();
    const condA = all.filter((r) => r.condition === "A_baseline");
    const condB = all.filter((r) => r.condition === "B_live_runtime");
    const participants = new Set(all.map((r) => r.participantId)).size;
    const prefB = all.filter((r) => r.preferredCondition === "B_live_runtime").length;
    const prefA = all.filter((r) => r.preferredCondition === "A_baseline").length;
    const prefTotal = all.filter((r) => r.preferredCondition !== null).length;
    return {
      totalRatings: all.length,
      uniqueParticipants: participants,
      conditions: {
        A_baseline: summarizeCondition(condA),
        B_live_runtime: summarizeCondition(condB),
      },
      preference: {
        totalResponses: prefTotal,
        preferA: prefA,
        preferB: prefB,
        preferBRate: prefTotal > 0 ? Math.round((prefB / prefTotal) * 1000) / 1000 : null,
      },
    };
  });
}
