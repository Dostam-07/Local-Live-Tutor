/**
 * Drizzle schema — PRD §7 data model (B3 of the execution plan).
 * WAL mode is enabled in db/client.ts.
 */
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  title: text("title"),
  subject: text("subject").notNull(),
  gradeLevel: text("grade_level"),
  mode: text("mode").notNull(),
  helpLevel: text("help_level").notNull(),
  originalImagePath: text("original_image_path"),
  extractedProblem: text("extracted_problem"),
  currentGoal: text("current_goal"),
  status: text("status").notNull().default("active"),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  // Gamification (ADR-0006).
  xp: integer("xp").notNull().default(0),
  quizCorrect: integer("quiz_correct").notNull().default(0),
  quizAsked: integer("quiz_asked").notNull().default(0),
  // Per-session persona & voice memory (roadmap): how THIS lesson is taught.
  persona: text("persona"),
  voice: text("voice"),
  language: text("language"),
  // 1/true = follow the student's language (auto), 0/false = pinned.
  languageAuto: integer("language_auto"),
  // Owning student profile (roadmap: multi-student local profiles).
  profileId: text("profile_id"),
  // Phase 10: learner-selected teaching style and explanation depth.
  teachingStyle: text("teaching_style"),
  explanationLevel: text("explanation_level"),
  explanationTwist: text("explanation_twist"),
  styleSuggestionDismissed: integer("style_suggestion_dismissed").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Local student profiles (roadmap: multi-student local profiles). */
export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  defaultPersona: text("default_persona"),
  defaultVoice: text("default_voice"),
  defaultLanguage: text("default_language"),
  defaultGradeLevel: text("default_grade_level"),
  createdAt: text("created_at").notNull(),
});

/** Student Tutoring Profile (self-improving personalization). */
export const tutorPreferences = sqliteTable("tutor_preferences", {
  id: text("id").primaryKey(),
  profileId: text("profile_id"),
  text: text("text").notNull(),
  category: text("category").notNull(),
  source: text("source").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Repeated-behavior signals (spec §8) — pattern → confirm → preference. */
export const behaviorPatterns = sqliteTable("behavior_patterns", {
  id: text("id").primaryKey(),
  profileId: text("profile_id"),
  kind: text("kind").notNull(),
  count: integer("count").notNull().default(0),
  lastSeenAt: text("last_seen_at").notNull(),
});

export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    role: text("role").notNull(),
    content: text("content").notNull(),
    inputType: text("input_type"),
    responseType: text("response_type"),
    hintLevel: integer("hint_level"),
    answerRevealed: integer("answer_revealed", { mode: "boolean" }),
    // Study-feature extras (ADR-0006), stored as JSON columns.
    xpAwarded: integer("xp_awarded"),
    quizGrading: text("quiz_grading", { mode: "json" }),
    flashcards: text("flashcards", { mode: "json" }),
    quiz: text("quiz", { mode: "json" }),
    isGreeting: integer("is_greeting", { mode: "boolean" }),
    /** The tutor's live subject classification for the pill (user spec). */
    subject: text("subject"),
    provider: text("provider"),
    model: text("model"),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    messages_session_idx: index("messages_session_idx").on(
      table.sessionId,
      table.createdAt,
    ),
  }),
);

export const whiteboardOps = sqliteTable(
  "whiteboard_ops",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    messageId: text("message_id"),
    objectId: text("object_id"),
    revision: integer("revision").notNull().default(0),
    actor: text("actor").notNull(),
    type: text("type").notNull(),
    payload: text("payload", { mode: "json" }).notNull(),
    seq: integer("seq").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    whiteboard_ops_session_idx: index("whiteboard_ops_session_idx").on(
      table.sessionId,
      table.seq,
    ),
  }),
);

/** Versioned board revision history + atomic snapshots (Phase 3). */
export const boardRevisions = sqliteTable(
  "board_revisions",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    revision: integer("revision").notNull(),
    txId: text("tx_id").notNull(),
    actor: text("actor").notNull(),
    summary: text("summary"),
    opsJson: text("ops_json", { mode: "json" }).notNull(),
    snapshotJson: text("snapshot_json", { mode: "json" }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    board_revisions_session_idx: index("board_revisions_session_idx").on(
      table.sessionId,
      table.revision,
    ),
  }),
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).notNull(),
});

/**
 * Engagement events (parent view: quiet/resume patterns per subject). One row
 * per inactivity nudge cycle: the tutor goes quiet-waiting, fires a nudge
 * (with how long the student was quiet and how far up the escalation ladder
 * it got), and the student eventually resumes (with the gap back to
 * activity). Local-only telemetry the FAMILY records about itself.
 */
export const engagementEvents = sqliteTable(
  "engagement_events",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    profileId: text("profile_id"),
    subject: text("subject"),
    /** "nudge_fired" | "resumed". */
    kind: text("kind").notNull(),
    /** Escalation rung: 1=space, 2=hint offer, 3+=sub-step offer. */
    rung: integer("rung"),
    /** Seconds the student was quiet before this event. */
    quietSeconds: integer("quiet_seconds"),
    /** Student's next action after resuming ("typed", "spoke", "tapped"). */
    resumedVia: text("resumed_via"),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    engagementEventsCreatedIdx: index("engagement_events_created_idx").on(table.createdAt),
  }),
);

/** Per-question quiz outcomes for the gamified score and the lesson export. */
export const quizResults = sqliteTable(
  "quiz_results",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    messageId: text("message_id"),
    question: text("question").notNull(),
    correct: integer("correct", { mode: "boolean" }).notNull(),
    feedback: text("feedback"),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    quizResultsSessionIdx: index("quiz_results_session_idx").on(
      table.sessionId,
      table.createdAt,
    ),
  }),
);

/**
 * Learner model (Phase 4): concepts, per-student state, evidence ledger and
 * misconception records. Mastery is computed from evidence, never from XP.
 */
export const concepts = sqliteTable("concepts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  subject: text("subject"),
  createdAt: text("created_at").notNull(),
});

export const conceptState = sqliteTable(
  "concept_state",
  {
    profileId: text("profile_id").notNull(),
    conceptId: text("concept_id").notNull(),
    level: text("level").notNull().default("unseen"),
    evidenceKinds: text("evidence_kinds").notNull().default("[]"),
    correctCount: integer("correct_count").notNull().default(0),
    attemptCount: integer("attempt_count").notNull().default(0),
    sessionIds: text("session_ids").notNull().default("[]"),
    /** Phase 12: self-reports of understanding, kept apart from evidence. */
    claims: integer("claims").notNull().default(0),
    lastPracticedAt: text("last_practiced_at"),
    lastRecalledAt: text("last_recalled_at"),
    downgradedAt: text("downgraded_at"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.profileId, table.conceptId] }),
  }),
);

export const evidence = sqliteTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").notNull(),
    conceptId: text("concept_id").notNull(),
    sessionId: text("session_id"),
    kind: text("kind").notNull(),
    weight: real("weight").notNull(),
    correct: integer("correct", { mode: "boolean" }).notNull().default(true),
    detail: text("detail"),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    evidenceConceptIdx: index("evidence_concept_idx").on(
      table.profileId,
      table.conceptId,
      table.createdAt,
    ),
  }),
);

export const misconceptions = sqliteTable(
  "misconceptions",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").notNull(),
    conceptId: text("concept_id").notNull(),
    rule: text("rule").notNull(),
    source: text("source").notNull(),
    status: text("status").notNull().default("active"),
    occurrences: integer("occurrences").notNull().default(1),
    sessionIds: text("session_ids").notNull().default("[]"),
    firstSeenAt: text("first_seen_at").notNull(),
    lastSeenAt: text("last_seen_at").notNull(),
    evidence: text("evidence"),
    /** Phase 16: the mistake museum. Absent nextDueAt means not scheduled. */
    nextDueAt: text("next_due_at"),
    resurfacedCount: integer("resurfaced_count").notNull().default(0),
    overcomeAt: text("overcome_at"),
    overcomeEvidence: text("overcome_evidence"),
  },
  (table) => ({
    misconceptionsProfileIdx: index("misconceptions_profile_idx").on(
      table.profileId,
      table.conceptId,
      table.status,
    ),
  }),
);

/** Human A/B study session ratings (Phase 5 evaluation). */
export const abStudyRatings = sqliteTable("ab_study_ratings", {
  id: text("id").primaryKey(),
  participantId: text("participant_id").notNull(),
  sessionId: text("session_id"),
  condition: text("condition").notNull(), // "A_baseline" | "B_live_runtime"
  naturalness: integer("naturalness").notNull(),
  responsiveness: integer("responsiveness").notNull(),
  interruptionHandling: integer("interruption_handling").notNull(),
  blackboardUsefulness: integer("blackboard_usefulness").notNull(),
  speechQuality: integer("speech_quality").notNull(),
  timing: integer("timing").notNull(),
  preferredCondition: text("preferred_condition"),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
});

/**
 * Worksheet activity completion (user spec): one row per session + activity.
 * The activity definition itself comes from the uploaded document; only the
 * student's state lives here, so re-processing never loses progress.
 */
export const activityProgress = sqliteTable(
  "activity_progress",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    activityId: text("activity_id").notNull(),
    completed: integer("completed", { mode: "boolean" }).notNull().default(false),
    completedAt: text("completed_at"),
    attempts: text("attempts", { mode: "json" }).notNull().default([]),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    activityProgressUnique: uniqueIndex("activity_progress_unique").on(
      table.sessionId,
      table.activityId,
    ),
  }),
);

/**
 * Interactive activity runs (Phase 20).
 *
 * One row per generated activity. The specification is stored with the run, so
 * a reload resumes the exact activity the learner was on - same items, same
 * answer mapping - without asking a model to author it again.
 */
export const activityRuns = sqliteTable(
  "activity_runs",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    profileId: text("profile_id"),
    concept: text("concept").notNull(),
    kind: text("kind").notNull(),
    difficulty: text("difficulty").notNull(),
    spec: text("spec", { mode: "json" }).notNull(),
    draft: text("draft", { mode: "json" }).notNull().default({}),
    attempts: integer("attempts").notNull().default(0),
    hintsShown: integer("hints_shown").notNull().default(0),
    lastState: text("last_state"),
    lastPercent: integer("last_percent"),
    revealed: integer("revealed", { mode: "boolean" }).notNull().default(false),
    submittedAt: text("submitted_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    activityRunsSession: uniqueIndex("activity_runs_session_activity").on(
      table.sessionId,
      table.id,
    ),
  }),
);

/**
 * Lesson orchestration state (Phase 1): one row per session. The plan lives in
 * lesson_tasks; this row holds the position, stage and last decision.
 */
export const lessonState = sqliteTable("lesson_state", {
  sessionId: text("session_id").primaryKey(),
  objective: text("objective"),
  stage: text("stage").notNull().default("warmup"),
  strategy: text("strategy").notNull().default("question"),
  currentTaskId: text("current_task_id"),
  currentConcept: text("current_concept"),
  turnCount: integer("turn_count").notNull().default(0),
  lastDecisionReason: text("last_decision_reason"),
  assistanceRung: text("assistance_rung").notNull().default("guiding_question"),
  rephraseCount: integer("rephrase_count").notNull().default(0),
  probeCount: integer("probe_count").notNull().default(0),
  modality: text("modality").notNull().default("verbal"),
  /** Phase 9: the explanation approach used by the last teaching action. */
  approach: text("approach"),
  /** Phase 12: the prerequisite being worked on instead of the open task. */
  prerequisiteFocus: text("prerequisite_focus"),
  /** Phase 11: the understanding check waiting for an answer. */
  verificationKind: text("verification_kind"),
  verificationLevel: text("verification_level"),
  verificationFailures: integer("verification_failures").notNull().default(0),
  /** Phase 15: pause, detour and return, plus the curiosity trail (JSON). */
  control: text("control"),
  /** Phase 16: the last six-axis assessment of the student's own explanation. */
  teachback: text("teachback"),
  /** Phase 17: a cross-subject connection already mentioned, so it is not repeated. */
  connectionSeen: text("connection_seen"),
  updatedAt: text("updated_at").notNull(),
});

/** Ordered plan items: one per worksheet activity, or one concept goal. */
export const lessonTasks = sqliteTable(
  "lesson_tasks",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    concept: text("concept"),
    /** Worksheet section (unit/chapter) the task belongs to (Phase 7). */
    section: text("section"),
    source: text("source").notNull(),
    sourceRef: text("source_ref"),
    taskOrder: integer("task_order").notNull().default(0),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    lessonTasksSessionIdx: index("lesson_tasks_session_idx").on(
      table.sessionId,
      table.taskOrder,
    ),
  }),
);

/**
 * Phase 9: the teaching-reflection ledger. One row per teaching turn that made
 * an explanation, recording which approach was used and whether it landed.
 * This is what stops the tutor from repeating an explanation that failed.
 */
export const reflectionEvents = sqliteTable(
  "reflection_events",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    profileId: text("profile_id"),
    /** Concept (or task title) the approach was used on. */
    conceptKey: text("concept_key"),
    taskId: text("task_id"),
    turnIndex: integer("turn_index").notNull().default(0),
    approach: text("approach").notNull(),
    strategy: text("strategy").notNull(),
    modality: text("modality").notNull(),
    rung: text("rung").notNull(),
    /** landed | partial | failed | unknown */
    landed: text("landed").notNull(),
    /** JSON array of evidence codes. */
    evidence: text("evidence").notNull().default("[]"),
    failureLikely: text("failure_likely"),
    repeatBlocked: integer("repeat_blocked").notNull().default(0),
    recommended: text("recommended"),
    summary: text("summary"),
    createdAt: text("created_at").notNull(),
  },
  (table) => ({
    reflectionSessionIdx: index("reflection_events_session_idx").on(
      table.sessionId,
      table.turnIndex,
    ),
    reflectionConceptIdx: index("reflection_events_concept_idx").on(
      table.profileId,
      table.conceptKey,
      table.createdAt,
    ),
  }),
);

export const dbVersion = sql`SELECT 1`;
