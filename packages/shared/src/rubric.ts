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

// ---------------------------------------------------------------------------
// Reverse teaching: the six-axis assessment (Phase 16)
// ---------------------------------------------------------------------------

export const TEACH_BACK_AXES = [
  "accuracy",
  "completeness",
  "clarity",
  "structure",
  "example",
  "awareness",
] as const;
export type TeachBackAxis = (typeof TEACH_BACK_AXES)[number];

export const TEACH_BACK_LABELS: Record<TeachBackAxis, string> = {
  accuracy: "Accurate",
  completeness: "Complete",
  clarity: "Clear",
  structure: "Ordered",
  example: "Uses an example",
  awareness: "Knows where it breaks",
};

export type AxisVerdict = "shown" | "partial" | "missing" | "unverified";

export interface AxisAssessment {
  axis: TeachBackAxis;
  label: string;
  verdict: AxisVerdict;
  /** Why this axis got this verdict, in the student's own words where possible. */
  evidence: string;
}

export interface TeachBackAssessment {
  axes: AxisAssessment[];
  /** Axes shown outright, out of the six. */
  shown: number;
  total: number;
  verdict: "strong" | "developing" | "needs another pass";
  summary: string;
  /** One thing to do next, chosen from the weakest axis. */
  nextStep: string;
}

const CAUSE_CUE = /\b(because|since|so|therefore|which means|leads to|results in|causes)\b/i;
const SEQUENCE_CUE = /\b(first|then|next|after that|finally|step \d|step one|step two)\b/i;
const EXAMPLE_CUE = /\b(for example|for instance|e\.g\.|such as|imagine|like when|say you)\b/i;
const LIMIT_CUE = /\b(unless|except|only if|but not|when it is not|does not work|breaks down|common mistake|people think)\b/i;

function sentenceCount(text: string): number {
  return text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter(Boolean).length;
}

/**
 * Assess a student's explanation on six axes.
 *
 * Accuracy is the one axis this function cannot invent: it is "unverified"
 * unless the caller passes the graded result. A cue-based score pretending to
 * know whether the science is right would be exactly the kind of fake success
 * this project forbids.
 */
export function assessTeachBack(input: {
  explanation: string;
  concept?: string;
  /** The graded outcome, when the answer was actually checked. */
  answerCorrect?: boolean;
}): TeachBackAssessment {
  const text = (input.explanation ?? "").trim();
  const words = text.split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  const conceptWords = new Set(
    (input.concept ?? "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3),
  );
  const mentionsConcept =
    conceptWords.size === 0 || [...conceptWords].some((word) => lower.includes(word));

  const axes: AxisAssessment[] = [];

  axes.push({
    axis: "accuracy",
    label: TEACH_BACK_LABELS.accuracy,
    verdict:
      input.answerCorrect === undefined
        ? "unverified"
        : input.answerCorrect
          ? "shown"
          : "missing",
    evidence:
      input.answerCorrect === undefined
        ? "accuracy was not graded on this answer, so it is not claimed"
        : input.answerCorrect
          ? "the answer was graded correct"
          : "the answer was graded wrong",
  });

  const complete =
    words.length >= 12 && (CAUSE_CUE.test(text) || SEQUENCE_CUE.test(text)) && mentionsConcept;
  axes.push({
    axis: "completeness",
    label: TEACH_BACK_LABELS.completeness,
    verdict: complete ? "shown" : words.length >= 8 ? "partial" : "missing",
    evidence: complete
      ? "it covers the idea and what leads to what"
      : words.length >= 8
        ? "the idea is named, but the link between the parts is thin"
        : "too short to cover the idea",
  });

  const sentences = sentenceCount(text);
  const longest = Math.max(
    0,
    ...text.split(/[.!?]+/).map((part) => part.trim().split(/\s+/).filter(Boolean).length),
  );
  const clear = sentences > 0 && longest <= 32 && words.length >= 6;
  axes.push({
    axis: "clarity",
    label: TEACH_BACK_LABELS.clarity,
    verdict: clear ? "shown" : words.length >= 6 ? "partial" : "missing",
    evidence: clear
      ? `readable: longest sentence ${longest} words`
      : `one sentence runs to ${longest} words, which is hard to follow`,
  });

  const ordered = SEQUENCE_CUE.test(text);
  axes.push({
    axis: "structure",
    label: TEACH_BACK_LABELS.structure,
    verdict: ordered ? "shown" : "missing",
    evidence: ordered
      ? "it says what happens in what order"
      : "nothing marks the order of the steps",
  });

  const example = EXAMPLE_CUE.test(text);
  axes.push({
    axis: "example",
    label: TEACH_BACK_LABELS.example,
    verdict: example ? "shown" : "missing",
    evidence: example
      ? "it gives a concrete case"
      : "no example of the idea in action",
  });

  const awareness = LIMIT_CUE.test(text);
  axes.push({
    axis: "awareness",
    label: TEACH_BACK_LABELS.awareness,
    verdict: awareness ? "shown" : "missing",
    evidence: awareness
      ? "it names where the idea stops working or what people get wrong"
      : "it does not say where the idea would not apply",
  });

  const shown = axes.filter((axis) => axis.verdict === "shown").length;
  const verdict: TeachBackAssessment["verdict"] =
    shown >= 5 ? "strong" : shown >= 3 ? "developing" : "needs another pass";

  const weakestOrder: TeachBackAxis[] = [
    "completeness",
    "structure",
    "example",
    "awareness",
    "clarity",
  ];
  const weakest =
    axes.find(
      (axis) => weakestOrder.includes(axis.axis) && axis.verdict === "missing",
    ) ?? axes.find((axis) => axis.verdict !== "shown");

  const nextStep =
    weakest?.axis === "structure"
      ? "Say it again in order: first this, then this, finally this."
      : weakest?.axis === "example"
        ? "Give one concrete example of the idea doing something."
        : weakest?.axis === "awareness"
          ? "Add where the idea stops working, or what people usually get wrong about it."
          : weakest?.axis === "completeness"
            ? "Add the part that says what causes what, not just the name of the idea."
            : weakest?.axis === "clarity"
              ? "Split the long sentence into two shorter ones."
              : "Name the idea and say what leads to what.";

  return {
    axes,
    shown,
    total: axes.length,
    verdict,
    summary: `${shown} of ${axes.length} parts of a good explanation are here: ${axes
      .filter((axis) => axis.verdict === "shown")
      .map((axis) => axis.label.toLowerCase())
      .join(", ") || "none yet"}.`,
    nextStep,
  };
}
