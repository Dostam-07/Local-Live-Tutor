/**
 * Worksheet activity shapes shared by the extractor, the API and the tracker.
 *
 * The activity DEFINITION comes from the uploaded document (titles, prompts,
 * estimated time). The student's STATE (completed, attempts) is merged in from
 * persistent storage keyed by the stable activity id.
 */

export type ActivityType =
  | "question"
  | "exercise"
  | "activity"
  | "task"
  | "problem"
  | "fill_blank"
  | "matching"
  | "multiple_choice"
  | "true_false"
  | "short_answer"
  | "essay"
  | "calculation"
  | "diagram"
  | "reading"
  | "other";

export interface ActivityAttempt {
  id: string;
  timestamp: string;
  response: string;
  feedback?: string;
  score?: number;
  completed: boolean;
}

export interface DocumentActivity {
  id: string;
  type: ActivityType;
  title: string;
  description: string;
  content: string;
  order: number;
  pageNumber?: number;
  slideNumber?: number;
  section?: string;
  difficulty?: "easy" | "medium" | "hard";
  estimatedMinutes?: number;
  learningObjectives?: string[];
  prerequisites?: string[];
  expectedAnswer?: string;
  rubric?: string;
  completed: boolean;
  completedAt?: string;
  attempts: ActivityAttempt[];
}

export interface ActivityChecklist {
  total: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  byType: Record<string, { total: number; completed: number }>;
  byDifficulty: Record<string, { total: number; completed: number }>;
  estimatedTotalMinutes: number;
  completedMinutes: number;
}

export type ActivityStatus = "completed" | "in_progress" | "not_started";

export function activityStatus(activity: DocumentActivity): ActivityStatus {
  if (activity.completed) return "completed";
  if (activity.attempts.length > 0) return "in_progress";
  return "not_started";
}

/**
 * Recompute the checklist from the activities themselves. The server sends one
 * with the document, but the tracker re-derives it after a local toggle so the
 * header never disagrees with the rows.
 */
export function buildActivityChecklist(activities: DocumentActivity[]): ActivityChecklist {
  const byType: Record<string, { total: number; completed: number }> = {};
  const byDifficulty: Record<string, { total: number; completed: number }> = {};
  let completed = 0;
  let inProgress = 0;
  let estimatedTotalMinutes = 0;
  let completedMinutes = 0;

  for (const activity of activities) {
    const type = activity.type || "other";
    const difficulty = activity.difficulty || "easy";
    const minutes = activity.estimatedMinutes ?? 0;
    estimatedTotalMinutes += minutes;
    if (!byType[type]) byType[type] = { total: 0, completed: 0 };
    byType[type].total++;
    if (!byDifficulty[difficulty]) byDifficulty[difficulty] = { total: 0, completed: 0 };
    byDifficulty[difficulty].total++;

    switch (activityStatus(activity)) {
      case "completed":
        completed++;
        completedMinutes += minutes;
        byType[type].completed++;
        byDifficulty[difficulty].completed++;
        break;
      case "in_progress":
        inProgress++;
        break;
      default:
        break;
    }
  }

  return {
    total: activities.length,
    completed,
    inProgress,
    notStarted: activities.length - completed - inProgress,
    byType,
    byDifficulty,
    estimatedTotalMinutes,
    completedMinutes,
  };
}
