/**
 * Ordering and sorting (Phase 20).
 *
 * Ordering: drag a step, or move it with the arrow buttons, or press the arrow
 * keys on the focused row. Every position is numbered so the sequence is legible
 * without the tutor describing it.
 *
 * Categorising: drag a card into a group, or tap the card and then the group.
 */
import { useState } from "react";
import type {
  CategorizeActivity,
  ItemEvaluation,
  OrderingActivity,
} from "@local-live-tutor/shared";

const row =
  "flex items-center gap-2 rounded-lg border px-2 py-2 text-sm";

const stateStyle: Record<string, string> = {
  correct: "border-emerald-300/70 bg-emerald-400/10",
  incorrect: "border-rose-300/70 bg-rose-400/10",
  partial: "border-amber-300/70 bg-amber-400/10",
  incomplete: "border-paper-grid",
  needs_clarification: "border-sky-300/70 bg-sky-400/10",
};

function verdictMap(evaluation?: ItemEvaluation[]): Map<string, ItemEvaluation> {
  const map = new Map<string, ItemEvaluation>();
  for (const item of evaluation ?? []) map.set(item.id, item);
  return map;
}

export function OrderBoard({
  activity,
  order,
  onChange,
  disabled,
  evaluation,
}: {
  activity: OrderingActivity;
  order: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  evaluation?: ItemEvaluation[];
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const verdicts = verdictMap(evaluation);
  const current = order.length === activity.items.length
    ? order
    : activity.items.map((item) => item.id);

  const move = (index: number, delta: number) => {
    if (disabled) return;
    const target = index + delta;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  const dropAt = (index: number) => {
    if (disabled || dragging === null) return;
    const next = [...current];
    const [moved] = next.splice(dragging, 1);
    if (moved === undefined) return;
    next.splice(index, 0, moved);
    onChange(next);
    setDragging(null);
  };

  const textFor = (id: string) => activity.items.find((item) => item.id === id)?.text ?? id;

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2">
        {current.map((id, index) => {
          const verdict = verdicts.get(id);
          return (
            <li
              key={id}
              draggable={!disabled}
              onDragStart={() => setDragging(index)}
              onDragOver={(event) => {
                if (dragging !== null) event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                dropAt(index);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  move(index, -1);
                }
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  move(index, 1);
                }
              }}
              tabIndex={0}
              className={`${row} ${verdict ? stateStyle[verdict.state] ?? row : "border-paper-grid bg-surface-raised"}`}
            >
              <span className="w-6 flex-shrink-0 text-xs font-semibold text-ink-soft">{index + 1}</span>
              <span className="min-w-0 flex-1 text-ink">{textFor(id)}</span>
              {verdict && verdict.state !== "correct" ? (
                <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                  {verdict.state === "partial" ? "near" : "not yet"}
                </span>
              ) : null}
              <span className="flex flex-shrink-0 gap-1">
                <button
                  type="button"
                  aria-label={`Move step ${index + 1} up`}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, -1)}
                  className="h-9 w-9 rounded-md border border-paper-grid text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move step ${index + 1} down`}
                  disabled={disabled || index === current.length - 1}
                  onClick={() => move(index, 1)}
                  className="h-9 w-9 rounded-md border border-paper-grid text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
                >
                  ↓
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-ink-soft" aria-live="polite">
        Drag a step, use the arrows, or focus a row and press the up and down keys.
      </p>
    </div>
  );
}

export function CategorizeBoard({
  activity,
  groups,
  onChange,
  disabled,
  evaluation,
}: {
  activity: CategorizeActivity;
  groups: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  evaluation?: ItemEvaluation[];
}) {
  const [held, setHeld] = useState<string | null>(null);
  const verdicts = verdictMap(evaluation);

  const assign = (itemId: string, categoryId: string) => {
    if (disabled) return;
    onChange({ ...groups, [itemId]: categoryId });
    setHeld(null);
  };

  const unassigned = activity.items.filter((item) => !groups[item.id]);

  return (
    <div className="flex flex-col gap-4">
      {unassigned.length > 0 ? (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Cards to place
          </p>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                aria-pressed={held === item.id}
                draggable={!disabled}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/activity-card", item.id);
                }}
                onClick={() => setHeld((current) => (current === item.id ? null : item.id))}
                className={`min-h-11 rounded-lg border px-3 text-sm font-medium text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                  held === item.id
                    ? "border-[#FACC15] bg-[#FACC15]/15"
                    : "border-paper-grid bg-surface-raised hover:bg-white/5"
                }`}
              >
                {item.text}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {activity.categories.map((category) => {
          const members = activity.items.filter((item) => groups[item.id] === category.id);
          return (
            <div
              key={category.id}
              onDragOver={(event) => {
                if (held || event.dataTransfer.types.includes("text/activity-card")) {
                  event.preventDefault();
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                const itemId = event.dataTransfer.getData("text/activity-card") || held;
                if (itemId) assign(itemId, category.id);
              }}
              className="rounded-xl border border-paper-grid bg-surface p-2"
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (held) assign(held, category.id);
                }}
                className="mb-2 w-full rounded-lg px-2 py-1 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                {category.text}
              </button>
              <ul className="flex flex-col gap-1">
                {members.length === 0 ? (
                  <li className="px-2 py-1 text-xs text-ink-soft">Empty</li>
                ) : (
                  members.map((item) => {
                    const verdict = verdicts.get(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            const next = { ...groups };
                            delete next[item.id];
                            onChange(next);
                          }}
                          className={`${row} w-full text-left ${
                            verdict ? stateStyle[verdict.state] ?? row : "border-paper-grid bg-surface-raised"
                          }`}
                        >
                          <span className="min-w-0 flex-1 text-ink">{item.text}</span>
                          {verdict && verdict.state !== "correct" ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                              not yet
                            </span>
                          ) : null}
                          <span className="text-xs text-ink-soft">take back</span>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-ink-soft" aria-live="polite">
        {held
          ? "Now tap the group it belongs to."
          : "Tap a card and then its group, or drag it across. Tap a placed card to take it back."}
      </p>
    </div>
  );
}
