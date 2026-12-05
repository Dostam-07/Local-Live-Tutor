/**
 * Activity Progress Tracker: every activity extracted from the student's
 * worksheet, with completion status, attempts and a live progress summary.
 *
 * The component works in two modes:
 *  - controlled: the lesson page owns the list and handles toggles
 *    (`activities` + `onActivityToggle`), which is how the whiteboard uses it;
 *  - self-loading: given only a session id it fetches the worksheet state and
 *    persists toggles itself.
 *
 * Layout is a single column of collapsible sections. Each row is a checkbox
 * BUTTON and a separate details BUTTON, never a button inside a button.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activityStatus,
  buildActivityChecklist,
  type ActivityAttempt,
  type ActivityChecklist,
  type ActivityStatus,
  type DocumentActivity,
  type DocumentSummary,
  type Exercise,
  type GeneratedExercise,
} from "@local-live-tutor/shared";

import {
  ArrowRightIcon,
  BookOpenIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  SparklesIcon,
} from "../../components/Icons";
import { api } from "../../lib/api";
import { ExercisePanel } from "../exercises/ExercisePanel";

export type { ActivityAttempt, ActivityChecklist, DocumentActivity };

type StatusFilter = "all" | ActivityStatus;
type SortKey = "order" | "type" | "difficulty" | "status";

const TYPE_LABELS: Record<string, string> = {
  question: "Question",
  exercise: "Exercise",
  activity: "Activity",
  task: "Task",
  problem: "Problem",
  fill_blank: "Fill in the blank",
  matching: "Matching",
  multiple_choice: "Multiple choice",
  true_false: "True / false",
  short_answer: "Short answer",
  essay: "Essay",
  calculation: "Calculation",
  diagram: "Diagram",
  reading: "Reading",
  other: "Other",
};

const DIFFICULTY_TONE: Record<string, string> = {
  easy: "border-accent-green/30 bg-accent-green/10 text-accent-green",
  medium: "border-highlight/30 bg-highlight/10 text-highlight",
  hard: "border-accent-red/30 bg-accent-red/10 text-accent-red",
};

const STATUS_LABEL: Record<ActivityStatus, string> = {
  completed: "Done",
  in_progress: "In progress",
  not_started: "Not started",
};

const FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "not_started", label: "Not started" },
  { id: "in_progress", label: "In progress" },
  { id: "completed", label: "Done" },
];

const SORTS: Array<{ id: SortKey; label: string }> = [
  { id: "order", label: "Order" },
  { id: "type", label: "Type" },
  { id: "difficulty", label: "Difficulty" },
  { id: "status", label: "Status" },
];

const DIFFICULTY_RANK: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
const STATUS_RANK: Record<ActivityStatus, number> = {
  completed: 2,
  in_progress: 1,
  not_started: 0,
};

export interface ActivityProgressTrackerProps {
  sessionId: string;
  activities?: DocumentActivity[];
  checklist?: ActivityChecklist;
  onActivityToggle?: (activityId: string, completed: boolean) => void;
  onActivitySelect?: (activity: DocumentActivity) => void;
  /** Page/section/figure counts of the source document (Phase 2). */
  documentSummary?: DocumentSummary;
  /** Phase 7: exercises generated from the document, linked by activity id. */
  exercises?: GeneratedExercise[];
  /** Phase 7: the activity a reload would resume at (1-based). */
  resumeAt?: number;
  /** Phase 7: open a generated exercise for this activity. */
  onPractise?: (exercise: Exercise) => void;
  className?: string;
}

function formatDate(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString();
}

function sortActivities(list: DocumentActivity[], sortBy: SortKey): DocumentActivity[] {
  const sorted = [...list];
  switch (sortBy) {
    case "type":
      sorted.sort((a, b) => a.type.localeCompare(b.type));
      break;
    case "difficulty":
      sorted.sort(
        (a, b) =>
          (DIFFICULTY_RANK[a.difficulty ?? "easy"] ?? 0) -
          (DIFFICULTY_RANK[b.difficulty ?? "easy"] ?? 0),
      );
      break;
    case "status":
      sorted.sort(
        (a, b) => STATUS_RANK[activityStatus(a)] - STATUS_RANK[activityStatus(b)],
      );
      break;
    default:
      sorted.sort((a, b) => a.order - b.order);
  }
  return sorted;
}

function StatusMark({ status }: { status: ActivityStatus }) {
  if (status === "completed") return <CheckCircleIcon size={14} />;
  if (status === "in_progress") return <ClockIcon size={13} />;
  return <span className="block h-2 w-2 rounded-full bg-current" aria-hidden="true" />;
}

function ActivityRow({
  activity,
  status,
  busy,
  isResume,
  exercise,
  onToggle,
  onOpen,
  onPractise,
}: {
  activity: DocumentActivity;
  status: ActivityStatus;
  busy: boolean;
  isResume?: boolean;
  exercise?: Exercise;
  onToggle: (activity: DocumentActivity) => void;
  onOpen: (activity: DocumentActivity) => void;
  onPractise?: (exercise: Exercise) => void;
}) {
  const completedDate = formatDate(activity.completedAt);
  const checkboxTone =
    status === "completed"
      ? "border-accent-green bg-accent-green text-paper"
      : status === "in_progress"
        ? "border-highlight text-highlight"
        : "border-paper-grid text-ink-soft";
  const titleTone =
    status === "completed" ? "text-ink-soft line-through" : "text-ink";

  return (
    <div
      className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-white/5 motion-reduce:transition-none"
      role="listitem"
    >
      <button
        type="button"
        onClick={() => onToggle(activity)}
        disabled={busy}
        className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border-2 transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-60 ${checkboxTone}`}
        aria-pressed={status === "completed"}
        aria-label={
          status === "completed"
            ? `Mark "${activity.title}" as not done`
            : `Mark "${activity.title}" as done`
        }
      >
        <StatusMark status={status} />
      </button>

      <button
        type="button"
        onClick={() => onOpen(activity)}
        className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        aria-label={`Open details for "${activity.title}"`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className={`text-sm font-semibold ${titleTone}`}>{activity.title}</span>
          {activity.difficulty ? (
            <span
              className={`rounded border px-1.5 py-0.5 text-xs font-medium ${
                DIFFICULTY_TONE[activity.difficulty] ?? DIFFICULTY_TONE.easy
              }`}
            >
              {activity.difficulty}
            </span>
          ) : null}
          <span className="rounded border border-paper-grid bg-white/5 px-1.5 py-0.5 text-xs text-ink-soft">
            {TYPE_LABELS[activity.type] ?? activity.type}
          </span>
        </span>

        {activity.description ? (
          <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-ink-soft">
            {activity.description}
          </span>
        ) : null}

        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
          <span className="inline-flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status === "completed"
                  ? "bg-accent-green"
                  : status === "in_progress"
                    ? "bg-highlight"
                    : "bg-ink-soft"
              }`}
              aria-hidden="true"
            />
            {STATUS_LABEL[status]}
          </span>
          {activity.estimatedMinutes ? (
            <span className="inline-flex items-center gap-1">
              <ClockIcon size={11} />
              {activity.estimatedMinutes} min
            </span>
          ) : null}
          {activity.attempts.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-highlight">
              <SparklesIcon size={11} />
              {activity.attempts.length} attempt{activity.attempts.length === 1 ? "" : "s"}
            </span>
          ) : null}
          {completedDate ? (
            <span className="inline-flex items-center gap-1 text-accent-green">
              <CheckCircleIcon size={11} />
              Completed {completedDate}
            </span>
          ) : null}
          {isResume ? (
            <span className="inline-flex items-center gap-1 rounded border border-brand-primary/40 bg-brand-primary/15 px-1.5 py-0.5 font-medium text-brand-primary">
              You are here
            </span>
          ) : null}
          {exercise ? (
            <span className="inline-flex items-center gap-1 rounded border border-accent-green/40 bg-accent-green/10 px-1.5 py-0.5 font-medium text-accent-green">
              Interactive
            </span>
          ) : null}
        </span>
      </button>

      {exercise && onPractise ? (
        <button
          type="button"
          onClick={() => onPractise(exercise)}
          className="mt-0.5 flex-shrink-0 rounded-lg border border-paper-grid px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
          aria-label={`Practise "${activity.title}"`}
        >
          Practise
        </button>
      ) : null}

      <ChevronRightIcon size={16} className="mt-1.5 flex-shrink-0 text-ink-soft/60" />
    </div>
  );
}

function ActivityDetail({
  activity,
  busy,
  onClose,
  onToggle,
}: {
  activity: DocumentActivity;
  busy: boolean;
  onClose: () => void;
  onToggle: (activity: DocumentActivity) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const status = activityStatus(activity);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-detail-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-paper-grid bg-surface p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 id="activity-detail-title" className="text-lg font-semibold text-ink">
              {activity.title}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded border border-paper-grid bg-white/5 px-2 py-0.5 text-ink-soft">
                {TYPE_LABELS[activity.type] ?? activity.type}
              </span>
              <span
                className={`rounded border px-2 py-0.5 ${
                  DIFFICULTY_TONE[activity.difficulty ?? "easy"]
                }`}
              >
                {activity.difficulty ?? "easy"}
              </span>
              <span className="text-ink-soft">{STATUS_LABEL[status]}</span>
              {activity.estimatedMinutes ? (
                <span className="inline-flex items-center gap-1 text-ink-soft">
                  <ClockIcon size={12} />
                  {activity.estimatedMinutes} min
                </span>
              ) : null}
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-white/10 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
            aria-label="Close activity details"
          >
            <CloseIcon size={20} />
          </button>
        </div>

        <section className="mb-4 rounded-xl border border-paper-grid bg-board-deep/60 p-4">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            What to do
          </h4>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
            {activity.description || activity.content}
          </p>
        </section>

        {activity.content && activity.content !== activity.description ? (
          <details className="group mb-4">
            <summary className="flex cursor-pointer items-center gap-2 rounded-lg p-2 text-sm font-medium text-ink-soft transition-colors hover:bg-white/5 motion-reduce:transition-none">
              <ChevronRightIcon
                size={14}
                className="text-ink-soft/60 transition-transform group-open:rotate-90 motion-reduce:transition-none"
              />
              Full activity text
            </summary>
            <p className="mt-2 whitespace-pre-wrap rounded-xl border border-paper-grid bg-board-deep/60 p-4 text-sm text-ink">
              {activity.content}
            </p>
          </details>
        ) : null}

        {activity.learningObjectives && activity.learningObjectives.length > 0 ? (
          <section className="mb-4">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Learning objectives
            </h4>
            <ul className="space-y-1">
              {activity.learningObjectives.map((objective) => (
                <li key={objective} className="flex items-start gap-2 text-sm text-ink">
                  <ArrowRightIcon size={14} className="mt-1 flex-shrink-0 text-accent-green" />
                  <span>{objective}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {activity.attempts.length > 0 ? (
          <section className="mb-4">
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Your attempts ({activity.attempts.length})
            </h4>
            <ol className="space-y-2">
              {[...activity.attempts].reverse().map((attempt: ActivityAttempt, index) => (
                <li
                  key={attempt.id}
                  className="rounded-lg border border-paper-grid bg-board-deep/60 p-3"
                >
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs text-ink-soft">
                    <span>Attempt {activity.attempts.length - index}</span>
                    <span>{new Date(attempt.timestamp).toLocaleString()}</span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-ink">{attempt.response}</p>
                  {attempt.feedback ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-accent-green">
                      {attempt.feedback}
                    </p>
                  ) : null}
                  {typeof attempt.score === "number" ? (
                    <p className="mt-1 text-xs text-ink-soft">Score: {attempt.score}%</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <div className="flex flex-wrap gap-3 border-t border-paper-grid pt-4">
          <button
            type="button"
            onClick={() => onToggle(activity)}
            disabled={busy}
            className={`min-h-11 flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-60 motion-reduce:transition-none ${
              status === "completed"
                ? "border border-paper-grid bg-white/5 text-ink hover:bg-white/10"
                : "bg-accent-green text-paper hover:bg-accent-green"
            }`}
          >
            {status === "completed" ? "Mark as not done" : "Mark as done"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 flex-1 rounded-xl border border-paper-grid px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function ActivityProgressTracker({
  sessionId,
  activities,
  checklist,
  onActivityToggle,
  onActivitySelect,
  documentSummary,
  exercises,
  resumeAt,
  onPractise,
  className = "",
}: ActivityProgressTrackerProps) {
  const [items, setItems] = useState<DocumentActivity[]>(activities ?? []);
  const [loadedDocument, setLoadedDocument] = useState<DocumentSummary | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("order");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<DocumentActivity | null>(null);
  /** Phase 7: exercises generated from this worksheet, when self-loading. */
  const [loadedExercises, setLoadedExercises] = useState<GeneratedExercise[]>([]);
  const [playing, setPlaying] = useState<Exercise | null>(null);

  // Controlled lists replace local state; a change in the parent always wins.
  useEffect(() => {
    if (activities) setItems(activities);
  }, [activities]);

  // Self-loading: only when the caller did not supply a list.
  useEffect(() => {
    if (activities && activities.length > 0) return;
    if (!sessionId) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .listActivities(sessionId)
      .then((result) => {
        if (!cancelled) {
          setItems(result.activities ?? []);
          setLoadedExercises(result.exercises ?? []);
          if (result.document) setLoadedDocument(result.document);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load the worksheet activities.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activities, sessionId]);

  const summary = useMemo(
    () => checklist ?? buildActivityChecklist(items),
    [checklist, items],
  );

  const progressPercent =
    summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0;

  const source = documentSummary ?? loadedDocument;
  const availableExercises = exercises && exercises.length > 0 ? exercises : loadedExercises;
  const openExercise = onPractise ?? ((exercise: Exercise) => setPlaying(exercise));

  const visible = useMemo(() => {
    const filtered =
      statusFilter === "all"
        ? items
        : items.filter((item) => activityStatus(item) === statusFilter);
    return sortActivities(filtered, sortBy);
  }, [items, statusFilter, sortBy]);

  const groups = useMemo(() => {
    const bySection = new Map<string, DocumentActivity[]>();
    for (const activity of visible) {
      const key = activity.section?.trim() || "All activities";
      const list = bySection.get(key);
      if (list) list.push(activity);
      else bySection.set(key, [activity]);
    }
    return [...bySection.entries()];
  }, [visible]);

  const handleToggle = useCallback(
    async (activity: DocumentActivity) => {
      const nextCompleted = !activity.completed;
      const previous = items;
      // Optimistic: the tick lands immediately, then the server confirms.
      setItems((current) =>
        current.map((item) =>
          item.id === activity.id
            ? {
                ...item,
                completed: nextCompleted,
                completedAt: nextCompleted
                  ? (item.completedAt ?? new Date().toISOString())
                  : undefined,
              }
            : item,
        ),
      );
      setSelected(null);
      setBusyId(activity.id);

      if (onActivityToggle) {
        onActivityToggle(activity.id, nextCompleted);
        setBusyId(null);
        return;
      }

      try {
        await api.updateActivityProgress(sessionId, activity.id, {
          completed: nextCompleted,
        });
      } catch {
        setItems(previous);
        setLoadError("Could not save that change. Check the server and try again.");
      } finally {
        setBusyId(null);
      }
    },
    [items, onActivityToggle, sessionId],
  );

  const handleOpen = useCallback(
    (activity: DocumentActivity) => {
      setSelected(activity);
      onActivitySelect?.(activity);
    },
    [onActivitySelect],
  );

  return (
    <section
      className={`flex min-h-0 flex-col ${className}`}
      aria-labelledby="activity-tracker-heading"
      data-testid="activity-progress-tracker"
    >
      <header className="rounded-2xl border border-paper-grid bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpenIcon size={18} className="text-brand-primary" />
            <h2 id="activity-tracker-heading" className="text-base font-semibold text-ink">
              Worksheet activities
            </h2>
            {summary.total > 0 ? (
              <span className="rounded-full border border-brand-primary/30 bg-brand-primary/10 px-2 py-0.5 text-xs font-medium text-brand-primary">
                {summary.completed} of {summary.total} done
              </span>
            ) : null}
          </div>
          <span className="text-xs text-ink-soft">
            {summary.completedMinutes} / {summary.estimatedTotalMinutes} min
          </span>
        </div>

        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
          aria-label="Worksheet completion"
        >
          <div
            className="h-full rounded-full bg-accent-green transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        {source ? (
          <p className="mt-1.5 text-xs text-ink-soft">
            Source: {source.pageCount} page{source.pageCount === 1 ? "" : "s"}
            {" · "}
            {source.sectionCount} section{source.sectionCount === 1 ? "" : "s"}
            {" · "}
            {source.blockCount} block{source.blockCount === 1 ? "" : "s"}
            {source.figureCount > 0
              ? ` · ${source.figureCount} figure${source.figureCount === 1 ? "" : "s"}`
              : ""}
          </p>
        ) : null}
        <p className="mt-1.5 text-xs text-ink-soft">
          {progressPercent}% complete
          {summary.inProgress > 0 ? ` · ${summary.inProgress} in progress` : ""}
          {summary.notStarted > 0 ? ` · ${summary.notStarted} not started` : ""}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-paper-grid pt-3">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by status">
            {FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => setStatusFilter(filter.id)}
                aria-pressed={statusFilter === filter.id}
                className={`min-h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                  statusFilter === filter.id
                    ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                    : "border-paper-grid text-ink-soft hover:bg-white/5 hover:text-ink"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Sort activities">
            <span className="mr-1 text-xs uppercase tracking-wide text-ink-soft">Sort</span>
            {SORTS.map((sort) => (
              <button
                key={sort.id}
                type="button"
                onClick={() => setSortBy(sort.id)}
                aria-pressed={sortBy === sort.id}
                className={`min-h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                  sortBy === sort.id
                    ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                    : "border-paper-grid text-ink-soft hover:bg-white/5 hover:text-ink"
                }`}
              >
                {sort.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {loadError ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-accent-red/30 bg-accent-red/10 px-3 py-2 text-xs text-accent-red"
        >
          {loadError}
        </p>
      ) : null}

      <div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {loading ? (
          <p className="rounded-2xl border border-paper-grid bg-surface p-6 text-center text-sm text-ink-soft">
            Loading worksheet activities...
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-paper-grid bg-surface p-8 text-center">
            <BookOpenIcon size={40} className="mx-auto mb-3 text-ink-soft/50" />
            <p className="text-sm text-ink">No worksheet activities yet.</p>
            <p className="mt-1 text-xs text-ink-soft">
              Upload a worksheet, PDF or slide deck and every task in it will be listed here.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-paper-grid bg-surface p-8 text-center">
            <ClockIcon size={36} className="mx-auto mb-3 text-ink-soft/50" />
            <p className="text-sm text-ink">
              Nothing matches the {statusFilter === "completed" ? "done" : "current"} filter.
            </p>
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className="mt-3 min-h-9 rounded-lg border border-paper-grid px-3 text-xs font-semibold text-ink transition-colors hover:bg-white/10 motion-reduce:transition-none"
            >
              Show all activities
            </button>
          </div>
        ) : (
          groups.map(([section, sectionActivities]) => {
            const isCollapsed = collapsed[section] === true;
            const sectionDone = sectionActivities.filter((a) => a.completed).length;
            return (
              <div
                key={section}
                className="overflow-hidden rounded-2xl border border-paper-grid bg-surface"
              >
                <button
                  type="button"
                  onClick={() =>
                    setCollapsed((current) => ({ ...current, [section]: !isCollapsed }))
                  }
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center justify-between gap-3 border-b border-paper-grid px-4 py-2.5 text-left transition-colors hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ChevronDownIcon
                      size={15}
                      className={`flex-shrink-0 text-ink-soft transition-transform motion-reduce:transition-none ${
                        isCollapsed ? "-rotate-90" : ""
                      }`}
                    />
                    <span className="truncate text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      {section}
                    </span>
                  </span>
                  <span className="flex-shrink-0 text-xs text-ink-soft">
                    {sectionDone} / {sectionActivities.length}
                  </span>
                </button>

                {isCollapsed ? null : (
                  <div className="divide-y divide-paper-grid" role="list">
                    {sectionActivities.map((activity) => (
                      <ActivityRow
                        key={activity.id}
                        activity={activity}
                        status={activityStatus(activity)}
                        busy={busyId === activity.id}
                        isResume={resumeAt === visible.indexOf(activity) + 1}
                        exercise={
                          availableExercises.find(
                            (generated) => generated.activityId === activity.id,
                          )?.exercise
                        }
                        onToggle={handleToggle}
                        onOpen={handleOpen}
                        onPractise={openExercise}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {selected ? (
        <ActivityDetail
          activity={selected}
          busy={busyId === selected.id}
          onClose={() => setSelected(null)}
          onToggle={handleToggle}
        />
      ) : null}

      {playing ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Worksheet exercise"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPlaying(null);
          }}
        >
          <ExercisePanel
            className="max-h-[85vh] w-full max-w-2xl"
            exercise={playing}
            onClose={() => setPlaying(null)}
          />
        </div>
      ) : null}
    </section>
  );
}
