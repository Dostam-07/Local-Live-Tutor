/**
 * Learner knowledge graph (Phase 12).
 *
 * The learner model (Phase 4) records what a student has shown about each
 * concept, one concept at a time. It cannot answer the question a tutor asks
 * before teaching something hard: "is the thing this depends on actually
 * there?" A student who keeps failing fraction addition may have a hole in
 * equivalent fractions, and no amount of re-teaching addition fills it.
 *
 * This module adds three things, all deterministic:
 *
 *  1. a seeded prerequisite graph (curriculum content, versioned in code);
 *  2. `diagnoseRootCause`, which walks that graph against the learner's own
 *     evidence and only reports a prerequisite when there IS evidence about it;
 *  3. retention and confidence estimates derived from the evidence ledger,
 *     rather than a second opinion from a model.
 */
import type { EvidenceKind, MasteryLevel } from "./learner.js";

export interface ConceptEdge {
  /** The prerequisite. */
  from: string;
  /** The concept that depends on it. */
  to: string;
  strength: "core" | "supporting";
  note?: string;
}

/**
 * The seeded graph. Names are matched after normalisation (`conceptKey`), so
 * "Equivalent Fractions" and "equivalent fractions" are the same node.
 */
export const SEEDED_CONCEPT_EDGES: readonly ConceptEdge[] = [
  // --- Fractions, in the order they actually depend on each other ---
  { from: "fractions", to: "numerator and denominator", strength: "core" },
  { from: "numerator and denominator", to: "equivalent fractions", strength: "core" },
  { from: "equivalent fractions", to: "fraction addition", strength: "core" },
  { from: "equivalent fractions", to: "fraction comparison", strength: "core" },
  { from: "fraction addition", to: "fraction word problems", strength: "core" },
  { from: "fraction addition", to: "mixed numbers", strength: "core" },
  { from: "multiplication", to: "equivalent fractions", strength: "supporting" },
  { from: "division", to: "equivalent fractions", strength: "supporting" },
  { from: "fractions", to: "decimals", strength: "supporting" },
  { from: "decimals", to: "percentages", strength: "core" },
  { from: "fractions", to: "percentages", strength: "supporting" },
  { from: "percentages", to: "percentage change", strength: "core" },

  // --- Algebra sits on arithmetic ---
  { from: "multiplication", to: "algebraic expressions", strength: "core" },
  { from: "fraction addition", to: "algebraic fractions", strength: "core" },
  { from: "algebraic expressions", to: "linear equations", strength: "core" },
  { from: "linear equations", to: "simultaneous equations", strength: "core" },
  { from: "linear equations", to: "straight line graphs", strength: "core" },
  { from: "straight line graphs", to: "gradient and intercept", strength: "core" },

  // --- Measurement and geometry ---
  { from: "multiplication", to: "area", strength: "core" },
  { from: "area", to: "volume", strength: "core" },
  { from: "angles", to: "triangles", strength: "core" },
  { from: "triangles", to: "pythagoras", strength: "core" },
  { from: "ratios", to: "scale drawings", strength: "core" },

  // --- Science ---
  { from: "cells", to: "photosynthesis", strength: "supporting" },
  { from: "photosynthesis", to: "plant nutrition", strength: "core" },
  { from: "states of matter", to: "changes of state", strength: "core" },
  { from: "forces", to: "newtons laws", strength: "core" },
  { from: "newtons laws", to: "momentum", strength: "core" },
  { from: "energy", to: "kinetic energy", strength: "core" },
  { from: "energy", to: "energy transfer", strength: "core" },
  { from: "electricity", to: "series and parallel circuits", strength: "core" },
  { from: "series and parallel circuits", to: "ohms law", strength: "core" },
  { from: "atoms", to: "chemical reactions", strength: "core" },
  { from: "chemical reactions", to: "balancing equations", strength: "core" },

  // --- English ---
  { from: "phonics", to: "reading fluency", strength: "core" },
  { from: "reading fluency", to: "reading comprehension", strength: "core" },
  { from: "sentence structure", to: "paragraph writing", strength: "core" },
  { from: "paragraph writing", to: "essay structure", strength: "core" },
  { from: "vocabulary", to: "reading comprehension", strength: "supporting" },

  // --- History and geography ---
  { from: "chronology", to: "causes and consequences", strength: "core" },
  { from: "maps and scale", to: "physical geography", strength: "core" },
  { from: "physical geography", to: "climate", strength: "core" },
];

/** The same normalisation `conceptIdFor` uses, without the subject prefix. */
export function conceptKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface PrerequisiteHit {
  concept: string;
  depth: number;
  via: string[];
  strength: ConceptEdge["strength"];
}

/**
 * Every prerequisite of a concept, nearest first, breadth-first and cycle-safe.
 * Depth is capped so a bad seed cannot produce an endless chain.
 */
export function prerequisitesOf(name: string, maxDepth = 4): PrerequisiteHit[] {
  const target = conceptKey(name);
  const found = new Map<string, PrerequisiteHit>();
  const queue: Array<{ node: string; depth: number; via: string[] }> = [
    { node: target, depth: 0, via: [] },
  ];
  const seen = new Set<string>([target]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;
    for (const edge of SEEDED_CONCEPT_EDGES) {
      if (conceptKey(edge.to) !== current.node) continue;
      const from = conceptKey(edge.from);
      const via = [...current.via, edge.from];
      const existing = found.get(from);
      const depth = current.depth + 1;
      if (!existing || depth < existing.depth) {
        found.set(from, { concept: edge.from, depth, via, strength: edge.strength });
      }
      if (!seen.has(from)) {
        seen.add(from);
        queue.push({ node: from, depth, via });
      }
    }
  }
  return [...found.values()].sort((a, b) => a.depth - b.depth);
}

/** A concept plus the learner's own record of it, as the diagnosis needs it. */
export interface LearnerConceptView {
  name: string;
  level: MasteryLevel;
  evidenceKinds: readonly EvidenceKind[];
  correctCount: number;
  attemptCount: number;
  /** Self-reports of understanding, counted separately from evidence. */
  claims?: number;
  activeMisconceptions?: number;
  lastPracticedAt?: string;
  lastRecalledAt?: string;
  downgradedAt?: string;
}

export interface RootCause {
  /** The prerequisite that looks like the real problem. */
  concept: string;
  /** How it was reached, from the concept downwards. */
  chain: string[];
  /** Why the system believes it, citing only its own evidence. */
  why: string;
  /** The evidence kinds that justified this. */
  evidence: EvidenceKind[];
  /** Depth in the prerequisite chain, 1 = direct prerequisite. */
  depth: number;
}

function viewFor(
  states: readonly LearnerConceptView[],
  concept: string,
): LearnerConceptView | undefined {
  const key = conceptKey(concept);
  return states.find((state) => conceptKey(state.name) === key);
}

/**
 * Is this concept weak enough to be worth teaching first?
 *
 * Requires EVIDENCE about it. A prerequisite the learner has never touched is
 * unknown, not weak: the system does not get to invent a gap.
 */
export function isWeakPrerequisite(state: LearnerConceptView | undefined): boolean {
  if (!state) return false;
  if (state.evidenceKinds.length === 0) return false;
  if ((state.activeMisconceptions ?? 0) > 0) return true;
  if (state.attemptCount > 0 && state.correctCount === 0) return true;
  return state.level === "introduced" || state.level === "practicing";
}

/**
 * Which earlier concept is the likely source of the difficulty.
 *
 * The deepest weak prerequisite wins: a hole three levels down explains the
 * failures above it, and teaching the nearest one would only patch the symptom.
 * Returns undefined when there is no evidence, so callers can say "no claim".
 */
export function diagnoseRootCause(input: {
  concept: string;
  states: readonly LearnerConceptView[];
  maxDepth?: number;
}): RootCause | undefined {
  const hits = prerequisitesOf(input.concept, input.maxDepth ?? 4);
  const weak = hits
    .map((hit) => ({ hit, state: viewFor(input.states, hit.concept) }))
    .filter((entry): entry is { hit: PrerequisiteHit; state: LearnerConceptView } =>
      isWeakPrerequisite(entry.state),
    );
  if (weak.length === 0) return undefined;
  const deepest = weak.reduce((best, entry) =>
    entry.hit.depth > best.hit.depth ? entry : best,
  );
  const evidence = [...new Set(deepest.state.evidenceKinds)];
  const why = [
    `"${deepest.state.name}" is a prerequisite of "${input.concept}"`,
    `(depth ${deepest.hit.depth}, via ${deepest.hit.via.join(" then ")})`,
    `and the learner's own record shows ${deepest.state.correctCount}/${deepest.state.attemptCount} correct`,
    deepest.state.activeMisconceptions
      ? `with ${deepest.state.activeMisconceptions} active misconception`
      : "",
    `at level "${deepest.state.level}".`,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    concept: deepest.state.name,
    chain: [...deepest.hit.via.reverse(), input.concept],
    why,
    evidence,
    depth: deepest.hit.depth,
  };
}

export interface RetentionEstimate {
  /** 0 to 1, how much of the concept is expected to still be there. */
  retained: number;
  dueForReview: boolean;
  basedOn: "recalled" | "practised" | "none";
  ageDays?: number;
  halfLifeDays: number;
}

/**
 * A simple, explainable retention curve: half-life decay from the last time the
 * concept was actually recalled (or practised), capped at 0.3 when a delayed
 * recall has failed since. No model call, no invented confidence.
 */
export function retentionEstimate(
  state: LearnerConceptView | undefined,
  now: number = Date.now(),
  halfLifeDays = 14,
): RetentionEstimate {
  if (!state) return { retained: 0, dueForReview: false, basedOn: "none", halfLifeDays };
  const stamp = state.lastRecalledAt ?? state.lastPracticedAt;
  if (!stamp) return { retained: 0, dueForReview: false, basedOn: "none", halfLifeDays };
  const ageDays = Math.max(0, (now - Date.parse(stamp)) / 86_400_000);
  let retained = Math.pow(0.5, ageDays / halfLifeDays);
  if (state.downgradedAt) retained = Math.min(retained, 0.3);
  return {
    retained: Math.round(retained * 100) / 100,
    dueForReview: retained < 0.6,
    basedOn: state.lastRecalledAt ? "recalled" : "practised",
    ageDays: Math.round(ageDays * 10) / 10,
    halfLifeDays,
  };
}

export type Calibration = "overconfident" | "calibrated" | "underconfident" | "unknown";

export interface CalibrationReport {
  label: Calibration;
  /** Claims of understanding recorded for the concept. */
  claims: number;
  /** Checks that actually demonstrated understanding. */
  demonstrated: number;
  detail: string;
}

/**
 * How honest the learner's self-report is, measured against their own results.
 * Needs at least two claims before it says anything: one "I get it" is not a
 * pattern, and this must never feel like a label.
 */
export function confidenceCalibration(input: {
  claims?: number;
  demonstrated?: number;
  correctCount?: number;
  attemptCount?: number;
}): CalibrationReport {
  const claims = input.claims ?? 0;
  const demonstrated = input.demonstrated ?? 0;
  const correct = input.correctCount ?? 0;
  const attempts = input.attemptCount ?? 0;
  if (claims === 0 && demonstrated === 0) {
    return { label: "unknown", claims, demonstrated, detail: "nothing to compare yet" };
  }
  if (claims < 2) {
    return {
      label: "unknown",
      claims,
      demonstrated,
      detail: "one claim is not a pattern",
    };
  }
  const rate = demonstrated / Math.max(1, claims);
  if (rate < 0.4) {
    return {
      label: "overconfident",
      claims,
      demonstrated,
      detail: `said yes ${claims} times, showed it ${demonstrated} times`,
    };
  }
  if (rate >= 0.7 && (attempts === 0 || correct / Math.max(1, attempts) >= 0.5)) {
    return {
      label: "calibrated",
      claims,
      demonstrated,
      detail: `said yes ${claims} times and showed it ${demonstrated} times`,
    };
  }
  return {
    label: "underconfident",
    claims,
    demonstrated,
    detail: `showed understanding ${demonstrated} times but only said so ${claims} times`,
  };
}

// ---------------------------------------------------------------------------
// Forecast (Phase 16): which concept is next, and what will make it hard
// ---------------------------------------------------------------------------

const LEVEL_RANK: Record<string, number> = {
  unseen: 0,
  introduced: 1,
  practicing: 2,
  proficient: 3,
  mastered: 4,
};

export type Readiness = "ready" | "practise" | "needs-prerequisite";

export interface ForecastEntry {
  concept: string;
  readiness: Readiness;
  /** The one-line reason a learner would understand. */
  reason: string;
  /** Prerequisites that are not solid yet, with their own state. */
  blockers: Array<{ concept: string; level: string; hasEvidence: boolean }>;
}

export interface Forecast {
  entries: ForecastEntry[];
  /** The single best next thing to work on, when there is one. */
  next?: ForecastEntry;
  summary: string;
}

/**
 * Rank the seeded curriculum for this learner.
 *
 * This is a rule-based forecast over the learner's own evidence, not a trained
 * model: a concept is "ready" when every prerequisite is at least proficient,
 * "needs-prerequisite" when one is weaker and evidenced, and "practise" when
 * the concept itself has evidence but is not solid. An unknown prerequisite is
 * named as unknown, never called weak.
 */
export function predictNextConcepts(input: {
  views: readonly LearnerConceptView[];
  limit?: number;
}): Forecast {
  const byName = new Map<string, LearnerConceptView>();
  for (const view of input.views) {
    byName.set(view.name.toLowerCase().trim(), view);
  }

  // Every concept that appears in the seeded curriculum, as a story or an
  // endpoint: the forecast covers the curriculum, not only what was touched.
  const concepts = new Set<string>();
  for (const edge of SEEDED_CONCEPT_EDGES) {
    concepts.add(edge.to);
    concepts.add(edge.from);
  }

  const entries: ForecastEntry[] = [];
  for (const concept of concepts) {
    const state = byName.get(concept.toLowerCase().trim());
    if (state && state.level === "mastered") continue;

    const prerequisites = [];
    for (const hit of prerequisitesOf(concept)) {
      const prerequisite = hit.concept;
      const view = byName.get(prerequisite.toLowerCase().trim());
      prerequisites.push({
        concept: prerequisite,
        level: view?.level ?? "unseen",
        hasEvidence: (view?.evidenceKinds.length ?? 0) > 0,
        rank: LEVEL_RANK[view?.level ?? "unseen"] ?? 0,
      });
    }

    // A prerequisite only blocks when it is BOTH weaker than proficient and has
    // evidence. No evidence means "unknown", which is not the same thing.
    const blockers = prerequisites
      .filter((entry) => entry.rank < 3 && entry.hasEvidence)
      .map(({ concept: name, level, hasEvidence }) => ({ concept: name, level, hasEvidence }));
    const unknown = prerequisites.filter((entry) => !entry.hasEvidence && entry.rank === 0);
    const solid = prerequisites.filter((entry) => entry.rank >= 3);

    if (blockers.length > 0) {
      entries.push({
        concept,
        readiness: "needs-prerequisite",
        reason: `"${blockers[0]!.concept}" is only ${blockers[0]!.level}; that is the gap to close first`,
        blockers,
      });
      continue;
    }

    const hasEvidence = (state?.evidenceKinds.length ?? 0) > 0;
    if (hasEvidence && (LEVEL_RANK[state!.level] ?? 0) < 3) {
      entries.push({
        concept,
        readiness: "practise",
        reason: `started and ${state!.level}; another pass with reasoning would settle it`,
        blockers,
      });
      continue;
    }

    if (unknown.length > 0) {
      entries.push({
        concept,
        readiness: "needs-prerequisite",
        reason: `"${unknown[0]!.concept}" has not been practiced yet, so readiness is unknown`,
        blockers: unknown.map(({ concept: name, level, hasEvidence }) => ({
          concept: name,
          level,
          hasEvidence,
        })),
      });
      continue;
    }

    entries.push({
      concept,
      readiness: "ready",
      reason:
        // Three genuinely different situations, said differently: a concept
        // that builds on work already shown, a concept with nothing before it,
        // and a concept whose prerequisites are merely untested-but-unknown.
        solid.length > 0
          ? `it builds on ${solid.map((entry) => entry.concept).join(", ")}, which you have already shown`
          : prerequisites.length === 0
            ? "a starting point: nothing has to come before it"
            : "nothing earlier is missing, so this is a fair next step",
      blockers,
    });
  }

  // Ready first (shortest path to progress), then practise, then gaps.
  const order: Readiness[] = ["ready", "practise", "needs-prerequisite"];
  // Within "ready", a concept that builds on work already shown is a better
  // suggestion than one that merely has no prerequisites.
  const buildsOnShown = (entry: ForecastEntry) =>
    entry.blockers.length === 0 && entry.reason.startsWith("it builds on") ? 1 : 0;
  entries.sort(
    (a, b) =>
      order.indexOf(a.readiness) - order.indexOf(b.readiness) ||
      buildsOnShown(b) - buildsOnShown(a) ||
      a.concept.localeCompare(b.concept),
  );

  // A forecast that lists eight "ready" starting points hides the interesting
  // rows, so each bucket is capped before the final trim: the card shows what
  // can be taken on, what is half-learned, and what is blocked.
  // A caller that asks for many rows (a test, a debug view) gets them; the
  // default card keeps a readable mix of the three readiness kinds.
  const perBucket = Math.max(2, Math.ceil((input.limit ?? 6) / 3));
  const limited: ForecastEntry[] = [];
  for (const readiness of order) {
    limited.push(
      ...entries.filter((entry) => entry.readiness === readiness).slice(0, perBucket),
    );
  }
  const limit = input.limit ?? 6;
  limited.length = Math.min(limited.length, limit);
  const next = limited.find((entry) => entry.readiness === "ready") ?? limited[0];
  return {
    entries: limited,
    next,
    summary: next
      ? next.readiness === "ready"
        ? `"${next.concept}" is the next concept this learner can take on: ${next.reason}.`
        : `The next useful step is "${next.concept}": ${next.reason}.`
      : "Every seeded concept is already mastered.",
  };
}
