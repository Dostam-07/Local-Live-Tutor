/**
 * Explanation levels (Phase 10).
 *
 * The same lesson, told at the depth the learner asked for. Five depths and
 * three modifiers, and one invariant that outranks all of them: changing the
 * level changes the WORDING, never the facts, the method, the worked result or
 * a quiz's correct answer.
 *
 * This module is pure text and pure arithmetic. It never decides a teaching
 * action; it renders the words for whichever action the orchestrator chose, and
 * it supplies the deterministic rule for stepping one level simpler when the
 * learner is stuck.
 */
import type { ExplanationApproach } from "./reflection.js";

export const EXPLANATION_LEVELS = ["eli5", "beginner", "school", "exam", "advanced"] as const;
export type ExplanationLevel = (typeof EXPLANATION_LEVELS)[number];

/** Simplest first. `simplerLevel` walks this list. */
export const LEVEL_ORDER: readonly ExplanationLevel[] = [
  "eli5",
  "beginner",
  "school",
  "exam",
  "advanced",
];

export const LEVEL_LABELS: Record<ExplanationLevel, string> = {
  eli5: "Explain like I'm five",
  beginner: "Beginner",
  school: "School level",
  exam: "Examination level",
  advanced: "Advanced",
};

/**
 * Modifiers the brief asks for. They stack on top of a depth and never change
 * the depth's factual content.
 */
export const EXPLANATION_TWISTS = ["none", "real_world", "no_jargon", "deeper"] as const;
export type ExplanationTwist = (typeof EXPLANATION_TWISTS)[number];

export const TWIST_LABELS: Record<ExplanationTwist, string> = {
  none: "No extra style",
  real_world: "Use real-world examples",
  no_jargon: "No technical terms",
  deeper: "Go deeper",
};

export interface LevelProfile {
  /** Who the words are for, in one clause. */
  audience: string;
  /** Longest sentence the tutor should aim for. */
  sentenceLimit: string;
  /** How many ideas one beat may carry. */
  beats: number;
  /** What an example may assume. */
  example: string;
  /** How far technical vocabulary may go. */
  vocabulary: string;
  /** How complex a board diagram may get. */
  visual: string;
}

const PROFILES: Record<ExplanationLevel, LevelProfile> = {
  eli5: {
    audience: "a bright five-year-old who has never met the topic",
    sentenceLimit: "one short clause, six to ten words",
    beats: 1,
    example: "something in the room, food, toys or the body",
    vocabulary: "no subject terms at all unless the word itself is the lesson",
    visual: "one drawing with at most three labelled parts",
  },
  beginner: {
    audience: "someone starting the topic from zero this term",
    sentenceLimit: "short sentences, twelve words or fewer",
    beats: 1,
    example: "everyday situations the learner has certainly met",
    vocabulary: "introduce each term once, with its plain meaning, then use it",
    visual: "one labelled diagram, at most five parts",
  },
  school: {
    audience: "a student at the grade level shown for this lesson",
    sentenceLimit: "clear sentences; no clause stacking",
    beats: 1,
    example: "a worked case of the same kind as the exercise",
    vocabulary: "the subject's normal words, each defined the first time",
    visual: "a diagram or number line with the relevant parts labelled",
  },
  exam: {
    audience: "a student who must reproduce this under exam conditions",
    sentenceLimit: "precise sentences, technical language welcome",
    beats: 2,
    example: "the exam-style form of the question, plus one trap to avoid",
    vocabulary: "full subject vocabulary, used exactly as an examiner would",
    visual: "the standard diagram the mark scheme expects",
  },
  advanced: {
    audience: "a student who is comfortable and wants the whole picture",
    sentenceLimit: "no limit, but no padding",
    beats: 2,
    example: "a general case or a boundary case that shows why the rule holds",
    vocabulary: "technical vocabulary plus where it comes from",
    visual: "a diagram plus, where useful, the general relationship behind it",
  },
};

export function levelProfile(level: ExplanationLevel): LevelProfile {
  return PROFILES[level] ?? PROFILES.school;
}

/** The rule that keeps a simple explanation from becoming a wrong one. */
export const FACT_INVARIANCE_RULE =
  "The explanation level changes WORDING ONLY. The facts, the method, the worked result and a quiz's correct answer are fixed at every level: never change them to make an explanation simpler, and never call a simplified answer correct when the real one is different.";

const TWIST_TEXT: Record<ExplanationTwist, string> = {
  none: "",
  real_world:
    "Anchor every example in a real situation the learner could actually meet (a kitchen, a game, a phone bill, a bus timetable), and say plainly where the comparison stops.",
  no_jargon:
    "Avoid subject terminology entirely. If a term is unavoidable, replace it with its plain description and do not then switch back to the term.",
  deeper:
    "After the beat lands, add one sentence that goes one level deeper than the current level would normally: the reason the rule holds, or the case where it stops.",
};

/**
 * The instruction the model reads. One directive per turn is enough: it is
 * rendered into the system prompt and only changes how the chosen action is
 * worded.
 */
export function levelDirective(level: ExplanationLevel, twist: ExplanationTwist = "none"): string {
  const profile = levelProfile(level);
  const lines = [
    `EXPLANATION LEVEL: ${LEVEL_LABELS[level]}.`,
    `- Speak to ${profile.audience}.`,
    `- Sentences: ${profile.sentenceLimit}.`,
    `- One beat per turn: at most ${profile.beats} idea${profile.beats === 1 ? "" : "s"}.`,
    `- Examples may use ${profile.example}.`,
    `- Vocabulary: ${profile.vocabulary}.`,
    `- Board: ${profile.visual}.`,
    FACT_INVARIANCE_RULE,
  ];
  const twistText = TWIST_TEXT[twist];
  if (twistText) lines.push(`- ${twistText}`);
  return lines.join("\n");
}

/** One step simpler, never below the floor. */
export function simplerLevel(level: ExplanationLevel): ExplanationLevel {
  const index = LEVEL_ORDER.indexOf(level);
  if (index <= 0) return LEVEL_ORDER[0]!;
  return LEVEL_ORDER[index - 1]!;
}

export interface EffectiveLevelInput {
  /** What the learner selected for this lesson, if anything. */
  explicit?: ExplanationLevel;
  /** How many different explanations have already failed on this concept. */
  failures: number;
  /** The app default, used when nothing else applies. */
  fallback?: ExplanationLevel;
}

export interface EffectiveLevel {
  level: ExplanationLevel;
  /** True when the level was chosen by the engine, not the learner. */
  inferred: boolean;
  reason: string;
}

/**
 * Which level to use this turn.
 *
 * A learner's explicit choice is never overridden (the same rule as persona and
 * voice). Without one, the level steps down as explanations fail: one failure
 * drops a level, two or more go to the floor.
 */
export function effectiveExplanationLevel(input: EffectiveLevelInput): EffectiveLevel {
  if (input.explicit) {
    return { level: input.explicit, inferred: false, reason: "the learner chose this level" };
  }
  const base = input.fallback ?? "school";
  const steps = Math.min(Math.max(0, Math.floor(input.failures)), LEVEL_ORDER.indexOf(base));
  if (steps <= 0) {
    return { level: base, inferred: true, reason: "no failed explanation yet" };
  }
  let level = base;
  for (let i = 0; i < steps; i += 1) level = simplerLevel(level);
  return {
    level,
    inferred: true,
    reason: `${input.failures} explanation${input.failures === 1 ? "" : "s"} did not land; step down one level`,
  };
}
