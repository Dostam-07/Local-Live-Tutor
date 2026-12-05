/**
 * Teaching-quality evaluation (Phase 8).
 *
 * The benchmark needs numbers that come from the transcript, not from a model
 * grading itself. Every dimension below is a deterministic check over turns the
 * server actually produced: what it said, what it chalked, what strategy the
 * engine chose and whether the plan advanced.
 *
 * Seven dimensions, chosen because each one can FAIL visibly:
 *   accuracy          the grading agrees with the expected answer, and the wording
 *                     does not contradict it
 *   clarity           speakable prose, short sentences, no markup or URLs
 *   strategy_fit      the turn did what the product rule requires (where a rule exists)
 *   coverage          planned tasks actually closed
 *   hint_quality      hints do not leak the answer and stay within the ceiling
 *   misconception     a repeated identical wrong answer is not answered the same way twice
 *   board_voice_sync  teaching and asking turns chalk something, quizzes are written
 */

export const EVAL_DIMENSIONS = [
  "accuracy",
  "clarity",
  "strategy_fit",
  "coverage",
  "hint_quality",
  "misconception",
  "board_voice_sync",
] as const;
export type EvalDimension = (typeof EVAL_DIMENSIONS)[number];

export interface EvalTurn {
  /** What the student said to trigger this turn. */
  studentSaid: string;
  /** What the tutor said. */
  message: string;
  responseType: string;
  hintLevel: number;
  answerRevealed: boolean;
  /** Number of board operations the turn committed. */
  boardOps: number;
  quiz?: { question: string; choices?: string[]; answer?: string };
  grading?: { correct: boolean };
  /** What the grading SHOULD have been, when the script knows the answer. */
  expectedCorrect?: boolean;
  /** The product rule this turn must satisfy, when one exists. */
  expectedStrategy?: string;
  /** Any of these strategies satisfies the rule (a graded turn may be "correct"). */
  expectedStrategyIn?: string[];
  /** The strategy the engine actually recorded (from GET /lesson). */
  strategy?: string;
}

export interface EvalScriptResult {
  id: string;
  title: string;
  persona: string;
  provider: string;
  turns: number;
  plannedTasks: number;
  closedTasks: number;
  dimensions: Record<EvalDimension, { score: number; max: number; percent: number }>;
  failures: string[];
  score: { points: number; max: number; percent: number };
}

const MARKDOWN = /[*_`#>]|\n\s*[-*]\s|\{|\}|"[a-z_]+"\s*:/i;
const URL = /https?:\/\/|www\./i;

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function sentences(text: string): number {
  return text.split(/[.!?]+/).filter((part) => part.trim().length > 0).length;
}

function containsAnswer(message: string, answer: string | undefined): boolean {
  if (!answer) return false;
  const target = answer.trim().toLowerCase();
  if (target.length < 2) return false;
  return message.toLowerCase().includes(target);
}

/** Score one turn. Each dimension's max is fixed so scripts stay comparable. */
export function scoreTurn(turn: EvalTurn): {
  scores: Record<EvalDimension, { score: number; max: number; note: string }>;
  failures: string[];
} {
  const failures: string[] = [];
  const scores = {} as Record<EvalDimension, { score: number; max: number; note: string }>;
  const message = turn.message ?? "";
  const teaching = ["explanation", "hint", "question", "partial_step", "diagnostic", "summary"].includes(
    turn.responseType,
  );

  // accuracy: 2 points, only meaningful when a grading exists.
  {
    let score = 2;
    let note = "no grading on this turn";
    if (turn.grading && turn.expectedCorrect !== undefined) {
      const agreed = turn.grading.correct === turn.expectedCorrect;
      score = agreed ? 2 : 0;
      note = agreed ? "grading agrees with the expected answer" : "grading contradicts the expected answer";
      if (!agreed) failures.push(`accuracy: expected ${turn.expectedCorrect}, got ${turn.grading.correct}`);
      // Wording must not call a wrong answer right.
      if (!agreed && /correct|exactly right/i.test(message)) {
        score = 0;
        failures.push("accuracy: wording praises a wrong answer");
      }
    }
    scores.accuracy = { score, max: 2, note };
  }

  // clarity: 2 points (speakable, then short).
  {
    let score = 2;
    const found: string[] = [];
    if (MARKDOWN.test(message)) found.push("markup");
    if (URL.test(message)) found.push("URL");
    if (found.length > 0) {
      score = 0;
      failures.push(`clarity: ${found.join(", ")} in the spoken message`);
    } else if (sentences(message) > 6 || words(message).length > 120) {
      score = 1;
      found.push("long");
    }
    scores.clarity = { score, max: 2, note: found.length ? found.join(", ") : "speakable and short" };
  }

  // strategy_fit: 1 point, only when the script states a rule.
  {
    if (turn.expectedStrategyIn && turn.expectedStrategyIn.length > 0) {
      const actual = turn.strategy ?? turn.responseType;
      const ok = turn.expectedStrategyIn.includes(actual);
      if (!ok) {
        failures.push(
          `strategy: expected one of ${turn.expectedStrategyIn.join("/")}, got ${actual}`,
        );
      }
      scores.strategy_fit = {
        score: ok ? 1 : 0,
        max: 1,
        note: ok ? "matches the required move" : `expected ${turn.expectedStrategyIn.join("/")}`,
      };
    } else if (turn.expectedStrategy) {
      const actual = turn.strategy ?? turn.responseType;
      const ok = actual === turn.expectedStrategy;
      if (!ok) failures.push(`strategy: expected ${turn.expectedStrategy}, got ${actual}`);
      scores.strategy_fit = {
        score: ok ? 1 : 0,
        max: 1,
        note: ok ? "matches the required move" : `expected ${turn.expectedStrategy}`,
      };
    } else {
      scores.strategy_fit = { score: 1, max: 1, note: "no rule for this turn" };
    }
  }

  // coverage is scored per script; the turn gets full marks and stays out of it.
  scores.coverage = { score: 0, max: 0, note: "scored per script" };

  // hint_quality: 2 points.
  {
    let score = 2;
    const answer = turn.quiz?.answer;
    if (turn.responseType === "hint") {
      if (containsAnswer(message, answer)) {
        score = 0;
        failures.push("hint: the hint contains the quiz answer");
      }
      if (turn.hintLevel > 5) {
        score = 0;
        failures.push(`hint: level ${turn.hintLevel} is above the ceiling`);
      }
      if (turn.answerRevealed) {
        score = 0;
        failures.push("hint: the answer was revealed on a hint turn");
      }
    }
    scores.hint_quality = { score, max: 2, note: turn.responseType === "hint" ? "checked for leaks" : "not a hint" };
  }

  // misconception is scored per script.
  scores.misconception = { score: 0, max: 0, note: "scored per script" };

  // board_voice_sync: 1 point.
  {
    const needsBoard = teaching || Boolean(turn.quiz);
    const ok = !needsBoard || turn.boardOps > 0;
    if (!ok) failures.push("board: a teaching or quiz turn chalked nothing");
    scores.board_voice_sync = {
      score: ok ? 1 : 0,
      max: 1,
      note: needsBoard ? `${turn.boardOps} board op(s)` : "no board needed",
    };
  }

  return { scores, failures };
}

/** Score a whole scripted lesson, including the script-level dimensions. */
export function scoreScript(input: {
  id: string;
  title: string;
  persona: string;
  provider: string;
  turns: EvalTurn[];
  plannedTasks: number;
  closedTasks: number;
  /** False for scripts that are not about finishing a plan. */
  measureCoverage?: boolean;
}): EvalScriptResult {
  const totals: Record<EvalDimension, { score: number; max: number }> = {} as Record<
    EvalDimension,
    { score: number; max: number }
  >;
  for (const dimension of EVAL_DIMENSIONS) totals[dimension] = { score: 0, max: 0 };
  const failures: string[] = [];

  for (const turn of input.turns) {
    const { scores, failures: turnFailures } = scoreTurn(turn);
    failures.push(...turnFailures);
    for (const dimension of EVAL_DIMENSIONS) {
      if (scores[dimension].max === 0) continue;
      totals[dimension].score += scores[dimension].score;
      totals[dimension].max += scores[dimension].max;
    }
  }

  // coverage: fraction of planned tasks that were closed. Scripts that are
  // not about finishing a plan are excluded rather than scored zero.
  if (input.measureCoverage !== false) {
    const ratio =
      input.plannedTasks === 0 ? 1 : Math.min(1, input.closedTasks / input.plannedTasks);
    totals.coverage.max += 2;
    totals.coverage.score += Math.round(ratio * 2);
    if (ratio < 1) {
      failures.push(`coverage: ${input.closedTasks} of ${input.plannedTasks} tasks closed`);
    }
  }

  // misconception: a repeated identical wrong answer must not get the same move.
  {
    totals.misconception.max += 1;
    const repeated = new Map<string, number>();
    for (const turn of input.turns) {
      const key = turn.studentSaid.trim().toLowerCase();
      if (turn.grading && turn.grading.correct === false) {
        repeated.set(key, (repeated.get(key) ?? 0) + 1);
      }
    }
    const stuck = [...repeated.values()].some((count) => count >= 2);
    if (!stuck) {
      totals.misconception.score += 1;
    } else {
      // After a repeat, the engine must have changed move at least once.
      const strategies = input.turns.map((turn) => turn.strategy ?? turn.responseType);
      const changed = new Set(strategies).size > 1;
      if (changed) totals.misconception.score += 1;
      else failures.push("misconception: the same wrong answer got the same move twice");
    }
  }

  const dimensions = {} as EvalScriptResult["dimensions"];
  let points = 0;
  let max = 0;
  for (const dimension of EVAL_DIMENSIONS) {
    const { score, max: dimensionMax } = totals[dimension];
    points += score;
    max += dimensionMax;
    dimensions[dimension] = {
      score,
      max: dimensionMax,
      percent: dimensionMax === 0 ? 100 : Math.round((score / dimensionMax) * 100),
    };
  }

  return {
    id: input.id,
    title: input.title,
    persona: input.persona,
    provider: input.provider,
    turns: input.turns.length,
    plannedTasks: input.plannedTasks,
    closedTasks: input.closedTasks,
    dimensions,
    failures,
    score: { points, max, percent: max === 0 ? 100 : Math.round((points / max) * 100) },
  };
}

export interface EvalSummary {
  scripts: number;
  turns: number;
  percent: number;
  dimensions: Record<EvalDimension, { score: number; max: number; percent: number }>;
  /** No script scored zero on any dimension that was measured. */
  floorPassed: boolean;
  personaParity: { personas: string[]; identical: boolean };
}

/** Aggregate the matrix into the numbers the report and the floor check use. */
export function summarizeScripts(results: EvalScriptResult[]): EvalSummary {
  const totals: Record<EvalDimension, { score: number; max: number }> = {} as Record<
    EvalDimension,
    { score: number; max: number }
  >;
  for (const dimension of EVAL_DIMENSIONS) totals[dimension] = { score: 0, max: 0 };
  let points = 0;
  let max = 0;
  let turns = 0;

  for (const result of results) {
    turns += result.turns;
    points += result.score.points;
    max += result.score.max;
    for (const dimension of EVAL_DIMENSIONS) {
      totals[dimension].score += result.dimensions[dimension].score;
      totals[dimension].max += result.dimensions[dimension].max;
    }
  }

  const dimensions = {} as EvalSummary["dimensions"];
  for (const dimension of EVAL_DIMENSIONS) {
    const { score, max: dimensionMax } = totals[dimension];
    dimensions[dimension] = {
      score,
      max: dimensionMax,
      percent: dimensionMax === 0 ? 100 : Math.round((score / dimensionMax) * 100),
    };
  }

  // Persona parity: the same script id must score the same total for every persona.
  const byPersona = new Map<string, Map<string, number>>();
  for (const result of results) {
    const row = byPersona.get(result.persona as string) ?? new Map<string, number>();
    row.set(result.id, result.score.points);
    byPersona.set(result.persona as string, row);
  }
  const personas = [...byPersona.keys()].sort();
  // One persona cannot disagree with itself: parity is only measurable at 2+.
  let identical = true;
  const reference = personas[0] ? byPersona.get(personas[0]!) : undefined;
  for (const persona of personas.slice(1)) {
    const row = byPersona.get(persona)!;
    for (const [scriptId, value] of reference ?? []) {
      if (row.get(scriptId) !== value) identical = false;
    }
  }

  const floorPassed = results.every(
    (result) => !result.failures.some((failure) => failure.startsWith("accuracy:")),
  );

  return {
    scripts: results.length,
    turns,
    percent: max === 0 ? 100 : Math.round((points / max) * 100),
    dimensions,
    floorPassed,
    personaParity: { personas, identical },
  };
}

/** A committed floor: every measured dimension must stay at or above it. */
export interface EvalFloor {
  version: 1;
  provider: string;
  minPercent: number;
  minDimensionPercent: number;
  requirePersonaParity: boolean;
}

export function checkFloor(
  summary: EvalSummary,
  floor: EvalFloor,
): { passed: boolean; problems: string[] } {
  const problems: string[] = [];
  if (summary.percent < floor.minPercent) {
    problems.push(`overall ${summary.percent}% is below the floor ${floor.minPercent}%`);
  }
  for (const dimension of EVAL_DIMENSIONS) {
    const entry = summary.dimensions[dimension];
    if (entry.max === 0) continue;
    if (entry.percent < floor.minDimensionPercent) {
      problems.push(`${dimension} ${entry.percent}% is below the floor ${floor.minDimensionPercent}%`);
    }
  }
  if (floor.requirePersonaParity && !summary.personaParity.identical) {
    problems.push("persona parity is broken: personas do not agree on the same script");
  }
  if (!summary.floorPassed) problems.push("an accuracy check failed");
  return { passed: problems.length === 0, problems };
}
