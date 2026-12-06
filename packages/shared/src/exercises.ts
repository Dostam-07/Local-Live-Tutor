/**
 * Interactive exercises: the three shapes the lesson UI can ask a student to
 * actually manipulate, plus deterministic scoring.
 *
 * The data model is pure so the same definition drives the React player, the
 * backend scorer, and the unit tests. Nothing here touches the DOM.
 */

export const EXERCISE_KINDS = [
  "label_diagram",
  "manipulate_math",
  "scenario",
  // Phase 7: the shapes a worksheet actually asks for.
  "matching",
  "ordering",
  "fill_blank",
  "numeric_steps",
  "short_answer",
] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];

export interface DiagramShape {
  type: "rect" | "circle" | "line" | "path" | "text";
  /** Normalized 0-1000 coordinates, matching the whiteboard op space. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  d?: string;
  text?: string;
  tone?: "outline" | "fill" | "accent" | "muted";
}

export interface DiagramRegion {
  id: string;
  /** The correct label id for this region (used only for scoring). */
  accepts: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DiagramLabel {
  id: string;
  text: string;
  hint?: string;
}

export interface LabelDiagramExercise {
  kind: "label_diagram";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  /** Square viewBox in the 0-1000 space. */
  viewBox: [number, number];
  shapes: DiagramShape[];
  regions: DiagramRegion[];
  labels: DiagramLabel[];
  explanation: string;
}

export interface MathVariable {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  unit?: string;
}

export interface MathReadout {
  id: string;
  label: string;
  /** Arithmetic in the exercise's variables, e.g. "m * x + b". */
  expression: string;
  unit?: string;
  /** Decimal places (default 2). */
  precision?: number;
}

export interface MathTask {
  id: string;
  prompt: string;
  /** Expression whose value is the expected answer. */
  answerExpression: string;
  tolerance: number;
  unit?: string;
  /**
   * Variables fixed for this hypothetical (for example "if the slope were
   * -2"), overriding the student's current slider values when scoring.
   */
  scope?: Record<string, number>;
  explanation: string;
}

export interface ManipulateMathExercise {
  kind: "manipulate_math";
  id: string;
  title: string;
  prompt: string;
  /** LaTeX with {{variable}} placeholders, e.g. "y = {{m}}x + {{b}}". */
  formula: string;
  variables: MathVariable[];
  readouts: MathReadout[];
  /** Plot y = expression over x, using the current variable values. */
  graph?: {
    expression: string;
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
  };
  tasks: MathTask[];
  explanation: string;
}

export interface ScenarioChoice {
  id: string;
  text: string;
  correct: boolean;
  feedback: string;
}

export interface ScenarioStage {
  id: string;
  situation: string;
  question: string;
  choices: ScenarioChoice[];
}

export interface ScenarioExercise {
  kind: "scenario";
  id: string;
  title: string;
  prompt: string;
  stages: ScenarioStage[];
  explanation: string;
}

/** Matching: pair each left item with the right item it belongs to. */
export interface MatchingPair {
  id: string;
  left: string;
  right: string;
}

export interface MatchingExercise {
  kind: "matching";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  /** Stored in the correct pairing; the UI shows the right column shuffled. */
  pairs: MatchingPair[];
  /** Optional extra right-hand options that belong to no pair. */
  distractors?: string[];
  explanation: string;
}

/** Ordering: put the steps in the right sequence. */
export interface OrderingItem {
  id: string;
  text: string;
}

export interface OrderingExercise {
  kind: "ordering";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  /** Stored in the CORRECT order; the UI shows them shuffled. */
  items: OrderingItem[];
  explanation: string;
}

/** Fill in the blanks inside one sentence or short passage. */
export interface FillBlankItem {
  id: string;
  /** Accepted answers, first one is canonical. Compared case-insensitively. */
  accepts: string[];
  hint?: string;
}

export interface FillBlankExercise {
  kind: "fill_blank";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  /** The passage, with each blank written as {{blankId}}. */
  template: string;
  blanks: FillBlankItem[];
  explanation: string;
}

/** One step of a multi-step numeric problem. */
export interface NumericStep {
  id: string;
  prompt: string;
  answer: number;
  tolerance?: number;
  unit?: string;
  explanation: string;
}

export interface NumericStepsExercise {
  kind: "numeric_steps";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  steps: NumericStep[];
  explanation: string;
}

/** A rubric criterion for a written answer. */
export interface RubricCriterion {
  id: string;
  /** What the student must show, in plain words. */
  label: string;
  /** Any of these words/phrases counts as evidence for this criterion. */
  keywords: string[];
}

export interface ShortAnswerExercise {
  kind: "short_answer";
  id: string;
  title: string;
  prompt: string;
  instructions: string;
  criteria: RubricCriterion[];
  /** Below this word count the answer is not yet an explanation. */
  minWords: number;
  /** Shown only after scoring, never before. */
  modelAnswer: string;
  explanation: string;
}

export type Exercise =
  | LabelDiagramExercise
  | ManipulateMathExercise
  | ScenarioExercise
  | MatchingExercise
  | OrderingExercise
  | FillBlankExercise
  | NumericStepsExercise
  | ShortAnswerExercise;

export interface ExerciseSubmission {
  /** label_diagram / matching: right-hand id per left-hand id. */
  placements?: Record<string, string>;
  /** manipulate_math: current variable values and task answers. */
  values?: Record<string, number>;
  taskAnswers?: Record<string, number>;
  /** scenario: the chosen choice id per stage. */
  choices?: Record<string, string>;
  /** ordering: item ids in the student's order. */
  order?: string[];
  /** fill_blank: one answer per blank id. */
  blanks?: Record<string, string>;
  /** short_answer: the student's written reasoning. */
  response?: string;
}

export interface ExerciseItemResult {
  id: string;
  correct: boolean;
  feedback: string;
}

export interface ExerciseScore {
  passed: boolean;
  points: number;
  total: number;
  percent: number;
  items: ExerciseItemResult[];
  summary: string;
}

// ---------------------------------------------------------------------------
// Safe arithmetic
// ---------------------------------------------------------------------------

type Token = { type: "num" | "op" | "lparen" | "rparen" | "name"; value: string };

const FUNCTIONS: Record<string, (n: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  ln: Math.log,
  log: Math.log10,
};

function tokenize(expression: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expression.length) {
    const ch = expression.charAt(i);
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = ch;
      i++;
      while (i < expression.length && /[0-9.]/.test(expression.charAt(i))) {
        num += expression.charAt(i);
        i++;
      }
      tokens.push({ type: "num", value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let name = ch;
      i++;
      while (i < expression.length && /[a-zA-Z0-9_]/.test(expression.charAt(i))) {
        name += expression.charAt(i);
        i++;
      }
      tokens.push({ type: "name", value: name });
      continue;
    }
    if ("+-*/^%".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen", value: ch });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen", value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported character in expression: ${ch}`);
  }
  return withImplicitMultiplication(tokens);
}

/**
 * Insert the multiplication a human would assume (Phase 19).
 *
 * A tutor writes "12x/(x+3)" or "3(x+1)", not "12*x/(x+3)". Without this the
 * tokens were rejected and a chart quietly rendered with no curve at all, which
 * looks like a broken feature rather than a malformed sum.
 */
function withImplicitMultiplication(tokens: Token[]): Token[] {
  const out: Token[] = [];
  const endsValue = (token: Token | undefined): boolean =>
    token !== undefined &&
    (token.type === "num" || token.type === "name" || token.type === "rparen");
  const startsValue = (token: Token | undefined): boolean =>
    token !== undefined &&
    (token.type === "num" || token.type === "name" || token.type === "lparen");
  const isFunctionCall = (index: number): boolean =>
    tokens[index]?.type === "name" && tokens[index + 1]?.type === "lparen";

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const previous = tokens[i - 1];
    if (out.length > 0 && endsValue(previous) && startsValue(token)) {
      // "f(" is a call, not a product; "2(" and ")(" are products.
      if (!isFunctionCall(i - 1)) out.push({ type: "op", value: "*" });
    }
    out.push(token);
  }
  return out;
}

/**
 * Evaluate a small arithmetic expression over named variables.
 * Supports + - * / % ^, parentheses, and a fixed function list.
 * Throws on unknown names or malformed input; callers surface that as invalid
 * exercise data rather than showing a wrong number.
 */
export function evaluateExpression(expression: string, scope: Record<string, number> = {}): number {
  const tokens = tokenize(expression);
  let pos = 0;

  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  const peekOp = (): string | null => {
    const token = tokens[pos];
    return token && token.type === "op" ? token.value : null;
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    for (let op = peekOp(); op === "+" || op === "-"; op = peekOp()) {
      take();
      const right = parseTerm();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  };

  const parseTerm = (): number => {
    let value = parseUnary();
    for (let op = peekOp(); op !== null && "*/%".includes(op); op = peekOp()) {
      take();
      const right = parseUnary();
      if (op === "*") value *= right;
      else if (op === "/") value /= right;
      else value %= right;
    }
    return value;
  };

  const parseUnary = (): number => {
    const op = peekOp();
    if (op === "-" || op === "+") {
      take();
      const value = parseUnary();
      return op === "-" ? -value : value;
    }
    return parsePower();
  };

  const parsePower = (): number => {
    const base = parseAtom();
    if (peekOp() === "^") {
      take();
      return Math.pow(base, parseUnary());
    }
    return base;
  };

  const parseAtom = (): number => {
    const token = take();
    if (!token) throw new Error("Unexpected end of expression");
    if (token.type === "num") return Number(token.value);
    if (token.type === "lparen") {
      const value = parseExpression();
      const close = take();
      if (close?.type !== "rparen") throw new Error("Missing closing parenthesis");
      return value;
    }
    if (token.type === "name") {
      if (tokens[pos]?.type === "lparen") {
        take();
        const arg = parseExpression();
        const close = take();
        if (close?.type !== "rparen") throw new Error("Missing closing parenthesis");
        const fn = FUNCTIONS[token.value];
        if (!fn) throw new Error(`Unknown function: ${token.value}`);
        return fn(arg);
      }
      if (token.value === "pi") return Math.PI;
      const scoped = scope[token.value];
      if (scoped === undefined) throw new Error(`Unknown variable: ${token.value}`);
      return scoped;
    }
    throw new Error(`Unexpected token: ${token.value}`);
  };

  const result = parseExpression();
  if (pos < tokens.length) throw new Error("Unexpected trailing tokens in expression");
  return result;
}

/** Render a formula template with the current values. */
export function renderFormula(template: string, values: Record<string, number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const value = values[name];
    if (typeof value !== "number" || Number.isNaN(value)) return `\\text{?}`;
    return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, "");
  });
}

/** Sample a graph expression into points for an SVG polyline. */
export function sampleGraph(
  expression: string,
  values: Record<string, number>,
  range: { xMin: number; xMax: number; yMin: number; yMax: number },
  samples = 80,
): Array<{ x: number; y: number; valid: boolean }> {
  const points: Array<{ x: number; y: number; valid: boolean }> = [];
  const step = (range.xMax - range.xMin) / (samples - 1);
  for (let i = 0; i < samples; i++) {
    const x = range.xMin + step * i;
    try {
      const y = evaluateExpression(expression, { ...values, x });
      points.push({ x, y, valid: Number.isFinite(y) });
    } catch {
      points.push({ x, y: Number.NaN, valid: false });
    }
  }
  return points;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

function scoreDiagram(
  exercise: LabelDiagramExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const placements = submission.placements ?? {};
  const items = exercise.labels.map((label) => {
    const regionId = placements[label.id];
    const region = exercise.regions.find((r) => r.id === regionId);
    const correct = Boolean(region && region.accepts === label.id);
    return {
      id: label.id,
      correct,
      feedback: correct
        ? `"${label.text}" belongs in that spot.`
        : region
          ? `"${label.text}" is not what that spot shows. Look again at what is drawn there.`
          : `"${label.text}" has not been placed yet.`,
    };
  });
  const points = items.filter((i) => i.correct).length;
  const total = exercise.labels.length;
  return buildScore(items, points, total, "label");
}

function scoreMath(
  exercise: ManipulateMathExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const values = { ...valuesFrom(exercise), ...(submission.values ?? {}) };
  const answers = submission.taskAnswers ?? {};
  const items = exercise.tasks.map((task) => {
    let expected: number;
    try {
      expected = evaluateExpression(task.answerExpression, { ...values, ...(task.scope ?? {}) });
    } catch {
      expected = Number.NaN;
    }
    const answer = answers[task.id];
    const correct =
      typeof answer === "number" &&
      Number.isFinite(answer) &&
      Number.isFinite(expected) &&
      Math.abs(answer - expected) <= task.tolerance;
    return {
      id: task.id,
      correct,
      feedback: correct ? task.explanation : "Not yet. Change one variable at a time and watch the readout.",
    };
  });
  const points = items.filter((i) => i.correct).length;
  return buildScore(items, points, exercise.tasks.length, "task");
}

function scoreScenario(
  exercise: ScenarioExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const chosen = submission.choices ?? {};
  const items = exercise.stages.map((stage) => {
    const choice = stage.choices.find((c) => c.id === chosen[stage.id]);
    return {
      id: stage.id,
      correct: choice?.correct === true,
      feedback: choice?.feedback ?? "This stage was not answered.",
    };
  });
  const points = items.filter((i) => i.correct).length;
  return buildScore(items, points, exercise.stages.length, "stage");
}

/**
 * Deterministic shuffle (Phase 7): the same exercise always shows the same
 * order, so a reload does not reshuffle an ordering task under the student.
 */
export function deterministicShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 100003;
  for (let i = out.length - 1; i > 0; i--) {
    hash = (hash * 1103515245 + 12345) % 2147483647;
    const j = Math.abs(hash) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Lowercase, strip punctuation and collapse spaces: one answer format. */
export function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s/+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreMatching(
  exercise: MatchingExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const placements = submission.placements ?? {};
  const items = exercise.pairs.map((pair) => {
    // The student's value is the pair id they dropped, or the raw right text
    // when the exercise was answered by typing.
    const chosen = placements[pair.id];
    const correct =
      chosen === pair.id ||
      (typeof chosen === "string" && normalizeAnswer(chosen) === normalizeAnswer(pair.right));
    return {
      id: pair.id,
      correct,
      feedback: correct
        ? "Correct match."
        : `"${pair.left}" belongs with "${pair.right}".`,
    };
  });
  const points = items.filter((item) => item.correct).length;
  return buildScore(items, points, exercise.pairs.length, "pair");
}

function scoreOrdering(
  exercise: OrderingExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const correctOrder = exercise.items.map((item) => item.id);
  const chosen = submission.order ?? [];
  const items = correctOrder.map((id, index) => {
    const expected = exercise.items[index]!;
    const placed = chosen[index];
    const correct = placed === id;
    return {
      id,
      correct,
      feedback: correct
        ? "In the right place."
        : `Position ${index + 1} is "${expected.text}".`,
    };
  });
  const points = items.filter((item) => item.correct).length;
  return buildScore(items, points, correctOrder.length, "step");
}

function scoreFillBlank(
  exercise: FillBlankExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const answers = submission.blanks ?? {};
  const items = exercise.blanks.map((blank) => {
    const given = normalizeAnswer(answers[blank.id] ?? "");
    const correct =
      given.length > 0 && blank.accepts.some((accept) => normalizeAnswer(accept) === given);
    return {
      id: blank.id,
      correct,
      feedback: correct
        ? "Correct."
        : given.length === 0
          ? "This blank is empty."
          : `Try "${blank.accepts[0]}".`,
    };
  });
  const points = items.filter((item) => item.correct).length;
  return buildScore(items, points, exercise.blanks.length, "blank");
}

function scoreNumericSteps(
  exercise: NumericStepsExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const answers = submission.taskAnswers ?? {};
  const items = exercise.steps.map((step) => {
    const given = answers[step.id];
    const tolerance = step.tolerance ?? 0.0001;
    const correct =
      typeof given === "number" &&
      Number.isFinite(given) &&
      Math.abs(given - step.answer) <= tolerance;
    return {
      id: step.id,
      correct,
      feedback: correct ? step.explanation : "Not yet. Check this step before moving on.",
    };
  });
  const points = items.filter((item) => item.correct).length;
  return buildScore(items, points, exercise.steps.length, "step");
}

/** How many rubric criteria the written answer evidences. */
export function rubricHits(
  exercise: ShortAnswerExercise,
  response: string,
): { id: string; hit: boolean }[] {
  const text = normalizeAnswer(response);
  return exercise.criteria.map((criterion) => ({
    id: criterion.id,
    hit: criterion.keywords.some((keyword) => text.includes(normalizeAnswer(keyword))),
  }));
}

function scoreShortAnswer(
  exercise: ShortAnswerExercise,
  submission: ExerciseSubmission,
): ExerciseScore {
  const response = (submission.response ?? "").trim();
  const wordCount = response.length === 0 ? 0 : response.split(/\s+/).filter(Boolean).length;
  const tooShort = wordCount < exercise.minWords;
  const hits = rubricHits(exercise, response);
  const items = exercise.criteria.map((criterion) => {
    const hit = hits.find((entry) => entry.id === criterion.id)?.hit === true;
    return {
      id: criterion.id,
      correct: hit && !tooShort,
      feedback: tooShort
        ? `Write at least ${exercise.minWords} words: ${criterion.label}.`
        : hit
          ? `You showed this: ${criterion.label}.`
          : `Missing: ${criterion.label}.`,
    };
  });
  const points = items.filter((item) => item.correct).length;
  const scored = buildScore(items, points, exercise.criteria.length, "criterion");
  return {
    ...scored,
    summary: tooShort
      ? `That is ${wordCount} words; aim for at least ${exercise.minWords}.`
      : scored.summary,
  };
}

type ScoreUnit =
  | "label"
  | "task"
  | "stage"
  | "pair"
  | "step"
  | "blank"
  | "criterion"
  | "item";

function buildScore(
  items: ExerciseItemResult[],
  points: number,
  total: number,
  unit: ScoreUnit,
): ExerciseScore {
  const safeTotal = Math.max(total, 1);
  const percent = Math.round((points / safeTotal) * 100);
  const passed = points === total;
  return {
    passed,
    points,
    total,
    percent,
    items,
    summary: passed
      ? `All ${total} ${unit}${total === 1 ? "" : "s"} correct.`
      : `${points} of ${total} ${unit}${total === 1 ? "" : "s"} correct, ${percent}%.`,
  };
}

/** Default variable values for a math exercise. */
export function valuesFrom(exercise: ManipulateMathExercise): Record<string, number> {
  return Object.fromEntries(exercise.variables.map((v) => [v.id, v.initial]));
}

export function scoreExercise(exercise: Exercise, submission: ExerciseSubmission): ExerciseScore {
  switch (exercise.kind) {
    case "label_diagram":
      return scoreDiagram(exercise, submission);
    case "manipulate_math":
      return scoreMath(exercise, submission);
    case "scenario":
      return scoreScenario(exercise, submission);
    case "matching":
      return scoreMatching(exercise, submission);
    case "ordering":
      return scoreOrdering(exercise, submission);
    case "fill_blank":
      return scoreFillBlank(exercise, submission);
    case "numeric_steps":
      return scoreNumericSteps(exercise, submission);
    case "short_answer":
      return scoreShortAnswer(exercise, submission);
  }
}

export function isExercise(value: unknown): value is Exercise {
  if (!value || typeof value !== "object") return false;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === "string" && (EXERCISE_KINDS as readonly string[]).includes(kind);
}

// ---------------------------------------------------------------------------
// Built-in exercises
// ---------------------------------------------------------------------------

const WATER_CYCLE: LabelDiagramExercise = {
  kind: "label_diagram",
  id: "water-cycle",
  title: "Label the water cycle",
  prompt: "Drag each label onto the part of the diagram it names.",
  instructions: "Pick up a label, then choose the box drawn on the diagram. You can move a label again before checking.",
  viewBox: [1000, 640],
  shapes: [
    { type: "rect", x: 0, y: 380, w: 1000, h: 260, tone: "fill" },
    { type: "path", d: "M0 380 C180 330 320 420 500 380 C680 340 820 420 1000 380 L1000 420 L0 420 Z", tone: "accent" },
    { type: "circle", cx: 150, cy: 120, r: 54, tone: "accent" },
    { type: "path", d: "M420 300 C380 250 400 180 470 140", tone: "muted" },
    { type: "path", d: "M520 340 C520 260 560 210 640 190", tone: "muted" },
    { type: "path", d: "M700 120 L780 90 M760 150 L840 120", tone: "muted" },
    { type: "path", d: "M180 520 C260 500 340 540 420 520 C500 500 580 540 660 520", tone: "muted" },
    { type: "text", x: 60, y: 560, text: "ocean", tone: "muted" },
  ],
  regions: [
    { id: "r-evap", accepts: "l-evaporation", x: 330, y: 300, w: 170, h: 110 },
    { id: "r-cond", accepts: "l-condensation", x: 620, y: 70, w: 190, h: 110 },
    { id: "r-precip", accepts: "l-precipitation", x: 430, y: 120, w: 180, h: 110 },
    { id: "r-collect", accepts: "l-collection", x: 130, y: 470, w: 190, h: 110 },
  ],
  labels: [
    { id: "l-evaporation", text: "Evaporation" },
    { id: "l-condensation", text: "Condensation" },
    { id: "l-precipitation", text: "Precipitation" },
    { id: "l-collection", text: "Collection" },
  ],
  explanation:
    "The Sun heats surface water, which rises as vapour (evaporation). High up it cools into droplets (condensation), falls as rain or snow (precipitation), and gathers in rivers, lakes and oceans (collection) before the cycle repeats.",
};

const SLOPE_EXPLORER: ManipulateMathExercise = {
  kind: "manipulate_math",
  id: "slope-intercept",
  title: "Explore y = mx + b",
  prompt: "Move the sliders and watch what happens to the line and to the readouts.",
  formula: "y = {{m}}x + {{b}}",
  variables: [
    { id: "m", label: "Slope (m)", min: -4, max: 4, step: 0.5, initial: 1 },
    { id: "b", label: "Intercept (b)", min: -6, max: 6, step: 1, initial: 0 },
  ],
  readouts: [
    { id: "at-zero", label: "y when x = 0", expression: "m * 0 + b" },
    { id: "at-two", label: "y when x = 2", expression: "m * 2 + b" },
    { id: "change", label: "Change in y per 1 x", expression: "m" },
  ],
  graph: { expression: "m * x + b", xMin: -6, xMax: 6, yMin: -10, yMax: 10 },
  tasks: [
    {
      id: "t-intercept",
      prompt: "Set the intercept to 3 and the slope to 0. What is y when x = 2?",
      answerExpression: "m * 2 + b",
      tolerance: 0.01,
      scope: { m: 0, b: 3 },
      explanation:
        "A slope of zero means the line is flat, so every x gives the same y: the intercept. Here y = 3 everywhere.",
    },
    {
      id: "t-negative",
      prompt: "What is y when x = 2 if the slope is -2 and the intercept is 4?",
      answerExpression: "m * 2 + b",
      tolerance: 0.01,
      scope: { m: -2, b: 4 },
      explanation:
        "y = -2(2) + 4 = 0. A negative slope falls to the right, and the intercept is only where it starts.",
    },
  ],
  explanation:
    "m is the slope: how much y changes for each step of 1 in x. b is the intercept: where the line crosses the y axis. Changing b slides the line up or down; changing m tilts it.",
};

const LIMITING_FACTORS: ScenarioExercise = {
  kind: "scenario",
  id: "photosynthesis-limits",
  title: "What limits photosynthesis?",
  prompt: "A plant is in a closed greenhouse. Choose the best response at each stage.",
  stages: [
    {
      id: "s1",
      situation: "Light intensity doubles. The rate of photosynthesis rises, then levels off.",
      question: "What is most likely limiting the rate now?",
      choices: [
        {
          id: "s1a",
          text: "Light is still the limiting factor",
          correct: false,
          feedback: "If light were still limiting, a further increase in light would keep raising the rate. It stopped rising.",
        },
        {
          id: "s1b",
          text: "Something else is now in short supply, such as carbon dioxide",
          correct: true,
          feedback: "When a curve plateaus, the factor being changed is no longer the bottleneck. Another input has taken over.",
        },
        {
          id: "s1c",
          text: "Photosynthesis has stopped completely",
          correct: false,
          feedback: "A plateau is steady activity, not zero activity. The plant is still photosynthesising; it is just capped.",
        },
      ],
    },
    {
      id: "s2",
      situation: "You enrich the greenhouse air with carbon dioxide. The rate rises again.",
      question: "What does this tell you about the greenhouse before the change?",
      choices: [
        {
          id: "s2a",
          text: "Carbon dioxide was limiting the rate",
          correct: true,
          feedback: "A factor only limits when increasing it increases the rate. The rate rose, so CO2 was the bottleneck.",
        },
        {
          id: "s2b",
          text: "Light had become toxic",
          correct: false,
          feedback: "Nothing here suggests harm. The rate went up, which is the opposite of damage.",
        },
        {
          id: "s2c",
          text: "Temperature must have fallen",
          correct: false,
          feedback: "You changed only CO2. To claim temperature fell you would need evidence of a temperature change.",
        },
      ],
    },
    {
      id: "s3",
      situation: "You keep adding carbon dioxide, but the rate stops increasing again.",
      question: "What is the next factor worth testing, and why?",
      choices: [
        {
          id: "s3a",
          text: "Raise the light intensity or temperature, because a new factor now caps the rate",
          correct: true,
          feedback: "Each plateau reveals the next bottleneck. Testing one factor at a time is what makes the conclusion trustworthy.",
        },
        {
          id: "s3b",
          text: "Add more CO2 faster, since CO2 always controls the rate",
          correct: false,
          feedback: "It just stopped working, which is evidence against that. More of a non-limiting factor cannot help.",
        },
        {
          id: "s3c",
          text: "Conclude the experiment failed",
          correct: false,
          feedback: "A plateau is a result. It tells you the limiting factor changed, which is exactly what the model predicts.",
        },
      ],
    },
  ],
  explanation:
    "The limiting factor is whichever input is in shortest supply right now. Raise it until the rate stops responding, then look for the next bottleneck. That is why a curve plateaus rather than climbing forever.",
};

/** Phase 7 built-ins: one deterministic example of each new kind. */

const CELL_PARTS_MATCH: MatchingExercise = {
  kind: "matching",
  id: "cell-parts-match",
  title: "Match the cell part to its job",
  prompt: "Connect each part of the cell to the job it does.",
  instructions: "Pick a part on the left, then the job on the right. You can change a match before checking.",
  pairs: [
    { id: "p-nucleus", left: "Nucleus", right: "Stores the DNA and controls the cell" },
    { id: "p-mito", left: "Mitochondrion", right: "Releases energy from glucose" },
    { id: "p-chloro", left: "Chloroplast", right: "Absorbs light to make sugar" },
    { id: "p-wall", left: "Cell wall", right: "Gives the cell its shape and support" },
  ],
  distractors: ["Moves the cell through water"],
  explanation:
    "Each organelle has one main job: the nucleus holds the instructions, mitochondria release energy, chloroplasts capture light, and the wall keeps the shape. A plant cell has all four; an animal cell has no chloroplast or wall.",
};

const WATER_CYCLE_ORDER: OrderingExercise = {
  kind: "ordering",
  id: "water-cycle-order",
  title: "Put the water cycle in order",
  prompt: "Arrange the stages of the water cycle from first to last.",
  instructions: "Use the arrows to move a step up or down until the order is right.",
  items: [
    { id: "o-evap", text: "The Sun heats surface water, which rises as water vapour." },
    { id: "o-cond", text: "The vapour cools high up and condenses into droplets." },
    { id: "o-precip", text: "The droplets grow heavy and fall back as rain or snow." },
    { id: "o-collect", text: "The water gathers in rivers, lakes and oceans." },
  ],
  explanation:
    "Evaporation, condensation, precipitation, collection, then around again. Each stage hands water to the next.",
};

const PHOTOSYNTHESIS_FILL: FillBlankExercise = {
  kind: "fill_blank",
  id: "photosynthesis-fill",
  title: "Fill in the photosynthesis sentence",
  prompt: "Complete the sentence with the missing words.",
  instructions: "Type one word in each box, then check.",
  template:
    "Plants use light energy from the {{light}} to turn {{gas}} and water into {{sugar}}, releasing oxygen.",
  blanks: [
    { id: "light", accepts: ["sun", "sunlight", "the sun"], hint: "Where does the energy come from?" },
    { id: "gas", accepts: ["carbon dioxide", "co2", "carbon-dioxide"], hint: "The gas animals breathe out." },
    { id: "sugar", accepts: ["glucose", "sugar", "glucose sugar"], hint: "The plant's stored food." },
  ],
  explanation:
    "Light energy drives the reaction; carbon dioxide and water become glucose, and oxygen is released as a by-product.",
};

const FRACTION_STEPS: NumericStepsExercise = {
  kind: "numeric_steps",
  id: "fraction-steps",
  title: "Add 1/2 and 1/3 in steps",
  prompt: "Work through the addition one step at a time.",
  instructions: "Answer each step as a number. A fraction like 5/6 is entered as 0.833 to two places.",
  steps: [
    {
      id: "s-den",
      prompt: "What is the common denominator of 2 and 3?",
      answer: 6,
      explanation: "Two and three share no factors, so the common denominator is 2 x 3 = 6.",
    },
    {
      id: "s-first",
      prompt: "Rewrite 1/2 with denominator 6: what is the numerator?",
      answer: 3,
      explanation: "6 divided by 2 is 3, so the numerator becomes 3.",
    },
    {
      id: "s-second",
      prompt: "Rewrite 1/3 with denominator 6: what is the numerator?",
      answer: 2,
      explanation: "6 divided by 3 is 2, so the numerator becomes 2.",
    },
    {
      id: "s-sum",
      prompt: "Add 3/6 and 2/6: what is the numerator of the answer?",
      answer: 5,
      explanation: "The denominators now match, so add the numerators: 3 + 2 = 5. The answer is 5/6.",
    },
  ],
  explanation:
    "Same denominators first, then add numerators. 1/2 + 1/3 = 3/6 + 2/6 = 5/6, which is about 0.83.",
};

const PHOTOSYNTHESIS_EXPLAIN: ShortAnswerExercise = {
  kind: "short_answer",
  id: "photosynthesis-explain",
  title: "Explain photosynthesis in your own words",
  prompt: "Why does a plant need light to grow?",
  instructions: "Write three or four sentences. Use your own words, not the book's.",
  minWords: 12,
  criteria: [
    { id: "c-light", label: "name light as the energy source", keywords: ["light", "sun", "sunlight"] },
    { id: "c-inputs", label: "say what is taken in (carbon dioxide, water)", keywords: ["carbon dioxide", "co2", "water"] },
    { id: "c-output", label: "say what is produced (glucose or sugar, oxygen)", keywords: ["glucose", "sugar", "oxygen"] },
    { id: "c-why", label: "connect the energy to growth or stored food", keywords: ["grow", "energy", "store", "stored", "food"] },
  ],
  modelAnswer:
    "A plant captures sunlight in its chloroplasts and uses that energy to turn carbon dioxide and water into glucose, a sugar it stores as food. Oxygen is released along the way. Without light there is no energy to build the sugar, so the plant cannot grow.",
  explanation:
    "A full answer names the energy source, the inputs, the outputs, and why the plant needs it.",
};

export const BUILT_IN_EXERCISES: readonly Exercise[] = [
  WATER_CYCLE,
  SLOPE_EXPLORER,
  LIMITING_FACTORS,
  CELL_PARTS_MATCH,
  WATER_CYCLE_ORDER,
  PHOTOSYNTHESIS_FILL,
  FRACTION_STEPS,
  PHOTOSYNTHESIS_EXPLAIN,
];

export function getBuiltInExercise(id: string): Exercise | undefined {
  return BUILT_IN_EXERCISES.find((exercise) => exercise.id === id);
}
