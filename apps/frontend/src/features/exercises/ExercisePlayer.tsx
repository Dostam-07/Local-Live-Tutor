/**
 * Exercise player: holds the submission for one exercise, renders the right
 * interaction, scores it deterministically, and shows per-item feedback.
 */
import { useMemo, useState } from "react";
import {
  deterministicShuffle,
  scoreExercise,
  valuesFrom,
  type Exercise,
  type ExerciseScore,
  type ExerciseSubmission,
} from "@local-live-tutor/shared";

import { CheckCircleIcon, CloseIcon, SparklesIcon } from "../../components/Icons";
import { DragLabelDiagram } from "./DragLabelDiagram";
import { ManipulableMath } from "./ManipulableMath";
import { ScenarioSimulation } from "./ScenarioSimulation";
import {
  FillBlankForm,
  MatchingBoard,
  NumericStepsForm,
  OrderingBoard,
  ShortAnswerForm,
} from "./NewExerciseKinds";

export interface ExercisePlayerProps {
  exercise: Exercise;
  onClose?: () => void;
  onScore?: (score: ExerciseScore) => void;
  className?: string;
}

export function ExercisePlayer({
  exercise,
  onClose,
  onScore,
  className = "",
}: ExercisePlayerProps) {
  const [placements, setPlacements] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, number>>(() =>
    exercise.kind === "manipulate_math" ? valuesFrom(exercise) : {},
  );
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [blanks, setBlanks] = useState<Record<string, string>>({});
  const [response, setResponse] = useState("");
  const [order, setOrder] = useState<string[]>(() =>
    exercise.kind === "ordering"
      ? deterministicShuffle(
          exercise.items.map((item) => item.id),
          exercise.id,
        )
      : [],
  );
  const [score, setScore] = useState<ExerciseScore | null>(null);

  const submission = useMemo<ExerciseSubmission>(
    () => ({ placements, values, taskAnswers: answers, choices, blanks, response, order }),
    [placements, values, answers, choices, blanks, response, order],
  );

  const submit = () => {
    const result = scoreExercise(exercise, submission);
    setScore(result);
    onScore?.(result);
  };

  const reset = () => {
    setScore(null);
    setPlacements({});
    setAnswers({});
    setChoices({});
    setBlanks({});
    setResponse("");
    setOrder(
      exercise.kind === "ordering"
        ? deterministicShuffle(
            exercise.items.map((item) => item.id),
            exercise.id,
          )
        : [],
    );
    setValues(exercise.kind === "manipulate_math" ? valuesFrom(exercise) : {});
  };

  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-paper-grid bg-surface ${className}`}
      aria-labelledby="exercise-player-heading"
    >
      <header className="flex items-start justify-between gap-3 border-b border-paper-grid px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-primary">
            Practice
          </p>
          <h2 id="exercise-player-heading" className="text-base font-semibold text-ink">
            {exercise.title}
          </h2>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close practice"
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-white/10 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
          >
            <CloseIcon size={20} />
          </button>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {exercise.kind === "label_diagram" ? (
          <DragLabelDiagram
            exercise={exercise}
            placements={placements}
            onChange={setPlacements}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "manipulate_math" ? (
          <ManipulableMath
            exercise={exercise}
            values={values}
            answers={answers}
            onValuesChange={setValues}
            onAnswersChange={setAnswers}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "scenario" ? (
          <ScenarioSimulation
            exercise={exercise}
            choices={choices}
            onChange={setChoices}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "matching" ? (
          <MatchingBoard
            exercise={exercise}
            placements={placements}
            onChange={setPlacements}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "ordering" ? (
          <OrderingBoard
            exercise={exercise}
            order={order}
            onChange={setOrder}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "fill_blank" ? (
          <FillBlankForm
            exercise={exercise}
            answers={blanks}
            onChange={setBlanks}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "numeric_steps" ? (
          <NumericStepsForm
            exercise={exercise}
            answers={answers}
            onChange={setAnswers}
            disabled={score !== null}
          />
        ) : null}

        {exercise.kind === "short_answer" ? (
          <ShortAnswerForm
            exercise={exercise}
            response={response}
            onChange={setResponse}
            disabled={score !== null}
          />
        ) : null}

        {score ? (
          <div
            aria-live="polite"
            className={`mt-4 rounded-xl border p-4 ${
              score.passed
                ? "border-accent-green/30 bg-accent-green/10"
                : "border-highlight/30 bg-highlight/10"
            }`}
          >
            <div className="flex items-center gap-2">
              {score.passed ? (
                <CheckCircleIcon size={18} className="text-accent-green" />
              ) : (
                <SparklesIcon size={18} className="text-highlight" />
              )}
              <p className="text-sm font-semibold text-ink">{score.summary}</p>
            </div>
            <ul className="mt-2 space-y-1.5">
              {score.items.map((item) => (
                <li key={item.id} className="flex items-start gap-2 text-xs text-ink-soft">
                  <span
                    className={`mt-0.5 inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full ${
                      item.correct
                        ? "bg-accent-green/20 text-accent-green"
                        : "bg-highlight/20 text-highlight"
                    }`}
                    aria-hidden="true"
                  >
                    {item.correct ? <CheckCircleIcon size={10} /> : <CloseIcon size={10} />}
                  </span>
                  <span>{item.feedback}</span>
                </li>
              ))}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-semibold text-ink">
                Why this works
              </summary>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">{exercise.explanation}</p>
            </details>
          </div>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-paper-grid px-4 py-3">
        <button
          type="button"
          onClick={submit}
          disabled={score !== null}
          className="min-h-11 flex-1 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-paper transition-colors hover:bg-brand-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
        >
          Check my answers
        </button>
        <button
          type="button"
          onClick={reset}
          className="min-h-11 rounded-xl border border-paper-grid px-4 text-sm font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
        >
          Start again
        </button>
      </footer>
    </section>
  );
}
