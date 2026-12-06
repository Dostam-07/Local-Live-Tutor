/**
 * Fill the empty cells (Phase 20).
 *
 * The passage keeps its own layout: text runs in reading order and every blank
 * is a board cell. Options are chips that can be dragged into a cell, or tapped
 * then tapped into a cell (the touch and keyboard path). Distractors are
 * offered on purpose; nothing says how many are wrong.
 */
import { useMemo, useState } from "react";
import type { CellsActivity, ItemEvaluation } from "@local-live-tutor/shared";

const CELL = /^\{\{([a-zA-Z0-9_-]+)\}\}$/;

export interface CellsBoardProps {
  activity: CellsActivity;
  answers: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  evaluation?: ItemEvaluation[];
}

const stateStyle: Record<string, string> = {
  correct: "border-emerald-300/70 bg-emerald-400/10",
  incorrect: "border-rose-300/70 bg-rose-400/10",
  partial: "border-amber-300/70 bg-amber-400/10",
  needs_clarification: "border-sky-300/70 bg-sky-400/10",
  incomplete: "border-dashed border-[#FACC15] bg-[#FACC15]/5",
};

export function CellsBoard({ activity, answers, onChange, disabled, evaluation }: CellsBoardProps) {
  const [held, setHeld] = useState<string | null>(null);
  const parts = useMemo(() => activity.template.split(/(\{\{[a-zA-Z0-9_-]+\}\})/), [activity.template]);
  const verdicts = useMemo(() => {
    const map = new Map<string, ItemEvaluation>();
    for (const item of evaluation ?? []) map.set(item.id, item);
    return map;
  }, [evaluation]);

  const placedIn = (cellId: string): string | undefined => answers[cellId];
  const usedIds = new Set(Object.values(answers).filter(Boolean));

  const place = (cellId: string, optionId: string) => {
    if (disabled) return;
    const next = { ...answers };
    if (!activity.allowReuse) {
      for (const [key, value] of Object.entries(next)) {
        if (value === optionId && key !== cellId) delete next[key];
      }
    }
    next[cellId] = optionId;
    onChange(next);
    setHeld(null);
  };

  const clear = (cellId: string) => {
    if (disabled) return;
    const next = { ...answers };
    delete next[cellId];
    onChange(next);
  };

  const optionText = (id: string | undefined) =>
    activity.options.find((option) => option.id === id)?.text ?? "";

  return (
    <div className="flex flex-col gap-4">
      <p className="text-base leading-relaxed text-ink">
        {parts.map((part, index) => {
          const match = CELL.exec(part);
          if (!match) return <span key={index}>{part}</span>;
          const cellId = match[1]!;
          const cell = activity.cells.find((entry) => entry.id === cellId);
          const placed = placedIn(cellId);
          const verdict = verdicts.get(cellId);
          return (
            <span key={index} className="mx-1 inline-flex items-baseline gap-1 align-baseline">
              <button
                type="button"
                disabled={disabled}
                aria-label={`${cell?.label ?? "Cell"}: ${placed ? optionText(placed) : "empty"}`}
                onDragOver={(event) => {
                  if (held || event.dataTransfer.types.includes("text/activity-option")) {
                    event.preventDefault();
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const optionId =
                    event.dataTransfer.getData("text/activity-option") || held;
                  if (optionId) place(cellId, optionId);
                }}
                onClick={() => {
                  if (held) place(cellId, held);
                  else if (placed) clear(cellId);
                }}
                className={`inline-flex min-h-9 min-w-[86px] items-center justify-center rounded-lg border px-3 py-1 text-sm font-semibold text-ink ${
                  verdict ? stateStyle[verdict.state] : placed ? "border-paper-grid bg-surface-raised" : "border-dashed border-[#FACC15]/70 bg-[#FACC15]/5"
                }`}
              >
                {placed ? optionText(placed) : cell?.label ?? "empty"}
              </button>
              {verdict && verdict.state !== "correct" ? (
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                  {verdict.state === "needs_clarification" ? "check" : "not yet"}
                </span>
              ) : null}
            </span>
          );
        })}
      </p>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Options</p>
        <div className="flex flex-wrap gap-2">
          {activity.options.map((option) => {
            const used = usedIds.has(option.id) && !activity.allowReuse;
            return (
              <button
                key={option.id}
                type="button"
                disabled={disabled || used}
                aria-pressed={held === option.id}
                draggable={!disabled && !used}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/activity-option", option.id);
                  event.dataTransfer.effectAllowed = "move";
                }}
                onClick={() => setHeld((current) => (current === option.id ? null : option.id))}
                className={`min-h-11 rounded-lg border px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                  held === option.id
                    ? "border-[#FACC15] bg-[#FACC15]/15 text-ink"
                    : used
                      ? "border-paper-grid/40 bg-surface text-ink-soft"
                      : "border-paper-grid bg-surface-raised text-ink hover:bg-white/5"
                }`}
              >
                {option.text}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-ink-soft" aria-live="polite">
        {held
          ? "Now tap an empty cell, or drag the option into it."
          : "Tap an option and then its cell, or drag it across. Tap a filled cell to take the answer back."}
      </p>
    </div>
  );
}
