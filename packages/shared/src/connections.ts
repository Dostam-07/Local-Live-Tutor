/**
 * Cross-subject connections (Phase 17).
 *
 * Lessons are taught one subject at a time, but ideas are not. This module is
 * a seeded map of honest links between concepts in different subjects, with the
 * one-sentence reason a teacher would actually say.
 *
 * It is content in code, not a generated claim: nothing here is invented at
 * runtime, and a concept with no seeded link gets no connection rather than a
 * plausible-sounding one.
 */
export interface ConceptConnection {
  /** Concept in the lesson's subject. */
  from: string;
  /** Concept in another subject. */
  to: string;
  /** The subject the "to" concept belongs to. */
  subject: "math" | "science" | "english" | "history" | "geography" | "music" | "computing";
  /** Why a teacher would connect them, in one sentence. */
  why: string;
}

export const CONCEPT_CONNECTIONS: readonly ConceptConnection[] = [
  // Fractions and measurement live in music and cooking as much as in maths.
  {
    from: "fractions",
    to: "note values (rhythm)",
    subject: "music",
    why: "A minim is a half note and a crotchet a quarter: note values are fractions of a bar, and adding them is the same arithmetic.",
  },
  {
    from: "fraction addition",
    to: "recipe scaling",
    subject: "science",
    why: "Scaling a recipe is fraction arithmetic: doubling 3/4 of a cup needs the same common denominator you just used.",
  },
  {
    from: "ratio",
    to: "map scale",
    subject: "geography",
    why: "A map scale is a ratio, so reading 1:50 000 is the same operation as comparing two quantities.",
  },
  {
    from: "percentage",
    to: "compound interest",
    subject: "history",
    why: "Percentage change is the arithmetic behind the interest rates that shaped early modern trade.",
  },
  // Science and its history.
  {
    from: "photosynthesis",
    to: "the agricultural revolution",
    subject: "history",
    why: "Understanding photosynthesis explains why crop yields rose when farming methods changed.",
  },
  {
    from: "electricity",
    to: "the industrial revolution",
    subject: "history",
    why: "The move from steam to electrical power is a story about the same current the circuit diagram shows.",
  },
  {
    from: "atoms",
    to: "the periodic table",
    subject: "science",
    why: "Atomic structure is why elements repeat: the pattern in the table is a consequence, not a convention.",
  },
  {
    from: "forces",
    to: "bridge design",
    subject: "computing",
    why: "A simulation of forces is one of the first engineering models a computer was used for.",
  },
  // English and history read each other.
  {
    from: "persuasive writing",
    to: "political speeches",
    subject: "history",
    why: "The rhetorical moves in a speech are the same ones a persuasive paragraph uses, aimed at a crowd instead of a reader.",
  },
  {
    from: "metaphor",
    to: "scientific models",
    subject: "science",
    why: "A scientific model and a metaphor do the same work: they carry a familiar structure into unfamiliar territory.",
  },
  {
    from: "text structure",
    to: "lab report method",
    subject: "science",
    why: "A method section is chronological writing: the same ordering a narrative uses, with steps instead of events.",
  },
  // Geography, data and computing.
  {
    from: "climate",
    to: "averages and variation",
    subject: "math",
    why: "A climate is an average with variation; reading a climate graph is reading mean and spread together.",
  },
  {
    from: "population",
    to: "exponential growth",
    subject: "math",
    why: "The same growth curve describes a colony in a dish and a city over a century.",
  },
  {
    from: "coordinates",
    to: "plotting a graph",
    subject: "math",
    why: "Map coordinates and graph axes are the same two-number address system.",
  },
  {
    from: "cells",
    to: "functions of life",
    subject: "science",
    why: "Every function of a living thing is carried out by a cell structure, which is why the diagram matters.",
  },
  {
    from: "chronology",
    to: "clause order in a sentence",
    subject: "english",
    why: "Putting events in order is the same skill as putting clauses in order: first this, then that, because of it.",
  },
  {
    from: "algorithms",
    to: "long multiplication",
    subject: "math",
    why: "A multiplication method is an algorithm: a fixed sequence of steps that works for every input.",
  },
  {
    from: "variables",
    to: "fair test design",
    subject: "science",
    why: "Naming a variable and controlling the others is what makes an experiment a fair test.",
  },
];

function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ConnectionHit extends ConceptConnection {
  /** The concept name as the lesson named it. */
  matched: string;
}

/**
 * Links for a concept. Matching is on the seeded names after case and
 * punctuation normalization; a concept with no link gets an empty list, never a
 * guessed connection.
 */
export function connectionsFor(concept: string | undefined): ConnectionHit[] {
  if (!concept) return [];
  const target = normalize(concept);
  if (!target) return [];
  return CONCEPT_CONNECTIONS.filter((connection) => {
    const from = normalize(connection.from);
    const to = normalize(connection.to);
    return (
      from === target ||
      to === target ||
      // A lesson titled "fractions and decimals" still matches "fractions".
      target.includes(from) ||
      from.includes(target)
    );
  }).map((connection) => ({ ...connection, matched: concept }));
}

/** One briefing line, or empty when nothing is seeded for this concept. */
export function renderConnectionBriefing(hits: ConnectionHit[]): string {
  if (hits.length === 0) return "";
  const [first] = hits;
  return [
    "CROSS-SUBJECT CONNECTION (mention it once, only if it helps this turn):",
    `- ${first!.from} connects to ${first!.to} in ${first!.subject}: ${first!.why}`,
    "- Do not invent other connections; if this one does not fit, skip it.",
  ].join("\n");
}

/** Search across both sides, for a connections browser. */
export function searchConnections(query: string, limit = 12): ConceptConnection[] {
  const target = normalize(query);
  if (!target) return CONCEPT_CONNECTIONS.slice(0, limit);
  return CONCEPT_CONNECTIONS.filter(
    (connection) =>
      normalize(connection.from).includes(target) ||
      normalize(connection.to).includes(target) ||
      connection.subject.includes(target),
  ).slice(0, limit);
}
