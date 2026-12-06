/**
 * The 2D illustration plate (Phase 21).
 *
 * Renders an `IllustrationScene` as real SVG: layered paths with gradients,
 * leader lines, label chips and, for a process, the stages in order. Nothing is
 * hand-placed in JSX - the geometry and the label layout come from the shared
 * engine, which is why "no label lands on the drawing" is a testable claim.
 */
import { useMemo, useState } from "react";
import {
  FIDELITY_LABELS,
  illustrationComponentState,
  layoutIllustrationLabels,
  type IllustrationScene,
  type VisualFidelity,
} from "@local-live-tutor/shared";

const INK = "#0f1720";
const PAPER = "#f8fafc";

export function IllustrationPlate({
  scene,
  fidelity,
  onComponent,
  compact = false,
}: {
  scene: IllustrationScene;
  fidelity?: VisualFidelity;
  onComponent?: (componentId: string) => void;
  compact?: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const stages = scene.stages ?? [];
  const activeStage = stages[stage];

  const layout = useMemo(() => layoutIllustrationLabels(scene), [scene]);
  const offset = scene.drawOffset ?? [0, 0];
  const captionAlreadySaysFidelity =
    fidelity !== undefined && scene.caption.toLowerCase().startsWith(FIDELITY_LABELS[fidelity].split(":")[0]!.toLowerCase());
  const state = useMemo(
    () => illustrationComponentState(scene, { selected, highlighted: activeStage?.components[0] ?? null }),
    [scene, selected, activeStage],
  );
  const stageComponents = new Set(activeStage?.components ?? []);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1">
        <svg
          viewBox={`0 0 ${scene.width} ${scene.height}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${scene.title}. ${scene.subtitle ?? ""}`}
          className="block h-full w-full rounded-xl bg-[#f4f7f4]"
        >
          <defs>
            {scene.gradients.map((gradient) => (
              <linearGradient key={gradient.id} id={`grad-${scene.id}-${gradient.id}`} gradientTransform={`rotate(${gradient.angle ?? 135} 0.5 0.5)`}>
                <stop offset="0%" stopColor={gradient.from} />
                <stop offset="100%" stopColor={gradient.to} />
              </linearGradient>
            ))}
            <filter id={`soft-${scene.id}`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="6" />
            </filter>
          </defs>
          <g transform={`translate(${offset[0]} ${offset[1]})`}>
          {scene.layers.map((layer) => (
            <g key={layer.id} data-layer={layer.id}>
              {layer.shapes.map((shape) => {
                const component = shape.component;
                const hot = component ? state.active.has(component) || stageComponents.has(component) : false;
                const dim = component ? state.dimmed.has(component) || (stageComponents.size > 0 && !stageComponents.has(component)) : false;
                const hidden = component ? !state.visible.has(component) : false;
                if (hidden) return null;
                const fill = shape.gradient ? `url(#grad-${scene.id}-${shape.gradient})` : shape.fill ?? "none";
                const opacity = dim ? (shape.opacity ?? 1) * 0.35 : shape.opacity ?? 1;
                const common = {
                  fill,
                  stroke: shape.stroke,
                  strokeWidth: shape.strokeWidth,
                  opacity,
                  strokeLinejoin: "round" as const,
                  strokeLinecap: "round" as const,
                  style: {
                    transition: "opacity 240ms ease",
                    cursor: component && onComponent ? "pointer" : undefined,
                    filter: hot ? "drop-shadow(0 0 10px rgba(255, 209, 102, 0.85))" : undefined,
                  },
                  onClick: component && onComponent ? () => onComponent(component) : undefined,
                };
                if (shape.circle) {
                  return <circle key={shape.id} cx={shape.circle[0]} cy={shape.circle[1]} r={shape.circle[2]} {...common} />;
                }
                return <path key={shape.id} d={shape.d} {...common} />;
              })}
            </g>
          ))}
          {/* Annotations set inside the drawing (axis names, era labels). */}
          {(scene.annotations ?? []).map((note) => (
            <text
              key={note.id}
              x={note.x}
              y={note.y}
              fontSize={note.size ?? 14}
              fontWeight={note.weight ?? 500}
              textAnchor={note.anchor ?? "start"}
              fill={INK}
              opacity={0.78}
            >
              {note.text}
            </text>
          ))}
          </g>
          {/* Leader lines: chip edge, elbow, then the point on the drawing. */}
          {layout.labels.map((label) => (
            <g key={label.id}>
              <polyline
                points={label.leader.map(([x, y]) => `${x},${y}`).join(" ")}
                fill="none"
                stroke={INK}
                strokeWidth={1.2}
                strokeDasharray="4 3"
                opacity={0.55}
              />
              <circle cx={label.leader[label.leader.length - 1]![0]} cy={label.leader[label.leader.length - 1]![1]} r={3.2} fill={INK} opacity={0.75} />
            </g>
          ))}
          {layout.labels.map((label) => {
            const active = label.component ? state.active.has(label.component) || stageComponents.has(label.component) : false;
            return (
              <g key={`chip-${label.id}`}>
                <rect
                  x={label.x}
                  y={label.y}
                  width={Math.min(196, scene.width * 0.27)}
                  height={38}
                  rx={9}
                  fill={active ? "#fff6dc" : "#ffffff"}
                  stroke={active ? "#d8a63a" : "#cfd8d0"}
                  strokeWidth={active ? 1.8 : 1}
                  opacity={0.96}
                  onClick={() => label.component && setSelected(label.component)}
                  style={{ cursor: label.component ? "pointer" : undefined }}
                />
                <text
                  x={label.side === "left" ? label.x + 10 : label.x + Math.min(196, scene.width * 0.27) - 10}
                  y={label.y + 16}
                  fontSize={13}
                  fontWeight={600}
                  textAnchor={label.anchor}
                  fill={INK}
                >
                  {label.text}
                </text>
                {label.detail ? (
                  <text
                    x={label.side === "left" ? label.x + 10 : label.x + Math.min(196, scene.width * 0.27) - 10}
                    y={label.y + 30}
                    fontSize={10}
                    textAnchor={label.anchor}
                    fill="#43524a"
                  >
                    {label.detail.length > 44 ? `${label.detail.slice(0, 43)}…` : label.detail}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      {stages.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-black/25 p-1.5">
          {stages.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setStage(index)}
              aria-pressed={index === stage}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                index === stage ? "bg-[#F5B731] text-[#1a1206]" : "bg-white/8 text-[#d7d3ca] hover:bg-white/15"
              }`}
            >
              {entry.label}
            </button>
          ))}
          <span className="ml-1 text-[11px] text-ink-soft">{activeStage?.detail}</span>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] leading-snug text-ink-soft">
          {scene.caption}
          {fidelity && !captionAlreadySaysFidelity ? ` - ${FIDELITY_LABELS[fidelity]}` : ""}
        </p>
        {selected ? (
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="rounded-md border border-white/15 px-2 py-0.5 text-[11px] text-ink-soft hover:text-ink"
          >
            Show all parts
          </button>
        ) : (
          <span className="text-[11px] text-ink-soft" style={{ color: PAPER }}>
            {compact ? "" : "Click a part to isolate it"}
          </span>
        )}
      </div>
    </div>
  );
}
