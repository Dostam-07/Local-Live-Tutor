/**
 * Learner model routes (Phase 4).
 *
 * `GET /api/learner` returns the evidence-backed mastery view. It is the source
 * of truth for progress UI; XP stays motivational and never marks a concept
 * mastered.
 */
import type { FastifyInstance } from "fastify";

import type { AppDeps } from "./index.js";

export async function registerLearnerRoutes(app: FastifyInstance, deps: AppDeps) {
  app.get("/api/learner", async (request) => {
    const query = request.query as { profileId?: string; sessionId?: string };
    const session = query.sessionId ? deps.sessions.getById(query.sessionId) : undefined;
    const profileId =
      query.profileId ?? session?.profileId ?? deps.profiles.getCurrent() ?? "local";
    return { profileId, learner: deps.learner.snapshot(profileId) };
  });

  app.get("/api/sessions/:id/learner", async (request) => {
    const { id } = request.params as { id: string };
    const session = deps.sessions.getById(id);
    if (!session) return { concepts: [], summary: null };
    const profileId = session.profileId ?? deps.profiles.getCurrent() ?? "local";
    const snapshot = deps.learner.snapshot(profileId);
    const lesson = deps.lesson.snapshot(id);
    const relevant = new Set(
      lesson.tasks
        .map((task) => task.concept ?? task.title)
        .filter(Boolean)
        .map((name) => name.toLowerCase()),
    );
    return {
      profileId,
      learner: {
        ...snapshot,
        concepts: snapshot.concepts.filter((entry) =>
          relevant.has(entry.concept.name.toLowerCase()),
        ),
      },
    };
  });
}
