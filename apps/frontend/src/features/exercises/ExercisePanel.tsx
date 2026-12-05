/**
 * Practice panel: pick an interactive exercise, or open the one the lesson
 * suggested. The catalog ships with the app, so practice works offline and
 * with no model call.
 */
import { useState } from "react";
import {
  BUILT_IN_EXERCISES,
  getBuiltInExercise,
  type Exercise,
} from "@local-live-tutor/shared";

import { ArrowRightIcon, CloseIcon, SparklesIcon } from "../../components/Icons";
import { ExercisePlayer } from "./ExercisePlayer";

const KIND_LABEL: Record<Exercise["kind"], string> = {
  label_diagram: "Label a diagram",
  manipulate_math: "Move the numbers",
  scenario: "Run a scenario",
  matching: "Match the pairs",
  ordering: "Put in order",
  fill_blank: "Fill in the blanks",
  numeric_steps: "Work the steps",
  short_answer: "Explain in writing",
};

const KIND_HINT: Record<Exercise["kind"], string> = {
  label_diagram: "Drag each label onto the part it names",
  manipulate_math: "Change a parameter and watch what the formula does",
  scenario: "Make a decision at each stage and see the consequence",
  matching: "Pair each item with the one it belongs with",
  ordering: "Move the steps until the sequence is right",
  fill_blank: "Type the missing words",
  numeric_steps: "Answer one step at a time",
  short_answer: "Write your own explanation and get rubric feedback",
};

export interface ExercisePanelProps {
  /** Optional starting exercise id (for example from a lesson topic). */
  initialExerciseId?: string;
  /** Phase 7: play this exact exercise (one generated from the worksheet). */
  exercise?: Exercise;
  onClose?: () => void;
  onAskTutor?: (message: string) => void;
  className?: string;
}

export function ExercisePanel({
  initialExerciseId,
  exercise,
  onClose,
  onAskTutor,
  className = "",
}: ExercisePanelProps) {
  const [activeId, setActiveId] = useState<string | null>(
    initialExerciseId && getBuiltInExercise(initialExerciseId) ? initialExerciseId : null,
  );
  const active = exercise ?? (activeId ? getBuiltInExercise(activeId) : undefined);

  if (active) {
    return (
      <div className={`flex min-h-0 flex-col gap-3 ${className}`}>
        <ExercisePlayer
          key={active.id}
          exercise={active}
          onClose={() => setActiveId(null)}
          className="min-h-0 flex-1"
        />
        {onAskTutor ? (
          <button
            type="button"
            onClick={() =>
              onAskTutor(
                `I just tried the exercise "${active.title}". Walk me through the reasoning behind it without giving me the answer first.`,
              )
            }
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-paper-grid bg-surface px-4 text-sm font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
          >
            <SparklesIcon size={16} />
            Ask the tutor about this
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-paper-grid bg-surface ${className}`}
      aria-labelledby="exercise-panel-heading"
    >
      <header className="flex items-start justify-between gap-3 border-b border-paper-grid px-4 py-3">
        <div>
          <h2 id="exercise-panel-heading" className="text-base font-semibold text-ink">
            Practice by doing
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            Three ways to move something yourself instead of reading about it.
          </p>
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

      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
        {BUILT_IN_EXERCISES.map((exercise) => (
          <li key={exercise.id}>
            <button
              type="button"
              onClick={() => setActiveId(exercise.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-paper-grid bg-board-deep/40 p-3 text-left transition-colors hover:bg-white/[0.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
            >
              <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-brand-primary/15 text-brand-primary">
                <SparklesIcon size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{exercise.title}</span>
                <span className="mt-0.5 block text-xs text-ink-soft">
                  {KIND_LABEL[exercise.kind]} · {KIND_HINT[exercise.kind]}
                </span>
              </span>
              <ArrowRightIcon size={16} className="flex-shrink-0 text-ink-soft" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
