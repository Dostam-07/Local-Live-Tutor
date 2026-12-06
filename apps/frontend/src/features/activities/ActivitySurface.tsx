/**
 * Interactive activity surface (Phase 20).
 *
 * One panel that runs any authored activity on the blackboard: it asks the
 * lesson for an activity, renders the right board for the kind, saves work in
 * progress, submits for deterministic grading, and then offers real follow-up
 * teaching. The teaching itself goes through the normal tutor turn, so "explain
 * again" is a new explanation rather than a new paragraph on this card.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ACTIVITY_KINDS,
  ACTIVITY_LABELS,
  type ActivityEvaluation,
  type ActivityKind,
  type ActivitySpec,
  type ActivitySubmission,
  type Difficulty,
  type ItemEvaluation,
} from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { CellsBoard } from "./CellsBoard";
import { LabelBoard } from "./LabelBoard";
import { MatchBoard } from "./MatchBoard";
import { CategorizeBoard, OrderBoard } from "./OrderAndSort";

type FollowUp = {
  id: string;
  label: string;
  handledBy: "local" | "tutor";
  tutorInstruction: string;
};

interface RunSummary {
  id: string;
  kind: string;
  concept: string;
  difficulty: string;
  state: string | null;
  percent: number | null;
  attempts: number;
  activity: ActivitySpec;
  draft: ActivitySubmission;
}

export interface ActivitySurfaceProps {
  sessionId: string;
  onAskTutor: (message: string) => void;
  onClose?: () => void;
  className?: string;
}

const DIFFICULTIES: Array<{ id: Difficulty; label: string }> = [
  { id: "foundation", label: "Easier" },
  { id: "core", label: "Standard" },
  { id: "stretch", label: "Harder" },
];

const STATE_TEXT: Record<string, string> = {
  correct: "Every answer is right.",
  partial: "Part of this is right.",
  incorrect: "Not right yet.",
  incomplete: "Still some empty answers.",
  needs_clarification: "One answer needs a second look.",
};

function blankSubmission(): ActivitySubmission {
  return { matches: {}, cells: {}, labels: {}, order: [], groups: {} };
}

/** How many answers are filled in, for the progress line. */
function filledCount(spec: ActivitySpec, submission: ActivitySubmission): { filled: number; total: number } {
  switch (spec.kind) {
    case "matching":
      return { filled: Object.values(submission.matches ?? {}).filter(Boolean).length, total: spec.left.length };
    case "cells":
      return { filled: Object.values(submission.cells ?? {}).filter(Boolean).length, total: spec.cells.length };
    case "label_diagram":
      return { filled: Object.values(submission.labels ?? {}).filter(Boolean).length, total: spec.regions.length };
    case "ordering":
      return { filled: (submission.order ?? []).length, total: spec.items.length };
    case "categorize":
      return { filled: Object.values(submission.groups ?? {}).filter(Boolean).length, total: spec.items.length };
  }
}

const initialState = (spec: ActivitySpec): ActivitySubmission => {
  if (spec.kind === "ordering") {
    // Show the steps in a stable, non-answer order: reverse of the source is
    // the least hint-like starting point.
    return { ...blankSubmission(), order: [...spec.items.map((item) => item.id)].reverse() };
  }
  return blankSubmission();
};

export function ActivitySurface({ sessionId, onAskTutor, onClose, className = "" }: ActivitySurfaceProps) {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivitySpec | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [submission, setSubmission] = useState<ActivitySubmission>(blankSubmission());
  const [evaluation, setEvaluation] = useState<ActivityEvaluation | null>(null);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [solution, setSolution] = useState<Array<{ id: string; text: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [kind, setKind] = useState<ActivityKind | "auto">("auto");
  const [difficulty, setDifficulty] = useState<Difficulty>("core");
  const saveTimer = useRef<number | null>(null);

  const loadRuns = useCallback(async () => {
    try {
      const result = await api.listActivityRuns(sessionId);
      setRuns(result.activities as RunSummary[]);
    } catch {
      setRuns([]);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const open = (run: RunSummary) => {
    setActivity(run.activity);
    setRunId(run.id);
    setAttempts(run.attempts);
    setSubmission({
      ...initialState(run.activity),
      ...run.draft,
    });
    setEvaluation(null);
    setFollowUps([]);
    setHint(null);
    setSolution(null);
    setError(null);
  };

  const draft = useMemo(() => submission, [submission]);

  // Save work in progress so an interrupted session resumes where it stopped.
  useEffect(() => {
    if (!runId || !activity) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void api.saveActivityDraft(runId, draft).catch(() => undefined);
    }, 700);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [draft, runId, activity]);

  const generate = async (options: { kind?: ActivityKind; difficulty?: Difficulty } = {}) => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.generateActivity(sessionId, {
        ...(options.kind ?? (kind === "auto" ? undefined : kind)
          ? { kind: options.kind ?? (kind as ActivityKind) }
          : {}),
        difficulty: options.difficulty ?? difficulty,
      });
      setActivity(result.activity);
      setRunId(result.run.id);
      setAttempts(result.run.attempts);
      setSubmission({ ...initialState(result.activity), ...result.run.draft });
      setEvaluation(null);
      setFollowUps([]);
      setHint(null);
      setSolution(null);
      // Put the activity on the board itself: the heading and the instruction
      // are part of the lesson, not a modal's private text.
      void api
        .applyWhiteboardTransaction(sessionId, {
          actor: "tutor",
          strictVersion: false,
          operations: [
            {
              objectId: `activity-${result.activity.id}`,
              type: "create_section",
              payload: {
                objectId: `activity-${result.activity.id}`,
                title: ACTIVITY_LABELS[result.activity.kind],
                subtitle: result.activity.concept,
              },
            },
            {
              objectId: `activity-brief-${result.activity.id}`,
              type: "write",
              payload: {
                objectId: `activity-brief-${result.activity.id}`,
                text: result.activity.instructions,
                kind: "explanation",
              },
            },
          ],
        })
        .catch(() => undefined);
      void loadRuns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No activity could be prepared for this lesson.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!runId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.submitActivity(runId, submission);
      setEvaluation(result.evaluation);
      setFollowUps(result.followUps);
      setAttempts(result.attempts);
      void loadRuns();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That activity could not be graded.");
    } finally {
      setBusy(false);
    }
  };

  const askHint = async () => {
    if (!runId) return;
    try {
      const result = await api.requestActivityHint(runId);
      setHint(result.hint);
    } catch {
      setError("No hint is available for this activity.");
    }
  };

  const reveal = async () => {
    if (!runId) return;
    try {
      const result = await api.revealActivitySolution(runId);
      setSolution(result.solution);
    } catch {
      setError("The solution could not be shown.");
    }
  };

  const handleFollowUp = (action: FollowUp) => {
    if (action.handledBy === "tutor") {
      onAskTutor(action.tutorInstruction);
      return;
    }
    switch (action.id) {
      case "try_again":
        setEvaluation(null);
        setFollowUps([]);
        setHint(null);
        setSolution(null);
        break;
      case "hint":
        void askHint();
        break;
      case "show_solution":
        void reveal();
        break;
      case "another":
        void generate({});
        break;
      case "easier":
        void generate({ difficulty: "foundation" });
        break;
      case "harder":
        void generate({ difficulty: "stretch" });
        break;
      default:
        break;
    }
  };

  const itemVerdicts = useMemo<ItemEvaluation[] | undefined>(
    () => evaluation?.items,
    [evaluation],
  );

  if (!activity) {
    const resumable = runs.filter((run) => run.state !== "correct");
    return (
      <div className={`flex min-h-0 flex-col gap-3 ${className}`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Interactive activities</h2>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-paper-grid px-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              Close
            </button>
          ) : null}
        </div>

        <p className="text-sm leading-relaxed text-ink-soft">
          Practise this lesson by connecting ideas, filling cells, sorting or labelling - the tutor
          grades each answer and teaches from your mistakes.
        </p>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Format
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as ActivityKind | "auto")}
              className="min-h-11 rounded-lg border border-paper-grid bg-surface-raised px-2 text-sm font-medium text-ink"
            >
              <option value="auto">Choose for me</option>
              {ACTIVITY_KINDS.map((entry) => (
                <option key={entry} value={entry}>
                  {ACTIVITY_LABELS[entry]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Difficulty
            <select
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as Difficulty)}
              className="min-h-11 rounded-lg border border-paper-grid bg-surface-raised px-2 text-sm font-medium text-ink"
            >
              {DIFFICULTIES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => void generate({})}
            className="min-h-11 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-60"
          >
            {busy ? "Preparing..." : "Start an activity"}
          </button>
        </div>

        {loadError ? (
          <p role="status" className="rounded-lg border border-amber-300/50 bg-amber-400/10 p-2 text-sm text-ink">
            {loadError}
          </p>
        ) : null}
        <span data-testid="activity-run-count" className="sr-only">
          {runs.length}
        </span>
        {resumable.length > 0 ? (
          <div className="rounded-xl border border-paper-grid bg-surface p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Pick up where you stopped
            </p>
            <ul className="flex flex-col gap-1">
              {resumable.slice(0, 5).map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    onClick={() => open(run)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm text-ink hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <span className="min-w-0">
                      {ACTIVITY_LABELS[run.activity.kind]} - {run.concept}
                    </span>
                    <span className="text-xs text-ink-soft">
                      {run.state ? STATE_TEXT[run.state] ?? run.state : "not started"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <p role="status" className="rounded-lg border border-amber-300/50 bg-amber-400/10 p-2 text-sm text-ink">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const progress = filledCount(activity, submission);

  return (
    <div className={`flex min-h-0 flex-col gap-3 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{activity.title}</h2>
          <p className="text-xs text-ink-soft">
            {activity.objective} - attempt {Math.max(1, attempts + (evaluation ? 0 : 1))}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setActivity(null);
              setEvaluation(null);
              void loadRuns();
            }}
            className="min-h-11 rounded-xl border border-paper-grid px-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            Activities
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-paper-grid px-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              Close
            </button>
          ) : null}
        </div>
      </div>

      <p className="rounded-lg border border-paper-grid bg-surface px-3 py-2 text-sm leading-relaxed text-ink">
        {activity.instructions}
      </p>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {activity.kind === "matching" ? (
          <MatchBoard
            activity={activity}
            matches={submission.matches ?? {}}
            onChange={(matches) => setSubmission((current) => ({ ...current, matches }))}
            disabled={busy}
            evaluation={itemVerdicts}
          />
        ) : null}
        {activity.kind === "cells" ? (
          <CellsBoard
            activity={activity}
            answers={submission.cells ?? {}}
            onChange={(cells) => setSubmission((current) => ({ ...current, cells }))}
            disabled={busy}
            evaluation={itemVerdicts}
          />
        ) : null}
        {activity.kind === "label_diagram" ? (
          <LabelBoard
            activity={activity}
            labels={submission.labels ?? {}}
            onChange={(labels) => setSubmission((current) => ({ ...current, labels }))}
            disabled={busy}
            evaluation={itemVerdicts}
          />
        ) : null}
        {activity.kind === "ordering" ? (
          <OrderBoard
            activity={activity}
            order={submission.order ?? []}
            onChange={(order) => setSubmission((current) => ({ ...current, order }))}
            disabled={busy}
            evaluation={itemVerdicts}
          />
        ) : null}
        {activity.kind === "categorize" ? (
          <CategorizeBoard
            activity={activity}
            groups={submission.groups ?? {}}
            onChange={(groups) => setSubmission((current) => ({ ...current, groups }))}
            disabled={busy}
            evaluation={itemVerdicts}
          />
        ) : null}
      </div>

      {hint ? (
        <p role="status" className="rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/10 p-2 text-sm text-ink">
          Hint: {hint}
        </p>
      ) : null}

      {solution ? (
        <div className="rounded-lg border border-paper-grid bg-surface p-2">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">Solution</p>
          <ul className="flex flex-col gap-0.5 text-sm text-ink">
            {solution.map((entry) => (
              <li key={entry.id}>{entry.text}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {evaluation ? (
        <div className="rounded-xl border border-paper-grid bg-surface p-3" aria-live="polite">
          <p className="text-sm font-semibold text-ink">
            {STATE_TEXT[evaluation.state] ?? evaluation.state}
          </p>
          {/* The summary already carries the count; repeating it read as a glitch. */}
          <p className="mt-1 text-sm text-ink-soft">{evaluation.summary}</p>
          {evaluation.items.some((item) => item.state !== "correct") ? (
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {evaluation.items
                .filter((item) => item.state !== "correct")
                .slice(0, 4)
                .map((item) => (
                  <li key={item.id} className="text-ink-soft">
                    {item.feedback}
                  </li>
                ))}
            </ul>
          ) : null}
          {evaluation.misconceptions.length > 0 ? (
            <p className="mt-2 text-sm text-ink">
              What this shows: {evaluation.misconceptions[0]!.summary}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {followUps.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => handleFollowUp(action)}
                className="min-h-11 rounded-xl border border-paper-grid px-3 text-sm font-semibold text-ink hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                {action.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-soft">
            {progress.filled} of {progress.total} answered. Work is saved as you go.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void askHint()}
              className="min-h-11 rounded-xl border border-paper-grid px-3 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              Hint
            </button>
            <button
              type="button"
              disabled={busy || progress.filled === 0}
              onClick={() => void submit()}
              className="min-h-11 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-60"
            >
              {busy ? "Checking..." : "Submit"}
            </button>
          </div>
        </div>
      )}

      {error ? (
        <p role="status" className="rounded-lg border border-amber-300/50 bg-amber-400/10 p-2 text-sm text-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
