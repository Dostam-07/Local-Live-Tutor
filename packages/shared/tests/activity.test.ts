import { describe, expect, it } from "vitest";

import {
  ACTIVITY_KINDS,
  validateActivitySpec,
  type ActivitySpec,
  type CellsActivity,
  type CategorizeActivity,
  type LabelDiagramActivity,
  type MatchingActivity,
  type OrderingActivity,
} from "../src/activity.js";
import {
  adaptDifficulty,
  answersMatch,
  evaluateActivity,
  followUps,
  nextHint,
  revealSolution,
} from "../src/activityEvaluation.js";
import {
  authorActivity,
  authorLabelActivity,
  bankEntryFor,
  planActivity,
} from "../src/activityAuthoring.js";

const base = {
  id: "act-1",
  concept: "fractions",
  subject: "math",
  objective: "Match a fraction to its decimal.",
  instructions: "Match each fraction.",
  difficulty: "core" as const,
  hints: ["Divide the top by the bottom.", "Half is 0.5."],
  explanation: "A fraction is a division.",
  estimatedMinutes: 3,
};

const matching: MatchingActivity = {
  ...base,
  kind: "matching",
  title: "Match fractions",
  left: [
    { id: "l1", text: "1/2" },
    { id: "l2", text: "1/4" },
    { id: "l3", text: "3/4" },
  ],
  right: [
    { id: "r1", text: "0.5" },
    { id: "r2", text: "0.25" },
    { id: "r3", text: "0.75" },
    { id: "d1", text: "1.5", distractor: true },
  ],
  answers: { l1: ["r1"], l2: ["r2"], l3: ["r3"] },
};

const cells: CellsActivity = {
  ...base,
  kind: "cells",
  title: "Fill the cells",
  template: "3/4 is {{c1}} as a decimal and {{c2}} percent.",
  cells: [
    { id: "c1", label: "decimal", accepts: ["o1"], acceptsText: ["0.75"] },
    { id: "c2", label: "percent", accepts: ["o2"], acceptsText: ["75"] },
  ],
  options: [
    { id: "o1", text: "0.75" },
    { id: "o2", text: "75" },
    { id: "dx1", text: "0.075", distractor: true },
  ],
};

const ordering: OrderingActivity = {
  ...base,
  kind: "ordering",
  title: "Order the steps",
  items: [
    { id: "s1", text: "Divide the top by the bottom." },
    { id: "s2", text: "Read the decimal." },
    { id: "s3", text: "Multiply by 100 for a percent." },
    { id: "s4", text: "Check the answer is reasonable." },
  ],
};

const categorize: CategorizeActivity = {
  ...base,
  kind: "categorize",
  title: "Sort the fractions",
  categories: [
    { id: "g1", text: "Less than a half" },
    { id: "g2", text: "More than a half" },
  ],
  items: [
    { id: "i1", text: "1/4" },
    { id: "i2", text: "3/4" },
    { id: "i3", text: "2/5" },
  ],
  answers: { i1: ["g1"], i2: ["g2"], i3: ["g1"] },
};

const label: LabelDiagramActivity = {
  ...base,
  kind: "label_diagram",
  title: "Label the cell",
  viewBox: [1000, 700],
  shapes: [{ type: "rect", x: 0, y: 0, w: 100, h: 100 }],
  labels: [
    { id: "lb1", text: "Nucleus" },
    { id: "lb2", text: "Vacuole" },
  ],
  regions: [
    { id: "rg1", label: "Round body", accepts: ["lb1"] },
    { id: "rg2", label: "Big space", accepts: ["lb2"] },
  ],
};

describe("activity specification validation", () => {
  it("accepts a well-formed activity of every kind", () => {
    for (const spec of [matching, cells, ordering, categorize, label] as ActivitySpec[]) {
      expect(validateActivitySpec(spec)).toEqual([]);
    }
    expect(ACTIVITY_KINDS).toHaveLength(5);
  });

  it("refuses a matching answer that points at nothing", () => {
    const broken = { ...matching, answers: { ...matching.answers, l2: ["r99"] } };
    expect(validateActivitySpec(broken).map((issue) => issue.code)).toContain("dangling_answer");
  });

  it("refuses a template cell with no definition", () => {
    const broken = { ...cells, template: "One {{c1}} and {{c9}}." };
    expect(validateActivitySpec(broken).map((issue) => issue.code)).toContain("unknown_cell");
  });

  it("refuses two prompts sharing one answer when many-to-one is off", () => {
    const broken = { ...matching, answers: { l1: ["r1"], l2: ["r1"], l3: ["r3"] } };
    expect(validateActivitySpec(broken).map((issue) => issue.code)).toContain("shared_answer");
  });

  it("allows a shared answer when the activity says so", () => {
    const manyToOne = {
      ...matching,
      allowManyToOne: true,
      answers: { l1: ["r1"], l2: ["r1"], l3: ["r3"] },
    };
    expect(validateActivitySpec(manyToOne)).toEqual([]);
  });

  it("refuses an activity with no hints or no instructions", () => {
    expect(validateActivitySpec({ ...matching, hints: [] }).map((i) => i.code)).toContain("no_hints");
    expect(validateActivitySpec({ ...matching, instructions: "  " }).map((i) => i.code)).toContain(
      "missing_instructions",
    );
  });
});

describe("answer comparison", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(answersMatch("Carbon  Dioxide", "carbon dioxide")).toBe(true);
    expect(answersMatch("0.5", "0.5")).toBe(true);
  });

  it("treats equivalent numbers and expressions as the same answer", () => {
    expect(answersMatch("3/4", "0.75")).toBe(true);
    expect(answersMatch("50", "50%")).toBe(true);
    expect(answersMatch("0.5", "0.55")).toBe(false);
  });

  it("does not accept an empty answer for anything", () => {
    expect(answersMatch("", "0.5")).toBe(false);
  });
});

describe("matching evaluation", () => {
  it("marks a fully correct submission correct", () => {
    const result = evaluateActivity(matching, { matches: { l1: "r1", l2: "r2", l3: "r3" } });
    expect(result.state).toBe("correct");
    expect(result.points).toBe(3);
    expect(result.percent).toBe(100);
    expect(result.nextAction).toBe("harder");
    expect(result.items.every((item) => item.state === "correct")).toBe(true);
  });

  it("marks partial work partial and names what is missing", () => {
    const result = evaluateActivity(matching, { matches: { l1: "r1", l2: "r3", l3: "r2" } });
    expect(result.state).toBe("partial");
    expect(result.points).toBe(1);
    const wrong = result.items.find((item) => item.id === "l2")!;
    expect(wrong.expected).toBe("0.25");
    expect(wrong.given).toBe("0.75");
    expect(wrong.feedback).toContain("0.25");
    expect(wrong.misconception).toBeTruthy();
  });

  it("marks an empty submission incomplete, not wrong", () => {
    const result = evaluateActivity(matching, { matches: {} });
    expect(result.state).toBe("incomplete");
    expect(result.points).toBe(0);
    expect(result.submitted).toBe(false);
  });

  it("asks for clarification when one answer is used twice", () => {
    const result = evaluateActivity(matching, { matches: { l1: "r1", l2: "r1", l3: "r3" } });
    expect(result.state).toBe("needs_clarification");
    expect(result.items.filter((item) => item.state === "needs_clarification")).toHaveLength(2);
    expect(result.summary).toContain("could not be read");
  });

  it("accepts a typed answer as well as a chosen one", () => {
    const result = evaluateActivity(matching, { matches: { l1: "0.5", l2: "r2", l3: "0.75" } });
    expect(result.items.find((item) => item.id === "l1")!.state).toBe("correct");
    expect(result.items.find((item) => item.id === "l3")!.state).toBe("correct");
  });

  it("tells the learner when a choice is not part of the activity", () => {
    const result = evaluateActivity(matching, { matches: { l1: "banana", l2: "r2", l3: "r3" } });
    expect(result.items.find((item) => item.id === "l1")!.state).toBe("needs_clarification");
  });
});

describe("cells evaluation", () => {
  it("accepts the option, the canonical text and a typed equivalent", () => {
    const byOption = evaluateActivity(cells, { cells: { c1: "o1", c2: "o2" } });
    expect(byOption.state).toBe("correct");
    const byText = evaluateActivity(cells, { cells: { c1: "3/4", c2: "75 percent" } });
    expect(byText.items[0]!.state).toBe("correct");
    expect(byText.items[1]!.state).toBe("correct");
  });

  it("marks one right cell and one wrong one partial", () => {
    const result = evaluateActivity(cells, { cells: { c1: "o1", c2: "dx1" } });
    expect(result.state).toBe("partial");
    expect(result.items[1]!.feedback).toContain("percent");
  });

  it("leaves an empty cell incomplete", () => {
    const result = evaluateActivity(cells, { cells: { c1: "o1" } });
    expect(result.state).toBe("incomplete");
    expect(result.items[1]!.state).toBe("incomplete");
  });
});

describe("ordering evaluation", () => {
  const order = ordering.items.map((item) => item.id);

  it("marks the correct order correct", () => {
    expect(evaluateActivity(ordering, { order }).state).toBe("correct");
  });

  it("gives half credit for a step one place away", () => {
    const swapped = [order[1]!, order[0]!, order[2]!, order[3]!];
    const result = evaluateActivity(ordering, { order: swapped });
    expect(result.state).toBe("partial");
    expect(result.points).toBeGreaterThan(0);
    expect(result.points).toBeLessThan(4);
  });

  it("explains where a step belongs", () => {
    // Reversing also swaps two neighbours, which is the deliberate half mark;
    // the ends are plainly wrong and must say so.
    const reverse = [...order].reverse();
    const result = evaluateActivity(ordering, { order: reverse });
    expect(result.state).toBe("partial");
    expect(result.items[0]!.feedback).toContain("Step 1");
    expect(result.items[0]!.state).toBe("incorrect");
    // The two middle steps are one place apart: half credit, with a nudge.
    expect(result.items[1]!.state).toBe("partial");
  });
});

describe("categorize and label evaluation", () => {
  it("grades each card on its own", () => {
    const result = evaluateActivity(categorize, { groups: { i1: "g1", i2: "g2", i3: "g2" } });
    expect(result.state).toBe("partial");
    expect(result.points).toBe(2);
    expect(result.items.find((item) => item.id === "i3")!.expected).toBe("Less than a half");
  });

  it("grades a diagram label against its region", () => {
    const swapped = evaluateActivity(label, { labels: { rg1: "lb2", rg2: "lb1" } });
    expect(swapped.items[0]!.state).toBe("incorrect");
    expect(swapped.items[0]!.expected).toBe("Nucleus");
    expect(swapped.state).toBe("incorrect");

    const half = evaluateActivity(label, { labels: { rg1: "lb1", rg2: "lb1" } });
    expect(half.state).toBe("needs_clarification");
  });
});

describe("hints and follow-ups", () => {
  it("walks the hint ladder in order and never jumps to the answer", () => {
    const first = nextHint(matching, 0);
    const second = nextHint(matching, 1);
    expect(first).toBe(matching.hints[0]);
    expect(second).toBe(matching.hints[1]);
    expect(nextHint(matching, 9)).toBe(matching.hints[1]);
  });

  it("offers retry and teaching actions on a wrong answer", () => {
    const evaluation = evaluateActivity(matching, { matches: { l1: "r2", l2: "r3", l3: "r1" } });
    const actions = followUps(matching, evaluation);
    const ids = actions.map((action) => action.id);
    expect(ids).toContain("explain_again");
    expect(ids).toContain("why_wrong");
    expect(ids).toContain("try_again");
    const explain = actions.find((action) => action.id === "explain_again")!;
    expect(explain.handledBy).toBe("tutor");
    expect(explain.tutorInstruction).toContain("fractions");
  });

  it("offers a harder challenge after a clean run", () => {
    const evaluation = evaluateActivity(matching, { matches: { l1: "r1", l2: "r2", l3: "r3" } });
    const ids = followUps(matching, evaluation).map((action) => action.id);
    expect(ids).toContain("harder");
    expect(ids).not.toContain("try_again");
  });

  it("reveals every mapping for the solution panel", () => {
    const solution = revealSolution(categorize);
    expect(solution).toHaveLength(3);
    expect(solution[0]!.text).toContain("Less than a half");
  });
});

describe("difficulty adaptation", () => {
  it("moves up after two clean runs", () => {
    expect(
      adaptDifficulty("core", [
        { state: "correct", percent: 100 },
        { state: "correct", percent: 100 },
      ]).difficulty,
    ).toBe("stretch");
  });

  it("moves down after two weak runs", () => {
    expect(
      adaptDifficulty("stretch", [
        { state: "incorrect", percent: 20 },
        { state: "partial", percent: 40 },
      ]).difficulty,
    ).toBe("core");
  });

  it("does not move on a single result", () => {
    expect(
      adaptDifficulty("core", [{ state: "correct", percent: 100 }]).difficulty,
    ).toBe("core");
  });
});

describe("activity authoring", () => {
  it("finds a curated concept by alias", () => {
    expect(bankEntryFor("Equivalent Fractions")?.key).toBe("fractions");
    expect(bankEntryFor("the plant cell")?.key).toBe("plant cell");
    expect(bankEntryFor("quantum chromodynamics")).toBeUndefined();
  });

  it("returns nothing rather than inventing an activity for an unknown concept", () => {
    expect(authorActivity({ concept: "astrophysics of neutron stars", subject: "science" })).toBeNull();
    expect(planActivity({ concept: "unknown thing", subject: "math" })).toBeNull();
  });

  it("chooses ordering for a process and matching for paired sets", () => {
    expect(planActivity({ concept: "photosynthesis", subject: "science" })?.kind).toBe("ordering");
    expect(planActivity({ concept: "capitals", subject: "geography" })?.kind).toBe("matching");
  });

  it("honours an explicitly requested format", () => {
    const plan = planActivity({
      concept: "fractions",
      subject: "math",
      preferredKind: "categorize",
    });
    expect(plan?.kind).toBe("categorize");
  });

  it("builds a valid activity for every kind it plans", () => {
    for (const concept of ["fractions", "photosynthesis", "parts of speech", "capitals", "angles"]) {
      for (const preferredKind of ["matching", "cells", "ordering", "categorize"] as const) {
        const spec = authorActivity({ concept, preferredKind, difficulty: "core" });
        expect(spec).not.toBeNull();
        expect(validateActivitySpec(spec!)).toEqual([]);
      }
    }
  });

  it("shrinks the item count on foundation and adds distractors on stretch", () => {
    const foundation = authorActivity({
      concept: "capitals",
      preferredKind: "matching",
      difficulty: "foundation",
    }) as MatchingActivity;
    const stretch = authorActivity({
      concept: "capitals",
      preferredKind: "matching",
      difficulty: "stretch",
    }) as MatchingActivity;
    expect(foundation.left.length).toBe(3);
    expect(stretch.left.length).toBe(6);
    expect(stretch.right.some((option) => option.distractor)).toBe(true);
    expect(foundation.right.some((option) => option.distractor)).toBe(false);
  });

  it("keeps the answer mapping independent of the displayed order", () => {
    const a = authorActivity({ concept: "capitals", preferredKind: "matching" }) as MatchingActivity;
    const b = authorActivity({ concept: "capitals", preferredKind: "matching" }) as MatchingActivity;
    expect(b.right.map((option) => option.id)).toEqual(a.right.map((option) => option.id));
    expect(b.answers).toEqual(a.answers);
    const correct = evaluateActivity(a, {
      matches: Object.fromEntries(Object.entries(a.answers).map(([left, right]) => [left, right[0]!])),
    });
    expect(correct.state).toBe("correct");
  });

  it("writes a label-the-diagram activity for the plant cell", () => {
    const spec = authorLabelActivity({ concept: "plant cell", subject: "science" });
    expect(spec).not.toBeNull();
    expect(validateActivitySpec(spec!)).toEqual([]);
    expect(spec!.regions).toHaveLength(5);
    expect(evaluateActivity(spec!, { labels: { wall: "l1", chloro: "l2", vacuole: "l3", nucleus: "l4", mito: "l5" } }).state).toBe(
      "correct",
    );
  });

  it("does not offer a diagram for a concept with no diagram content", () => {
    expect(authorLabelActivity({ concept: "capitals", subject: "geography" })).toBeNull();
  });
});
