/**
 * Phase 7 interactions: matching, ordering, fill-in-the-blank, multi-step
 * numeric, and rubric-scored short answer. One component per kind, all
 * controlled by ExercisePlayer so scoring stays in shared code.
 */
import { useMemo, useState } from "react";
import type {
  FillBlankExercise,
  MatchingExercise,
  NumericStepsExercise,
  OrderingExercise,
  ShortAnswerExercise,
} from "@local-live-tutor/shared";

const box =
  "rounded-lg border border-paper-grid bg-surface-raised px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";
const note = "text-xs leading-relaxed text-ink-soft";

/** Deterministic shuffle: same exercise, same order, no Math.random. */
function shuffled<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 100003;
  for (let i = out.length - 1; i > 0; i--) {
    hash = (hash * 1103515245 + 12345) % 2147483647;
    const j = Math.abs(hash) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ---------------------------------------------------------------------------
// matching
// ---------------------------------------------------------------------------

export function MatchingBoard({
  exercise,
  placements,
  onChange,
  disabled,
}: {
  exercise: MatchingExercise;
  placements: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled: boolean;
}) {
  const [activeLeft, setActiveLeft] = useState<string | null>(null);
  const right = useMemo(() => {
    const options = exercise.pairs.map((pair) => ({ id: pair.id, text: pair.right }));
    for (const [index, text] of (exercise.distractors ?? []).entries()) {
      options.push({ id: `distractor-${index}`, text });
    }
    return shuffled(options, exercise.id);
  }, [exercise]);

  const pick = (leftId: string) => {
    if (disabled) return;
    setActiveLeft((current) => (current === leftId ? null : leftId));
  };
  const assign = (rightId: string) => {
    if (disabled || !activeLeft) return;
    onChange({ ...placements, [activeLeft]: rightId });
    setActiveLeft(null);
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Left
        </p>
        {exercise.pairs.map((pair) => {
          const chosenId = placements[pair.id];
          const chosen = right.find((option) => option.id === chosenId);
          return (
            <button
              key={pair.id}
              type="button"
              disabled={disabled}
              aria-pressed={activeLeft === pair.id}
              onClick={() => pick(pair.id)}
              className={`${box} flex min-h-11 flex-col items-start gap-1 text-left ${
                activeLeft === pair.id ? "ring-2 ring-brand-primary" : ""
              }`}
            >
              <span className="font-medium">{pair.left}</span>
              <span className={note}>
                {chosen ? `Matched: ${chosen.text}` : "Choose a match on the right"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Right
        </p>
        {right.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={disabled || !activeLeft}
            onClick={() => assign(option.id)}
            className={`${box} min-h-11 text-left ${activeLeft ? "" : "opacity-70"}`}
          >
            {option.text}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ordering
// ---------------------------------------------------------------------------

export function OrderingBoard({
  exercise,
  order,
  onChange,
  disabled,
}: {
  exercise: OrderingExercise;
  order: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const initial = useMemo(
    () => shuffled(exercise.items.map((item) => item.id), exercise.id),
    [exercise],
  );
  const current = order.length === exercise.items.length ? order : initial;
  const move = (index: number, delta: -1 | 1) => {
    if (disabled) return;
    const target = index + delta;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };
  const textFor = (id: string) => exercise.items.find((item) => item.id === id)?.text ?? "";

  return (
    <ol className="flex flex-col gap-2">
      {current.map((id, index) => (
        <li key={id} className={`${box} flex items-center gap-2`}>
          <span className="w-5 flex-shrink-0 text-xs font-semibold text-ink-soft">
            {index + 1}
          </span>
          <span className="min-w-0 flex-1">{textFor(id)}</span>
          <span className="flex flex-shrink-0 gap-1">
            <button
              type="button"
              aria-label={`Move step ${index + 1} up`}
              disabled={disabled || index === 0}
              onClick={() => move(index, -1)}
              className="h-9 w-9 rounded-md border border-paper-grid text-sm text-ink disabled:opacity-40"
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move step ${index + 1} down`}
              disabled={disabled || index === current.length - 1}
              onClick={() => move(index, 1)}
              className="h-9 w-9 rounded-md border border-paper-grid text-sm text-ink disabled:opacity-40"
            >
              ↓
            </button>
          </span>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// fill in the blank
// ---------------------------------------------------------------------------

export function FillBlankForm({
  exercise,
  answers,
  onChange,
  disabled,
}: {
  exercise: FillBlankExercise;
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled: boolean;
}) {
  const parts = exercise.template.split(/(\{\{[a-zA-Z0-9_-]+\}\})/);
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm leading-relaxed text-ink">
        {parts.map((part, index) => {
          const match = /^\{\{([a-zA-Z0-9_-]+)\}\}$/.exec(part);
          if (!match) return <span key={index}>{part}</span>;
          const blankId = match[1]!;
          const blank = exercise.blanks.find((item) => item.id === blankId);
          return (
            <input
              key={index}
              aria-label={blank?.hint ?? `Blank ${index + 1}`}
              value={answers[blankId] ?? ""}
              disabled={disabled}
              onChange={(event) => onChange({ ...answers, [blankId]: event.target.value })}
              placeholder="..."
              className="w-32 rounded-md border border-paper-grid bg-surface-raised px-2 py-1 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            />
          );
        })}
      </p>
      <ul className="flex flex-col gap-1">
        {exercise.blanks.map((blank) => (
          <li key={blank.id} className={note}>
            {blank.hint ?? blank.id}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// multi-step numeric
// ---------------------------------------------------------------------------

export function NumericStepsForm({
  exercise,
  answers,
  onChange,
  disabled,
}: {
  exercise: NumericStepsExercise;
  answers: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
  disabled: boolean;
}) {
  return (
    <ol className="flex flex-col gap-3">
      {exercise.steps.map((step, index) => (
        <li key={step.id} className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm text-ink">
            <span>
              <span className="font-semibold text-ink-soft">Step {index + 1}. </span>
              {step.prompt}
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              disabled={disabled}
              value={Number.isFinite(answers[step.id]) ? String(answers[step.id]) : ""}
              onChange={(event) => {
                const value = event.target.value === "" ? Number.NaN : Number(event.target.value);
                onChange({ ...answers, [step.id]: value });
              }}
              className="w-40 rounded-md border border-paper-grid bg-surface-raised px-2 py-1 text-sm text-ink"
            />
          </label>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// rubric-scored short answer
// ---------------------------------------------------------------------------

export function ShortAnswerForm({
  exercise,
  response,
  onChange,
  disabled,
}: {
  exercise: ShortAnswerExercise;
  response: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  const wordCount = response.trim() === "" ? 0 : response.trim().split(/\s+/).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink">{exercise.prompt}</p>
      <textarea
        aria-label="Your answer"
        value={response}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        rows={6}
        className="w-full resize-y rounded-lg border border-paper-grid bg-surface-raised px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      />
      <p className={note}>
        {wordCount} words · at least {exercise.minWords}
      </p>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          What earns the points
        </p>
        <ul className="mt-1 list-disc pl-5">
          {exercise.criteria.map((criterion) => (
            <li key={criterion.id} className={note}>
              {criterion.label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
