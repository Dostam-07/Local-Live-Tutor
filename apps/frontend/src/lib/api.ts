/**
 * Typed REST client (PRD §11 surface). The frontend never sees API keys —
 * settings expose only the configured boolean (PRD §13).
 */
import type {
  AppSettings,
  BoardRevisionRecord,
  BoardSnapshot,
  BoardTransactionAck,
  CreateProfileInput,
  ExtractionResult,
  HandwritingFeedback,
  LessonExport,
  Message,
  Profile,
  Session,
  StudyStats,
  TurnLatencyMetrics,
  LatencyMetricsSummary,
  UpdateProfileInput,
  WhiteboardOperation,
  EngagementSummary,
  EngagementEvent,
  FeedbackInterpretation,
  TutorPreference,
  DocumentActivity,
  DocumentSummary,
  ActivityChecklist,
  WritingAnalysis,
  RevisionComparison,
  Exercise,
  GeneratedExercise,
  ExerciseSubmission,
  ExerciseScore,
  QualityCheckDefinition,
  QualityReport,
  LessonPlanSnapshot,
  LessonReflection,
  TeachingStyle,
  ExplanationLevel,
  ExplanationTwist,
  LearnerSnapshot,
  LessonDecision,
  InteractiveSpec,
  SimulationCatalog,
  SimulationParams,
  SimulationRun,
  ComparisonRow,
  LessonControlState,
  MuseumRecord,
  Forecast,
  TeachBackAssessment,
  ConceptConnection,
  ActivitySpec,
  ActivitySubmission,
  ActivityEvaluation,
} from "@local-live-tutor/shared";

/** Weekly per-student learning summary (roadmap: parent view). */
export type ParentSummary = {
  weeks: number;
  since: string;
  rows: Array<{
    profileId: string | null;
    name: string;
    lessons: number;
    finished: number;
    quizCorrect: number;
    quizAsked: number;
    xp: number;
  }>;
  stats: StudyStats;
  dueCards: number;
  engagement: EngagementSummary;
};

export type UploadedDocument = {
  id: string;
  sessionId: string;
  sessionTitle: string;
  subject: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  previewText: string | null;
  createdAt: string;
  updatedAt: string;
};

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => null)) as
    | T
    | { error?: { code: string; message: string; details?: unknown } }
    | null;
  if (!response.ok) {
    const err = (data as { error?: { code: string; message: string; details?: unknown } })?.error;
    throw new ApiError(
      err?.code ?? "internal_error",
      err?.message ?? `Request failed (${response.status})`,
      response.status,
      err?.details,
    );
  }
  return data as T;
}

export interface WhatIfRunResponse {
  simulationId: string;
  title: string;
  params: SimulationParams;
  run: SimulationRun;
  variant: { params: SimulationParams; run: SimulationRun } | null;
  comparison: ComparisonRow[];
  contextLine?: string;
  revision?: number;
}

export const api = {
  // Health & providers
  health: () => request<{ ok: boolean }>("GET", "/api/health"),
  dialogueHealth: () =>
    request<{
      activeMode: string;
      providers: Record<string, { available: boolean; model?: string; detail?: string }>;
    }>("GET", "/api/dialogue/health"),
  getLatencyMetrics: (limit = 20) =>
    request<LatencyMetricsSummary>("GET", `/api/metrics/latency?limit=${limit}`),
  providerHealth: () =>
    request<{
      primary: { provider: string; available: boolean; detail?: string; models?: { name: string }[] };
      fallbackAllowed: boolean;
      effective: { provider: string; model: string };
      capabilities: { text: boolean; vision: boolean; streaming: boolean; structuredOutput: boolean };
    }>("GET", "/api/providers/health"),
  providerModels: (provider: string) =>
    request<{ models: { name: string; supportsVision?: boolean }[]; detail?: string }>(
      "GET",
      `/api/providers/models?provider=${encodeURIComponent(provider)}`,
    ),

  // Settings
  getSettings: () => request<AppSettings>("GET", "/api/settings"),
  updateSettings: (patch: Partial<AppSettings>) =>
    request<AppSettings>("PATCH", "/api/settings", patch),
  saveProviderKeys: (keys: {
    geminiApiKey?: string;
    nvidiaApiKey?: string;
    openRouterApiKey?: string;
  }) => request<{ settings: AppSettings }>("POST", "/api/providers/keys", keys),

  // Profiles (roadmap: multi-student local profiles)
  listProfiles: () =>
    request<{ profiles: Profile[]; currentProfileId: string | null }>("GET", "/api/profiles"),
  createProfile: (input: CreateProfileInput) =>
    request<Profile>("POST", "/api/profiles", input),
  updateProfile: (id: string, patch: UpdateProfileInput) =>
    request<Profile>("PATCH", `/api/profiles/${id}`, patch),
  deleteProfile: (id: string) => request<void>("DELETE", `/api/profiles/${id}`),

  // Student Tutoring Profile (self-improving personalization).
  sendFeedback: (text: string, sessionId?: string) =>
    request<FeedbackInterpretation & { saved: number }>("POST", "/api/feedback", {
      text,
      ...(sessionId ? { sessionId } : {}),
    }),
  listPreferences: () =>
    request<{ preferences: TutorPreference[] }>("GET", "/api/preferences"),
  addPreference: (text: string, category: TutorPreference["category"]) =>
    request<{ preference: TutorPreference }>("POST", "/api/preferences", {
      text,
      category,
    }),
  updatePreference: (id: string, text: string) =>
    request<{ preference: TutorPreference }>("PATCH", `/api/preferences/${id}`, { text }),
  removePreference: (id: string) =>
    request<{ removed: boolean }>("DELETE", `/api/preferences/${id}`),
  resetPreferences: () =>
    request<{ removed: number }>("DELETE", "/api/preferences"),
  listPatterns: () =>
    request<{
      patterns: Array<{
        kind: string;
        count: number;
        suggested: { text: string; category: string } | null;
      }>;
    }>("GET", "/api/preferences/patterns"),
  confirmPattern: (kind: string) =>
    request<{ preference: TutorPreference }>(
      "POST",
      `/api/preferences/patterns/${kind}/confirm`,
    ),
  activateProfile: (id: string) =>
    request<{ ok: boolean; currentProfileId: string }>(
      "POST",
      `/api/profiles/${id}/activate`,
    ),

  // Sessions
  createSession: (input: Partial<Session> = {}) =>
    request<Session>("POST", "/api/sessions", input),
  listSessions: () => request<Session[]>("GET", "/api/sessions"),
  getSession: (id: string) => request<Session>("GET", `/api/sessions/${id}`),
  updateSession: (id: string, patch: Record<string, unknown>) =>
    request<Session>("PATCH", `/api/sessions/${id}`, patch),
  deleteSession: (id: string) => request<void>("DELETE", `/api/sessions/${id}`),
  deleteAllSessions: () => request<{ deleted: number }>("DELETE", "/api/sessions"),

  // Problem
  setTextProblem: (id: string, text: string) =>
    request<{ session: Session }>("POST", `/api/sessions/${id}/problem/text`, { text }),
  confirmProblem: (id: string, text: string) =>
    request<{ confirmed: boolean }>("POST", `/api/sessions/${id}/problem/confirm`, { text }),
  uploadImageProblem: (id: string, imageDataUrl: string) =>
    request<{ session: Session; extraction: ExtractionResult; imagePath: string }>(
      "POST",
      `/api/sessions/${id}/problem/image`,
      { imageDataUrl },
    ),
  // Documents (ADR-0006): photo or PDF study material.
  listDocuments: () =>
    request<{ documents: UploadedDocument[] }>("GET", "/api/documents"),
  uploadDocument: (id: string, dataUrl: string) =>
    request<{
      session: Session;
      text: string;
      kind: "image" | "pdf";
      activities?: DocumentActivity[];
      activityChecklist?: ActivityChecklist;
      documentTopics?: string[];
      documentSubject?: string;
      lesson?: LessonPlanSnapshot;
      document?: DocumentSummary;
    }>("POST", `/api/sessions/${id}/document`, { dataUrl }),
  // Lesson export (ADR-0006).
  exportLesson: (id: string) => request<LessonExport>("GET", `/api/sessions/${id}/export`),

  // Study stats (ADR-0007 gamification).
  getStats: () => request<StudyStats>("GET", `/api/stats`),
  markMastered: (fronts: string[]) =>
    request<{ stats: StudyStats; newBadges: string[] }>(
      "POST",
      `/api/stats/mastered`,
      { fronts },
    ),

  // Spaced repetition (roadmap: SRS flashcard review).
  srsDue: () =>
    request<{ due: { front: string; back: string }[]; count: number }>("GET", `/api/srs/due`),
  srsGrade: (front: string, grade: 0 | 1 | 2 | 3) =>
    request<{ card: unknown; stats: StudyStats }>("POST", `/api/srs/grade`, { front, grade }),

  // Handwriting practice (roadmap: student chalks, tutor grades).
  gradeHandwriting: (
    id: string,
    input: { prompt: string; written: string; expected?: string; imageDataUrl?: string },
  ) =>
    request<{ feedback: HandwritingFeedback }>(
      "POST",
      `/api/sessions/${id}/handwriting`,
      input,
    ),

  // Study link import (roadmap: Classroom / Moodle / any URL).
  importLink: (url: string) =>
    request<{ title: string; text: string; url: string }>("POST", `/api/import/link`, { url }),

  // Parent view (roadmap: weekly per-student summary).
  parentSummary: (weeks = 1) =>
    request<ParentSummary>("GET", `/api/parent/summary?weeks=${weeks}`),
  /** Records one engagement event (nudge fired / student resumed). */
  recordEngagement: (event: {
    sessionId: string;
    kind: "nudge_fired" | "resumed";
    rung?: number;
    quietSeconds?: number;
    resumedVia?: "typed" | "spoke" | "tapped";
    subject?: string;
    profileId?: string;
  }) => request<EngagementEvent>("POST", "/api/engagement", event),

  // Messages & board
  listMessages: (id: string) => request<Message[]>("GET", `/api/sessions/${id}/messages`),
  /** Worksheet activities + persisted completion state for one session. */
  listActivities: (sessionId: string) =>
    request<{
      activities: DocumentActivity[];
      /** Phase 7: exercises generated from the document, with activity links. */
      exercises?: GeneratedExercise[];
      checklist?: ActivityChecklist;
      lesson?: LessonPlanSnapshot;
      document?: DocumentSummary;
    }>("GET", `/api/sessions/${sessionId}/activities`),
  /** The orchestrator plan: current task, next task and coverage. */
  getLesson: (sessionId: string) =>
    request<{
      lesson: LessonPlanSnapshot;
      reflection?: LessonReflection;
      teachingStyle?: TeachingStyle;
      explanationLevel?: {
        selected?: ExplanationLevel;
        effective: ExplanationLevel;
        inferred: boolean;
        reason: string;
        twist?: ExplanationTwist;
      };
      styleSuggestion?: TeachingStyle;
      prerequisite?: { concept: string; reason?: string };
      verification?: {
        kind: string;
        level: string;
        ask: string;
        concept?: string;
        failures: number;
      };
      control?: LessonControlState;
      teachBack?: TeachBackAssessment;
      connection?: {
        from: string;
        to: string;
        subject: string;
        why: string;
      };
    }>("GET", `/api/sessions/${sessionId}/lesson`),
  /** Phase 10: answer a style suggestion. The server decides what it was. */
  respondToStyleSuggestion: (sessionId: string, action: "accept" | "dismiss") =>
    request<{ session: Session; suggestion?: TeachingStyle }>(
      "POST",
      `/api/sessions/${sessionId}/style-suggestion`,
      { action },
    ),
  /** Phase 4: evidence-backed mastery, never XP. */
  getLearner: () =>
    request<{ profileId: string; learner: LearnerSnapshot }>("GET", "/api/learner"),
  /** Phase 12: prerequisites, retention and confidence for the learner. */
  getLearnerGraph: () =>
    request<{
      profileId: string;
      chains: Array<{
        concept: string;
        prerequisites: Array<{
          concept: string;
          depth: number;
          strength: string;
          level: string;
          hasEvidence: boolean;
          retention: { retained: number; dueForReview: boolean; basedOn: string };
        }>;
        rootCause?: { concept: string; chain: string[]; why: string; evidence: string[] };
      }>;
      calibration: Array<{
        concept: string;
        label: string;
        claims: number;
        demonstrated: number;
        detail: string;
      }>;
    }>("GET", "/api/learner/graph"),
  /** Phase 12: erase this learner's history (requires explicit confirmation). */
  deleteLearnerHistory: () =>
    request<{ profileId: string; removedEvidence: number }>(
      "DELETE",
      "/api/learner/history?confirm=true",
    ),
  /** Phase 14: the simulation catalog, its predictions and its runs. */
  getWhatIfCatalog: () => request<{ simulations: SimulationCatalog }>("GET", "/api/what-if"),
  predictWhatIf: (body: {
    simulationId: string;
    params?: SimulationParams;
    choice: string;
  }) =>
    request<{
      simulationId: string;
      correct: boolean;
      expected: string;
      because: string;
      prompt: string;
    }>("POST", "/api/what-if/predict", body),
  runWhatIf: (body: {
    simulationId: string;
    params?: SimulationParams;
    compareParams?: SimulationParams;
  }) =>
    request<WhatIfRunResponse>("POST", "/api/what-if/run", body),
  runWhatIfInSession: (
    sessionId: string,
    body: {
      simulationId: string;
      params?: SimulationParams;
      compareParams?: SimulationParams;
    },
  ) => request<WhatIfRunResponse>("POST", `/api/sessions/${sessionId}/what-if`, body),

  /** Phase 13: change one control on an interactive board object. */
  interactWithBoard: (
    sessionId: string,
    body: { objectId: string; property: string; value: number },
  ) =>
    request<{ objectId: string; spec: InteractiveSpec; summary: string; revision: number }>(
      "POST",
      `/api/sessions/${sessionId}/board/interaction`,
      body,
    ),
  /** Phase 17: the seeded cross-subject connections. */
  getConnections: (query = "") =>
    request<{ query: string; connections: ConceptConnection[] }>(
      "GET",
      `/api/connections${query ? `?q=${encodeURIComponent(query)}` : ""}`,
    ),

  /** Phase 16: the mistake museum, its resurfacing schedule and retiring a rule. */
  getMuseum: () =>
    request<{
      profileId: string;
      records: MuseumRecord[];
      summary: { active: number; due: number; overcome: number; needsResurfacing: boolean };
    }>("GET", "/api/learner/museum"),
  overcomeMistake: (id: string, body: { answer: string; correct: boolean }) =>
    request<{ record: MuseumRecord }>(
      "POST",
      `/api/learner/museum/${id}/overcome`,
      body,
    ),
  /** Phase 16: what this learner is ready for next. */
  getForecast: () =>
    request<{ profileId: string; forecast: Forecast }>("GET", "/api/learner/forecast"),

  /** Phase 15: pause, resume, take a detour or return to the plan. */
  setLessonControl: (
    sessionId: string,
    body: { action: "pause" | "resume" | "explore" | "return"; topic?: string },
  ) =>
    request<{ lesson: unknown; control: LessonControlState | undefined }>(
      "POST",
      `/api/sessions/${sessionId}/lesson/control`,
      body,
    ),
  getSessionLearner: (sessionId: string) =>
    request<{ profileId: string; learner: LearnerSnapshot }>(
      "GET",
      `/api/sessions/${sessionId}/learner`,
    ),
  updateActivityProgress: (
    sessionId: string,
    activityId: string,
    patch: { completed: boolean; response?: string; feedback?: string; score?: number },
  ) =>
    request<{
      success: boolean;
      activityId: string;
      progress?: {
        completed: boolean;
        completedAt?: string;
        attempts: Array<{ id: string; timestamp: string; response: string; completed: boolean }>;
      };
    }>("POST", `/api/sessions/${sessionId}/activities/${activityId}`, patch),

  // Writing assistance (explanations, never rewrites).
  analyzeWriting: (body: {
    text: string;
    focus?: "all" | "clarity" | "structure" | "grammar" | "evidence";
    gradeLevel?: "elementary" | "middle_school" | "high_school" | "college";
    maxFindings?: number;
  }) => request<{ analysis: WritingAnalysis }>("POST", "/api/writing/analyze", body),
  compareRevisions: (before: string, after: string) =>
    request<{ comparison: RevisionComparison }>("POST", "/api/writing/revision", {
      before,
      after,
    }),

  // Interactive exercises.
  listExercises: () => request<{ exercises: Exercise[] }>("GET", "/api/exercises"),
  scoreExercise: (exerciseId: string, submission: ExerciseSubmission) =>
    request<{ score: ExerciseScore }>("POST", "/api/exercises/score", {
      exerciseId,
      submission,
    }),
  scoreCustomExercise: (exercise: Exercise, submission: ExerciseSubmission) =>
    request<{ score: ExerciseScore }>("POST", "/api/exercises/score-custom", {
      exercise,
      submission,
    }),

  // Nine-point quality checklist.
  qualityChecklist: () =>
    request<{ checklist: QualityCheckDefinition[] }>("GET", "/api/quality/checklist"),
  evaluateQuality: (body: {
    response: Record<string, unknown>;
    maxHintLevel?: number;
    previousHintLevel?: number;
    pendingQuizQuestion?: string;
    studentAskedDirectly?: boolean;
    boardOps?: Array<{ type: string; payload: Record<string, unknown> }>;
  }) => request<{ report: QualityReport }>("POST", "/api/quality/evaluate", body),
  getWhiteboard: (id: string) =>
    request<{ operations: WhiteboardOperation[]; revision?: number; snapshot?: BoardSnapshot }>(
      "GET",
      `/api/sessions/${id}/whiteboard`,
    ),
  getWhiteboardRevisions: (id: string) =>
    request<{ currentRevision: number; revisions: BoardRevisionRecord[] }>(
      "GET",
      `/api/sessions/${id}/whiteboard/revisions`,
    ),
  // ---- Visual intelligence (Phase 21) ----------------------------------
  planVisual: (body: {
    concept: string;
    level?: string;
    goal?: string;
    compact?: boolean;
    no3d?: boolean;
    wantsInteraction?: boolean;
  }) => request<VisualPlanResponse>("POST", "/api/visuals/plan", body),
  createVisual: (
    sessionId: string,
    body: { concept?: string; kind?: string; id?: string; level?: string; no3d?: boolean; compact?: boolean } = {},
  ) =>
    request<{
      plan: VisualPlanResponse["plan"];
      asset: { id: string; kind: string; objectId: string; why?: string };
      revision: number;
    }>("POST", `/api/sessions/${sessionId}/visuals`, body),
  visualSceneAction: (sessionId: string, objectId: string, action: { type: string; payload?: unknown }) =>
    request<{ accepted: string[]; rejected: Array<{ type: string; reason: string }>; summary: string }>(
      "POST",
      `/api/sessions/${sessionId}/visuals/${objectId}/actions`,
      { actions: [{ type: action.type, payload: action.payload ?? {} }] },
    ),
  visualCatalog: () =>
    request<{
      packs: Array<{ concept: string; subject: string; assets: Array<{ medium: string; id: string; label: string }> }>;
      scenes: string[];
      illustrations: string[];
      simulations: string[];
    }>("GET", "/api/visuals/catalog"),

  // ---- Interactive activities (Phase 20) -------------------------------
  listActivityRuns: (sessionId: string) =>
    request<{
      activities: Array<{
        id: string;
        kind: string;
        concept: string;
        difficulty: string;
        state: string | null;
        percent: number | null;
        attempts: number;
        hintsShown: number;
        revealed: boolean;
        draft: Record<string, unknown>;
        activity: ActivitySpec;
        updatedAt: string;
      }>;
    }>("GET", `/api/sessions/${sessionId}/activity-runs`),
  generateActivity: (
    sessionId: string,
    body: { kind?: string; difficulty?: string; concept?: string } = {},
  ) =>
    request<{
      activity: ActivitySpec;
      run: {
        id: string;
        attempts: number;
        hintsShown: number;
        draft: Record<string, unknown>;
        state: string | null;
        revealed: boolean;
      };
      plan: { kind: string; difficulty: string; reason: string; adaptation: string };
    }>("POST", `/api/sessions/${sessionId}/activity-runs`, body),
  authorActivity: (body: { concept: string; subject: string; kind?: string; difficulty?: string }) =>
    request<{ activity: ActivitySpec; plan: unknown }>("POST", "/api/activities/author", body),
  getActivityRun: (id: string) =>
    request<{
      activity: ActivitySpec;
      run: {
        id: string;
        sessionId: string;
        attempts: number;
        hintsShown: number;
        draft: ActivitySubmission;
        state: string | null;
        percent: number | null;
        revealed: boolean;
      };
    }>("GET", `/api/activities/${id}`),
  saveActivityDraft: (id: string, submission: ActivitySubmission) =>
    request<{ ok: boolean; updatedAt: string }>("PATCH", `/api/activities/${id}`, submission),
  submitActivity: (id: string, submission: ActivitySubmission) =>
    request<{
      evaluation: ActivityEvaluation;
      followUps: Array<{ id: string; label: string; handledBy: "local" | "tutor"; tutorInstruction: string }>;
      attempts: number;
      progress: unknown;
    }>("POST", `/api/activities/${id}/submit`, submission),
  requestActivityHint: (id: string) =>
    request<{ hint: string; hintsShown: number }>("POST", `/api/activities/${id}/hint`, {}),
  revealActivitySolution: (id: string) =>
    request<{ solution: Array<{ id: string; text: string }>; revealed: boolean }>(
      "POST",
      `/api/activities/${id}/reveal`,
      {},
    ),

  applyWhiteboardTransaction: (
    id: string,
    tx: {
      baseRevision?: number;
      strictVersion?: boolean;
      actor?: "student" | "tutor" | "system";
      summary?: string;
      operations: Array<{ objectId?: string; type: string; payload: Record<string, unknown> }>;
    },
  ) =>
    request<{ ack: BoardTransactionAck; operations: WhiteboardOperation[] }>(
      "POST",
      `/api/sessions/${id}/whiteboard/transactions`,
      tx,
    ),
  rollbackWhiteboard: (id: string, targetRevision: number) =>
    request<{ ack: BoardTransactionAck; operations: WhiteboardOperation[] }>(
      "POST",
      `/api/sessions/${id}/whiteboard/rollback`,
      { targetRevision },
    ),
  pushStudentOps: (
    id: string,
    operations: { type: string; payload: Record<string, unknown> }[],
    baseRevision?: number,
  ) =>
    request<{ operations: WhiteboardOperation[]; revision?: number; ack?: BoardTransactionAck }>(
      "POST",
      `/api/sessions/${id}/whiteboard/operations`,
      { operations, baseRevision },
    ),
  clearWhiteboard: (id: string) =>
    request<{ deleted: number }>("DELETE", `/api/sessions/${id}/whiteboard`),

  // Summary
  summarize: (id: string) => request<Message>("POST", `/api/sessions/${id}/summary`),
};

export type TurnResult = {
  studentMessage: Message;
  tutorMessage: Message;
  whiteboardOps: WhiteboardOperation[];
  provider: string;
  model: string;
  fellBackToText: boolean;
  xpAwarded?: number;
  session?: Session;
  /** Cumulative study stats after this turn (ADR-0007), when stats moved. */
  stats?: StudyStats;
  /** Badges newly unlocked by this turn (ADR-0007). */
  newBadges?: string[];
  /** Real stage-level server latency timings (Phase 0). */
  latency?: TurnLatencyMetrics;
  /** Nine-point pre-response quality report for this turn. */
  quality?: QualityReport;
  /** Lesson plan position after the turn. */
  lesson?: LessonPlanSnapshot;
  /** The action the orchestrator chose. */
  decision?: LessonDecision;
};

/** A visual plan, as the server describes it (Phase 21). */
export interface VisualPlanResponse {
  plan: {
    concept: string;
    subject: string;
    level: string;
    goal: string;
    teachingPoint: string;
    missing: boolean;
    pieces: Array<{
      id: string;
      medium: string;
      library: string;
      label: string;
      why: string;
      narration: string;
      interaction: string;
      fidelity: string;
    }>;
    skipped: Array<{ medium: string; why: string }>;
  };
  issues: string[];
  message?: string;
}
