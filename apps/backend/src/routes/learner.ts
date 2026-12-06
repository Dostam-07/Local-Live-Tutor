/**
 * Learner model routes (Phase 4).
 *
 * `GET /api/learner` returns the evidence-backed mastery view. It is the source
 * of truth for progress UI; XP stays motivational and never marks a concept
 * mastered.
 */
import type { FastifyInstance } from "fastify";

import {
  confidenceCalibration,
  diagnoseRootCause,
  prerequisitesOf,
  retentionEstimate,
} from "@local-live-tutor/shared";

import { Errors } from "../errors.js";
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

  /**
   * Phase 12: the prerequisite picture for the concepts this learner is working
   * on. Evidence only: a prerequisite the learner never touched is reported as
   * "unknown", never as a gap.
   */
  app.get("/api/learner/graph", async (request) => {
    const query = request.query as { profileId?: string; concept?: string };
    const profileId = query.profileId ?? deps.profiles.getCurrent() ?? "local";
    const states = deps.learner.views(profileId);
    const snapshot = deps.learner.snapshot(profileId);
    const focus = query.concept
      ? [query.concept]
      : snapshot.concepts.map((entry) => entry.concept.name);

    const chains = focus.map((concept) => {
      const prerequisites = prerequisitesOf(concept).map((hit) => {
        const state = states.find(
          (candidate) => candidate.name.trim().toLowerCase() === hit.concept.trim().toLowerCase(),
        );
        return {
          concept: hit.concept,
          depth: hit.depth,
          strength: hit.strength,
          level: state?.level ?? "unseen",
          hasEvidence: Boolean(state && state.evidenceKinds.length > 0),
          retention: retentionEstimate(state),
        };
      });
      const rootCause = diagnoseRootCause({ concept, states });
      return { concept, prerequisites, rootCause };
    });

    const calibration = snapshot.concepts.map((entry) => ({
      concept: entry.concept.name,
      ...confidenceCalibration({
        claims: entry.state.claims ?? 0,
        demonstrated:
          entry.state.evidenceKinds.filter((kind) => kind === "reasoning" || kind === "teach_back")
            .length + entry.state.evidenceKinds.filter((kind) => kind === "transfer").length,
        correctCount: entry.state.correctCount,
        attemptCount: entry.state.attemptCount,
      }),
    }));

    return { profileId, chains, calibration };
  });

  /**
   * Phase 12: forget this learner's history. Deliberately explicit: the caller
   * must pass confirm=true, so a stray request cannot erase a learner's record.
   */
  app.delete("/api/learner/history", async (request) => {
    const query = request.query as { profileId?: string; confirm?: string };
    if (query.confirm !== "true") {
      throw Errors.validation({ confirm: "pass confirm=true to delete the learning history" });
    }
    const profileId = query.profileId ?? deps.profiles.getCurrent() ?? "local";
    const removed = deps.learner.reset(profileId);
    return { profileId, removedEvidence: removed, learner: deps.learner.snapshot(profileId) };
  });
}
