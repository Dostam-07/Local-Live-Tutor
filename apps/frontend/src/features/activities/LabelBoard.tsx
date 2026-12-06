/**
 * Label the diagram (Phase 20).
 *
 * The diagram is drawn from the activity's own shape list (or an uploaded
 * picture) inside a fixed viewBox, so it keeps its proportions at every width.
 * Regions are board targets; labels are chips. A label goes on a region by
 * dragging it there or by tapping the label and then the region. The whole
 * drawing can be zoomed when a detail is small.
 */
import { useState } from "react";
import type { ItemEvaluation, LabelDiagramActivity } from "@local-live-tutor/shared";

const stateStyle: Record<string, string> = {
  correct: "border-emerald-300 bg-emerald-400/20",
  incorrect: "border-rose-300 bg-rose-400/20",
  partial: "border-amber-300 bg-amber-400/20",
  needs_clarification: "border-sky-300 bg-sky-400/20",
  incomplete: "border-dashed border-[#FACC15] bg-[#FACC15]/10",
};

function Shape({
  shape,
}: {
  shape: NonNullable<LabelDiagramActivity["shapes"]>[number];
}) {
  const stroke = shape.tone === "accent" ? "#FACC15" : "rgba(255,255,255,0.7)";
  const fill =
    shape.tone === "fill"
      ? "rgba(139,233,192,0.12)"
      : shape.tone === "accent"
        ? "rgba(250,204,21,0.18)"
        : "none";
  if (shape.type === "rect") {
    return (
      <rect
        x={shape.x ?? 0}
        y={shape.y ?? 0}
        width={shape.w ?? 10}
        height={shape.h ?? 10}
        rx={12}
        fill={fill}
        stroke={stroke}
        strokeWidth={4}
      />
    );
  }
  if (shape.type === "circle") {
    return (
      <circle
        cx={shape.cx ?? 0}
        cy={shape.cy ?? 0}
        r={shape.r ?? 10}
        fill={fill}
        stroke={stroke}
        strokeWidth={4}
      />
    );
  }
  if (shape.type === "line") {
    return (
      <line
        x1={shape.x1 ?? 0}
        y1={shape.y1 ?? 0}
        x2={shape.x2 ?? 0}
        y2={shape.y2 ?? 0}
        stroke={stroke}
        strokeWidth={4}
      />
    );
  }
  if (shape.type === "path") {
    return <path d={shape.d ?? ""} fill={fill} stroke={stroke} strokeWidth={4} />;
  }
  return (
    <text x={shape.x ?? 0} y={shape.y ?? 0} fill="#f5f5f4" fontSize={28}>
      {shape.text ?? ""}
    </text>
  );
}

export function LabelBoard({
  activity,
  labels,
  onChange,
  disabled,
  evaluation,
}: {
  activity: LabelDiagramActivity;
  labels: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  evaluation?: ItemEvaluation[];
}) {
  const [held, setHeld] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [width, height] = activity.viewBox;
  const verdicts = new Map((evaluation ?? []).map((item) => [item.id, item] as const));
  const used = new Set(Object.values(labels));

  const place = (regionId: string, labelId: string) => {
    if (disabled) return;
    const next = { ...labels };
    for (const [key, value] of Object.entries(next)) {
      if (value === labelId && key !== regionId) delete next[key];
    }
    next[regionId] = labelId;
    onChange(next);
    setHeld(null);
  };

  const clear = (regionId: string) => {
    if (disabled) return;
    const next = { ...labels };
    delete next[regionId];
    onChange(next);
  };

  const labelText = (id?: string) => activity.labels.find((label) => label.id === id)?.text ?? "";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          aria-label="Zoom the diagram out"
          onClick={() => setZoom((value) => Math.max(0.75, Math.round((value - 0.25) * 100) / 100))}
          className="h-9 w-9 rounded-md border border-paper-grid text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          -
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          className="h-9 rounded-md border border-paper-grid px-2 text-xs font-semibold text-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          Fit
        </button>
        <button
          type="button"
          aria-label="Zoom the diagram in"
          onClick={() => setZoom((value) => Math.min(2, Math.round((value + 0.25) * 100) / 100))}
          className="h-9 w-9 rounded-md border border-paper-grid text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          +
        </button>
      </div>

      <div className="max-h-[46vh] overflow-auto rounded-xl border border-paper-grid bg-black/30 p-2">
        <div style={{ width: `${zoom * 100}%` }} className="relative mx-auto">
          <div className="relative" style={{ aspectRatio: `${width} / ${height}` }}>
            {activity.image ? (
              <img
                src={activity.image}
                alt={`${activity.title} diagram`}
                className="absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <svg
                viewBox={`0 0 ${width} ${height}`}
                role="img"
                aria-label={`${activity.title}: a diagram with ${activity.regions.length} parts to label`}
                className="absolute inset-0 h-full w-full"
              >
                {(activity.shapes ?? []).map((shape, index) => (
                  <Shape key={index} shape={shape} />
                ))}
              </svg>
            )}

            {activity.regions.map((region) => {
              const labelId = labels[region.id];
              const verdict = verdicts.get(region.id);
              return (
                <button
                  key={region.id}
                  type="button"
                  disabled={disabled}
                  aria-label={`${region.label}: ${labelId ? labelText(labelId) : "empty target"}`}
                  onDragOver={(event) => {
                    if (held || event.dataTransfer.types.includes("text/activity-label")) {
                      event.preventDefault();
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const id = event.dataTransfer.getData("text/activity-label") || held;
                    if (id) place(region.id, id);
                  }}
                  onClick={() => {
                    if (held) place(region.id, held);
                    else if (labelId) clear(region.id);
                  }}
                  className={`absolute flex min-h-8 items-center justify-center rounded-lg border-2 px-2 text-xs font-semibold text-ink ${
                    verdict ? stateStyle[verdict.state] : labelId ? "border-paper-grid bg-black/50" : "border-dashed border-[#FACC15]/70 bg-black/40"
                  }`}
                  style={{
                    left: `${(region.x ?? 0) * 100}%`,
                    top: `${(region.y ?? 0) * 100}%`,
                    width: region.w ? `${region.w * 100}%` : undefined,
                    height: region.h ? `${region.h * 100}%` : undefined,
                  }}
                >
                  {labelId ? labelText(labelId) : region.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Labels</p>
        <div className="flex flex-wrap gap-2">
          {activity.labels.map((label) => {
            const isUsed = used.has(label.id);
            return (
              <button
                key={label.id}
                type="button"
                disabled={disabled || isUsed}
                aria-pressed={held === label.id}
                draggable={!disabled && !isUsed}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/activity-label", label.id);
                }}
                onClick={() => setHeld((current) => (current === label.id ? null : label.id))}
                className={`min-h-11 rounded-lg border px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                  held === label.id
                    ? "border-[#FACC15] bg-[#FACC15]/15 text-ink"
                    : isUsed
                      ? "border-paper-grid/40 text-ink-soft"
                      : "border-paper-grid bg-surface-raised text-ink hover:bg-white/5"
                }`}
              >
                {label.text}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-ink-soft" aria-live="polite">
        {held
          ? "Now tap the part it belongs to, or drag the label there."
          : "Tap a label and then its part on the diagram. Tap a placed label to take it back."}
      </p>
    </div>
  );
}
