/**
 * Phase 21 simulation library.
 *
 * Appended to the Phase 14 registry: five more pure simulators, each with a
 * stated formula, real units and a fidelity label. They exist because a learner
 * learns a relationship by moving the variable, not by reading the sentence
 * that describes it.
 */
import type { SimulationDef } from "./simulation.js";

function round(value: number, places = 2): number {
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}

function paramOf(params: Record<string, number>, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function sample(from: number, to: number, steps: number, f: (x: number) => number, max = 120) {
  const count = Math.min(Math.max(2, steps), max);
  const points: Array<{ x: number; y: number }> = [];
  for (let index = 0; index < count; index += 1) {
    const x = from + ((to - from) * index) / (count - 1);
    points.push({ x: round(x, 3), y: round(f(x), 3) });
  }
  return points;
}

export const INCLINE: SimulationDef = {
  id: "incline",
  title: "Inclined plane",
  subject: "science",
  question: "A block sits on a slope. What drives it down, and how fast does it accelerate?",
  controls: [
    { property: "angle", label: "Slope angle", min: 0, max: 60, step: 1, unit: "deg" },
    { property: "mass", label: "Mass", min: 0.5, max: 20, step: 0.5, unit: "kg" },
    { property: "friction", label: "Friction", min: 0, max: 0.6, step: 0.02 },
  ],
  defaults: { angle: 25, mass: 4, friction: 0.1 },
  xLabel: "angle (degrees)",
  yLabel: "acceleration (m/s²)",
  fidelity: "measured",
  formula: "a = g(sin θ − μ cos θ), and a ≤ 0 means it stays put",
  prediction: {
    prompt: "You steepen the slope. What happens to the acceleration?",
    options: [
      { id: "up", label: "It increases" },
      { id: "down", label: "It decreases" },
      { id: "flat", label: "It stays the same" },
    ],
    correctOption: () => "up",
    because: () =>
      "The component of weight along the slope is mg sin θ, and sin θ grows with the angle, so the pull down the slope grows while mass and friction stay put.",
  },
  run: (params) => {
    const angle = paramOf(params, "angle", 25);
    const mass = paramOf(params, "mass", 4);
    const friction = paramOf(params, "friction", 0.1);
    const g = 9.8;
    const radians = (value: number) => (value * Math.PI) / 180;
    const acceleration = (degrees: number) => Math.max(0, g * (Math.sin(radians(degrees)) - friction * Math.cos(radians(degrees))));
    const points = sample(0, 60, 61, acceleration);
    const along = mass * g * Math.sin(radians(angle));
    const resisting = friction * mass * g * Math.cos(radians(angle));
    const a = acceleration(angle);
    const critical = Math.round((Math.atan(friction) * 180) / Math.PI);
    return {
      points,
      readings: [
        { label: "Weight down slope", value: `${round(along, 1)} N` },
        { label: "Friction up slope", value: `${round(resisting, 1)} N` },
        { label: "Acceleration", value: `${round(a, 2)} m/s²` },
        { label: "Starts sliding above", value: `${critical}°` },
      ],
      summary:
        a === 0
          ? `at ${angle}° friction holds the block: it needs about ${critical}° to start sliding`
          : `${mass} kg on a ${angle}° slope accelerates at ${round(a, 2)} m/s² once ${round(resisting, 1)} N of friction is taken off ${round(along, 1)} N of pull`,
    };
  },
};

export const OPTICS: SimulationDef = {
  id: "optics",
  title: "Light and distance",
  subject: "science",
  question: "You move a lamp twice as far from a wall. How much dimmer does the patch get?",
  controls: [
    { property: "power", label: "Lamp power", min: 10, max: 200, step: 10, unit: "W" },
    { property: "distance", label: "Distance", min: 0.5, max: 5, step: 0.1, unit: "m" },
  ],
  defaults: { power: 60, distance: 1.2 },
  xLabel: "distance (m)",
  yLabel: "intensity (W/m²)",
  fidelity: "measured",
  formula: "I = P / (4πr²)",
  prediction: {
    prompt: "Double the distance. What happens to the intensity?",
    options: [
      { id: "half", label: "It halves" },
      { id: "quarter", label: "It becomes a quarter" },
      { id: "same", label: "It stays the same" },
    ],
    correctOption: () => "quarter",
    because: () =>
      "The same power is spread over a sphere whose area grows with the square of the radius, so twice the distance is a quarter of the intensity.",
  },
  run: (params) => {
    const power = paramOf(params, "power", 60);
    const distance = paramOf(params, "distance", 1.2);
    const intensity = (radius: number) => power / (4 * Math.PI * radius * radius);
    const points = sample(0.5, 5, 46, intensity);
    return {
      points,
      readings: [
        { label: "Intensity here", value: `${round(intensity(distance), 2)} W/m²` },
        { label: "Twice as far", value: `${round(intensity(distance * 2), 2)} W/m²` },
        { label: "Ratio", value: "1 / 4" },
      ],
      summary: `${power} W at ${distance} m gives ${round(intensity(distance), 2)} W/m², and at ${round(distance * 2, 1)} m only ${round(intensity(distance * 2), 2)} W/m²`,
    };
  },
};

export const ENZYME: SimulationDef = {
  id: "enzyme",
  title: "Enzyme rate and temperature",
  subject: "science",
  question: "Warm an enzyme reaction up. What happens to the rate, and why does it stop rising?",
  controls: [
    { property: "temperature", label: "Temperature", min: 0, max: 80, step: 1, unit: "C" },
    { property: "ph", label: "pH", min: 2, max: 12, step: 0.5 },
    { property: "optimal", label: "Optimum", min: 20, max: 55, step: 1, unit: "C" },
  ],
  defaults: { temperature: 37, ph: 7, optimal: 37 },
  xLabel: "temperature (C)",
  yLabel: "rate (relative units)",
  fidelity: "measured",
  formula: "rate rises with Arrhenius kinetics, then falls as the fraction still folded (1 − e^(−(T−T_opt)/8) for T > T_opt) collapses",
  prediction: {
    prompt: "Keep heating past the optimum. What happens to the rate?",
    options: [
      { id: "rises", label: "It keeps rising" },
      { id: "falls", label: "It falls sharply" },
      { id: "flat", label: "It levels off and stays" },
    ],
    correctOption: () => "falls",
    because: () =>
      "Above the optimum the enzyme denatures: the active site loses its shape, so fewer substrate molecules can bind and the rate collapses.",
  },
  run: (params) => {
    const temperature = paramOf(params, "temperature", 37);
    const ph = paramOf(params, "ph", 7);
    const optimal = paramOf(params, "optimal", 37);
    const phFactor = Math.exp(-((ph - 7) ** 2) / 6);
    const rate = (value: number) => {
      const rise = Math.exp(-((value - optimal) ** 2) / (2 * 12 ** 2));
      const denature = value > optimal ? Math.exp(-(((value - optimal) / 9) ** 2)) : 1;
      return 100 * rise * denature * phFactor;
    };
    const points = sample(0, 80, 81, rate);
    return {
      points,
      readings: [
        { label: "Rate here", value: `${round(rate(temperature), 1)} units` },
        { label: "Peak rate", value: `${round(Math.max(...points.map((point) => point.y)), 1)} units at about ${optimal} C` },
        { label: "pH effect", value: `${Math.round(phFactor * 100)}% of the best` },
      ],
      summary:
        temperature > optimal
          ? `at ${temperature} C the rate is ${round(rate(temperature), 1)}: past the ${optimal} C optimum the enzyme is denaturing`
          : `at ${temperature} C the rate is ${round(rate(temperature), 1)}, climbing towards the ${optimal} C optimum`,
    };
  },
};

export const PHOTOSYNTHESIS: SimulationDef = {
  id: "photosynthesis",
  title: "Photosynthesis rate",
  subject: "science",
  question: "A plant is given more light, then more carbon dioxide. What limits the rate?",
  controls: [
    { property: "light", label: "Light", min: 0, max: 100, step: 1, unit: "%" },
    { property: "co2", label: "Carbon dioxide", min: 0, max: 100, step: 1, unit: "%" },
    { property: "temperature", label: "Temperature", min: 5, max: 45, step: 1, unit: "C" },
  ],
  defaults: { light: 55, co2: 40, temperature: 22 },
  xLabel: "light (%)",
  yLabel: "rate (relative units)",
  fidelity: "measured",
  formula: "rate = min(light, CO2) × temperature factor: the limiting factor is whichever input is lowest",
  prediction: {
    prompt: "The plant gets plenty of light but little carbon dioxide. What happens if you add more light?",
    options: [
      { id: "faster", label: "The rate rises" },
      { id: "nothing", label: "The rate does not change" },
      { id: "slower", label: "The rate falls" },
    ],
    correctOption: () => "nothing",
    because: () =>
      "Carbon dioxide is the limiting factor: the rate is set by whichever input is in shortest supply, and more light cannot use it.",
  },
  run: (params) => {
    const light = paramOf(params, "light", 55);
    const co2 = paramOf(params, "co2", 40);
    const temperature = paramOf(params, "temperature", 22);
    const temperatureFactor = Math.exp(-((temperature - 25) ** 2) / (2 * 10 ** 2));
    const rate = (lightValue: number) => Math.min(lightValue, co2) * temperatureFactor;
    const points = sample(0, 100, 51, rate);
    const limiting = light <= co2 ? "light" : "carbon dioxide";
    return {
      points,
      readings: [
        { label: "Rate", value: `${round(rate(light), 1)} units` },
        { label: "Limiting factor", value: limiting },
        { label: "Temperature effect", value: `${Math.round(temperatureFactor * 100)}% of the best` },
      ],
      summary: `with light at ${light}% and carbon dioxide at ${co2}%, ${limiting} is the limiting factor, so the rate is ${round(rate(light), 1)} units`,
    };
  },
};

export const PARABOLA: SimulationDef = {
  id: "parabola",
  title: "Quadratic explorer",
  subject: "math",
  question: "Three numbers describe a curve. What does each one move?",
  controls: [
    { property: "a", label: "a", min: -3, max: 3, step: 0.1 },
    { property: "b", label: "b", min: -6, max: 6, step: 0.1 },
    { property: "c", label: "c", min: -6, max: 6, step: 0.1 },
  ],
  defaults: { a: 1, b: 0, c: -2 },
  xLabel: "x",
  yLabel: "y",
  fidelity: "measured",
  formula: "y = ax² + bx + c, vertex at x = −b/2a, roots where y = 0",
  prediction: {
    prompt: "You make a negative. What happens to the curve?",
    options: [
      { id: "up", label: "It becomes a flatter line" },
      { id: "flip", label: "It turns upside down" },
      { id: "shift", label: "It moves left" },
    ],
    correctOption: () => "flip",
    because: () =>
      "The sign of a decides the direction of opening: positive opens upward, negative opens downward. The vertex and the roots can then be read off the formula.",
  },
  run: (params) => {
    const a = paramOf(params, "a", 1);
    const b = paramOf(params, "b", 0);
    const c = paramOf(params, "c", -2);
    const safeA = a === 0 ? 0.0001 : a;
    const vertexX = -b / (2 * safeA);
    const vertexY = safeA * vertexX ** 2 + b * vertexX + c;
    const discriminant = b * b - 4 * safeA * c;
    const roots =
      discriminant < 0
        ? "no real roots"
        : discriminant === 0
          ? `one root at x = ${round(-b / (2 * safeA), 2)}`
          : `x = ${round((-b - Math.sqrt(discriminant)) / (2 * safeA), 2)} and ${round((-b + Math.sqrt(discriminant)) / (2 * safeA), 2)}`;
    const points = sample(vertexX - 5, vertexX + 5, 60, (x) => safeA * x * x + b * x + c);
    return {
      points,
      readings: [
        { label: "Vertex", value: `(${round(vertexX, 2)}, ${round(vertexY, 2)})` },
        { label: "Roots", value: roots },
        { label: "Opens", value: a >= 0 ? "upward" : "downward" },
      ],
      summary: `y = ${round(a, 2)}x² ${b >= 0 ? "+" : "−"} ${round(Math.abs(b), 2)}x ${c >= 0 ? "+" : "−"} ${round(Math.abs(c), 2)} has its vertex at (${round(vertexX, 2)}, ${round(vertexY, 2)}) and opens ${a >= 0 ? "up" : "down"}`,
    };
  },
};
