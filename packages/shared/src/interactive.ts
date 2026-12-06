/**
 * Interactive blackboard objects (Phase 13).
 *
 * The board has been a record: it shows what the tutor chalked and what the
 * student drew. This module adds objects the student can *change*, and the rule
 * that makes them safe: every derived value is computed here, in TypeScript,
 * from the parameters. A model may choose the object and its starting numbers;
 * it never supplies the outcome.
 *
 * Five kinds, each with a declared parameter schema, a deterministic recompute
 * and a one-line summary the tutor can read back.
 */
export const INTERACTIVE_KINDS = [
  "triangle",
  "number_line",
  "fraction_model",
  "force_diagram",
  "circuit",
] as const;
export type InteractiveKind = (typeof INTERACTIVE_KINDS)[number];

export type InteractiveParams = Record<string, number>;

export interface InteractiveSpec {
  kind: InteractiveKind;
  title?: string;
  params: InteractiveParams;
  /** Derived by `recompute`, never taken from a model or a client. */
  computed: InteractiveParams;
  /** One sentence describing the current state, for the tutor context. */
  summary: string;
}

export const INTERACTIVE_LABELS: Record<InteractiveKind, string> = {
  triangle: "Triangle explorer",
  number_line: "Number line",
  fraction_model: "Fraction model",
  force_diagram: "Force diagram",
  circuit: "Circuit",
};

/** What each object exposes for manipulation: property -> range/step. */
export interface InteractiveControl {
  property: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export const INTERACTIVE_CONTROLS: Record<InteractiveKind, InteractiveControl[]> = {
  triangle: [
    { property: "ax", label: "A x", min: 0, max: 100, step: 1 },
    { property: "ay", label: "A y", min: 0, max: 100, step: 1 },
    { property: "bx", label: "B x", min: 0, max: 100, step: 1 },
    { property: "by", label: "B y", min: 0, max: 100, step: 1 },
    { property: "cx", label: "C x", min: 0, max: 100, step: 1 },
    { property: "cy", label: "C y", min: 0, max: 100, step: 1 },
  ],
  number_line: [
    { property: "min", label: "Start", min: -50, max: 50, step: 1 },
    { property: "max", label: "End", min: -50, max: 50, step: 1 },
    { property: "value", label: "Marker", min: -50, max: 50, step: 1 },
  ],
  fraction_model: [
    { property: "parts", label: "Parts", min: 1, max: 12, step: 1 },
    { property: "shaded", label: "Shaded", min: 0, max: 12, step: 1 },
  ],
  force_diagram: [
    { property: "mass", label: "Mass", min: 0.5, max: 50, step: 0.5, unit: "kg" },
    { property: "force", label: "Force", min: 0, max: 500, step: 5, unit: "N" },
  ],
  circuit: [
    { property: "r1", label: "R1", min: 1, max: 200, step: 1, unit: "ohm" },
    { property: "r2", label: "R2", min: 1, max: 200, step: 1, unit: "ohm" },
    { property: "series", label: "Series", min: 0, max: 1, step: 1 },
    { property: "volts", label: "Supply", min: 1, max: 48, step: 1, unit: "V" },
  ],
};

const DEFAULTS: Record<InteractiveKind, InteractiveParams> = {
  triangle: { ax: 20, ay: 80, bx: 50, by: 15, cx: 85, cy: 80 },
  number_line: { min: 0, max: 10, value: 4 },
  fraction_model: { parts: 4, shaded: 1 },
  force_diagram: { mass: 5, force: 20 },
  circuit: { r1: 10, r2: 10, series: 1, volts: 12 },
};

function round(value: number, places = 2): number {
  const factor = Math.pow(10, places);
  return Math.round(value * factor) / factor;
}

/** Distance between two board points. */
function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** The angle at a vertex, in degrees, from the two adjacent sides. */
function angleAt(
  vertex: [number, number],
  a: [number, number],
  b: [number, number],
): number {
  const v1 = [a[0] - vertex[0], a[1] - vertex[1]];
  const v2 = [b[0] - vertex[0], b[1] - vertex[1]];
  const dot = v1[0]! * v2[0]! + v1[1]! * v2[1]!;
  const mag = Math.hypot(v1[0]!, v1[1]!) * Math.hypot(v2[0]!, v2[1]!);
  if (mag === 0) return 0;
  const cos = Math.max(-1, Math.min(1, dot / mag));
  return round((Math.acos(cos) * 180) / Math.PI, 1);
}

/** Deterministic recompute. This is the only place a result is produced. */
export function recompute(kind: InteractiveKind, params: InteractiveParams): InteractiveParams {
  switch (kind) {
    case "triangle": {
      const ax = params.ax ?? 0;
      const ay = params.ay ?? 0;
      const bx = params.bx ?? 0;
      const by = params.by ?? 0;
      const cx = params.cx ?? 0;
      const cy = params.cy ?? 0;
      const a = distance(bx, by, cx, cy);
      const b = distance(ax, ay, cx, cy);
      const c = distance(ax, ay, bx, by);
      // Shoelace, in board units squared.
      const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
      return {
        sideA: round(a, 1),
        sideB: round(b, 1),
        sideC: round(c, 1),
        angleA: angleAt([ax, ay], [bx, by], [cx, cy]),
        angleB: angleAt([bx, by], [ax, ay], [cx, cy]),
        angleC: angleAt([cx, cy], [ax, ay], [bx, by]),
        area: round(area, 1),
        perimeter: round(a + b + c, 1),
      };
    }
    case "number_line": {
      const min = params.min ?? 0;
      const max = params.max ?? 10;
      const value = params.value ?? 0;
      const span = max - min;
      return {
        span: round(span, 2),
        position: span === 0 ? 0 : round((value - min) / span, 3),
        distanceFromStart: round(value - min, 2),
      };
    }
    case "fraction_model": {
      const parts = Math.max(1, Math.round(params.parts ?? 4));
      const shaded = Math.max(0, Math.min(parts, Math.round(params.shaded ?? 1)));
      const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
      const divisor = gcd(shaded, parts) || 1;
      return {
        shaded,
        parts,
        simplifiedNumerator: shaded / divisor,
        simplifiedDenominator: parts / divisor,
        decimal: round(shaded / parts, 3),
        percent: round((shaded / parts) * 100, 1),
      };
    }
    case "force_diagram": {
      const mass = Math.max(0.1, params.mass ?? 5);
      const force = Math.max(0, params.force ?? 20);
      return {
        acceleration: round(force / mass, 2),
        weight: round(mass * 9.8, 1),
        netForce: round(force, 1),
      };
    }
    case "circuit": {
      const r1 = Math.max(0.1, params.r1 ?? 10);
      const r2 = Math.max(0.1, params.r2 ?? 10);
      const series = (params.series ?? 1) >= 0.5;
      const volts = Math.max(0, params.volts ?? 12);
      const equivalent = series ? r1 + r2 : (r1 * r2) / (r1 + r2);
      return {
        equivalent: round(equivalent, 2),
        current: round(volts / equivalent, 3),
        mode: series ? 1 : 0,
      };
    }
  }
}

/** A short, human sentence describing the CURRENT state of the object. */
export function interactiveSummary(spec: InteractiveSpec): string {
  const c = spec.computed;
  switch (spec.kind) {
    case "triangle":
      return `triangle with sides ${c.sideA}, ${c.sideB}, ${c.sideC}; angles ${c.angleA}/${c.angleB}/${c.angleC} degrees; area ${c.area}`;
    case "number_line":
      return `number line from ${spec.params.min} to ${spec.params.max}, marker at ${spec.params.value} (${c.position} of the way along)`;
    case "fraction_model":
      return `${c.shaded} of ${c.parts} parts shaded, which is ${c.simplifiedNumerator}/${c.simplifiedDenominator} (${c.percent}%)`;
    case "force_diagram":
      return `${spec.params.force} N on ${spec.params.mass} kg gives ${c.acceleration} m/s squared`;
    case "circuit":
      return `${spec.params.series ? "series" : "parallel"} circuit, equivalent resistance ${c.equivalent} ohm, current ${c.current} A at ${spec.params.volts} V`;
  }
}

/** Build a fresh object, filling in defaults and computing its values. */
export function createInteractive(
  kind: InteractiveKind,
  params: Partial<InteractiveParams> = {},
  title?: string,
): InteractiveSpec {
  const merged: InteractiveParams = { ...DEFAULTS[kind] };
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "number" && Number.isFinite(value)) merged[key] = value;
  }
  const clamped = {} as InteractiveParams;
  for (const control of INTERACTIVE_CONTROLS[kind]) {
    const value = merged[control.property] ?? DEFAULTS[kind][control.property] ?? control.min;
    clamped[control.property] = Math.max(control.min, Math.min(control.max, value));
  }
  const spec: InteractiveSpec = {
    kind,
    title,
    params: clamped,
    computed: {},
    summary: "",
  };
  spec.computed = recompute(kind, clamped);
  spec.summary = interactiveSummary(spec);
  return spec;
}

export type InteractionResult =
  | { ok: true; spec: InteractiveSpec; summary: string }
  | { ok: false; problem: string };

/**
 * Apply one student change, validating the property against the kind's declared
 * controls. An unknown property or an out-of-range value is refused, never
 * silently snapped: the student should see why nothing moved.
 */
export function applyInteraction(
  spec: InteractiveSpec,
  property: string,
  value: unknown,
): InteractionResult {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, problem: `"${property}" needs a number.` };
  }
  const control = INTERACTIVE_CONTROLS[spec.kind].find((c) => c.property === property);
  if (!control) {
    return { ok: false, problem: `"${property}" is not a control on this ${spec.kind}.` };
  }
  if (value < control.min || value > control.max) {
    return {
      ok: false,
      problem: `${control.label} must be between ${control.min} and ${control.max}.`,
    };
  }
  const params = { ...spec.params, [property]: value };
  // Some controls constrain each other: a marker outside its own line is
  // meaningless, and a fractions model cannot shade more parts than exist.
  if (spec.kind === "number_line") {
    if (params.value! < params.min! || params.value! > params.max!) {
      return { ok: false, problem: "The marker has to sit between the line's ends." };
    }
    if (params.max! <= params.min!) {
      return { ok: false, problem: "The line must end after it starts." };
    }
  }
  if (spec.kind === "fraction_model" && params.shaded! > params.parts!) {
    return { ok: false, problem: "You cannot shade more parts than the whole has." };
  }
  const next: InteractiveSpec = {
    ...spec,
    params,
    computed: recompute(spec.kind, params),
    summary: "",
  };
  next.summary = interactiveSummary(next);
  const label = control.label;
  const from = spec.params[property];
  return {
    ok: true,
    spec: next,
    summary: `student changed ${label} from ${from} to ${value}; now ${next.summary}`,
  };
}

/** The one line the tutor reads in its context when the board was touched. */
export function interactionContextLine(spec: InteractiveSpec): string {
  return `[Board interaction] The student changed the ${INTERACTIVE_LABELS[spec.kind].toLowerCase()}: ${spec.summary}. Refer to the new values and explain what changed; do not recompute it yourself.`;
}

/** One interactive object as the board log describes it. */
export interface InteractiveObjectState {
  objectId: string;
  spec: InteractiveSpec;
}

/**
 * Replay the append-only board log into the interactive objects currently on
 * the board. Pure, so the client and the tests build the same view the server
 * has.
 */
export function interactiveObjectsFromOps(
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>,
): InteractiveObjectState[] {
  const objects = new Map<string, InteractiveObjectState>();
  for (const op of ops) {
    if (op.type === "create_interactive") {
      const objectId = String(op.payload.objectId ?? "");
      if (!objectId) continue;
      const kind = String(op.payload.kind ?? "") as InteractiveKind;
      if (!INTERACTIVE_KINDS.includes(kind)) continue;
      const title = typeof op.payload.title === "string" ? op.payload.title : undefined;
      objects.set(objectId, {
        objectId,
        spec: createInteractive(
          kind,
          (op.payload.params ?? {}) as Record<string, number>,
          title,
        ),
      });
    } else if (op.type === "interact") {
      const objectId = String(op.payload.targetObjectId ?? "");
      const existing = objects.get(objectId);
      if (!existing) continue;
      const applied = applyInteraction(
        existing.spec,
        String(op.payload.property ?? ""),
        typeof op.payload.value === "number" ? op.payload.value : Number.NaN,
      );
      if (applied.ok) objects.set(objectId, { objectId, spec: applied.spec });
    }
  }
  return [...objects.values()];
}

/** The readouts a learner should see next to the controls. */
export function computedReadout(
  spec: InteractiveSpec,
): Array<{ label: string; value: string }> {
  const c = spec.computed;
  switch (spec.kind) {
    case "triangle":
      return [
        { label: "Angles", value: `${c.angleA} / ${c.angleB} / ${c.angleC} deg` },
        { label: "Sides", value: `${c.sideA} / ${c.sideB} / ${c.sideC}` },
        { label: "Area", value: `${c.area} sq units` },
      ];
    case "number_line":
      return [
        { label: "Line", value: `${spec.params.min} to ${spec.params.max}` },
        { label: "Marker", value: `${spec.params.value}` },
        { label: "Along", value: `${Math.round((c.position ?? 0) * 100)}%` },
      ];
    case "fraction_model":
      return [
        { label: "Fraction", value: `${c.simplifiedNumerator}/${c.simplifiedDenominator}` },
        { label: "Decimal", value: `${c.decimal}` },
        { label: "Percent", value: `${c.percent}%` },
      ];
    case "force_diagram":
      return [
        { label: "Acceleration", value: `${c.acceleration} m/s squared` },
        { label: "Weight", value: `${c.weight} N` },
      ];
    case "circuit":
      return [
        { label: "Equivalent", value: `${c.equivalent} ohm` },
        { label: "Current", value: `${c.current} A` },
        { label: "Mode", value: spec.params.series ? "series" : "parallel" },
      ];
  }
}
