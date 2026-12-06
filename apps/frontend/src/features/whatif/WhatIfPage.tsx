/**
 * What if? (Phase 14)
 *
 * Predict, then run a registered simulator, then compare. The page never asks a
 * model for a result: it posts numbers and gets the curve the TypeScript
 * function produced. A prediction is checked before the curve is drawn, because
 * seeing the graph first turns the question into reading.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type {
  ComparisonRow,
  SimulationCatalog,
  SimulationParams,
  SimulationRun,
} from "@local-live-tutor/shared";

import { Banner, Spinner } from "../../components/ui";
import { api, type WhatIfRunResponse } from "../../lib/api";

type CatalogEntry = SimulationCatalog[number];

export default function WhatIfPage() {
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get("session") ?? undefined;

  const [catalog, setCatalog] = useState<SimulationCatalog | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [params, setParams] = useState<SimulationParams>({});
  const [choice, setChoice] = useState<string | null>(null);
  const [judged, setJudged] = useState<{
    correct: boolean;
    because: string;
    expected: string;
  } | null>(null);
  const [result, setResult] = useState<WhatIfRunResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .getWhatIfCatalog()
      .then((response) => {
        if (!live) return;
        setCatalog(response.simulations);
        const first = response.simulations[0];
        if (first) {
          setSelectedId(first.id);
          setParams(first.defaults);
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not load the simulations."),
      );
    return () => {
      live = false;
    };
  }, []);

  const selected: CatalogEntry | undefined = useMemo(
    () => catalog?.find((entry) => entry.id === selectedId),
    [catalog, selectedId],
  );

  const chooseSimulation = (entry: CatalogEntry) => {
    setSelectedId(entry.id);
    setParams(entry.defaults);
    setChoice(null);
    setJudged(null);
    setResult(null);
    setError(null);
  };

  const checkPrediction = async () => {
    if (!selected || !choice) return;
    setBusy(true);
    setError(null);
    try {
      const response = await api.predictWhatIf({
        simulationId: selected.id,
        params,
        choice,
      });
      setJudged({
        correct: response.correct,
        because: response.because,
        expected: response.expected,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "That prediction could not be checked.");
    } finally {
      setBusy(false);
    }
  };

  const run = async (compare: boolean) => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      // A comparison doubles the first control, clamped to its own range: the
      // one variant the arithmetic makes interesting for every simulator.
      let compareParams: SimulationParams | undefined;
      const primary = selected.controls[0];
      if (compare && primary) {
        const value = params[primary.property] ?? primary.min;
        compareParams = {
          ...params,
          [primary.property]: Math.max(primary.min, Math.min(primary.max, value * 2)),
        };
      }
      const response = sessionId
        ? await api.runWhatIfInSession(sessionId, {
            simulationId: selected.id,
            params,
            compareParams,
          })
        : await api.runWhatIf({ simulationId: selected.id, params, compareParams });
      setResult(response);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "That run failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            What if?
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#cfc6b8]">
            Predict what will happen, then run it. Every curve here comes from a
            fixed rule in code, so the answer is the same for you as it is for
            the tutor.
          </p>
        </div>
        <Link
          to={sessionId ? `/sessions/${sessionId}` : "/"}
          className="inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-400/25"
        >
          {sessionId ? "Back to the lesson" : "Start a lesson"}
        </Link>
      </div>

      {error ? <Banner tone="error">{error}</Banner> : null}

      {!catalog ? (
        <div className="flex h-64 items-center justify-center text-sm text-[#cfc6b8]">
          <Spinner /> <span className="ml-2">Loading the simulations…</span>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <nav aria-label="Simulations" className="space-y-2">
            {catalog.map((entry) => {
              const active = entry.id === selectedId;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => chooseSimulation(entry)}
                  aria-pressed={active}
                  className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                    active
                      ? "border-amber-300/60 bg-amber-400/15 text-[#ffe9b8]"
                      : "border-white/12 bg-white/5 text-[#e7e2d6] hover:bg-white/10"
                  }`}
                >
                  <span className="block font-semibold">{entry.title}</span>
                  <span className="block text-[11px] capitalize text-[#a8a29a]">
                    {entry.subject}
                  </span>
                </button>
              );
            })}
          </nav>

          {selected ? (
            <section className="space-y-5 rounded-2xl border border-white/12 bg-white/5 p-4">
              <header>
                <h2 className="text-lg font-semibold text-[#f4f7f2]">{selected.title}</h2>
                <p className="mt-1 text-sm text-[#cfc6b8]">{selected.question}</p>
              </header>

              <div className="grid gap-3 sm:grid-cols-3">
                {selected.controls.map((control) => (
                  <label key={control.property} className="block text-xs text-[#cfc6b8]">
                    <span className="mb-1 flex items-baseline justify-between">
                      <span>{control.label}</span>
                      {control.unit ? (
                        <span className="text-[#8f887c]">{control.unit}</span>
                      ) : null}
                    </span>
                    <input
                      type="number"
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={params[control.property] ?? control.min}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        setParams((current) => ({
                          ...current,
                          [control.property]: Number.isFinite(next) ? next : control.min,
                        }));
                        setJudged(null);
                        setResult(null);
                      }}
                      className="w-full rounded-lg border border-white/15 bg-black/25 px-2 py-1.5 text-sm text-[#f4f7f2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
                    />
                    <span className="mt-0.5 block text-[10px] text-[#8f887c]">
                      {control.min} to {control.max}
                    </span>
                  </label>
                ))}
              </div>

              <fieldset className="rounded-xl border border-white/12 p-3">
                <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[#a8a29a]">
                  Step 1: predict
                </legend>
                <p className="mb-2 text-sm text-[#e7e2d6]">{selected.prediction.prompt}</p>
                <div className="space-y-1.5">
                  {selected.prediction.options.map((option) => (
                    <label
                      key={option.id}
                      className="flex cursor-pointer items-start gap-2 text-sm text-[#e7e2d6]"
                    >
                      <input
                        type="radio"
                        name="whatif-prediction"
                        value={option.id}
                        checked={choice === option.id}
                        onChange={() => {
                          setChoice(option.id);
                          setJudged(null);
                        }}
                        className="mt-1 accent-amber-400"
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void checkPrediction()}
                  disabled={!choice || busy}
                  className="mt-3 rounded-lg border border-amber-300/50 bg-amber-400/20 px-3 py-1.5 text-sm font-semibold text-amber-100 disabled:opacity-50"
                >
                  Check my prediction
                </button>
                <div aria-live="polite" className="mt-2 text-sm">
                  {judged ? (
                    <p className={judged.correct ? "text-emerald-200" : "text-amber-200"}>
                      {judged.correct ? "That is right. " : "Not quite. "}
                      {judged.because}
                    </p>
                  ) : null}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void run(false)}
                  disabled={busy}
                  className="rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-sm font-semibold text-[#f4f7f2] hover:bg-white/15 disabled:opacity-50"
                >
                  Step 2: run it
                </button>
                <button
                  type="button"
                  onClick={() => void run(true)}
                  disabled={busy}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-[#e7e2d6] hover:bg-white/10 disabled:opacity-50"
                >
                  Run and compare with {selected.controls[0]?.label.toLowerCase()} doubled
                </button>
                {sessionId ? (
                  <span className="text-xs text-[#a8a29a]">
                    A run here is chalked on your lesson board.
                  </span>
                ) : null}
              </div>

              {result ? (
                <div className="space-y-3">
                  <SimulationChart
                    run={result.run}
                    variant={result.variant?.run ?? null}
                    xLabel={selected.xLabel}
                    yLabel={selected.yLabel}
                  />
                  <dl className="flex flex-wrap gap-x-6 gap-y-1">
                    {result.run.readings.map((reading) => (
                      <div key={reading.label} className="text-xs text-[#cfc6b8]">
                        {reading.label}:{" "}
                        <span className="font-semibold text-[#f4f7f2]">{reading.value}</span>
                      </div>
                    ))}
                  </dl>
                  <p className="text-sm text-[#e7e2d6]">{result.run.summary}.</p>
                  {result.comparison.length > 0 ? (
                    <table className="w-full border-collapse text-xs">
                      <caption className="pb-1 text-left text-[#a8a29a]">
                        The same run with {selected.controls[0]?.label.toLowerCase()} doubled
                      </caption>
                      <thead>
                        <tr className="text-left text-[#a8a29a]">
                          <th scope="col" className="border-b border-white/10 py-1 pr-3 font-medium">
                            Reading
                          </th>
                          <th scope="col" className="border-b border-white/10 py-1 pr-3 font-medium">
                            Now
                          </th>
                          <th scope="col" className="border-b border-white/10 py-1 font-medium">
                            Doubled
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.comparison.map((row: ComparisonRow) => (
                          <tr key={row.label}>
                            <th scope="row" className="py-1 pr-3 text-left font-normal text-[#cfc6b8]">
                              {row.label}
                            </th>
                            <td className="py-1 pr-3 text-[#f4f7f2]">{row.baseline}</td>
                            <td className="py-1 text-[#ffe9b8]">{row.variant}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** A small honest chart: the run's own points, two series at most. */
function SimulationChart({
  run,
  variant,
  xLabel,
  yLabel,
}: {
  run: SimulationRun;
  variant: SimulationRun | null;
  xLabel: string;
  yLabel: string;
}) {
  const width = 520;
  const height = 220;
  const pad = { left: 44, right: 12, top: 12, bottom: 30 };
  const all = variant ? [...run.points, ...variant.points] : run.points;
  if (all.length === 0) return null;
  const xs = all.map((point) => point.x);
  const ys = all.map((point) => point.y);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(...ys);
  const sx = (x: number) =>
    pad.left + ((x - xMin) / (xMax - xMin || 1)) * (width - pad.left - pad.right);
  const sy = (y: number) =>
    height - pad.bottom - ((y - yMin) / (yMax - yMin || 1)) * (height - pad.top - pad.bottom);
  const yTicks = [yMin, yMin + (yMax - yMin) / 2, yMax];
  const xTicks = [xMin, xMin + (xMax - xMin) / 2, xMax];
  const path = (points: SimulationRun["points"]) =>
    points.map((point) => `${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`).join(" ");

  return (
    <figure>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Chart of ${yLabel} against ${xLabel}`}
        className="w-full rounded-xl border border-white/10 bg-black/25"
      >
        <line
          x1={pad.left}
          y1={height - pad.bottom}
          x2={width - pad.right}
          y2={height - pad.bottom}
          stroke="rgba(255,255,255,0.25)"
        />
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={height - pad.bottom}
          stroke="rgba(255,255,255,0.25)"
        />
        {variant ? (
          <polyline
            points={path(variant.points)}
            fill="none"
            stroke="#f5b731"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
        ) : null}
        <polyline points={path(run.points)} fill="none" stroke="#8be9c0" strokeWidth="2.5" />
        {yTicks.map((value) => (
          <g key={`y-${value}`}>
            <line
              x1={pad.left}
              y1={sy(value)}
              x2={width - pad.right}
              y2={sy(value)}
              stroke="rgba(255,255,255,0.08)"
            />
            <text x={4} y={sy(value) + 3} fill="#a8a29a" fontSize="10">
              {Math.round(value * 10) / 10}
            </text>
          </g>
        ))}
        {xTicks.map((value) => (
          <g key={`x-${value}`}>
            <line
              x1={sx(value)}
              y1={height - pad.bottom}
              x2={sx(value)}
              y2={height - pad.bottom + 4}
              stroke="rgba(255,255,255,0.25)"
            />
            <text x={sx(value)} y={height - 12} fill="#a8a29a" fontSize="10" textAnchor="middle">
              {Math.round(value * 10) / 10}
            </text>
          </g>
        ))}
        <text x={width - pad.right} y={height - 2} fill="#a8a29a" fontSize="10" textAnchor="end">
          {xLabel}
        </text>
        <text x={pad.left + 4} y={pad.top - 2} fill="#a8a29a" fontSize="10">
          {yLabel}
        </text>
      </svg>
      {variant ? (
        <figcaption className="mt-1 flex gap-4 text-[11px] text-[#a8a29a]">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-0.5 w-4 bg-[#8be9c0]" /> current
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-0.5 w-4 border-t-2 border-dashed border-[#f5b731]" />{" "}
            doubled
          </span>
        </figcaption>
      ) : null}
    </figure>
  );
}
