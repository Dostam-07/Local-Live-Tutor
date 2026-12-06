/**
 * Fastify application factory (PRD §6.2 backend responsibilities).
 * Owns provider calls, validation, sessions, safety, and key secrecy.
 */
import Fastify from "fastify";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";

import { loadEnv } from "./config/env.js";
import { createDb } from "./db/client.js";
import { MessageRepo, SessionRepo } from "./db/repos/session.js";
import { QuizRepo } from "./db/repos/quiz.js";
import { ProfileRepo } from "./db/repos/profiles.js";
import { SettingsRepo } from "./db/repos/settings.js";
import { StudyStatsRepo } from "./db/repos/studyStats.js";
import { SrsRepo } from "./db/repos/srs.js";
import { WhiteboardRepo } from "./db/repos/whiteboard.js";
import { registerErrorHandler } from "./errors.js";
import { ProviderRegistry } from "./services/llm/registry.js";
import { EngagementRepo } from "./db/repos/engagement.js";
import { PreferencesRepo } from "./db/repos/preferences.js";
<<<<<<< HEAD
import { ActivityProgressRepo } from "./db/repos/activities.js";
import { LessonRepo } from "./db/repos/lesson.js";
import { LearnerRepo } from "./db/repos/learner.js";
import { DocumentCache } from "./services/documents/documentCache.js";
import { LessonOrchestrator } from "./services/tutoring/orchestrator.js";
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
import { TutoringService } from "./services/tutoring/tutoring.js";
import { FeedbackInterpreter } from "./services/tutoring/feedback.js";
import { LatencyRecorder } from "./services/metrics/latency.js";
import { RuntimeRegistry } from "./services/runtime/conversationRuntime.js";
import { LocalCascadeAdapter } from "./services/dialogue/localCascadeAdapter.js";
import { GeminiLiveAdapter } from "./services/dialogue/geminiLiveAdapter.js";
import { DialogueAdapterRegistry } from "./services/dialogue/registry.js";
import { registerRoutes, type AppDeps } from "./routes/index.js";

export async function createApp(): Promise<FastifyInstance> {
  const env = loadEnv();
  const db = createDb(env.databaseFile);

  const sessions = new SessionRepo(db);
  const messages = new MessageRepo(db);
  const ops = new WhiteboardRepo(db);
  const quiz = new QuizRepo(db);
  const settings = new SettingsRepo(db);
  const studyStats = new StudyStatsRepo(db);
  const profiles = new ProfileRepo(db);
  const srs = new SrsRepo(db);
  const engagement = new EngagementRepo(db);
  const preferences = new PreferencesRepo(db);
<<<<<<< HEAD
  const activityProgress = new ActivityProgressRepo(db);
  const lessonRepo = new LessonRepo(db);
  const learner = new LearnerRepo(db);
  const lesson = new LessonOrchestrator(lessonRepo);
  const documents = new DocumentCache(env.uploadDir);
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  const registry = new ProviderRegistry(
    () => settings.get(),
    () => env.ALLOW_PROVIDER_FALLBACK,
  );
  const feedback = new FeedbackInterpreter(registry);
  const latency = new LatencyRecorder();
  const runtimes = new RuntimeRegistry();
  const tutoring = new TutoringService({
    sessions,
    messages,
    ops,
    quiz,
    studyStats,
    registry,
    allowFallback: () => env.ALLOW_PROVIDER_FALLBACK,
    settings,
    profiles,
    srs,
    engagement,
    preferences,
    latency,
<<<<<<< HEAD
    lesson,
    documentCache: documents,
    learner,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  });
  const localCascade = new LocalCascadeAdapter({
    sessions,
    messages,
    ops,
    quiz,
    studyStats,
    srs,
    profiles,
    preferences,
    settings,
    registry,
    latency,
    tutoring,
  });
  const geminiLive = new GeminiLiveAdapter({
    sessions,
    messages,
    ops,
    quiz,
    studyStats,
    srs,
    profiles,
    preferences,
    settings,
    latency,
    tutoring,
<<<<<<< HEAD
    lesson,
    documents,
    learner,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
  });
  const dialogue = new DialogueAdapterRegistry(
    localCascade,
    geminiLive,
    () => settings.get().dialogueMode ?? "local_cascade",
  );

  const deps: AppDeps = {
    db,
    sessions,
    messages,
    ops,
    quiz,
    studyStats,
    profiles,
    srs,
    engagement,
    preferences,
<<<<<<< HEAD
    activityProgress,
    lesson,
    documents,
    learner,
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
    settings,
    registry,
    tutoring,
    feedback,
    latency,
    runtimes,
    dialogue,
    allowFallback: () => env.ALLOW_PROVIDER_FALLBACK,
    sweepGraceMs: () => env.SWEEP_ABANDONED_MINUTES * 60_000,
    autoSaveIdleMs: () => env.AUTO_SAVE_IDLE_MINUTES * 60_000,
  };

  const app = Fastify({
    logger: true,
    bodyLimit: 15 * 1024 * 1024, // images arrive as base64 data URLs
  });

  await app.register(cors, {
    origin: env.CORS_ORIGIN,
    credentials: false,
  });
  await app.register(websocket);
  registerErrorHandler(app);
  await registerRoutes(app, deps);
  return app;
}
