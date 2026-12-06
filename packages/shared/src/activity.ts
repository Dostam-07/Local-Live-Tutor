/**
 * Interactive activities (Phase 20): one typed specification for every shape a
 * learner can manipulate on the blackboard, and one deterministic evaluator.
 *
 * The point of this module is a single contract:
 *
 *   author -> validate -> render -> submit -> evaluate -> teach
 *
 * Generation (activityAuthoring.ts) writes a spec, the renderer draws it, the
 * evaluator reads it. Nothing in the renderer decides correctness, and no model
 * ever scores an answer that code can score.
 */

export const ACTIVITY_KINDS = [
  "matching",
  "cells",
  "label_diagram",
  "ordering",
  "categorize",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const ACTIVITY_LABELS: Record<ActivityKind, string> = {
  matching: "Match the following",
  cells: "Fill the empty cells",
  label_diagram: "Label the diagram",
  ordering: "Put it in order",
  categorize: "Sort into groups",
};

export const DIFFICULTIES = ["foundation", "core", "stretch"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** How a single answer came out. */
export const ANSWER_STATES = [
  "correct",
  "partial",
  "incorrect",
  "incomplete",
  "needs_clarification",
] as const;
export type AnswerState = (typeof ANSWER_STATES)[number];

/** Shown on an item so the learner can express text, maths or artwork. */
export interface ActivityContent {
  /** Plain text, always present (it is also the accessible name). */
  text: string;
  /** Optional LaTeX for mathematics, rendered as text when the maths font is off. */
  math?: string;
  /** Optional picture (same-origin or https) for image-based exercises. */
  image?: string;
  /** A short symbol or glyph ("H2O", "→", "X") when the item is a symbol. */
  symbol?: string;
}

export interface ActivityItem extends ActivityContent {
  id: string;
}

/** One target that accepts answers: a blank, a category, a diagram region. */
export interface ActivityTarget {
  id: string;
  label: string;
  /** Item or right-hand ids that count as correct here. */
  accepts: string[];
  /** Extra accepted written answers (case/spacing insensitive). */
  acceptsText?: string[];
  hint?: string;
  /** Why this target is the right home for its answer. Shown after grading. */
  explanation?: string;
  /** What a wrong answer here usually means, in the teacher's words. */
  misconception?: string;
  /**
   * Diagram geometry, as fractions of the viewBox (0..1). Only label
   * activities use it: a region is a rectangle on the drawing that the learner
   * can drop a label onto.
   */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface ActivityOption extends ActivityItem {
  /** Options that belong to no target: offered but never correct. */
  distractor?: boolean;
}

interface ActivityBase {
  id: string;
  kind: ActivityKind;
  title: string;
  /** The concept this practises, in curriculum words ("equivalent fractions"). */
  concept: string;
  subject: string;
  objective: string;
  instructions: string;
  difficulty: Difficulty;
  /** Hint ladder, gentlest first. The last one is a strong nudge, never the answer. */
  hints: string[];
  /** Model explanation of the whole idea, used by "Explain again". */
  explanation: string;
  estimatedMinutes: number;
  /** Accepted alternatives at the whole-activity level (rare, e.g. two valid maps). */
  acceptedAlternatives?: string[];
  /** Concepts this activity builds on. */
  relatedConcepts?: string[];
  source?: { documentId?: string; page?: number; activityNumber?: string };
}

/** Two columns, one answer on the right for each prompt on the left. */
export interface MatchingActivity extends ActivityBase {
  kind: "matching";
  left: ActivityItem[];
  right: ActivityOption[];
  /** left id -> the right id(s) that belong to it. */
  answers: Record<string, string[]>;
  /** Allow two prompts to share one right-hand answer (many-to-one). */
  allowManyToOne?: boolean;
  /** Require every right-hand answer to be used (when there are no distractors). */
  requireAllUsed?: boolean;
}

/** Drag (or tap) an option into an empty cell of a preserved layout. */
export interface CellsActivity extends ActivityBase {
  kind: "cells";
  /** The passage or layout, with cells written as {{cellId}}. */
  template: string;
  cells: ActivityTarget[];
  options: ActivityOption[];
  /** Allow the same option in more than one cell. */
  allowReuse?: boolean;
}

/** Put labels onto regions of a drawn (or uploaded) diagram. */
export interface LabelDiagramActivity extends ActivityBase {
  kind: "label_diagram";
  /** viewBox width x height; all coordinates are in that space. */
  viewBox: [number, number];
  /** Optional picture the regions refer to. */
  image?: string;
  /** Drawn shapes, for generated diagrams (same vocabulary as the board). */
  shapes?: Array<{
    type: "rect" | "circle" | "line" | "text" | "path";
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
  }>;
  regions: ActivityTarget[];
  labels: ActivityItem[];
}

/** Sequence items are stored in the correct order and displayed shuffled. */
export interface OrderingActivity extends ActivityBase {
  kind: "ordering";
  items: ActivityItem[];
  /** Accept two adjacent items in either order (a genuinely free choice). */
  tolerantAdjacent?: string[][];
}

/** One answer per item, into one of the named groups. */
export interface CategorizeActivity extends ActivityBase {
  kind: "categorize";
  categories: ActivityItem[];
  items: ActivityItem[];
  /** item id -> the category ids that count as correct. */
  answers: Record<string, string[]>;
  /** A leftover pile the learner may use. */
  allowUnclassified?: boolean;
}

export type ActivitySpec =
  | MatchingActivity
  | CellsActivity
  | LabelDiagramActivity
  | OrderingActivity
  | CategorizeActivity;

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

export interface ActivitySubmission {
  /** matching: left id -> right id (or a typed right-hand text). */
  matches?: Record<string, string>;
  /** cells: cell id -> option id (or typed text). */
  cells?: Record<string, string>;
  /** label_diagram: region id -> label id. */
  labels?: Record<string, string>;
  /** ordering: item ids in the learner's order. */
  order?: string[];
  /** categorize: item id -> category id ("" for the leftover pile). */
  groups?: Record<string, string>;
  /** Any free typing the learner added alongside the manipulation. */
  notes?: string;
}

export interface ItemEvaluation {
  id: string;
  state: AnswerState;
  correct: boolean;
  /** What the learner gave, in readable words. */
  given: string;
  /** What belongs there. */
  expected: string;
  feedback: string;
  hint?: string;
  misconception?: string;
}

export interface ActivityMisconception {
  /** giver item -> expected relationship, in the teacher's words. */
  summary: string;
  concepts: string[];
}

export interface ActivityEvaluation {
  activityId: string;
  state: AnswerState;
  points: number;
  total: number;
  percent: number;
  items: ItemEvaluation[];
  summary: string;
  misconceptions: ActivityMisconception[];
  /** What the teacher should do next, decided in code. */
  nextAction: "next_activity" | "retry" | "reteach" | "easier" | "harder";
  /** True when every target has an answer (graded or not). */
  submitted: boolean;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface ValidationIssue {
  code: string;
  message: string;
}

function uniqueIds(items: Array<{ id: string }>): boolean {
  return new Set(items.map((item) => item.id)).size === items.length;
}

/**
 * Structural validation: a spec that fails here is never rendered.
 *
 * This is the gate the AI-generated content goes through, so a malformed
 * activity is reported as malformed instead of drawing a broken board.
 */
export function validateActivitySpec(spec: ActivitySpec): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (code: string, message: string) => issues.push({ code, message });

  if (!spec.id) add("missing_id", "The activity has no id.");
  if (!ACTIVITY_KINDS.includes(spec.kind)) add("unknown_kind", `Unknown activity kind "${spec.kind}".`);
  if (!spec.title.trim()) add("missing_title", "The activity has no title.");
  if (!spec.instructions.trim()) add("missing_instructions", "The activity has no instructions.");
  if (!spec.concept.trim()) add("missing_concept", "The activity names no concept to practise.");
  if (spec.hints.length === 0) add("no_hints", "The activity has no hints.");
  if (!DIFFICULTIES.includes(spec.difficulty)) add("bad_difficulty", "Unknown difficulty.");

  switch (spec.kind) {
    case "matching": {
      if (spec.left.length < 2) add("too_few_prompts", "Matching needs at least two prompts.");
      if (!uniqueIds(spec.left)) add("duplicate_left", "Two prompts share an id.");
      if (!uniqueIds(spec.right)) add("duplicate_right", "Two answers share an id.");
      const rightIds = new Set(spec.right.map((option) => option.id));
      for (const prompt of spec.left) {
        const accepts = spec.answers[prompt.id];
        if (!accepts || accepts.length === 0) {
          add("unanswered_prompt", `"${prompt.text}" has no answer mapping.`);
          continue;
        }
        for (const accept of accepts) {
          if (!rightIds.has(accept)) {
            add("dangling_answer", `"${prompt.text}" accepts unknown answer "${accept}".`);
          }
        }
      }
      if (!spec.allowManyToOne) {
        const used = new Map<string, string>();
        for (const [leftId, accepts] of Object.entries(spec.answers)) {
          const first = accepts[0];
          if (!first) continue;
          const owner = used.get(first);
          if (owner && owner !== leftId) {
            add("shared_answer", `Answer "${first}" is mapped to two prompts.`);
          }
          used.set(first, leftId);
        }
      }
      break;
    }
    case "cells": {
      const cellIds = new Set(spec.cells.map((cell) => cell.id));
      for (const cell of spec.cells) {
        if (cell.accepts.length === 0) add("empty_cell_answer", `Cell "${cell.id}" accepts nothing.`);
      }
      const placed = [...spec.template.matchAll(/\{\{([a-zA-Z0-9_-]+)\}\}/g)].map((match) => match[1]!);
      for (const id of placed) {
        if (!cellIds.has(id)) add("unknown_cell", `The template uses cell "${id}" with no definition.`);
      }
      for (const cell of spec.cells) {
        if (!placed.includes(cell.id)) add("unused_cell", `Cell "${cell.id}" does not appear in the layout.`);
      }
      const optionIds = new Set(spec.options.map((option) => option.id));
      for (const cell of spec.cells) {
        for (const accept of cell.accepts) {
          if (!optionIds.has(accept)) add("dangling_option", `Cell "${cell.id}" accepts unknown option "${accept}".`);
        }
      }
      break;
    }
    case "label_diagram": {
      if (spec.regions.length === 0) add("no_regions", "The diagram has no targets.");
      if (spec.labels.length === 0) add("no_labels", "The diagram has no labels.");
      if (!uniqueIds(spec.regions)) add("duplicate_region", "Two regions share an id.");
      if (!uniqueIds(spec.labels)) add("duplicate_label", "Two labels share an id.");
      const labelIds = new Set(spec.labels.map((label) => label.id));
      for (const region of spec.regions) {
        if (region.accepts.length === 0) add("empty_region", `Region "${region.id}" accepts nothing.`);
        for (const accept of region.accepts) {
          if (!labelIds.has(accept)) add("dangling_label", `Region "${region.id}" accepts unknown label "${accept}".`);
        }
      }
      break;
    }
    case "ordering": {
      if (spec.items.length < 3) add("too_few_steps", "Ordering needs at least three steps.");
      if (!uniqueIds(spec.items)) add("duplicate_step", "Two steps share an id.");
      break;
    }
    case "categorize": {
      if (spec.categories.length < 2) add("too_few_categories", "Sorting needs at least two groups.");
      if (spec.items.length < 2) add("too_few_items", "Sorting needs at least two items.");
      if (!uniqueIds(spec.categories)) add("duplicate_category", "Two groups share an id.");
      if (!uniqueIds(spec.items)) add("duplicate_item", "Two items share an id.");
      const categoryIds = new Set(spec.categories.map((category) => category.id));
      for (const item of spec.items) {
        const accepts = spec.answers[item.id];
        if (!accepts || accepts.length === 0) add("unclassified_item", `"${item.text}" has no group.`);
        for (const accept of accepts ?? []) {
          if (!categoryIds.has(accept)) add("dangling_group", `"${item.text}" accepts unknown group "${accept}".`);
        }
      }
      break;
    }
  }

  return issues;
}

export function isValidActivitySpec(spec: ActivitySpec): boolean {
  return validateActivitySpec(spec).length === 0;
}
