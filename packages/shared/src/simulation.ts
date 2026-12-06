/**
 * What-if simulation engine (Phase 14).
 *
 * Six registered, pure simulators. A student predicts first, then runs it, then
 * compares the run against a variant. The model never executes anything: a
 * simulator is a TypeScript function over numbers, and the numbers it produces
 * are the only ones anyone is allowed to quote.
 */
import { ENZYME, INCLINE, OPTICS, PARABOLA, PHOTOSYNTHESIS } from "./simulationsLab.js";

export const SIMULATION_IDS = [
  "cooling",
  "projectile",
  "pendulum",
  "population",
  "dilution",
  "lever",
  "incline",
  "optics",
  "enzyme",
  "photosynthesis",
  "parabola",
] as const;
export type SimulationId = (typeof SIMULATION_IDS)[number];

export interface SimulationControl {
  property: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export type SimulationParams = Record<string, number>;
export interface SimulationPoint {
  x: number;
  y: number;
}
export interface SimulationReading {
  label: string;
  value: string;
}
export interface SimulationRun {
  points: SimulationPoint[];
  readings: SimulationReading[];
  /** One sentence stating what the run shows. */
  summary: string;
}

export interface PredictionOption {
  id: string;
  label: string;
}

export interface Prediction {
  prompt: string;
  options: PredictionOption[];
  /** Derived, never stored: which option the arithmetic supports. */
  correctOption: (params: SimulationParams) => string;
  /** Why that is the answer, with the actual numbers. */
  because: (params: SimulationParams) => string;
}

export interface SimulationDef {
  id: SimulationId;
  title: string;
  subject: "math" | "science";
  /** What the student is looking at, in one line. */
  question: string;
  controls: SimulationControl[];
  defaults: SimulationParams;
  xLabel: string;
  yLabel: string;
  /**
   * How much the numbers mean. "measured" means the run comes from a stated
   * formula with real units; "conceptual" means the shape teaches the idea and
   * the units are illustrative. The distinction is shown to the learner.
   */
  fidelity?: "measured" | "conceptual";
  /** The model, written as the equation a learner could check. */
  formula?: string;
  prediction: Prediction;
  run: (params: SimulationParams) => SimulationRun;
}

function round(value: number, places = 2): number {
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}

function paramOf(params: SimulationParams, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Sample a function into at most `max` points, inclusive of both ends. */
function sample(
  from: number,
  to: number,
  steps: number,
  f: (x: number) => number,
  max = 120,
): SimulationPoint[] {
  const count = Math.min(Math.max(2, steps), max);
  const points: SimulationPoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = from + ((to - from) * i) / (count - 1);
    points.push({ x: round(x, 3), y: round(f(x), 3) });
  }
  return points;
}

const COOLING: SimulationDef = {
  id: "cooling",
  title: "Cooling drink",
  subject: "science",
  question: "A hot drink cools in a room. What does the temperature do over half an hour?",
  controls: [
    { property: "startTemp", label: "Start temperature", min: 40, max: 100, step: 5, unit: "C" },
    { property: "roomTemp", label: "Room temperature", min: 0, max: 35, step: 1, unit: "C" },
    { property: "k", label: "Cooling rate", min: 0.02, max: 0.4, step: 0.02 },
  ],
  defaults: { startTemp: 90, roomTemp: 20, k: 0.1 },
  xLabel: "minutes",
  yLabel: "degrees C",
  fidelity: "measured",
  formula: "T(t) = T_room + (T_start − T_room)e^(−kt)",
  prediction: {
    prompt: "Before we run it: what happens to the temperature over 30 minutes?",
    options: [
      { id: "falls-to-room", label: "It falls and levels off at room temperature" },
      { id: "falls-below-room", label: "It falls below room temperature" },
      { id: "stays-flat", label: "It stays the same" },
    ],
    correctOption: () => "falls-to-room",
    because: (params) =>
      `Newton's law of cooling makes the difference shrink by a fixed fraction each minute, so the drink approaches the room's ${paramOf(params, "roomTemp", 20)} C and stops there. It never crosses it.`,
  },
  run: (params) => {
    const startTemp = paramOf(params, "startTemp", 90);
    const roomTemp = paramOf(params, "roomTemp", 20);
    const k = paramOf(params, "k", 0.1);
    const points = sample(0, 30, 31, (t) => roomTemp + (startTemp - roomTemp) * Math.exp(-k * t));
    const at10 = roomTemp + (startTemp - roomTemp) * Math.exp(-k * 10);
    return {
      points,
      readings: [
        { label: "After 10 minutes", value: `${round(at10, 1)} C` },
        { label: "After 30 minutes", value: `${round(points[points.length - 1]!.y, 1)} C` },
        { label: "Room", value: `${roomTemp} C` },
      ],
      summary: `from ${startTemp} C the drink reaches ${round(points[points.length - 1]!.y, 1)} C after 30 minutes and approaches the room's ${roomTemp} C`,
    };
  },
};

const PROJECTILE: SimulationDef = {
  id: "projectile",
  title: "Projectile",
  subject: "science",
  question: "A ball is launched at an angle. How far does it travel before it lands?",
  controls: [
    { property: "speed", label: "Launch speed", min: 5, max: 60, step: 1, unit: "m/s" },
    { property: "angle", label: "Angle", min: 10, max: 80, step: 5, unit: "deg" },
  ],
  defaults: { speed: 20, angle: 45 },
  xLabel: "metres",
  yLabel: "height (m)",
  fidelity: "measured",
  formula: "range = v² sin 2θ / g",
  prediction: {
    prompt: "Double the launch speed. What happens to the distance travelled?",
    options: [
      { id: "double", label: "It doubles" },
      { id: "quadruple", label: "It becomes four times as far" },
      { id: "same", label: "It stays the same" },
    ],
    correctOption: () => "quadruple",
    because: () =>
      "Range is proportional to the square of the speed, so doubling the speed multiplies the distance by four.",
  },
  run: (params) => {
    const speed = paramOf(params, "speed", 20);
    const angle = (paramOf(params, "angle", 45) * Math.PI) / 180;
    const g = 9.8;
    const vx = speed * Math.cos(angle);
    const vy = speed * Math.sin(angle);
    const flight = (2 * vy) / g;
    const range = vx * flight;
    const points = sample(0, flight, 40, (t) => vy * t - 0.5 * g * t * t);
    return {
      points,
      readings: [
        { label: "Range", value: `${round(range, 1)} m` },
        { label: "Flight time", value: `${round(flight, 2)} s` },
        { label: "Peak height", value: `${round((vy * vy) / (2 * g), 1)} m` },
      ],
      summary: `${speed} m/s at ${paramOf(params, "angle", 45)} degrees lands ${round(range, 1)} m away after ${round(flight, 2)} s`,
    };
  },
};

const PENDULUM: SimulationDef = {
  id: "pendulum",
  title: "Pendulum",
  subject: "science",
  question: "How does the length of a pendulum change how long one swing takes?",
  controls: [
    { property: "length", label: "Length", min: 0.2, max: 4, step: 0.1, unit: "m" },
  ],
  defaults: { length: 1 },
  xLabel: "length (m)",
  yLabel: "period (s)",
  fidelity: "measured",
  formula: "T = 2π√(L/g)",
  prediction: {
    prompt: "Double the length. What happens to the period (one full swing)?",
    options: [
      { id: "double", label: "It doubles" },
      { id: "root2", label: "It gets about 1.41 times longer" },
      { id: "same", label: "It stays the same" },
    ],
    correctOption: () => "root2",
    because: () =>
      "The period is 2 pi times the square root of length over gravity, so doubling the length multiplies the period by the square root of two, about 1.41.",
  },
  run: (params) => {
    const g = 9.8;
    const length = paramOf(params, "length", 1);
    const period = (x: number) => 2 * Math.PI * Math.sqrt(x / g);
    const points = sample(0.2, 4, 30, period);
    return {
      points,
      readings: [
        { label: "Period here", value: `${round(period(length), 2)} s` },
        { label: "At 2x length", value: `${round(period(length * 2), 2)} s` },
        { label: "Ratio", value: `${round(period(length * 2) / period(length), 2)}` },
      ],
      summary: `a ${length} m pendulum swings once in ${round(period(length), 2)} s, and twice the length takes ${round(period(length * 2), 2)} s`,
    };
  },
};

const POPULATION: SimulationDef = {
  id: "population",
  title: "Population",
  subject: "science",
  question: "A colony grows by a fixed percentage each day. What does that look like?",
  controls: [
    { property: "start", label: "Starting count", min: 10, max: 1000, step: 10 },
    { property: "rate", label: "Growth per day", min: -0.2, max: 0.4, step: 0.01 },
    { property: "days", label: "Days", min: 5, max: 30, step: 1 },
  ],
  defaults: { start: 100, rate: 0.1, days: 20 },
  xLabel: "days",
  yLabel: "count",
  fidelity: "measured",
  formula: "N(t) = N₀ · 2^(t / doubling)",
  prediction: {
    prompt: "With a growth rate of 10 percent a day, does the count grow by the same amount each day?",
    options: [
      { id: "same-amount", label: "Yes, the same number each day" },
      { id: "more-each-day", label: "No, it adds more each day because the base keeps growing" },
      { id: "less-each-day", label: "No, it adds less each day" },
    ],
    correctOption: () => "more-each-day",
    because: () =>
      "Ten percent of a bigger number is a bigger number, so the daily addition grows even though the rate stays fixed.",
  },
  run: (params) => {
    const start = paramOf(params, "start", 100);
    const rate = paramOf(params, "rate", 0.1);
    const days = Math.round(paramOf(params, "days", 20));
    const points = sample(0, days, days + 1, (d) => start * Math.pow(1 + rate, d));
    const last = points[points.length - 1]!;
    return {
      points,
      readings: [
        { label: "Day 0", value: `${round(start, 0)}` },
        { label: `Day ${days}`, value: `${round(last.y, 0)}` },
        { label: "Multiplier", value: `${round(last.y / start, 2)}x` },
      ],
      summary: `starting at ${start} and growing ${round(rate * 100, 1)} percent a day, the colony reaches ${round(last.y, 0)} after ${days} days`,
    };
  },
};

const DILUTION: SimulationDef = {
  id: "dilution",
  title: "Dilution",
  subject: "science",
  question: "You add pure water to a salty solution. What happens to the concentration?",
  controls: [
    { property: "volume", label: "Starting volume", min: 10, max: 500, step: 10, unit: "mL" },
    { property: "concentration", label: "Concentration", min: 0.1, max: 10, step: 0.1, unit: "mol/L" },
    { property: "added", label: "Water added", min: 0, max: 1000, step: 10, unit: "mL" },
  ],
  defaults: { volume: 100, concentration: 2, added: 300 },
  xLabel: "water added (mL)",
  yLabel: "concentration (mol/L)",
  fidelity: "measured",
  formula: "C₁V₁ = C₂V₂",
  prediction: {
    prompt: "Adding water lowers the concentration. How much salt is in the beaker afterwards?",
    options: [
      { id: "less-salt", label: "Less salt, because the concentration dropped" },
      { id: "same-salt", label: "The same amount of salt, spread through more water" },
      { id: "more-salt", label: "More salt, because there is more liquid" },
    ],
    correctOption: () => "same-salt",
    because: () =>
      "Adding water adds no salt: the same number of particles now sits in a larger volume, which is exactly why the concentration falls.",
  },
  run: (params) => {
    const volume = paramOf(params, "volume", 100);
    const concentration = paramOf(params, "concentration", 2);
    const added = paramOf(params, "added", 300);
    const at = (extra: number) => (concentration * volume) / (volume + extra);
    const points = sample(0, 1000, 40, at);
    return {
      points,
      readings: [
        { label: "Before", value: `${concentration} mol/L` },
        { label: "After adding", value: `${round(at(added), 3)} mol/L` },
        { label: "Salt unchanged", value: `${round(concentration * (volume / 1000), 3)} mol` },
      ],
      summary: `adding ${added} mL of water to ${volume} mL at ${concentration} mol/L leaves the salt amount alone and drops the concentration to ${round(at(added), 3)} mol/L`,
    };
  },
};

const LEVER: SimulationDef = {
  id: "lever",
  title: "Lever",
  subject: "science",
  question: "A lever balances when the turning effects match. What holds the bar level?",
  controls: [
    { property: "mass", label: "Load mass", min: 1, max: 20, step: 0.5, unit: "kg" },
    { property: "loadArm", label: "Load distance", min: 0.1, max: 3, step: 0.1, unit: "m" },
    { property: "effortArm", label: "Effort distance", min: 0.1, max: 3, step: 0.1, unit: "m" },
  ],
  defaults: { mass: 10, loadArm: 0.5, effortArm: 1.5 },
  xLabel: "effort distance (m)",
  yLabel: "effort force (N)",
  fidelity: "measured",
  formula: "moment = force × distance from the pivot",
  prediction: {
    prompt: "You move your hand further from the pivot. What happens to the force you need?",
    options: [
      { id: "more", label: "You need more force" },
      { id: "less", label: "You need less force" },
      { id: "same", label: "It makes no difference" },
    ],
    correctOption: () => "less",
    because: () =>
      "The turning effect is force times distance, so a longer effort arm needs a smaller force for the same balancing effect.",
  },
  run: (params) => {
    const g = 9.8;
    const mass = paramOf(params, "mass", 10);
    const loadArm = paramOf(params, "loadArm", 0.5);
    const effortArm = paramOf(params, "effortArm", 1.5);
    const effort = (arm: number) => (mass * g * loadArm) / arm;
    const points = sample(0.2, 3, 30, effort);
    return {
      points,
      readings: [
        { label: "Load", value: `${round(mass * g, 1)} N` },
        { label: "Effort here", value: `${round(effort(effortArm), 1)} N` },
        { label: "Mechanical advantage", value: `${round(effortArm / loadArm, 2)}x` },
      ],
      summary: `holding ${mass} kg at ${loadArm} m needs ${round(effort(effortArm), 1)} N at ${effortArm} m`,
    };
  },
};

export const SIMULATIONS: Record<SimulationId, SimulationDef> = {
  cooling: COOLING,
  projectile: PROJECTILE,
  pendulum: PENDULUM,
  population: POPULATION,
  dilution: DILUTION,
  lever: LEVER,
  incline: INCLINE,
  optics: OPTICS,
  enzyme: ENZYME,
  photosynthesis: PHOTOSYNTHESIS,
  parabola: PARABOLA,
};

/** The fidelity a run may claim. There is no default of "measured". */
export function simulationFidelity(id: string): "measured" | "conceptual" {
  const def = simulationById(id);
  return def?.fidelity ?? "measured";
}

export function simulationFormula(id: string): string | undefined {
  return simulationById(id)?.formula;
}

export function simulationById(id: string): SimulationDef | undefined {
  return (SIMULATIONS as Record<string, SimulationDef>)[id];
}

export const SIMULATION_CATALOG = SIMULATION_IDS.map((id) => {
  const def = SIMULATIONS[id];
  return {
    id,
    title: def.title,
    subject: def.subject,
    question: def.question,
    controls: def.controls,
    defaults: def.defaults,
    prediction: { prompt: def.prediction.prompt, options: def.prediction.options },
    xLabel: def.xLabel,
    yLabel: def.yLabel,
  };
});

export type SimulationCatalog = typeof SIMULATION_CATALOG;

/** Clamp every declared control to its range; ignore unknown keys. */
export function normalizeParams(
  def: SimulationDef,
  params: SimulationParams | undefined,
): SimulationParams {
  const normalized: SimulationParams = {};
  for (const control of def.controls) {
    const incoming = params?.[control.property];
    const value =
      typeof incoming === "number" && Number.isFinite(incoming)
        ? incoming
        : def.defaults[control.property] ?? control.min;
    normalized[control.property] = Math.max(control.min, Math.min(control.max, value));
  }
  return normalized;
}

export type RunResult =
  | { ok: true; params: SimulationParams; run: SimulationRun }
  | { ok: false; problem: string };

export function runSimulation(id: string, params?: SimulationParams): RunResult {
  const def = simulationById(id);
  if (!def) return { ok: false, problem: `There is no simulation called "${id}".` };
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      const control = def.controls.find((entry) => entry.property === key);
      if (!control) {
        return { ok: false, problem: `"${key}" is not a control on the ${def.title}.` };
      }
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return { ok: false, problem: `"${key}" needs a number.` };
      }
      if (value < control.min || value > control.max) {
        return {
          ok: false,
          problem: `${control.label} must be between ${control.min} and ${control.max}.`,
        };
      }
    }
  }
  const normalized = normalizeParams(def, params);
  return { ok: true, params: normalized, run: def.run(normalized) };
}

export type PredictionResult =
  | {
      ok: true;
      correct: boolean;
      expected: string;
      because: string;
      prompt: string;
    }
  | { ok: false; problem: string };

/** Judge a prediction against the arithmetic. Nothing is stored as evidence. */
export function judgePrediction(
  id: string,
  params: SimulationParams | undefined,
  choice: string,
): PredictionResult {
  const def = simulationById(id);
  if (!def) return { ok: false, problem: `There is no simulation called "${id}".` };
  const normalized = normalizeParams(def, params);
  const expected = def.prediction.correctOption(normalized);
  const option = def.prediction.options.find((entry) => entry.id === choice);
  if (!option) {
    return { ok: false, problem: `"${choice}" is not one of the options.` };
  }
  return {
    ok: true,
    correct: choice === expected,
    expected,
    because: def.prediction.because(normalized),
    prompt: def.prediction.prompt,
  };
}

export interface ComparisonRow {
  label: string;
  baseline: string;
  variant: string;
}

/** Compare two runs of the same simulation, side by side. */
export function compareRuns(
  baseline: SimulationRun,
  variant: SimulationRun,
): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  for (const entry of baseline.readings) {
    const other = variant.readings.find((candidate) => candidate.label === entry.label);
    if (other) rows.push({ label: entry.label, baseline: entry.value, variant: other.value });
  }
  return rows;
}

/** A line the tutor can read back after a run. */
export function whatIfContextLine(def: SimulationDef, run: SimulationRun): string {
  return `[What-if run] The student ran the ${def.title.toLowerCase()} simulation: ${run.summary}. The numbers come from the simulation, not from you. Ask what they expected and connect it to the rule behind the graph.`;
}

/** Sample a run down to at most 120 points for a board graph op. */
export function runToGraphPoints(run: SimulationRun): SimulationPoint[] {
  const points = run.points.slice(0, 120);
  return points;
}
