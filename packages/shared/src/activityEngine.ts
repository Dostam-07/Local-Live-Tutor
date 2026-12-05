/**
 * Activity engine (Phase 7).
 *
 * Turns what a document actually contains into exercises a student can do,
 * without a model call. Every generator is a rule with a stated source, so a
 * teacher can look at an activity and see where it came from:
 *
 *   table       -> matching     (two columns are the two sides of a match)
 *   ordered list-> ordering     (the document already numbers the steps)
 *   definition  -> fill_blank   ("X is Y" lets us blank X)
 *   arithmetic  -> numeric_steps (one step per operation in the expression)
 *   rubric/open -> short_answer  (criteria come from the stated objectives)
 *
 * Nothing here invents content: a generator that cannot find its shape in the
 * document returns undefined, and the activity stays a tutor-led activity.
 */
import type { DocumentActivity } from "./activities.js";
import type { DocumentBlock, StructuredDocument } from "./documents.js";
import type {
  Exercise,
  FillBlankItem,
  MatchingPair,
  NumericStep,
  OrderingItem,
  RubricCriterion,
} from "./exercises.js";

export type GeneratorSource = "table" | "list" | "definition" | "arithmetic" | "rubric";

export interface GeneratedExercise {
  exercise: Exercise;
  /** Which activity the exercise belongs to, when it maps to one. */
  activityId?: string;
  source: GeneratorSource;
  /** One line a teacher can read: why this shape was chosen. */
  rationale: string;
  page?: number;
}

function clean(text: string, max = 240): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 3)}...` : flat;
}

function slug(text: string): string {
  return clean(text, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

/** A deterministic id: same document, same activity, same id. */
function exerciseId(doc: StructuredDocument, kind: string, seed: string): string {
  return `gen-${slug(doc.title) || "doc"}-${kind}-${slug(seed) || "1"}`;
}

// ---------------------------------------------------------------------------
// matching, from a two-column table
// ---------------------------------------------------------------------------

export function matchingFromTable(
  doc: StructuredDocument,
  block: DocumentBlock,
): GeneratedExercise | undefined {
  const all = (block.rows ?? []).filter((row) => row.filter((cell) => cell.trim()).length >= 2);
  const isHeader = (row: string[]) =>
    /^(term|terms|word|key|name|item|concept|stage|step|element|part|definition|meaning|description|answer)$/i.test(
      (row[0] ?? "").trim(),
    );
  const rows = all.length > 0 && isHeader(all[0]!) ? all.slice(1) : all;
  if (rows.length < 3) return undefined;
  // Require two columns of short, non-numeric cells: a definition table.
  const pairs: MatchingPair[] = [];
  for (const row of rows.slice(0, 8)) {
    const left = clean(row[0] ?? "", 60);
    const right = clean(row[1] ?? "", 140);
    if (!left || !right) continue;
    if (/^\d+([.)]\s*)?$/.test(left)) continue;
    pairs.push({ id: `pair-${pairs.length + 1}`, left, right });
  }
  if (pairs.length < 3) return undefined;
  return {
    source: "table",
    rationale: `Table with ${pairs.length} term/definition rows, so the activity becomes a matching exercise.`,
    page: block.page,
    exercise: {
      kind: "matching",
      id: exerciseId(doc, "matching", `${block.page ?? 1}-${pairs[0]!.left}`),
      title: `Match: ${clean(doc.title, 60)}`,
      prompt: "Match each item on the left to the one it belongs with on the right.",
      instructions:
        "Pick an item on the left, then the matching item on the right. You can change a match before checking.",
      pairs,
      explanation: `From the table on page ${block.page ?? "the source"}. Read each row as one idea that belongs together.`,
    },
  };
}

// ---------------------------------------------------------------------------
// ordering, from a numbered list or an explicit sequence
// ---------------------------------------------------------------------------

/** "1." "2)" "a." plus the words that mark a step. */
const SEQUENCE_MARKER =
  /^\s*(\d+[.)]|[a-d][.)]|first\b|second\b|third\b|then\b|next\b|finally\b|last\b)/i;
const SEQUENCE_PREFIX =
  /^\s*(\d+[.)]|[a-d][.)]|first|second|third|then|next|finally|last)[\s:.)-]*/i;

export function orderingFromList(
  doc: StructuredDocument,
  block: DocumentBlock,
): GeneratedExercise | undefined {
  const raw = block.text.split("\n").map((line) => line.trim()).filter(Boolean);
  const marked = raw.filter((line) => SEQUENCE_MARKER.test(line));
  const lines = marked.length >= 3 ? marked : raw;
  if (lines.length < 3 || lines.length > 8) return undefined;
  // A list of steps is short and verb-led; a list of nouns is not a sequence.
  const items: OrderingItem[] = lines.map((line, index) => ({
    id: `step-${index + 1}`,
    text: clean(line.replace(SEQUENCE_PREFIX, "").replace(/^[-*]\s*/, ""), 140),
  }));
  if (items.some((item) => item.text.split(/\s+/).length < 2)) return undefined;
  return {
    source: "list",
    rationale: `Ordered list with ${items.length} steps, so the activity becomes a sequencing exercise.`,
    page: block.page,
    exercise: {
      kind: "ordering",
      id: exerciseId(doc, "ordering", `${block.page ?? 1}-${items[0]!.text.slice(0, 12)}`),
      title: `Put in order: ${clean(doc.title, 60)}`,
      prompt: "Put the steps in the correct order.",
      instructions: "Move a step up or down until the order makes sense, then check.",
      items,
      explanation: "The source lists these steps in this order; the sequence is what makes the process work.",
    },
  };
}

// ---------------------------------------------------------------------------
// fill_blank, from a definition sentence
// ---------------------------------------------------------------------------

const DEFINITION = /\b([A-Z][\w-]*(?:\s+[a-z][\w-]*){0,3})\s+(?:is|are|means|refers to)\s+([^.;]{12,160})/;

export function fillBlankFromDefinition(
  doc: StructuredDocument,
  block: DocumentBlock,
): GeneratedExercise | undefined {
  const sentences = block.text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  for (const sentence of sentences) {
    const match = DEFINITION.exec(sentence);
    if (!match?.[1] || !match[2]) continue;
    const term = clean(match[1], 60);
    const definition = clean(match[2], 160);
    if (term.split(/\s+/).length > 4) continue;
    const blanks: FillBlankItem[] = [{ id: "b1", accepts: [term], hint: "The term being defined." }];
    const template = sentence.replace(term, "{{b1}}").replace(/^/, "");
    return {
      source: "definition",
      rationale: `A definition sentence names "${term}", so the term becomes one blank.`,
      page: block.page,
      exercise: {
        kind: "fill_blank",
        id: exerciseId(doc, "fill", term),
        title: `Fill in: ${clean(term, 50)}`,
        prompt: "Complete the sentence with the missing term.",
        instructions: "Type the missing word or phrase, then check.",
        template,
        blanks,
        explanation: `${term}: ${definition}.`,
      },
    };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// numeric_steps, from arithmetic in the activity text
// ---------------------------------------------------------------------------

const FRACTION_SUM = /(\d+)\s*\/\s*(\d+)\s*\+\s*(\d+)\s*\/\s*(\d+)/;
const LINEAR_EQUATION = /(-?\d*(?:\.\d+)?)\s*x\s*([+-])\s*(\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)/;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export function numericStepsFromArithmetic(
  doc: StructuredDocument,
  activity: DocumentActivity,
): GeneratedExercise | undefined {
  const text = `${activity.title} ${activity.content} ${activity.description}`;

  const fraction = FRACTION_SUM.exec(text);
  if (fraction) {
    const [a, b, c, d] = fraction.slice(1).map(Number) as [number, number, number, number];
    if (b === 0 || d === 0) return undefined;
    const denominator = (b * d) / gcd(b, d);
    const first = (a * denominator) / b;
    const second = (c * denominator) / d;
    const steps: NumericStep[] = [
      {
        id: "s1",
        prompt: `What is a common denominator for ${b} and ${d}?`,
        answer: denominator,
        explanation: `The lowest common multiple of ${b} and ${d} is ${denominator}.`,
      },
      {
        id: "s2",
        prompt: `Rewrite ${a}/${b} with denominator ${denominator}: what is the numerator?`,
        answer: first,
        explanation: `${denominator} divided by ${b} is ${denominator / b}, and ${a} times that is ${first}.`,
      },
      {
        id: "s3",
        prompt: `Rewrite ${c}/${d} with denominator ${denominator}: what is the numerator?`,
        answer: second,
        explanation: `${denominator} divided by ${d} is ${denominator / d}, and ${c} times that is ${second}.`,
      },
      {
        id: "s4",
        prompt: `Add ${first}/${denominator} and ${second}/${denominator}: what is the numerator of the answer?`,
        answer: first + second,
        explanation: `The denominators match, so add the numerators: ${first} + ${second} = ${first + second}.`,
      },
    ];
    return {
      source: "arithmetic",
      rationale: `The activity contains ${a}/${b} + ${c}/${d}, so it becomes a four-step fraction addition.`,
      exercise: {
        kind: "numeric_steps",
        id: exerciseId(doc, "steps", `${a}-${b}-${c}-${d}`),
        title: `Steps: ${a}/${b} + ${c}/${d}`,
        prompt: "Work through the addition one step at a time.",
        instructions: "Answer each step with a number.",
        steps,
        explanation: `${a}/${b} + ${c}/${d} = ${first + second}/${denominator}.`,
      },
    };
  }

  const linear = LINEAR_EQUATION.exec(text);
  if (linear) {
    const coeff = linear[1] === "" || linear[1] === "-" ? Number(`${linear[1]}1`) : Number(linear[1]);
    const sign = linear[2] === "-" ? -1 : 1;
    const constant = Number(linear[3]) * sign;
    const rhs = Number(linear[4]);
    const shifted = rhs - constant;
    const solution = Number((shifted / coeff).toFixed(4));
    const steps: NumericStep[] = [
      {
        id: "s1",
        prompt: `Move ${constant >= 0 ? "+" : ""}${constant} to the other side: what is the right-hand side now?`,
        answer: shifted,
        explanation: `Subtract ${constant} from both sides: ${rhs} - ${constant} = ${shifted}.`,
      },
      {
        id: "s2",
        prompt: `Divide ${shifted} by ${coeff}: what is x?`,
        answer: solution,
        tolerance: 0.01,
        explanation: `${shifted} divided by ${coeff} is ${solution}.`,
      },
    ];
    return {
      source: "arithmetic",
      rationale: `The activity contains the equation ${coeff}x ${constant >= 0 ? "+" : "-"} ${Math.abs(constant)} = ${rhs}, so it becomes a two-step solve.`,
      exercise: {
        kind: "numeric_steps",
        id: exerciseId(doc, "solve", `${coeff}-${constant}-${rhs}`),
        title: `Solve ${coeff}x ${constant >= 0 ? "+" : "-"} ${Math.abs(constant)} = ${rhs}`,
        prompt: "Isolate x one step at a time.",
        instructions: "Answer each step with a number.",
        steps,
        explanation: `x = ${solution}.`,
      },
    };
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// short_answer, from a stated objective or rubric
// ---------------------------------------------------------------------------

const OPEN_QUESTION = /\b(explain|why|describe|compare|justify|evaluate|discuss)\b/i;

function criterionFromObjective(objective: string, index: number): RubricCriterion {
  const words = clean(objective, 120)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 4 && !STOPWORDS.has(word));
  const keywords = [...new Set(words)].slice(0, 4);
  return {
    id: `c${index + 1}`,
    label: clean(objective, 120),
    keywords: keywords.length > 0 ? keywords : [clean(objective, 30).toLowerCase()],
  };
}

const STOPWORDS = new Set([
  "their",
  "there",
  "which",
  "using",
  "about",
  "these",
  "those",
  "should",
  "would",
  "could",
  "explain",
  "describe",
  "compare",
  "justify",
  "evaluate",
  "discuss",
  "students",
  "student",
  "able",
  "know",
  "understand",
]);

export function shortAnswerFromObjectives(
  doc: StructuredDocument,
  activity: DocumentActivity,
): GeneratedExercise | undefined {
  const text = `${activity.title} ${activity.description} ${activity.content}`;
  const explicitRubric = (activity.rubric ?? "")
    .split(/\n|;/)
    .map((line) => clean(line, 140))
    .filter((line) => line.length > 8);
  const objectives = (activity.learningObjectives ?? []).filter((line) => line.trim().length > 8);
  const open = OPEN_QUESTION.test(text) || explicitRubric.length > 0;
  if (!open) return undefined;

  const criteria: RubricCriterion[] =
    explicitRubric.length >= 2
      ? explicitRubric.slice(0, 5).map((line, index) => criterionFromObjective(line, index))
      : objectives.length >= 2
        ? objectives.slice(0, 4).map((line, index) => criterionFromObjective(line, index))
        : [];
  if (criteria.length < 2) return undefined;

  return {
    source: "rubric",
    rationale: `The activity asks for an explanation and states ${criteria.length} objectives, so it becomes a rubric-scored written answer.`,
    page: activity.pageNumber,
    exercise: {
      kind: "short_answer",
      id: exerciseId(doc, "explain", activity.id),
      title: clean(activity.title, 80),
      prompt: clean(activity.content || activity.description || activity.title, 240),
      instructions:
        "Write three or four sentences in your own words. You earn each point by showing one of the things listed below, so cover them all.",
      criteria,
      minWords: 12,
      modelAnswer:
        "After you check, compare your answer with the objective list above: every point you missed is one sentence to add.",
      explanation: "A complete answer covers every objective the activity names.",
    },
  };
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

/** Every exercise a document can generate, in document order. */
export function generateExercisesForDocument(doc: StructuredDocument): GeneratedExercise[] {
  const out: GeneratedExercise[] = [];

  const table = doc.blocks.find((block) => block.kind === "table" && (block.rows?.length ?? 0) >= 3);
  if (table) {
    const generated = matchingFromTable(doc, table);
    if (generated) out.push(generated);
  }

  const list = doc.blocks.find(
    (block) => block.kind === "list" && block.text.split("\n").length >= 3,
  );
  if (list) {
    const generated = orderingFromList(doc, list);
    if (generated) out.push(generated);
  }

  for (const block of doc.blocks) {
    if (out.some((entry) => entry.source === "definition")) break;
    if (block.kind !== "paragraph" && block.kind !== "question_group") continue;
    const generated = fillBlankFromDefinition(doc, block);
    if (generated) out.push(generated);
  }

  for (const activity of doc.activities) {
    const numeric = numericStepsFromArithmetic(doc, activity);
    if (numeric) {
      out.push({ ...numeric, activityId: activity.id });
      break;
    }
  }

  for (const activity of doc.activities) {
    const written = shortAnswerFromObjectives(doc, activity);
    if (written) {
      out.push({ ...written, activityId: activity.id });
      break;
    }
  }

  return out;
}

/** The exercise for one activity, if the document supports one. */
export function generateExerciseForActivity(
  doc: StructuredDocument,
  activity: DocumentActivity,
): Exercise | undefined {
  const numeric = numericStepsFromArithmetic(doc, activity);
  if (numeric) return numeric.exercise;
  const written = shortAnswerFromObjectives(doc, activity);
  if (written) return written.exercise;
  return undefined;
}
