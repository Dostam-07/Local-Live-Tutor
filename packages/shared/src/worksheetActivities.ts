/**
 * Worksheet activity extraction (Phase 20).
 *
 * A worksheet the learner uploads already contains real exercises. This module
 * recognises the ones the interactive engine can actually run, converts them
 * into activity specs that keep the sheet's own wording, and records what it
 * could NOT convert with a reason.
 *
 * The coverage ledger is the point: every numbered activity on the sheet ends up
 * with a status ("interactive", "unsupported", "ambiguous") so nothing is
 * silently dropped, and a limitation is stated instead of inventing an
 * equivalent question.
 */
import {
  type ActivityItem,
  type ActivityKind,
  type ActivitySpec,
  type CellsActivity,
  type CategorizeActivity,
  type MatchingActivity,
  type OrderingActivity,
} from "./activity.js";
import { validateActivitySpec } from "./activity.js";

export interface WorksheetActivityDraft {
  /** Stable id from the document processor. */
  id: string;
  title: string;
  description?: string;
  content: string;
  pageNumber?: number;
  order?: number;
}

export const EXTRACTION_STATUSES = ["interactive", "unsupported", "ambiguous"] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

export interface WorksheetCoverageRow {
  activityId: string;
  title: string;
  pageNumber?: number;
  /** What the sheet is asking for, in the detector's words. */
  detected: ActivityKind | "other";
  extraction: ExtractionStatus;
  /** The interactive activity id, when one was produced. */
  interactiveId?: string;
  /** Plain reason when it is not interactive. */
  limitation?: string;
}

function lines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function clean(value: string): string {
  return value
    .replace(/^\s*(?:[-*•]|\d{1,2}[.)]|[a-h][.)])\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** What is this worksheet item asking for? */
export function detectWorksheetKind(draft: WorksheetActivityDraft): ActivityKind | "other" {
  const text = `${draft.title}\n${draft.description ?? ""}\n${draft.content}`.toLowerCase();
  if (/match|column a|column b|pair each|link each/.test(text)) return "matching";
  if (/label (?:the )?diagram|label each part|name the parts/.test(text)) return "label_diagram";
  if (/put .* in order|arrange|sequence|chronological|order the (?:steps|stages|events)/.test(text)) {
    return "ordering";
  }
  if (/sort|classif|categori[sz]e|group each|place each .* into/.test(text)) return "categorize";
  if (/fill in|complete the sentence|blank|missing word/.test(text)) return "cells";
  return "other";
}

/** Split "France - Paris" / "1. France -> Paris" / "France: Paris" into a pair. */
function parsePair(line: string): { left: string; right: string } | null {
  const cleaned = clean(line);
  const separators = [/\s+-{1,2}\s+/, /\s*(?:->|=>|→)\s*/, /\s*:\s+/, /\s*\|\s*/];
  for (const separator of separators) {
    const parts = cleaned.split(separator);
    if (parts.length === 2) {
      const left = parts[0]!.trim();
      const right = parts[1]!.trim();
      if (left.length > 1 && right.length > 1) return { left, right };
    }
  }
  return null;
}

/** Matching questions with an answer bank: "A. x   B. y" or two columns. */
function parseMatching(draft: WorksheetActivityDraft): MatchingActivity | null {
  const rows = lines(draft.content).map(clean).filter(Boolean);
  const pairs = rows.map(parsePair).filter((pair): pair is { left: string; right: string } => pair !== null);
  if (pairs.length < 3) return null;
  const left: ActivityItem[] = pairs.map((pair, index) => ({ id: `l${index + 1}`, text: pair.left }));
  const right: ActivityItem[] = pairs.map((pair, index) => ({
    id: `r${index + 1}`,
    text: pair.right,
  }));
  return {
    id: `sheet-${draft.id}-matching`,
    kind: "matching",
    title: draft.title || "Match the following",
    concept: clean(draft.title) || "worksheet",
    subject: "worksheet",
    objective: draft.description ?? "Match each item with the one it belongs to.",
    instructions: "Choose a card on the left, then the answer it belongs with.",
    difficulty: "core",
    hints: ["Re-read the first item and look for its partner in the answer column."],
    explanation: "Each item has exactly one partner in this worksheet.",
    estimatedMinutes: pairs.length,
    left,
    right,
    answers: Object.fromEntries(pairs.map((_pair, index) => [`l${index + 1}`, [`r${index + 1}`]])),
    allowManyToOne: false,
    source: { page: draft.pageNumber, activityNumber: draft.id },
  };
}

/** Fill-in-the-blank with underscores, plus the answer bank below the passage. */
function parseCells(draft: WorksheetActivityDraft): CellsActivity | null {
  const text = draft.content;
  if (!/_{3,}/.test(text)) return null;
  const parts = text.split(/(_{3,})/);
  const blanks = parts.map((part) => part).filter((part) => /^_{3,}$/.test(part)).length;
  if (blanks === 0) return null;
  let index = 0;
  const template = parts
    .map((part) => (/^_{3,}$/.test(part) ? `{{c${(index += 1)}}}` : part))
    .join("");
  const words = lines(text)
    .filter((line) => !/_{3,}/.test(line))
    .flatMap((line) => line.split(/[,;|]/))
    .map(clean)
    .filter((word) => word.length > 1 && word.split(" ").length <= 4);
  if (words.length < blanks) return null;
  const options: ActivityItem[] = words.slice(0, Math.max(blanks, Math.min(words.length, blanks + 2))).map(
    (text2, position) => ({ id: `o${position + 1}`, text: text2 }),
  );
  return {
    id: `sheet-${draft.id}-cells`,
    kind: "cells",
    title: draft.title || "Fill in the blanks",
    concept: clean(draft.title) || "worksheet",
    subject: "worksheet",
    objective: "Complete the passage with the missing terms.",
    instructions: "Drag or tap each term into the blank it completes.",
    difficulty: "core",
    hints: ["Read the whole sentence before choosing a word."],
    explanation: "Each blank needs the term that keeps the sentence true.",
    estimatedMinutes: blanks,
    template,
    cells: Array.from({ length: blanks }, (_value, position) => ({
      id: `c${position + 1}`,
      label: `Blank ${position + 1}`,
      accepts: [`o${position + 1}`],
      acceptsText: [words[position] ?? ""],
    })),
    options,
    source: { page: draft.pageNumber, activityNumber: draft.id },
  };
}

/** A numbered list the sheet asks to be sequenced. */
function parseOrdering(draft: WorksheetActivityDraft): OrderingActivity | null {
  const rows = lines(draft.content).filter((line) => /^\s*(?:\d{1,2}[.)]|[a-h][.)])/.test(line));
  const items = rows.map(clean).filter((line) => line.length > 3);
  if (items.length < 3) return null;
  return {
    id: `sheet-${draft.id}-ordering`,
    kind: "ordering",
    title: draft.title || "Put in the correct order",
    concept: clean(draft.title) || "worksheet",
    subject: "worksheet",
    objective: "Arrange the items in the order the worksheet asks for.",
    instructions: "Drag a step, or use the arrows, until the sequence is correct.",
    difficulty: "core",
    hints: ["Find the step that must come first."],
    explanation: "The sheet's numbering is not the answer; the logic is.",
    estimatedMinutes: items.length,
    items: items.map((text, index) => ({ id: `s${index + 1}`, text })),
    source: { page: draft.pageNumber, activityNumber: draft.id },
  };
}

/** "Sort these into ..." with group names on the sheet. */
function parseCategorize(draft: WorksheetActivityDraft): CategorizeActivity | null {
  const text = draft.content;
  const groupNames = [...text.matchAll(/\b(?:groups?|categories)\s*:\s*([^.\n]+)/gi)]
    .flatMap((match) => match[1]!.split(/[,;]/))
    .map(clean)
    .filter((name) => name.length > 1);
  if (groupNames.length < 2) return null;
  const items = lines(text)
    .filter((line) => !/groups?\s*:|categories\s*:/i.test(line))
    .flatMap((line) => line.split(/[,;]/))
    .map(clean)
    .filter((item) => item.length > 1 && !groupNames.includes(item));
  if (items.length < 2) return null;
  // Without a key on the sheet there is no safe mapping to grade against.
  return null;
}

/**
 * Turn one worksheet item into an interactive activity, when that is honest.
 *
 * The returned coverage row always exists, even for an unsupported item: the
 * caller reports the limitation rather than dropping the question.
 */
export function extractWorksheetActivity(draft: WorksheetActivityDraft): {
  spec: ActivitySpec | null;
  coverage: WorksheetCoverageRow;
} {
  const detected = detectWorksheetKind(draft);
  const base: WorksheetCoverageRow = {
    activityId: draft.id,
    title: draft.title,
    ...(draft.pageNumber ? { pageNumber: draft.pageNumber } : {}),
    detected,
    extraction: "unsupported",
  };

  const attempt = (): ActivitySpec | null => {
    switch (detected) {
      case "matching":
        return parseMatching(draft);
      case "cells":
        return parseCells(draft);
      case "ordering":
        return parseOrdering(draft);
      case "categorize":
        return parseCategorize(draft);
      default:
        return null;
    }
  };

  const spec = attempt();
  if (!spec) {
    const limitation =
      detected === "label_diagram"
        ? "This sheet asks for a diagram to be labelled, but the uploaded file has no extractable drawing positions, so the question is listed rather than guessed."
        : detected === "categorize"
          ? "This sheet sorts items into groups, but the sheet does not state which group each item belongs to, so the activity cannot be graded without inventing an answer key."
          : detected === "other"
            ? "This question is not one of the interactive formats (match, fill in, order, sort, label), so it stays a written activity."
            : "The sheet's wording was not regular enough to read the items and answers without guessing.";
    return { spec: null, coverage: { ...base, limitation } };
  }

  const issues = validateActivitySpec(spec);
  if (issues.length > 0) {
    return {
      spec: null,
      coverage: {
        ...base,
        extraction: "ambiguous",
        limitation: `The items were found but could not be built safely: ${issues[0]!.message}`,
      },
    };
  }
  return {
    spec,
    coverage: { ...base, extraction: "interactive", interactiveId: spec.id },
  };
}

/** Extract every worksheet item and return the specs plus the coverage ledger. */
export function extractWorksheetActivities(drafts: readonly WorksheetActivityDraft[]): {
  activities: ActivitySpec[];
  coverage: WorksheetCoverageRow[];
} {
  const activities: ActivitySpec[] = [];
  const coverage: WorksheetCoverageRow[] = [];
  for (const draft of drafts) {
    const result = extractWorksheetActivity(draft);
    if (result.spec) activities.push(result.spec);
    coverage.push(result.coverage);
  }
  return { activities, coverage };
}
