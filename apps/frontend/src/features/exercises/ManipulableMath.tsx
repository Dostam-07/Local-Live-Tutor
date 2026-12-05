/**
 * Manipulable math: move the parameters, watch the formula, the readouts and
 * the graph respond, then answer what the movement predicts.
 *
 * The graph is plain SVG sampled from the exercise's expression (no chart
 * dependency), and every value is evaluated by the shared safe expression
 * parser rather than eval.
 */
import { useMemo, useState } from "react";
import {
  evaluateExpression,
  renderFormula,
  sampleGraph,
  type ManipulateMathExercise,
} from "@local-live-tutor/shared";

import { renderMath } from "../../lib/katex";

const GRAPH_WIDTH = 360;
const GRAPH_HEIGHT = 240;

export interface ManipulableMathProps {
  exercise: ManipulateMathExercise;
  values: Record<string, number>;
  answers: Record<string, number>;
  onValuesChange: (values: Record<string, number>) => void;
  onAnswersChange: (answers: Record<string, number>) => void;
  disabled?: boolean;
}

function format(value: number, precision = 2): string {
  if (!Number.isFinite(value)) return "not defined";
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(precision).replace(/0+$/, "").replace(/\.$/, "");
}

export function ManipulableMath({
  exercise,
  values,
  answers,
  onValuesChange,
  onAnswersChange,
  disabled = false,
}: ManipulableMathProps) {
  const [activeTask, setActiveTask] = useState<string | null>(exercise.tasks[0]?.id ?? null);
  const formula = renderFormula(exercise.formula, values);

  const points = useMemo(() => {
    if (!exercise.graph) return [];
    const graph = exercise.graph;
    return sampleGraph(graph.expression, values, graph, 120);
  }, [exercise.graph, values]);

  const path = useMemo(() => {
    const graph = exercise.graph;
    if (!graph) return "";
    const toX = (x: number) =>
      ((x - graph.xMin) / (graph.xMax - graph.xMin || 1)) * GRAPH_WIDTH;
    const toY = (y: number) =>
      GRAPH_HEIGHT - ((y - graph.yMin) / (graph.yMax - graph.yMin || 1)) * GRAPH_HEIGHT;
    let drawing = false;
    const commands: string[] = [];
    for (const point of points) {
      if (!point.valid || point.y < graph.yMin || point.y > graph.yMax) {
        drawing = false;
        continue;
      }
      const command = drawing ? "L" : "M";
      commands.push(`${command}${toX(point.x).toFixed(2)},${toY(point.y).toFixed(2)}`);
      drawing = true;
    }
    return commands.join(" ");
  }, [exercise.graph, points]);

  const readouts = exercise.readouts.map((readout) => {
    let value = Number.NaN;
    try {
      value = evaluateExpression(readout.expression, values);
    } catch {
      value = Number.NaN;
    }
    return { ...readout, value };
  });

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-ink">{exercise.prompt}</p>

      <div
        className="flex min-h-20 items-center justify-center rounded-xl border border-paper-grid bg-board-deep px-4 py-3 text-2xl text-ink sm:text-3xl"
        // KaTeX output is generated locally from the exercise definition.
        dangerouslySetInnerHTML={{ __html: renderMath(formula, true) }}
      />

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-3">
          {exercise.variables.map((variable) => {
            const value = values[variable.id] ?? variable.initial;
            return (
              <div key={variable.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor={`var-${variable.id}`} className="text-sm font-medium text-ink">
                    {variable.label}
                  </label>
                  <output
                    htmlFor={`var-${variable.id}`}
                    className="rounded-lg bg-white/5 px-2 py-0.5 text-sm font-bold tabular-nums text-brand-primary"
                  >
                    {format(value)}
                    {variable.unit ? ` ${variable.unit}` : ""}
                  </output>
                </div>
                <input
                  id={`var-${variable.id}`}
                  type="range"
                  min={variable.min}
                  max={variable.max}
                  step={variable.step}
                  value={value}
                  disabled={disabled}
                  onChange={(event) =>
                    onValuesChange({
                      ...values,
                      [variable.id]: Number(event.target.value),
                    })
                  }
                  className="mt-1 h-11 w-full cursor-pointer accent-brand-primary disabled:cursor-not-allowed"
                />
                <div className="flex justify-between text-xs text-ink-soft">
                  <span>{variable.min}</span>
                  <span>{variable.max}</span>
                </div>
              </div>
            );
          })}

          <dl className="rounded-xl border border-paper-grid bg-board-deep/50 p-3">
            {readouts.map((readout) => (
              <div
                key={readout.id}
                className="flex items-baseline justify-between gap-3 border-b border-paper-grid/60 py-1.5 last:border-b-0"
              >
                <dt className="text-xs text-ink-soft">{readout.label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-ink">
                  {format(readout.value, readout.precision ?? 2)}
                  {readout.unit ? ` ${readout.unit}` : ""}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {exercise.graph ? (
          <figure className="rounded-xl border border-paper-grid bg-board-deep p-2">
            <svg
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              className="h-auto w-full max-w-sm"
              role="img"
              aria-label={`Graph of ${exercise.graph.expression} with the current values`}
            >
              <rect width={GRAPH_WIDTH} height={GRAPH_HEIGHT} fill="transparent" />
              {[0.25, 0.5, 0.75].map((fraction) => (
                <g key={fraction} stroke="rgba(148,163,184,0.25)" strokeWidth={1}>
                  <line
                    x1={fraction * GRAPH_WIDTH}
                    y1={0}
                    x2={fraction * GRAPH_WIDTH}
                    y2={GRAPH_HEIGHT}
                  />
                  <line
                    x1={0}
                    y1={fraction * GRAPH_HEIGHT}
                    x2={GRAPH_WIDTH}
                    y2={fraction * GRAPH_HEIGHT}
                  />
                </g>
              ))}
              {exercise.graph.xMin <= 0 && exercise.graph.xMax >= 0 ? (
                <line
                  x1={((0 - exercise.graph.xMin) / (exercise.graph.xMax - exercise.graph.xMin)) * GRAPH_WIDTH}
                  y1={0}
                  x2={((0 - exercise.graph.xMin) / (exercise.graph.xMax - exercise.graph.xMin)) * GRAPH_WIDTH}
                  y2={GRAPH_HEIGHT}
                  stroke="rgba(248,250,252,0.5)"
                  strokeWidth={1.5}
                />
              ) : null}
              {exercise.graph.yMin <= 0 && exercise.graph.yMax >= 0 ? (
                <line
                  x1={0}
                  y1={GRAPH_HEIGHT - ((0 - exercise.graph.yMin) / (exercise.graph.yMax - exercise.graph.yMin)) * GRAPH_HEIGHT}
                  x2={GRAPH_WIDTH}
                  y2={GRAPH_HEIGHT - ((0 - exercise.graph.yMin) / (exercise.graph.yMax - exercise.graph.yMin)) * GRAPH_HEIGHT}
                  stroke="rgba(248,250,252,0.5)"
                  strokeWidth={1.5}
                />
              ) : null}
              {path ? (
                <path d={path} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinecap="round" />
              ) : null}
            </svg>
            <figcaption className="mt-1 text-center text-xs text-ink-soft">
              x from {exercise.graph.xMin} to {exercise.graph.xMax}
            </figcaption>
          </figure>
        ) : null}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Check what the numbers predict
        </h4>
        {exercise.tasks.map((task) => {
          const isActive = activeTask === task.id;
          return (
            <div
              key={task.id}
              className={`rounded-xl border p-3 transition-colors motion-reduce:transition-none ${
                isActive ? "border-brand-primary/40 bg-brand-primary/5" : "border-paper-grid"
              }`}
            >
              <label
                htmlFor={`task-${task.id}`}
                className="block text-sm font-medium text-ink"
                onClick={() => setActiveTask(task.id)}
              >
                {task.prompt}
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  id={`task-${task.id}`}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={Number.isFinite(answers[task.id]) ? answers[task.id] : ""}
                  disabled={disabled}
                  onFocus={() => setActiveTask(task.id)}
                  onChange={(event) =>
                    onAnswersChange({
                      ...answers,
                      [task.id]: event.target.value === "" ? Number.NaN : Number(event.target.value),
                    })
                  }
                  className="h-11 w-32 rounded-lg border border-paper-grid bg-board-deep px-3 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-60"
                  placeholder="Your answer"
                />
                {task.unit ? <span className="text-xs text-ink-soft">{task.unit}</span> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
