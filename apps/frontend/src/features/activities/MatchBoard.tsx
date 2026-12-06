/**
 * Match the following (Phase 20).
 *
 * Two independently ordered columns. A learner connects them by dragging one
 * card onto another, or by tapping one and then the other (the touch and
 * keyboard path). Connections are drawn as lines on the board, each answer can
 * be changed before submitting, and after grading every row says what it is
 * ("Correct", "Not yet") in words, not only in colour.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ItemEvaluation, MatchingActivity } from "@local-live-tutor/shared";

export interface MatchBoardProps {
  activity: MatchingActivity;
  matches: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  evaluation?: ItemEvaluation[];
}

interface Line {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  wrong: boolean;
  correct: boolean;
}

const card =
  "relative flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none";

function stateOf(item?: ItemEvaluation): "correct" | "wrong" | "partial" | "unclear" | undefined {
  if (!item) return undefined;
  if (item.state === "correct") return "correct";
  if (item.state === "partial") return "partial";
  if (item.state === "needs_clarification") return "unclear";
  if (item.state === "incomplete") return undefined;
  return "wrong";
}

const STATE_STYLE: Record<string, string> = {
  correct: "border-emerald-300/70 bg-emerald-400/10",
  wrong: "border-rose-300/70 bg-rose-400/10",
  partial: "border-amber-300/70 bg-amber-400/10",
  unclear: "border-sky-300/70 bg-sky-400/10",
};

const STATE_LABEL: Record<string, string> = {
  correct: "Correct",
  wrong: "Not yet",
  partial: "Almost",
  unclear: "Check this",
};

export function MatchBoard({ activity, matches, onChange, disabled, evaluation }: MatchBoardProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leftRefs = useRef(new Map<string, HTMLButtonElement>());
  const rightRefs = useRef(new Map<string, HTMLButtonElement>());
  const [lines, setLines] = useState<Line[]>([]);

  const byId = useMemo(() => {
    const map = new Map<string, ItemEvaluation>();
    for (const item of evaluation ?? []) map.set(item.id, item);
    return map;
  }, [evaluation]);

  const usedBy = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [leftId, rightId] of Object.entries(matches)) {
      if (!rightId) continue;
      const list = map.get(rightId) ?? [];
      list.push(leftId);
      map.set(rightId, list);
    }
    return map;
  }, [matches]);

  const connect = useCallback(
    (leftId: string, rightId: string) => {
      if (disabled) return;
      const next = { ...matches };
      for (const [key, value] of Object.entries(next)) {
        if (key !== leftId && value === rightId && !activity.allowManyToOne) delete next[key];
      }
      next[leftId] = rightId;
      onChange(next);
      setSelected(null);
    },
    [activity.allowManyToOne, disabled, matches, onChange],
  );

  const disconnect = (leftId: string) => {
    if (disabled) return;
    const next = { ...matches };
    delete next[leftId];
    onChange(next);
  };

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const box = container.getBoundingClientRect();
    const next: Line[] = [];
    for (const [leftId, rightId] of Object.entries(matches)) {
      const left = leftRefs.current.get(leftId);
      const right = rightRefs.current.get(rightId);
      if (!left || !right) continue;
      const a = left.getBoundingClientRect();
      const b = right.getBoundingClientRect();
      const verdict = stateOf(byId.get(leftId));
      next.push({
        key: leftId,
        x1: a.right - box.left,
        y1: a.top + a.height / 2 - box.top,
        x2: b.left - box.left,
        y2: b.top + b.height / 2 - box.top,
        correct: verdict === "correct",
        wrong: verdict === "wrong" || verdict === "unclear",
      });
    }
    setLines(next);
  }, [byId, matches]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  return (
    <div className="flex flex-col gap-3">
      <div ref={containerRef} className="relative grid gap-3 sm:grid-cols-2 sm:gap-14">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden h-full w-full sm:block"
        >
          {lines.map((line) => (
            <line
              key={line.key}
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
              strokeWidth={2}
              strokeDasharray={line.wrong ? "5 4" : undefined}
              className={
                line.correct ? "stroke-emerald-300" : line.wrong ? "stroke-rose-300" : "stroke-[#FACC15]"
              }
            />
          ))}
        </svg>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Match</p>
          {activity.left.map((item) => {
            const rightId = matches[item.id];
            const right = activity.right.find((option) => option.id === rightId);
            const verdict = stateOf(byId.get(item.id));
            return (
              <div key={item.id} className="flex items-stretch gap-1">
                {right && !disabled ? (
                  <button
                    type="button"
                    aria-label={`Remove the answer for ${item.text}`}
                    onClick={() => disconnect(item.id)}
                    className="rounded-lg border border-paper-grid px-2 text-[11px] font-semibold text-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    Change
                  </button>
                ) : null}
                <button
                  ref={(node) => {
                    if (node) leftRefs.current.set(item.id, node);
                    else leftRefs.current.delete(item.id);
                  }}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected === item.id}
                  draggable={!disabled}
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/activity-item", item.id);
                    event.dataTransfer.effectAllowed = "link";
                  }}
                  onClick={() => setSelected((current) => (current === item.id ? null : item.id))}
                  className={`${card} min-w-0 flex-1 ${
                    selected === item.id
                      ? "border-[#FACC15] bg-[#FACC15]/10"
                      : verdict
                        ? STATE_STYLE[verdict]
                        : "border-paper-grid bg-surface-raised hover:bg-white/5"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{item.text}</span>
                    {right ? (
                      <span className="mt-0.5 block text-xs text-ink-soft">Linked to {right.text}</span>
                    ) : (
                      <span className="mt-0.5 block text-xs text-ink-soft">
                        {selected === item.id ? "Now choose its answer" : "No answer yet"}
                      </span>
                    )}
                  </span>
                  {verdict ? (
                    <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink">
                      {STATE_LABEL[verdict]}
                    </span>
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Answers</p>
          {activity.right.map((option) => {
            const owners = usedBy.get(option.id) ?? [];
            const ownerLabels = owners
              .map((id) => activity.left.find((left) => left.id === id)?.text ?? id)
              .join(", ");
            return (
              <button
                key={option.id}
                ref={(node) => {
                  if (node) rightRefs.current.set(option.id, node);
                  else rightRefs.current.delete(option.id);
                }}
                type="button"
                disabled={disabled || (!selected && !activity.allowManyToOne)}
                onDragOver={(event) => {
                  if (selected || event.dataTransfer.types.includes("text/activity-item")) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "link";
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const leftId =
                    event.dataTransfer.getData("text/activity-item") || selected;
                  if (leftId) connect(leftId, option.id);
                }}
                onClick={() => {
                  if (selected) connect(selected, option.id);
                }}
                className={`${card} ${
                  owners.length > 0
                    ? "border-[#FACC15]/70 bg-[#FACC15]/10"
                    : "border-paper-grid bg-surface-raised hover:bg-white/5"
                }`}
              >
                <span className="min-w-0 flex-1 text-ink">{option.text}</span>
                {owners.length > 0 ? (
                  <span className="text-xs text-ink-soft">Used for {ownerLabels}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-ink-soft" aria-live="polite">
        {selected
          ? "Now choose the answer it belongs with, or drag the card across."
          : "Choose a card on the left, then its answer. Connections can be changed until you submit."}
      </p>
    </div>
  );
}
