/**
 * Teaching styles (Phase 10).
 *
 * The brief separates three axes that are easy to conflate:
 *
 *   persona  -> how the tutor SOUNDS      (Phase 6, presentation only)
 *   approach -> the kind of explanation   (Phase 9, chosen per turn)
 *   style    -> how this learner likes to be taught (this module, their choice)
 *
 * A style is a preference order over the Phase 9 approaches, never a strategy.
 * It cannot change what is taught, the order of teaching, the assistance ladder,
 * factual accuracy or a grade. That is what makes it safe for a learner to pick
 * one and for the benchmark's parity guarantee to survive unchanged.
 */
import type { ExplanationApproach } from "./reflection.js";

export const TEACHING_STYLES = [
  "balanced",
  "storyteller",
  "explorer",
  "challenger",
  "patient_guide",
  "visual_thinker",
  "real_world_connector",
] as const;
export type TeachingStyle = (typeof TEACHING_STYLES)[number];

/** Styles the tutor may suggest. "Balanced" is the absence of a preference. */
export const SUGGESTABLE_STYLES: readonly TeachingStyle[] = [
  "storyteller",
  "explorer",
  "challenger",
  "patient_guide",
  "visual_thinker",
  "real_world_connector",
];

export const STYLE_LABELS: Record<TeachingStyle, string> = {
  balanced: "Balanced (no preference)",
  storyteller: "The storyteller",
  explorer: "The explorer",
  challenger: "The challenger",
  patient_guide: "The patient guide",
  visual_thinker: "The visual thinker",
  real_world_connector: "The real-world connector",
};

/**
 * How each style prefers to explain, best first. Every entry names a Phase 9
 * approach, so a style can only reorder explanations that already exist and are
 * already auditable.
 */
export const STYLE_PREFERRED_APPROACHES: Record<TeachingStyle, readonly ExplanationApproach[]> = {
  balanced: [],
  storyteller: ["story", "analogy", "real_world"],
  explorer: ["guided_discovery", "visual", "real_world"],
  challenger: ["step_by_step", "direct", "visual"],
  patient_guide: ["step_by_step", "visual", "analogy"],
  visual_thinker: ["visual", "step_by_step", "analogy"],
  real_world_connector: ["real_world", "analogy", "story"],
};

export function isTeachingStyle(value: unknown): value is TeachingStyle {
  return typeof value === "string" && (TEACHING_STYLES as readonly string[]).includes(value);
}

export function preferredApproaches(style: TeachingStyle | undefined): ExplanationApproach[] {
  if (!style) return [];
  return [...STYLE_PREFERRED_APPROACHES[style]];
}

/** The prompts for each style. Behaviour only: never content, never a grade. */
const STYLE_TEXT: Record<TeachingStyle, string> = {
  balanced:
    "No particular teaching style is selected: pick whichever explanation fits this concept.",
  storyteller:
    "Teach through narrative: a small character or situation, a complication, and an outcome that carries the idea. One short story per beat, never a fiction that contradicts the facts.",
  explorer:
    "Teach by discovery: ask the question that makes the learner predict, let their answer lead, then confirm or correct it. Do not hand over the explanation first.",
  challenger:
    "Teach by raising the bar: after each correct step, offer a slightly harder case of the same idea, and ask the learner to justify the step rather than describe it.",
  patient_guide:
    "Teach in the smallest possible pieces: one step, check, next step. Repeat the same step in new words when the learner stalls, and never stack two new ideas in one beat.",
  visual_thinker:
    "Teach on the board first: draw or diagram the idea, then say what the drawing shows. The picture carries the explanation; the words point at its parts.",
  real_world_connector:
    "Teach through the everyday: examples from home, work, money, sport or travel, then name the underlying idea so the learner can carry it out of that situation.",
};

export function styleDirective(style: TeachingStyle): string {
  return `TEACHING STYLE (the learner's own choice of HOW they are taught): ${STYLE_LABELS[style]}.\n- ${STYLE_TEXT[style]}\n- A style changes the wording and the shape of examples ONLY. It never changes the plan, the teaching move, the assistance ladder, what is factually true, or a quiz's correct answer.\n- The tutor's voice and persona are separate settings and are never changed because of a style.`;
}

export interface StyleSuggestionInput {
  /** The style currently in force, if any. */
  current?: TeachingStyle;
  /** Approaches that already failed on this concept. */
  tried: readonly ExplanationApproach[];
  /** True when the learner said no to a suggestion for this lesson. */
  dismissed?: boolean;
}

/**
 * Whether a different style is worth offering.
 *
 * Deliberately conservative: it takes two failed explanations, it never
 * proposes the style already in use, and a dismissal silences it for the
 * lesson. The result is a suggestion the learner can accept or reject; nothing
 * changes until they act.
 */
export function suggestTeachingStyle(input: StyleSuggestionInput): TeachingStyle | undefined {
  if (input.dismissed) return undefined;
  if (input.tried.length < 2) return undefined;
  for (const style of SUGGESTABLE_STYLES) {
    if (style === input.current) continue;
    const first = STYLE_PREFERRED_APPROACHES[style][0];
    if (first && !input.tried.includes(first)) return style;
  }
  return undefined;
}

/** Why a style does not change teaching quality: the parity guarantee. */
export const STYLE_PARITY_RULE =
  "A teaching style may reorder which explanation is tried first. It may not change the strategy sequence, the assistance ladder, task coverage, grading or factual content.";
