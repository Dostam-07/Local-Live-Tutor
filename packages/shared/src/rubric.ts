/**
 * Oral reasoning rubric (Phase 7).
 *
 * A spoken answer used to be graded by shape alone: was it more than a bare
 * result? That lets "5/6 because I said so" count as reasoning. This rubric
 * names the four things a real explanation does and scores them
 * deterministically, so the evidence ledger records `reasoning` only when the
 * student actually reasoned.
 *
 * It is deliberately conservative: it never invents a criterion the answer
 * satisfies, and it can be unit-tested without a model.
 */

export interface ReasoningRubricCriterion {
  id: "names-idea" | "gives-why" | "shows-method" | "not-restatement";
  label: string;
  /** What the student has to show, in the tutor's words. */
  lookFor: string;
}

export const REASONING_RUBRIC: readonly ReasoningRubricCriterion[] = [
  {
    id: "names-idea",
    label: "Names the idea",
    lookFor: "say WHAT the idea or quantity is, not only its value",
  },
  {
    id: "gives-why",
    label: "Gives the reason",
    lookFor: "connect it with because, since, so, which means or therefore",
  },
  {
    id: "shows-method",
    label: "Shows the method",
    lookFor: "name the step or operation that produced the answer",
  },
  {
    id: "not-restatement",
    label: "Adds something",
    lookFor: "say more than the question already said",
  },
];

export interface ReasoningAssessment {
  /** True when the answer is an explanation, not a restated result. */
  passed: boolean;
  score: number;
  total: number;
  met: string[];
  missing: string[];
  /** Evidence kind to record in the learner ledger. */
  evidenceKind: "reasoning" | "correct_answer";
  /** One sentence the tutor can say back, or put in the repair instruction. */
  note: string;
}

const CAUSAL =
  /\b(because|since|so that|so|therefore|which means|that means|as a result|in order to|leads to|gives us|makes)\b/i;
const METHOD =
  /\b(first|then|next|finally|step|divide|divides|multiply|subtract|add|convert|rewrite|denominator|numerator|formula|equation|ratio|factor|substitute|isolate|balance|measure|observe|compare|test)\b/i;
const NUMBER_ONLY = /^[\s\d.,/=%+\-x*]+$/i;

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Score a spoken or written answer against the rubric.
 * `question` is used only to check that the answer adds something new.
 */
export function assessReasoning(input: {
  answer: string;
  question?: string;
}): ReasoningAssessment {
  const answer = (input.answer ?? "").trim();
  const answerWords = words(answer);
  const questionWords = new Set(words(input.question ?? ""));
  const met: string[] = [];

  const isNumberOnly = NUMBER_ONLY.test(answer) || answerWords.length === 0;

  // 1. Names the idea: more than a number, and at least a couple of content words.
  if (!isNumberOnly && answerWords.length >= 2) met.push("names-idea");

  // 2. Gives the reason: an explicit causal connective.
  if (CAUSAL.test(answer)) met.push("gives-why");

  // 3. Shows the method: a step or operation word.
  if (METHOD.test(answer)) met.push("shows-method");

  // 4. Adds something: new content AND a reason or a method. Repeating the
  // question in other words ("one half plus one third") adds nothing.
  const fresh = answerWords.filter((word) => word.length > 3 && !questionWords.has(word));
  if (new Set(fresh).size >= 2 && (CAUSAL.test(answer) || METHOD.test(answer))) {
    met.push("not-restatement");
  }

  const missing = REASONING_RUBRIC.filter((criterion) => !met.includes(criterion.id)).map(
    (criterion) => criterion.id,
  );
  const longEnough = answerWords.length >= 8;
  const passed = longEnough && met.length >= 3;

  const note = passed
    ? "That is reasoning: you named the idea and said why it follows."
    : missing.length > 0
      ? `To count as reasoning, also ${REASONING_RUBRIC.find((c) => c.id === missing[0])!.lookFor}.`
      : "Add one more sentence explaining how you got there.";

  return {
    passed,
    score: met.length,
    total: REASONING_RUBRIC.length,
    met,
    missing,
    evidenceKind: passed ? "reasoning" : "correct_answer",
    note,
  };
}

/** The rubric in prompt language, for a tutor that must ask for reasoning. */
export function reasoningRubricBrief(): string {
  return [
    "Reasoning rubric (what counts as an explanation):",
    ...REASONING_RUBRIC.map((criterion) => `- ${criterion.label}: ${criterion.lookFor}.`),
    "A bare result is not reasoning. Ask for the missing part, one at a time.",
  ].join("\n");
}
