/**
 * Draggable diagram labelling.
 *
 * Two input paths, one result:
 *  - pointer: drag a label chip onto a region (native HTML drag and drop), or
 *    select a chip and click the region;
 *  - keyboard: Tab to a chip, Enter to select it, Tab to a region, Enter to
 *    place it. Every state change is announced through a live region.
 *
 * The SVG draws the picture; the regions are real HTML buttons laid over it in
 * percentage coordinates, so they keep a 44px target and a visible focus ring.
 */
import { useMemo, useState } from "react";
import type { DiagramShape, LabelDiagramExercise } from "@local-live-tutor/shared";

const TONE: Record<NonNullable<DiagramShape["tone"]>, { stroke: string; fill: string }> = {
  outline: { stroke: "var(--ink-soft)", fill: "none" },
  fill: { stroke: "var(--frame)", fill: "rgba(19,42,36,0.85)" },
  accent: { stroke: "var(--accent)", fill: "rgba(245,158,11,0.14)" },
  muted: { stroke: "var(--ink-soft)", fill: "none" },
};

function Shape({ shape }: { shape: DiagramShape }) {
  const tone = TONE[shape.tone ?? "outline"];
  switch (shape.type) {
    case "rect":
      return (
        <rect
          x={shape.x ?? 0}
          y={shape.y ?? 0}
          width={shape.w ?? 0}
          height={shape.h ?? 0}
          rx={8}
          stroke={tone.stroke}
          fill={tone.fill}
          strokeWidth={3}
        />
      );
    case "circle":
      return (
        <circle
          cx={shape.cx ?? 0}
          cy={shape.cy ?? 0}
          r={shape.r ?? 0}
          stroke={tone.stroke}
          fill={tone.fill}
          strokeWidth={3}
        />
      );
    case "line":
      return (
        <line
          x1={shape.x1 ?? 0}
          y1={shape.y1 ?? 0}
          x2={shape.x2 ?? 0}
          y2={shape.y2 ?? 0}
          stroke={tone.stroke}
          strokeWidth={3}
        />
      );
    case "path":
      return (
        <path d={shape.d ?? ""} stroke={tone.stroke} fill={tone.fill} strokeWidth={3} />
      );
    case "text":
      return (
        <text
          x={shape.x ?? 0}
          y={shape.y ?? 0}
          fill={tone.stroke}
          fontSize={26}
          fontFamily="inherit"
        >
          {shape.text ?? ""}
        </text>
      );
    default:
      return null;
  }
}

export interface DragLabelDiagramProps {
  exercise: LabelDiagramExercise;
  placements: Record<string, string>;
  onChange: (placements: Record<string, string>) => void;
  disabled?: boolean;
}

export function DragLabelDiagram({
  exercise,
  placements,
  onChange,
  disabled = false,
}: DragLabelDiagramProps) {
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const [width, height] = exercise.viewBox;
  const placedByRegion = useMemo(() => {
    const map = new Map<string, string>();
    for (const [labelId, regionId] of Object.entries(placements)) {
      map.set(regionId, labelId);
    }
    return map;
  }, [placements]);

  const labelById = useMemo(
    () => new Map(exercise.labels.map((label) => [label.id, label])),
    [exercise.labels],
  );

  const place = (labelId: string, regionId: string) => {
    const region = exercise.regions.find((candidate) => candidate.id === regionId);
    const label = labelById.get(labelId);
    if (!region || !label) return;
    const next: Record<string, string> = {};
    for (const [otherLabel, otherRegion] of Object.entries(placements)) {
      // One region holds one label, and one label sits in one region.
      if (otherLabel !== labelId && otherRegion !== regionId) next[otherLabel] = otherRegion;
    }
    next[labelId] = regionId;
    onChange(next);
    setSelectedLabel(null);
    setAnnouncement(`${label.text} placed.`);
  };

  const removeFrom = (regionId: string) => {
    const labelId = placedByRegion.get(regionId);
    if (!labelId) return;
    const next = { ...placements };
    delete next[labelId];
    onChange(next);
    setAnnouncement(`${labelById.get(labelId)?.text ?? "Label"} returned to the list.`);
  };

  const availableLabels = exercise.labels.filter((label) => !placements[label.id]);

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-ink">{exercise.instructions}</p>

      <div
        className="relative w-full overflow-hidden rounded-xl border border-paper-grid bg-board-deep"
        style={{ aspectRatio: `${width} / ${height}` }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {exercise.shapes.map((shape, index) => (
            <Shape key={`${shape.type}-${index}`} shape={shape} />
          ))}
        </svg>

        {exercise.regions.map((region) => {
          const placedLabelId = placedByRegion.get(region.id);
          const placedLabel = placedLabelId ? labelById.get(placedLabelId) : undefined;
          return (
            <button
              key={region.id}
              type="button"
              disabled={disabled}
              onDragOver={(event) => {
                if (disabled) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                if (disabled) return;
                event.preventDefault();
                const labelId = event.dataTransfer.getData("text/plain") || selectedLabel;
                if (labelId) place(labelId, region.id);
              }}
              onClick={() => {
                if (disabled) return;
                if (placedLabelId) removeFrom(region.id);
                else if (selectedLabel) place(selectedLabel, region.id);
                else setAnnouncement("Choose a label first, then choose a part of the diagram.");
              }}
              aria-label={
                placedLabel
                  ? `${placedLabel.text} is placed here. Activate to remove it.`
                  : selectedLabel
                    ? `Place ${labelById.get(selectedLabel)?.text ?? "the selected label"} here`
                    : "Empty diagram part. Choose a label first."
              }
              className={`absolute flex items-center justify-center rounded-lg border-2 border-dashed p-1 text-center text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                placedLabel
                  ? "border-accent-green/80 bg-accent-green/20 text-accent-green"
                  : selectedLabel
                    ? "border-highlight/80 bg-highlight/10 text-highlight hover:bg-highlight/20"
                    : "border-white/25 text-white/60 hover:border-white/50"
              }`}
              style={{
                left: `${(region.x / width) * 100}%`,
                top: `${(region.y / height) * 100}%`,
                width: `${(region.w / width) * 100}%`,
                height: `${(region.h / height) * 100}%`,
                minHeight: 44,
              }}
            >
              {placedLabel ? placedLabel.text : null}
            </button>
          );
        })}
      </div>

      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Labels {availableLabels.length > 0 ? `(${availableLabels.length} left)` : "(all placed)"}
        </h4>
        <div className="mt-2 flex flex-wrap gap-2">
          {exercise.labels.map((label) => {
            const placed = Boolean(placements[label.id]);
            const selected = selectedLabel === label.id;
            return (
              <button
                key={label.id}
                type="button"
                draggable={!disabled && !placed}
                disabled={disabled || placed}
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", label.id);
                  event.dataTransfer.effectAllowed = "move";
                  setSelectedLabel(label.id);
                }}
                onClick={() => {
                  setSelectedLabel(selected ? null : label.id);
                  setAnnouncement(
                    selected
                      ? `${label.text} deselected.`
                      : `${label.text} selected. Choose a part of the diagram.`,
                  );
                }}
                aria-pressed={selected}
                className={`min-h-11 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed motion-reduce:transition-none ${
                  placed
                    ? "border-paper-grid text-ink-soft/50 line-through"
                    : selected
                      ? "border-brand-primary bg-brand-primary/20 text-brand-primary"
                      : "border-paper-grid bg-white/5 text-ink hover:bg-white/10"
                }`}
              >
                {label.text}
              </button>
            );
          })}
        </div>
      </div>

      <p aria-live="polite" className="min-h-5 text-xs text-ink-soft">
        {announcement}
      </p>
    </div>
  );
}
