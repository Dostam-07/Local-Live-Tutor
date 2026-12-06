/**
 * The virtual lab (Phase 21).
 *
 * Sliders change a variable, the shared simulator recomputes, and the plot and
 * the readouts show the new numbers. Every number comes from the formula printed
 * under the plot, and the fidelity badge says whether the model is measured or
 * only conceptual - a learner is never told a cartoon is an experiment.
 */
import { useMemo, useState } from "react";
import {
  SIMULATIONS,
  simulationFidelity,
  simulationFormula,
  type SimulationId,
  type SimulationParams,
} from "@local-live-tutor/shared";

function LinePlot({ points, xLabel, yLabel, height = 150 }: { points: Array<{ x: number; y: number }>; xLabel: string; yLabel: string; height?: number }) {
  const width = 320;
  const padding = { left: 38, right: 10, top: 10, bottom: 22 };
  if (points.length < 2) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(...ys, yMin + 0.001);
  const scaleX = (value: number) => padding.left + ((value - xMin) / (xMax - xMin || 1)) * (width - padding.left - padding.right);
  const scaleY = (value: number) => height - padding.bottom - ((value - yMin) / (yMax - yMin || 1)) * (height - padding.top - padding.bottom);
  const path = points.map((point, index) => `${index === 0 ? "M" : "L"}${scaleX(point.x).toFixed(1)} ${scaleY(point.y).toFixed(1)}`).join("");
  const ticks = 4;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={`${yLabel} against ${xLabel}`}>
      <line x1={padding.left} y1={height - padding.bottom} x2={width - padding.right} y2={height - padding.bottom} stroke="#94A3B8" strokeWidth="1" />
      <line x1={padding.left} y1={padding.top} x2={padding.left} y2={height - padding.bottom} stroke="#94A3B8" strokeWidth="1" />
      {Array.from({ length: ticks + 1 }, (_, index) => {
        const value = yMin + ((yMax - yMin) * index) / ticks;
        return (
          <g key={`y${index}`}>
            <line x1={padding.left - 3} y1={scaleY(value)} x2={padding.left} y2={scaleY(value)} stroke="#94A3B8" />
            <text x={padding.left - 5} y={scaleY(value) + 3} fontSize="8" textAnchor="end" fill="#94A3B8">
              {value.toFixed(value > 100 ? 0 : 1)}
            </text>
          </g>
        );
      })}
      {Array.from({ length: 3 }, (_, index) => {
        const value = xMin + ((xMax - xMin) * index) / 2;
        return (
          <text key={`x${index}`} x={scaleX(value)} y={height - padding.bottom + 12} fontSize="8" textAnchor="middle" fill="#94A3B8">
            {value.toFixed(value > 100 ? 0 : 1)}
          </text>
        );
      })}
      <path d={path} fill="none" stroke="#F5B731" strokeWidth="2.2" strokeLinejoin="round" />
      {/* Axis names sit clear of the ticks: the x name at the right end of the
          axis, the y name above the plot instead of on top of a tick. */}
      <text x={width - padding.right} y={height - 2} fontSize="8" textAnchor="end" fill="#94A3B8">
        {xLabel}
      </text>
      <text x={padding.left} y={9} fontSize="8" fill="#94A3B8">
        {yLabel}
      </text>
    </svg>
  );
}

export function SimulationLab({
  id,
  compact = false,
  onReading,
}: {
  id: string;
  compact?: boolean;
  onReading?: (summary: string) => void;
}) {
  // A chart id may name the simulator it plots.
  const requested = id === "quadratic" ? "parabola" : id;
  const simulationId = (Object.keys(SIMULATIONS) as SimulationId[]).includes(requested as SimulationId)
    ? (requested as SimulationId)
    : undefined;
  const definition = simulationId ? SIMULATIONS[simulationId] : undefined;
  const [params, setParams] = useState<SimulationParams>(() => ({ ...(definition?.defaults ?? {}) }));
  const fidelity = simulationFidelity(id);

  const run = useMemo(() => {
    if (!definition) return undefined;
    return definition.run(params);
  }, [definition, params]);

  if (!definition || !run) {
    return <p className="text-xs text-ink-soft">There is no lab called "{id}".</p>;
  }

  return (
    <div className="flex h-full min-h-[260px] flex-col gap-2" data-testid="visual-lab" data-simulation={definition.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{definition.question}</p>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            fidelity === "measured" ? "bg-[#0f3d2e] text-[#8be9c0]" : "bg-[#3d2f0f] text-[#f5d78b]"
          }`}
          title={fidelity === "measured" ? "the numbers come from the formula below" : "a conceptual model: the shape teaches the idea"}
        >
          {fidelity === "measured" ? "measured model" : "conceptual"}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 gap-2 sm:grid-cols-[1fr_1fr]">
        <div className="min-h-0 overflow-y-auto rounded-lg bg-black/25 p-2">
          <LinePlot points={run.points} xLabel={definition.xLabel} yLabel={definition.yLabel} height={compact ? 120 : 150} />
          <dl className="mt-2 grid grid-cols-2 gap-1" data-testid="visual-lab-readings">
            {run.readings.map((reading) => (
              <div key={reading.label} className="rounded bg-black/25 px-1.5 py-1">
                <dt className="text-[10px] uppercase tracking-wide text-ink-soft">{reading.label}</dt>
                <dd className="text-[12px] font-semibold text-ink">{reading.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="space-y-2 rounded-lg bg-black/25 p-2">
          {definition.controls.map((control) => {
            const value = params[control.property] ?? definition.defaults[control.property] ?? control.min;
            return (
              <label key={control.property} className="block">
                <span className="flex items-baseline justify-between text-[11px] text-ink-soft">
                  <span>{control.label}</span>
                  <span className="font-semibold text-ink">
                    {value}
                    {control.unit ? ` ${control.unit}` : ""}
                  </span>
                </span>
                <input
                  type="range"
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={value}
                  onChange={(event) => {
                    const next = { ...params, [control.property]: Number(event.target.value) };
                    setParams(next);
                    onReading?.(definition.run(next).summary);
                  }}
                  className="mt-1 w-full accent-[#F5B731]"
                  aria-label={control.label}
                />
              </label>
            );
          })}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setParams({ ...definition.defaults });
                onReading?.(definition.run({ ...definition.defaults }).summary);
              }}
              className="rounded-md border border-white/15 px-2 py-1 text-[11px] text-ink-soft hover:text-ink"
            >
              Reset
            </button>
            <span className="text-[10px] text-ink-soft">values clamp to the allowed range</span>
          </div>
        </div>
      </div>

      <p className="rounded-md bg-black/30 p-1.5 text-[11px] leading-snug text-[#d7d3ca]" data-testid="visual-lab-summary">
        {run.summary}
      </p>
      {simulationFormula(id) ? (
        <p className="text-[10px] leading-snug text-ink-soft">
          Model: {simulationFormula(id)}
        </p>
      ) : null}
    </div>
  );
}
