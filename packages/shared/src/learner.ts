/**
 * Learner model (Phase 4).
 *
 * The session plan knows where the lesson is; this module knows what the
 * STUDENT understands across lessons. It is deliberately conservative:
 *
 *  - one correct answer is practice, never mastery;
 *  - mastery needs three kinds of evidence across two sessions, including
 *    reasoning or a teach-back;
 *  - a failed delayed recall downgrades a concept instead of leaving a stale
 *    "mastered" badge;
 *  - a recurring misconception is a record with a wrong rule, not an adjective.
 *
 * Everything here is pure so the policy can be tested without a database.
 */

export const EVIDENCE_KINDS = [
  "attempt",
  "correct_answer",
  "reasoning",
  "teach_back",
  "transfer",
  "delayed_recall",
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const MASTERY_LEVELS = [
  "unseen",
  "introduced",
  "practicing",
  "proficient",
  "mastered",
] as const;
export type MasteryLevel = (typeof MASTERY_LEVELS)[number];

export type MisconceptionSource = "deterministic" | "model" | "reconciled";
export type MisconceptionStatus = "active" | "corrected" | "dormant";

export interface Concept {
  id: string;
  name: string;
  subject?: string;
  createdAt: string;
}

export interface ConceptState {
  profileId: string;
  conceptId: string;
  level: MasteryLevel;
  evidenceKinds: EvidenceKind[];
  correctCount: number;
  attemptCount: number;
  /** Distinct sessions that produced evidence. */
  sessionCount: number;
  /** Phase 12: self-reports of understanding, counted apart from evidence. */
  claims?: number;
  lastPracticedAt?: string;
  lastRecalledAt?: string;
  /** A delayed recall failed after mastery; the level was capped. */
  downgradedAt?: string;
  updatedAt: string;
}

export interface EvidenceRecord {
  id: string;
  profileId: string;
  conceptId: string;
  sessionId?: string;
  kind: EvidenceKind;
  weight: number;
  detail?: string;
  createdAt: string;
}

export interface Misconception {
  id: string;
  profileId: string;
  conceptId: string;
  /** The wrong rule, in one sentence the tutor can confront. */
  rule: string;
  source: MisconceptionSource;
  status: MisconceptionStatus;
  occurrences: number;
  sessionIds: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  evidence?: string;
}

export interface LearnerConceptEntry {
  concept: Concept;
  state: ConceptState;
  misconceptions: Misconception[];
}

export interface LearnerSnapshot {
  profileId: string;
  concepts: LearnerConceptEntry[];
  summary: {
    tracked: number;
    mastered: number;
    proficient: number;
    practicing: number;
    activeMisconceptions: number;
  };
}

/** Stable id for a concept name, so the same idea maps to the same row. */
export function conceptIdFor(name: string, subject?: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  const prefix = subject ? `${subject}.` : "";
  return `${prefix}${slug || "concept"}`;
}

export function evidenceWeight(kind: EvidenceKind): number {
  switch (kind) {
    case "attempt":
      return 0;
    case "correct_answer":
      return 0.3;
    case "reasoning":
      return 0.6;
    case "teach_back":
      return 0.8;
    case "transfer":
      return 0.7;
    case "delayed_recall":
      return 0.5;
  }
}

/**
 * The mastery policy. Exported as a pure function of the accumulated state so
 * the UI, the prompt and the tests cannot drift apart.
 */
export function computeMastery(state: {
  evidenceKinds: readonly EvidenceKind[];
  correctCount: number;
  attemptCount: number;
  sessionCount: number;
  downgradedAt?: string;
}): MasteryLevel {
  const all = new Set(state.evidenceKinds);
  if (all.size === 0) return "unseen";
  // A wrong attempt is practice, never mastery evidence.
  const kinds = new Set([...all].filter((kind) => kind !== "attempt"));
  if (kinds.size === 0) return "introduced";

  const hasReasoning = kinds.has("reasoning") || kinds.has("teach_back");
  const canMaster =
    kinds.size >= 3 && state.sessionCount >= 2 && hasReasoning && state.correctCount >= 2;

  if (state.downgradedAt && canMaster) return "proficient";
  if (canMaster) return "mastered";
  if (kinds.size >= 3 || (kinds.size >= 2 && state.sessionCount >= 2)) return "proficient";
  if (state.correctCount >= 1) return "practicing";
  return "introduced";
}

export interface MisconceptionHit {
  concept: string;
  rule: string;
  detail: string;
}

const FRACTION = /(-?\d+)\s*\/\s*(\d+)/g;
const DECIMAL_OR_INT = /-?\d+(?:[.,]\d+)?/;

function fractionPairs(text: string): Array<[number, number]> {
  const values: Array<[number, number]> = [];
  for (const match of text.matchAll(FRACTION)) {
    values.push([Number(match[1]), Number(match[2])]);
  }
  return values;
}

/**
 * Deterministic checks for common wrong rules. Only fires when the answer
 * demonstrates the rule, not merely when the topic is arithmetic.
 */
export function detectMisconceptions(input: { prompt: string; answer: string }): MisconceptionHit[] {
  const hits: MisconceptionHit[] = [];
  const prompt = input.prompt;
  const answer = input.answer.trim();
  if (!answer) return hits;

  // 1. Adding fractions by adding numerators and denominators (1/2 + 1/3 = 2/5).
  const addMatch = /(-?\d+)\s*\/\s*(\d+)\s*\+\s*(-?\d+)\s*\/\s*(\d+)/.exec(prompt);
  if (addMatch) {
    const [a, b, c, d] = addMatch.slice(1, 5).map(Number) as [number, number, number, number];
    const wrongNumerator = a + c;
    const wrongDenominator = b + d;
    const answerNumbers = fractionPairs(answer);
    const answeredWrongPair = answerNumbers.some(
      ([n, den]) => n === wrongNumerator && den === wrongDenominator,
    );
    // Also accept a bare "2/5"-style answer written without the slash pairs.
    const bare = /^\s*(-?\d+)\s*\/\s*(-?\d+)\s*$/.exec(answer);
    const bareWrong = Boolean(
      bare && Number(bare[1]) === wrongNumerator && Number(bare[2]) === wrongDenominator,
    );
    if (answeredWrongPair || bareWrong) {
      hits.push({
        concept: "fractions.addition",
        rule: "Adds numerators and denominators instead of finding a common denominator.",
        detail: `${a}/${b} + ${c}/${d} answered as ${wrongNumerator}/${wrongDenominator}`,
      });
    }
  }

  // 2. Comparing fractions by denominator size (1/4 > 1/2 because 4 > 2).
  const compare = /(\d+)\s*\/\s*(\d+)\s*([<>])\s*(\d+)\s*\/\s*(\d+)/.exec(answer);
  if (compare) {
    const [a, b] = [Number(compare[1]), Number(compare[2])];
    const [c, d] = [Number(compare[4]), Number(compare[5])];
    const said = compare[3];
    const actual = a * d === c * b ? "=" : a * d > c * b ? ">" : "<";
    if (said !== actual) {
      hits.push({
        concept: "fractions.comparison",
        rule: "Compares denominators instead of the size of the parts, so a larger denominator looks larger.",
        detail: `Answered ${a}/${b} ${said} ${c}/${d}, but the comparison is ${actual}`,
      });
    }
  }

  // 3. Distributive law dropped (2(x + 3) = 2x + 3).
  if (/\(x\s*[+-]\s*\d+\)/.test(prompt) && /\b\d+\s*\(/.test(prompt)) {
    const wrong = answer.replace(/\s+/g, "");
    if (/(\d+)x[+-]\d+/.test(wrong) && !/x[+-]\d+\+/.test(wrong)) {
      hits.push({
        concept: "algebra.distributive",
        rule: "Multiplies only the first term inside the bracket, leaving the second unchanged.",
        detail: `Answer "${answer}" drops a product in the expansion`,
      });
    }
  }

  // 4. Exponent multiplication (x^2 * x^3 = x^6).
  const exponent = /x\s*\^\s*(\d+)\s*\*\s*x\s*\^\s*(\d+)/.exec(prompt);
  if (exponent) {
    const [m, n] = [Number(exponent[1]), Number(exponent[2])];
    const wrongPower = m * n;
    const rightPower = m + n;
    const answered = new RegExp(`x\\s*\\^\\s*${wrongPower}\\b`).test(answer);
    const alsoRight = new RegExp(`x\\s*\\^\\s*${rightPower}\\b`).test(answer);
    if (answered && !alsoRight) {
      hits.push({
        concept: "exponents.multiplication",
        rule: "Multiplies the exponents instead of adding them when multiplying powers.",
        detail: `x^${m} * x^${n} answered as x^${wrongPower}`,
      });
    }
  }

  // 5. Integer sign error (-3 + 5 = -8): magnitude correct, sign flipped.
  const integerAdd = /(-?\d+)\s*\+\s*(-?\d+)/.exec(prompt);
  if (integerAdd) {
    const [a, b] = [Number(integerAdd[1]), Number(integerAdd[2])];
    if (a < 0 || b < 0) {
      const correct = a + b;
      const answerNumber = DECIMAL_OR_INT.exec(answer);
      if (answerNumber) {
        const said = Number(answerNumber[0].replace(",", "."));
        const magnitudeSum = Math.abs(a) + Math.abs(b);
        const keptTheSign = said === -magnitudeSum && correct > 0;
        if (keptTheSign || (said === -correct && said !== correct)) {
          hits.push({
            concept: "integers.addition",
            rule: "Keeps the sign of the larger magnitude instead of combining signed values.",
            detail: `${a} + ${b} answered as ${said}, but the sum is ${correct}`,
          });
        }
      }
    }
  }

  return hits;
}

/**
 * Reconcile the model's free-text diagnosis with deterministic hits. The model
 * can add a rule code to the record, but it cannot invent a rule that never
 * appeared in the student's work: a model-only diagnosis is still stored, with
 * source "model", and only when the answer was graded wrong.
 */
export function mergeDiagnoses(
  modelDiagnosis: string | undefined,
  deterministic: MisconceptionHit[],
): Array<{ rule: string; concept: string; source: MisconceptionSource; detail?: string }> {
  const merged: Array<{
    rule: string;
    concept: string;
    source: MisconceptionSource;
    detail?: string;
  }> = deterministic.map((hit) => ({
    rule: hit.rule,
    concept: hit.concept,
    source: "deterministic" as MisconceptionSource,
    detail: hit.detail,
  }));
  const cleanDiagnosis = modelDiagnosis?.trim();
  if (cleanDiagnosis && cleanDiagnosis.length >= 8) {
    const matchesHit = merged.some((entry) => {
      const words = entry.rule.toLowerCase().split(/\W+/).filter((w) => w.length > 4);
      const diagnosis = cleanDiagnosis.toLowerCase();
      const overlap = words.filter((word) => diagnosis.includes(word)).length;
      return overlap >= 3;
    });
    if (matchesHit) {
      for (const entry of merged) entry.source = "reconciled";
    } else if (merged.length === 0) {
      merged.push({
        rule: cleanDiagnosis.slice(0, 240),
        concept: "general",
        source: "model",
      });
    }
  }
  return merged;
}

/** The compact learner slice injected into the tutor's context. */
export function buildLearnerBrief(snapshot: LearnerSnapshot, maxChars = 900): string {
  const entries = snapshot.concepts
    .filter((entry) => entry.state.level !== "unseen")
    .sort((a, b) => (a.state.lastPracticedAt ?? "").localeCompare(b.state.lastPracticedAt ?? ""))
    .reverse()
    .slice(0, 6);
  if (entries.length === 0) return "";

  const lines: string[] = ["LEARNER MODEL (this student, across lessons):"];
  for (const entry of entries) {
    lines.push(
      `- ${entry.concept.name}: ${entry.state.level} (${entry.state.correctCount}/${entry.state.attemptCount} correct, ${entry.state.sessionCount} session(s), evidence: ${entry.state.evidenceKinds.join(", ")})`,
    );
    const active = entry.misconceptions.filter((m) => m.status === "active");
    for (const misconception of active.slice(0, 2)) {
      lines.push(
        `  ACTIVE MISCONCEPTION (${misconception.occurrences}x in ${misconception.sessionIds.length} session(s)): ${misconception.rule}`,
      );
    }
  }
  if (lines.some((line) => line.includes("ACTIVE MISCONCEPTION"))) {
    lines.push(
      "Confront the wrong rule directly with a counter-example; do not simply repeat the correct method.",
    );
  }
  const brief = lines.join("\n");
  return brief.length > maxChars ? `${brief.slice(0, maxChars - 3)}...` : brief;
}

/** Does this concept have a misconception seen more than once? */
export function hasRecurringMisconception(entry: LearnerConceptEntry | undefined): boolean {
  if (!entry) return false;
  return entry.misconceptions.some(
    (misconception) => misconception.status === "active" && misconception.occurrences >= 2,
  );
}
