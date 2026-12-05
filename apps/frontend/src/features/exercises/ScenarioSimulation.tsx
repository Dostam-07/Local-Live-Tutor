/**
 * Scenario simulation: a situation, a decision, a consequence, then the next
 * stage. Feedback appears immediately after each choice so the student learns
 * from the branch they took rather than at the end of a score sheet.
 */
import { useState } from "react";
import type { ScenarioExercise } from "@local-live-tutor/shared";

import { CheckCircleIcon, CloseIcon } from "../../components/Icons";

export interface ScenarioSimulationProps {
  exercise: ScenarioExercise;
  choices: Record<string, string>;
  onChange: (choices: Record<string, string>) => void;
  /** Called once the final stage has an answer. */
  onComplete?: (choices: Record<string, string>) => void;
  disabled?: boolean;
}

export function ScenarioSimulation({
  exercise,
  choices,
  onChange,
  onComplete,
  disabled = false,
}: ScenarioSimulationProps) {
  const [stageIndex, setStageIndex] = useState(0);
  const stage = exercise.stages[stageIndex];
  const chosenId = stage ? choices[stage.id] : undefined;
  const chosen = stage?.choices.find((choice) => choice.id === chosenId);
  const isLast = stageIndex === exercise.stages.length - 1;

  if (!stage) return null;

  const choose = (choiceId: string) => {
    if (disabled) return;
    const next = { ...choices, [stage.id]: choiceId };
    onChange(next);
    if (isLast) onComplete?.(next);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-ink">{exercise.prompt}</p>

      <ol className="flex flex-wrap gap-2" aria-label="Scenario progress">
        {exercise.stages.map((candidate, index) => {
          const answered = Boolean(choices[candidate.id]);
          return (
            <li key={candidate.id}>
              <button
                type="button"
                onClick={() => setStageIndex(index)}
                aria-current={index === stageIndex ? "step" : undefined}
                className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                  index === stageIndex
                    ? "border-brand-primary bg-brand-primary text-paper"
                    : answered
                      ? "border-accent-green/60 bg-accent-green/15 text-accent-green"
                      : "border-paper-grid text-ink-soft hover:bg-white/10"
                }`}
                aria-label={`Stage ${index + 1}${answered ? ", answered" : ""}`}
              >
                {index + 1}
              </button>
            </li>
          );
        })}
      </ol>

      <section className="rounded-xl border border-paper-grid bg-board-deep/60 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-primary">
          Stage {stageIndex + 1} of {exercise.stages.length}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ink">{stage.situation}</p>
        <p className="mt-3 text-sm font-semibold text-ink">{stage.question}</p>

        <div className="mt-3 space-y-2" role="group" aria-label="Choose a response">
          {stage.choices.map((choice) => {
            const selected = choice.id === chosenId;
            return (
              <button
                key={choice.id}
                type="button"
                onClick={() => choose(choice.id)}
                disabled={disabled}
                aria-pressed={selected}
                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed motion-reduce:transition-none ${
                  selected
                    ? "border-brand-primary/60 bg-brand-primary/10 text-ink"
                    : "border-paper-grid bg-white/[0.03] text-ink hover:bg-white/[0.07]"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border ${
                    selected
                      ? "border-brand-primary text-brand-primary"
                      : "border-paper-grid text-transparent"
                  }`}
                  aria-hidden="true"
                >
                  <span className="h-2 w-2 rounded-full bg-current" />
                </span>
                <span>{choice.text}</span>
              </button>
            );
          })}
        </div>

        {chosen ? (
          <div
            aria-live="polite"
            className={`mt-3 flex items-start gap-2 rounded-lg p-3 text-sm ${
              chosen.correct
                ? "bg-accent-green/10 text-accent-green"
                : "bg-highlight/10 text-highlight"
            }`}
          >
            {chosen.correct ? (
              <CheckCircleIcon size={16} className="mt-0.5 flex-shrink-0 text-accent-green" />
            ) : (
              <CloseIcon size={16} className="mt-0.5 flex-shrink-0 text-highlight" />
            )}
            <p>{chosen.feedback}</p>
          </div>
        ) : null}
      </section>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setStageIndex((index) => Math.max(0, index - 1))}
          disabled={stageIndex === 0}
          className="min-h-11 rounded-xl border border-paper-grid px-4 text-sm font-semibold text-ink transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
        >
          Previous stage
        </button>
        <button
          type="button"
          onClick={() =>
            setStageIndex((index) => Math.min(exercise.stages.length - 1, index + 1))
          }
          disabled={isLast || !chosen}
          className="min-h-11 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-paper transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
        >
          Next stage
        </button>
      </div>
    </div>
  );
}
