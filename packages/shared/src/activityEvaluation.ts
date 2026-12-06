/**
 * Deterministic evaluation for interactive activities (Phase 20).
 *
 * Rules:
 *  - the answer mapping in the spec decides correctness; a model never does;
 *  - five outcomes, not two: correct, partial, incorrect, incomplete and
 *    needs_clarification (an answer we cannot grade, such as the same item used
 *    twice when the activity does not allow it);
 *  - every wrong item names what belongs there and, when the spec knows it, the
 *    misconception behind the confusion;
 *  - the next teaching move is chosen here, in code, so feedback and pedagogy
 *    cannot disagree.
 */
import { evaluateExpression, normalizeAnswer } from "./exercises.js";
import {
  type ActivityEvaluation,
  type ActivitySpec,
  type ActivityMisconception,
  type ActivitySubmission,
  type AnswerState,
  type Difficulty,
  type ItemEvaluation,
} from "./activity.js";

const WRONG_PREFIX = "Not yet.";

/**
 * A quantity read out of an answer: 0.75, 3/4 and 75 percent all become 0.75.
 *
 * Decimal points, signs, brackets and powers matter in mathematics, so the text
 * normalizer used for words (which strips punctuation) cannot be used here: it
 * turned "0.5" into "0 5" and made every pair of decimals look different.
 */
function parseQuantity(value: string): { number: number; percent: boolean } | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const percent = /%|percent/i.test(trimmed);
  const stripped = trimmed
    .replace(/%|percent/gi, "")
    .replace(/,/g, "")
    .replace(/[^0-9a-zA-Z.+\-*/^() ]/g, " ")
    .trim();
  if (stripped.length === 0) return null;
  try {
    const number = evaluateExpression(stripped, {});
    return Number.isFinite(number) ? { number, percent } : null;
  } catch {
    return null;
  }
}

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(0.0001, Math.abs(b) * 0.001);
}

/**
 * Numbers compare numerically, expressions compare by value, and everything
 * else compares as normalized text. "3/4", "0.75" and "75 percent" are one
 * answer; "0.5" and "0.55" are not.
 */
export function answersMatch(given: string, expected: string): boolean {
  if (given.trim().length === 0 || expected.trim().length === 0) return false;
  const a = normalizeAnswer(given);
  const b = normalizeAnswer(expected);
  if (a.length > 0 && a === b) return true;

  const left = parseQuantity(given);
  const right = parseQuantity(expected);
  if (left && right) {
    if (left.percent && !right.percent && sameNumber(left.number / 100, right.number)) return true;
    if (!left.percent && right.percent && sameNumber(left.number, right.number / 100)) return true;
    return sameNumber(left.number, right.number);
  }
  return false;
}

function textOf(options: Array<{ id: string; text: string }>, id: string | undefined): string {
  if (!id) return "";
  return options.find((option) => option.id === id)?.text ?? id;
}

function mismatch(
  id: string,
  given: string,
  expected: string,
  feedback: string,
  extra: { hint?: string; misconception?: string } = {},
): ItemEvaluation {
  return {
    id,
    state: "incorrect",
    correct: false,
    given,
    expected,
    feedback,
    ...extra,
  };
}

function accepted(
  id: string,
  given: string,
  expected: string,
  feedback: string,
  partial = false,
): ItemEvaluation {
  return {
    id,
    state: partial ? "partial" : "correct",
    correct: !partial,
    given,
    expected,
    feedback,
  };
}

function unanswered(id: string, expected: string, hint?: string): ItemEvaluation {
  return {
    id,
    state: "incomplete",
    correct: false,
    given: "",
    expected,
    feedback: "This one is still empty.",
    ...(hint ? { hint } : {}),
  };
}

function clarification(id: string, given: string, feedback: string): ItemEvaluation {
  return {
    id,
    state: "needs_clarification",
    correct: false,
    given,
    expected: "",
    feedback,
  };
}

function summarise(items: ItemEvaluation[]): string {
  const correct = items.filter((item) => item.state === "correct").length;
  const partial = items.filter((item) => item.state === "partial").length;
  const empty = items.filter((item) => item.state === "incomplete").length;
  const unclear = items.filter((item) => item.state === "needs_clarification").length;
  const total = items.length;
  if (unclear > 0) return `${unclear} answer${unclear === 1 ? "" : "s"} could not be read. Check the instruction and try again.`;
  if (empty === total) return "Nothing is filled in yet. Start with the first one.";
  if (correct === total) {
    return partial === 0 ? `All ${total} right.` : `All ${total} right, with ${partial} answered in a different but valid way.`;
  }
  if (correct === 0 && partial === 0) return `Not yet: 0 of ${total} right. Let's look at the first mistake together.`;
  return `${correct + partial} of ${total} right${empty > 0 ? `, ${empty} still empty` : ""}.`;
}

/** Every wrong item that names a misconception, grouped for the teacher. */
function collectMisconceptions(items: ItemEvaluation[], concept: string): ActivityMisconception[] {
  const hits = new Map<string, string[]>();
  for (const item of items) {
    if (item.state === "correct" || !item.misconception) continue;
    const list = hits.get(item.misconception) ?? [];
    list.push(item.expected);
    hits.set(item.misconception, list);
  }
  const out: ActivityMisconception[] = [];
  for (const [summary, expected] of hits) {
    out.push({
      summary,
      concepts: [concept, ...expected.slice(0, 2)],
    });
  }
  return out;
}

function chooseNextAction(
  state: AnswerState,
  points: number,
  total: number,
  difficulty: Difficulty,
  attempt: number,
): ActivityEvaluation["nextAction"] {
  if (state === "correct") return difficulty === "stretch" ? "next_activity" : "harder";
  if (state === "incomplete" || state === "needs_clarification") return "retry";
  const ratio = total === 0 ? 0 : points / total;
  if (ratio >= 0.6) return "retry";
  if (attempt >= 2) return difficulty === "foundation" ? "reteach" : "easier";
  return "reteach";
}

export interface EvaluateOptions {
  /** How many times this activity has been submitted (1-based for the first). */
  attempt?: number;
}

/** Grade a submission against the spec. Pure: same input, same output. */
export function evaluateActivity(
  spec: ActivitySpec,
  submission: ActivitySubmission,
  options: EvaluateOptions = {},
): ActivityEvaluation {
  const attempt = Math.max(1, options.attempt ?? 1);
  const items: ItemEvaluation[] = [];

  switch (spec.kind) {
    case "matching": {
      const matches = submission.matches ?? {};
      const used = new Map<string, string[]>();
      for (const [leftId, rightId] of Object.entries(matches)) {
        if (!rightId) continue;
        const list = used.get(rightId) ?? [];
        list.push(leftId);
        used.set(rightId, list);
      }
      for (const prompt of spec.left) {
        const accepts = spec.answers[prompt.id] ?? [];
        const expected = accepts.map((id) => textOf(spec.right, id)).join(" or ");
        const givenId = matches[prompt.id] ?? "";
        if (!givenId) {
          items.push(unanswered(prompt.id, expected));
          continue;
        }
        const given = textOf(spec.right, givenId);
        const known = spec.right.some((option) => option.id === givenId);
        if (!known && !accepts.some((id) => answersMatch(givenId, id) || answersMatch(givenId, textOf(spec.right, id)))) {
          // A typed answer is fine, an unknown id is not.
          const typedRight = spec.right.find((option) => answersMatch(givenId, option.text));
          if (!typedRight) {
            items.push(
              clarification(
                prompt.id,
                givenId,
                `That answer is not part of this activity. Pick one from the column.`,
              ),
            );
            continue;
          }
        }
        const shared = (used.get(givenId) ?? []).length > 1;
        if (shared && !spec.allowManyToOne) {
          items.push(
            clarification(
              prompt.id,
              given,
              `"${given}" is already used for another prompt. Each answer belongs to one prompt here.`,
            ),
          );
          continue;
        }
        const ok =
          accepts.includes(givenId) ||
          accepts.some((id) => answersMatch(givenId, textOf(spec.right, id))) ||
          accepts.some((id) => answersMatch(given, textOf(spec.right, id)));
        items.push(
          ok
            ? accepted(
                prompt.id,
                given,
                expected,
                `Yes: "${prompt.text}" goes with "${expected}".`,
              )
            : mismatch(
                prompt.id,
                given,
                expected,
                `${WRONG_PREFIX} "${prompt.text}" belongs with "${expected}", not "${given}".`,
                { misconception: `Confuses "${prompt.text}" with another idea in this set.` },
              ),
        );
      }
      break;
    }

    case "cells": {
      const answers = submission.cells ?? {};
      for (const cell of spec.cells) {
        const expected = cell.accepts.map((id) => textOf(spec.options, id)).join(" or ");
        const givenId = answers[cell.id] ?? "";
        if (!givenId) {
          items.push(unanswered(cell.id, expected, cell.hint));
          continue;
        }
        const given = textOf(spec.options, givenId);
        const ok =
          cell.accepts.includes(givenId) ||
          cell.accepts.some((id) => answersMatch(givenId, textOf(spec.options, id))) ||
          (cell.acceptsText ?? []).some((accept) => answersMatch(givenId, accept)) ||
          (cell.acceptsText ?? []).some((accept) => answersMatch(given, accept));
        items.push(
          ok
            ? accepted(cell.id, given, expected, `Yes: "${expected}" completes that cell.`)
            : mismatch(
                cell.id,
                given,
                expected,
                `${WRONG_PREFIX} The ${cell.label.toLowerCase()} needs "${expected}". You placed "${given}".`,
                {
                  ...(cell.misconception ? { misconception: cell.misconception } : {}),
                  ...(cell.hint ? { hint: cell.hint } : {}),
                },
              ),
        );
      }
      break;
    }

    case "label_diagram": {
      const labels = submission.labels ?? {};
      for (const region of spec.regions) {
        const expected = region.accepts
          .map((id) => spec.labels.find((label) => label.id === id)?.text ?? id)
          .join(" or ");
        const givenId = labels[region.id] ?? "";
        if (!givenId) {
          items.push(unanswered(region.id, expected, region.hint));
          continue;
        }
        const given = spec.labels.find((label) => label.id === givenId)?.text ?? givenId;
        const usedLabels = Object.entries(labels).filter(([, value]) => value === givenId);
        if (usedLabels.length > 1) {
          items.push(
            clarification(
              region.id,
              given,
              `The label "${given}" is already on another part. Each label belongs to one part.`,
            ),
          );
          continue;
        }
        const ok =
          region.accepts.includes(givenId) ||
          region.accepts.some((id) => answersMatch(givenId, id)) ||
          (region.acceptsText ?? []).some((accept) => answersMatch(givenId, accept)) ||
          (region.acceptsText ?? []).some((accept) => answersMatch(given, accept));
        items.push(
          ok
            ? accepted(region.id, given, expected, `Yes: that part is the ${expected.toLowerCase()}.`)
            : mismatch(
                region.id,
                given,
                expected,
                `${WRONG_PREFIX} That part is the ${expected.toLowerCase()}, not the ${given.toLowerCase()}.`,
                {
                  ...(region.misconception ? { misconception: region.misconception } : {}),
                  ...(region.hint ? { hint: region.hint } : {}),
                },
              ),
        );
      }
      break;
    }

    case "ordering": {
      const order = submission.order ?? [];
      const tolerant = spec.tolerantAdjacent ?? [];
      const position = (id: string) => order.indexOf(id);
      for (let index = 0; index < spec.items.length; index += 1) {
        const expectedItem = spec.items[index]!;
        const givenId = order[index] ?? "";
        if (!givenId) {
          items.push(unanswered(expectedItem.id, expectedItem.text));
          continue;
        }
        const givenItem = spec.items.find((item) => item.id === givenId);
        const allowedSwap = tolerant.some(
          (pair) =>
            (pair[0] === expectedItem.id && pair[1] === givenId) ||
            (pair[1] === expectedItem.id && pair[0] === givenId),
        );
        // Positional credit: the right item counted from the front and the back,
        // so one early mistake does not zero the whole sequence.
        const distance = Math.abs(position(expectedItem.id) - index);
        const ok = givenId === expectedItem.id || allowedSwap;
        const near = !ok && distance === 1;
        items.push(
          ok
            ? accepted(expectedItem.id, givenItem?.text ?? givenId, expectedItem.text, `Step ${index + 1} is right.`)
            : near
              ? accepted(
                  expectedItem.id,
                  givenItem?.text ?? givenId,
                  expectedItem.text,
                  `Almost: step ${index + 1} should be "${expectedItem.text}", but it is one place away.`,
                  true,
                )
              : mismatch(
                  expectedItem.id,
                  givenItem?.text ?? givenId,
                  expectedItem.text,
                  `${WRONG_PREFIX} Step ${index + 1} is "${expectedItem.text}".`,
                  { misconception: "The order of the steps is not yet settled." },
                ),
        );
      }
      break;
    }

    case "categorize": {
      const groups = submission.groups ?? {};
      const categoryText = (id: string) => textOf(spec.categories, id);
      for (const item of spec.items) {
        const accepts = spec.answers[item.id] ?? [];
        const expected = accepts.map(categoryText).join(" or ");
        const givenId = groups[item.id] ?? "";
        if (!givenId) {
          items.push(unanswered(item.id, expected));
          continue;
        }
        const ok = accepts.includes(givenId) || accepts.some((id) => answersMatch(givenId, categoryText(id)));
        items.push(
          ok
            ? accepted(item.id, categoryText(givenId), expected, `Yes: "${item.text}" is ${expected.toLowerCase()}.`)
            : mismatch(
                item.id,
                categoryText(givenId),
                expected,
                `${WRONG_PREFIX} "${item.text}" goes in "${expected}", not "${categoryText(givenId)}".`,
                { misconception: `Places "${item.text}" in the wrong group.` },
              ),
        );
      }
      break;
    }
  }

  const gradable = items.filter((item) => item.state !== "needs_clarification");
  const graded = gradable.filter((item) => item.state !== "incomplete");
  const points = items.reduce((sum, item) => sum + (item.state === "correct" ? 1 : item.state === "partial" ? 0.5 : 0), 0);
  const total = items.length;
  const percent = total === 0 ? 0 : Math.round((points / total) * 100);

  let state: AnswerState;
  if (items.some((item) => item.state === "needs_clarification")) state = "needs_clarification";
  else if (graded.length < total) state = "incomplete";
  else if (points >= total) state = "correct";
  else if (points > 0) state = "partial";
  else state = "incorrect";

  return {
    activityId: spec.id,
    state,
    points,
    total,
    percent,
    items,
    summary: summarise(items),
    misconceptions: collectMisconceptions(items, spec.concept),
    nextAction: chooseNextAction(state, points, total, spec.difficulty, attempt),
    submitted: graded.length === total,
  };
}

/** The next hint to show: the ladder in order, then the item under the cursor. */
export function nextHint(spec: ActivitySpec, hintsShown: number, evaluation?: ActivityEvaluation): string {
  const firstWrong = evaluation?.items.find(
    (item) => item.hint && item.state !== "correct" && item.state !== "incomplete",
  );
  if (firstWrong?.hint && hintsShown > 0) return firstWrong.hint;
  return spec.hints[Math.min(hintsShown, spec.hints.length - 1)] ?? spec.hints[0] ?? "";
}

/** Difficulty moves on evidence, never on speed. */
export function adaptDifficulty(
  current: Difficulty,
  history: ReadonlyArray<{ state: AnswerState; percent: number }>,
): { difficulty: Difficulty; reason: string } {
  const last = history.slice(-2);
  const strong = last.length === 2 && last.every((entry) => entry.state === "correct" && entry.percent === 100);
  const struggling = last.length >= 2 && last.every((entry) => entry.percent < 50);
  if (strong) {
    if (current === "foundation") return { difficulty: "core", reason: "Two clean attempts in a row." };
    if (current === "core") return { difficulty: "stretch", reason: "Two clean attempts in a row." };
    return { difficulty: "stretch", reason: "Already at the hardest level for this activity." };
  }
  if (struggling) {
    if (current === "stretch") return { difficulty: "core", reason: "Two attempts below half; fewer moving parts." };
    if (current === "core") return { difficulty: "foundation", reason: "Two attempts below half; back to the basics." };
    return { difficulty: "foundation", reason: "Staying on the basics until it clicks." };
  }
  return { difficulty: current, reason: "Not enough evidence to move yet." };
}

// ---------------------------------------------------------------------------
// Follow-up actions
// ---------------------------------------------------------------------------

export const FOLLOW_UP_ACTIONS = [
  "explain_again",
  "hint",
  "example",
  "why_wrong",
  "teach_differently",
  "try_again",
  "easier",
  "harder",
  "another",
  "show_solution",
  "continue",
] as const;
export type FollowUpAction = (typeof FOLLOW_UP_ACTIONS)[number];

export interface FollowUp {
  id: FollowUpAction;
  label: string;
  /**
   * "local" actions are handled by the activity surface itself (redraw the
   * board, reveal the mapping, generate another activity). "tutor" actions are
   * sent to the real teaching pipeline, so the explanation is a new teaching
   * move rather than a different paragraph on the same card.
   */
  handledBy: "local" | "tutor";
  /** The instruction the tutor receives. Empty for local actions. */
  tutorInstruction: string;
}

/** The learner's next step, chosen from the evidence rather than always shown. */
export function followUps(spec: ActivitySpec, evaluation: ActivityEvaluation): FollowUp[] {
  const missed = evaluation.items.filter((item) => item.state !== "correct");
  const firstMiss = missed[0];
  const missedList = missed
    .slice(0, 3)
    .map((item) => `${item.given || "(empty)"} instead of ${item.expected || "?"}`)
    .join("; ");
  const context = `Activity "${spec.title}" on ${spec.concept}. Score ${evaluation.points}/${evaluation.total}.`;
  const list: FollowUp[] = [];

  if (evaluation.state !== "correct") {
    list.push({
      id: "explain_again",
      label: "Explain again",
      handledBy: "tutor",
      tutorInstruction: `${context} I did not get it. Explain ${spec.concept} again from a different angle - do not repeat your previous wording.`,
    });
    list.push({
      id: "hint",
      label: "Give me a hint",
      handledBy: "local",
      tutorInstruction: "",
    });
    list.push({
      id: "why_wrong",
      label: "Why is this wrong?",
      handledBy: "tutor",
      tutorInstruction: `${context} The mistakes were: ${missedList}. Explain the reasoning behind the right answer for the first one without giving away the rest.`,
    });
    list.push({
      id: "teach_differently",
      label: "Teach me differently",
      handledBy: "tutor",
      tutorInstruction: `${context} I need a different representation of ${spec.concept}: a picture, a real-world example, or a step-by-step walkthrough - pick whichever fits and draw it on the board.`,
    });
    list.push({
      id: "try_again",
      label: "Try again",
      handledBy: "local",
      tutorInstruction: "",
    });
    if (spec.difficulty !== "foundation") {
      list.push({
        id: "easier",
        label: "Make it easier",
        handledBy: "local",
        tutorInstruction: "",
      });
    }
  } else {
    list.push({
      id: "harder",
      label: "Make it harder",
      handledBy: "local",
      tutorInstruction: "",
    });
    list.push({
      id: "another",
      label: "Another question",
      handledBy: "local",
      tutorInstruction: "",
    });
  }

  if (firstMiss || evaluation.state === "correct") {
    list.push({
      id: "show_solution",
      label: "Show the solution",
      handledBy: "local",
      tutorInstruction: "",
    });
  }
  list.push({
    id: "example",
    label: "Show an example",
    handledBy: "tutor",
    tutorInstruction: `${context} Show one worked example of ${spec.concept} on the board before I try again.`,
  });
  list.push({
    id: "continue",
    label: "Continue learning",
    handledBy: "tutor",
    tutorInstruction: `${context} Move the lesson on from ${spec.concept}. Use what I just showed.`,
  });

  return list;
}

/** A plain-language solution the board may reveal, one line per target. */
export function revealSolution(spec: ActivitySpec): Array<{ id: string; text: string }> {
  const labelOf = (
    list: Array<{ id: string; text: string }>,
    id: string,
  ): string => list.find((entry) => entry.id === id)?.text ?? id;

  switch (spec.kind) {
    case "matching":
      return spec.left.map((prompt) => ({
        id: prompt.id,
        text: `${prompt.text} -> ${(spec.answers[prompt.id] ?? [])
          .map((id) => labelOf(spec.right, id))
          .join(" or ")}`,
      }));
    case "cells":
      return spec.cells.map((cell) => ({
        id: cell.id,
        text: `${cell.label}: ${cell.accepts.map((id) => labelOf(spec.options, id)).join(" or ")}`,
      }));
    case "label_diagram":
      return spec.regions.map((region) => ({
        id: region.id,
        text: `${region.label}: ${region.accepts.map((id) => labelOf(spec.labels, id)).join(" or ")}`,
      }));
    case "ordering":
      return spec.items.map((item, index) => ({ id: item.id, text: `${index + 1}. ${item.text}` }));
    case "categorize":
      return spec.items.map((item) => ({
        id: item.id,
        text: `${item.text} -> ${(spec.answers[item.id] ?? [])
          .map((id) => labelOf(spec.categories, id))
          .join(" or ")}`,
      }));
  }
}
