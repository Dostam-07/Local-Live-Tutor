/**
 * SQLite connection (WAL) with schema bootstrap. For a local single-user app,
 * idempotent CREATE IF NOT EXISTS migrations keep setup friction zero.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

export type Db = BetterSQLite3Database<typeof schema>;

const BOOTSTRAP = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  title TEXT,
  subject TEXT NOT NULL,
  grade_level TEXT,
  mode TEXT NOT NULL,
  help_level TEXT NOT NULL,
  original_image_path TEXT,
  extracted_problem TEXT,
  current_goal TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  input_type TEXT,
  response_type TEXT,
  hint_level INTEGER,
  answer_revealed INTEGER,
  provider TEXT,
  model TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_session_idx ON messages (session_id, created_at);

CREATE TABLE IF NOT EXISTS whiteboard_ops (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT,
  object_id TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  actor TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS whiteboard_ops_session_idx ON whiteboard_ops (session_id, seq);

CREATE TABLE IF NOT EXISTS board_revisions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  tx_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT,
  ops_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS board_revisions_session_idx ON board_revisions (session_id, revision);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quiz_results (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  message_id TEXT,
  question TEXT NOT NULL,
  correct INTEGER NOT NULL,
  feedback TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS quiz_results_session_idx ON quiz_results (session_id, created_at);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  default_persona TEXT,
  default_voice TEXT,
  default_language TEXT,
  default_grade_level TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS engagement_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  profile_id TEXT,
  subject TEXT,
  kind TEXT NOT NULL,
  rung INTEGER,
  quiet_seconds INTEGER,
  resumed_via TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS engagement_events_created_idx ON engagement_events (created_at);

-- Student Tutoring Profile (self-improving personalization): one row per
-- saved preference. Scope=long_term feedback (and confirmed patterns) only —
-- session-scoped wishes never land here. Owned by the profile so each
-- student personalizes their own tutor; NULL profile = the shared learner.
CREATE TABLE IF NOT EXISTS tutor_preferences (
  id TEXT PRIMARY KEY,
  profile_id TEXT,
  text TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tutor_preferences_profile_idx ON tutor_preferences (profile_id);

-- Repeated-behavior signals (spec §8): every hint request / simplify request
-- bumps a counter; above CONFIRM_THRESHOLD the UI offers the student a
-- one-tap confirm to promote the pattern into a real preference.
CREATE TABLE IF NOT EXISTS behavior_patterns (
  id TEXT PRIMARY KEY,
  profile_id TEXT,
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ab_study_ratings (
  id TEXT PRIMARY KEY,
  participant_id TEXT NOT NULL,
  session_id TEXT,
  condition TEXT NOT NULL,
  naturalness INTEGER NOT NULL,
  responsiveness INTEGER NOT NULL,
  interruption_handling INTEGER NOT NULL,
  blackboard_usefulness INTEGER NOT NULL,
  speech_quality INTEGER NOT NULL,
  timing INTEGER NOT NULL,
  preferred_condition TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_progress (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  attempts TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS activity_progress_unique
  ON activity_progress (session_id, activity_id);

CREATE TABLE IF NOT EXISTS activity_runs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  profile_id TEXT,
  concept TEXT NOT NULL,
  kind TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  spec TEXT NOT NULL,
  draft TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0,
  hints_shown INTEGER NOT NULL DEFAULT 0,
  last_state TEXT,
  last_percent INTEGER,
  revealed INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS activity_runs_session_activity
  ON activity_runs (session_id, id);

CREATE TABLE IF NOT EXISTS lesson_state (
  session_id TEXT PRIMARY KEY,
  objective TEXT,
  stage TEXT NOT NULL DEFAULT 'warmup',
  strategy TEXT NOT NULL DEFAULT 'question',
  current_task_id TEXT,
  current_concept TEXT,
  turn_count INTEGER NOT NULL DEFAULT 0,
  last_decision_reason TEXT,
  assistance_rung TEXT NOT NULL DEFAULT 'guiding_question',
  rephrase_count INTEGER NOT NULL DEFAULT 0,
  probe_count INTEGER NOT NULL DEFAULT 0,
  modality TEXT NOT NULL DEFAULT 'verbal',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lesson_tasks (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  concept TEXT,
  section TEXT,
  source TEXT NOT NULL,
  source_ref TEXT,
  task_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS lesson_tasks_session_idx
  ON lesson_tasks (session_id, task_order);

CREATE TABLE IF NOT EXISTS concepts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subject TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS concept_state (
  profile_id TEXT NOT NULL,
  concept_id TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'unseen',
  evidence_kinds TEXT NOT NULL DEFAULT '[]',
  correct_count INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  session_ids TEXT NOT NULL DEFAULT '[]',
  last_practiced_at TEXT,
  last_recalled_at TEXT,
  downgraded_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, concept_id)
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  concept_id TEXT NOT NULL,
  session_id TEXT,
  kind TEXT NOT NULL,
  weight REAL NOT NULL,
  correct INTEGER NOT NULL DEFAULT 1,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS evidence_concept_idx
  ON evidence (profile_id, concept_id, created_at);

CREATE TABLE IF NOT EXISTS misconceptions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  concept_id TEXT NOT NULL,
  rule TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  occurrences INTEGER NOT NULL DEFAULT 1,
  session_ids TEXT NOT NULL DEFAULT '[]',
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  evidence TEXT
);

CREATE INDEX IF NOT EXISTS misconceptions_profile_idx
  ON misconceptions (profile_id, concept_id, status);

CREATE TABLE IF NOT EXISTS reflection_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  profile_id TEXT,
  concept_key TEXT,
  task_id TEXT,
  turn_index INTEGER NOT NULL DEFAULT 0,
  approach TEXT NOT NULL,
  strategy TEXT NOT NULL,
  modality TEXT NOT NULL,
  rung TEXT NOT NULL,
  landed TEXT NOT NULL,
  evidence TEXT NOT NULL DEFAULT '[]',
  failure_likely TEXT,
  repeat_blocked INTEGER NOT NULL DEFAULT 0,
  recommended TEXT,
  summary TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS reflection_events_session_idx
  ON reflection_events (session_id, turn_index);

CREATE INDEX IF NOT EXISTS reflection_events_concept_idx
  ON reflection_events (profile_id, concept_key, created_at);
`;

export function createDb(databaseFile: string): Db {
  fs.mkdirSync(path.dirname(databaseFile), { recursive: true });
  const sqlite = new Database(databaseFile);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.exec(BOOTSTRAP);
  migrate(sqlite);
  return drizzle(sqlite, { schema });
}

/**
 * Column migrations for pre-existing databases (ADR-0006). SQLite ALTER TABLE
 * ADD COLUMN is not idempotent, so each is guarded by a pragma check.
 */
function migrate(sqlite: Database.Database): void {
  const additions: Record<string, Array<[string, string]>> = {
    sessions: [
      ["xp", "INTEGER NOT NULL DEFAULT 0"],
      ["quiz_correct", "INTEGER NOT NULL DEFAULT 0"],
      ["quiz_asked", "INTEGER NOT NULL DEFAULT 0"],
      // Per-session persona & voice memory + profile ownership (roadmap).
      ["persona", "TEXT"],
      ["voice", "TEXT"],
      ["language", "TEXT"],
      ["language_auto", "INTEGER"],
      ["profile_id", "TEXT"],
      ["teaching_style", "TEXT"],
      ["explanation_level", "TEXT"],
      ["explanation_twist", "TEXT"],
      ["style_suggestion_dismissed", "INTEGER NOT NULL DEFAULT 0"],
    ],
    messages: [
      ["xp_awarded", "INTEGER"],
      ["quiz_grading", "TEXT"],
      ["flashcards", "TEXT"],
      ["quiz", "TEXT"],
      ["is_greeting", "INTEGER"],
      ["subject", "TEXT"],
    ],
    concept_state: [["claims", "INTEGER NOT NULL DEFAULT 0"]],
    misconceptions: [
      ["next_due_at", "TEXT"],
      ["resurfaced_count", "INTEGER NOT NULL DEFAULT 0"],
      ["overcome_at", "TEXT"],
      ["overcome_evidence", "TEXT"],
    ],
    lesson_state: [
      ["assistance_rung", "TEXT NOT NULL DEFAULT 'guiding_question'"],
      ["rephrase_count", "INTEGER NOT NULL DEFAULT 0"],
      ["probe_count", "INTEGER NOT NULL DEFAULT 0"],
      ["modality", "TEXT NOT NULL DEFAULT 'verbal'"],
      ["approach", "TEXT"],
      ["prerequisite_focus", "TEXT"],
      ["verification_kind", "TEXT"],
      ["verification_level", "TEXT"],
      ["verification_failures", "INTEGER NOT NULL DEFAULT 0"],
      ["control", "TEXT"],
      ["teachback", "TEXT"],
      ["connection_seen", "TEXT"],
    ],
    lesson_tasks: [["section", "TEXT"]],
    whiteboard_ops: [
      ["object_id", "TEXT"],
      ["revision", "INTEGER NOT NULL DEFAULT 0"],
    ],
  };
  for (const [table, columnsToAdd] of Object.entries(additions)) {
    const existing = new Set(
      (sqlite.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name),
    );
    for (const [name, def] of columnsToAdd) {
      if (!existing.has(name)) {
        sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def};`);
      }
    }
  }
}
