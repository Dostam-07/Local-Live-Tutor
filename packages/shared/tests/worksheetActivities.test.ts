/**
 * Worksheet activity extraction (Phase 20).
 *
 * The rule under test: every numbered question on a sheet ends up in the
 * coverage ledger with a status. Interactive ones become real specs with the
 * sheet's own wording; the rest state why they could not be rebuilt.
 */
import { describe, expect, it } from "vitest";

import { evaluateActivity, followUps } from "../src/activityEvaluation.js";
import { validateActivitySpec } from "../src/activity.js";
import {
  detectWorksheetKind,
  extractWorksheetActivities,
  extractWorksheetActivity,
  type WorksheetActivityDraft,
} from "../src/worksheetActivities.js";

const draft = (over: Partial<WorksheetActivityDraft>): WorksheetActivityDraft => ({
  id: "a1",
  title: "Activity 1",
  content: "",
  ...over,
});

describe("worksheet detection", () => {
  it("recognises the interactive formats from the sheet's own words", () => {
    expect(detectWorksheetKind(draft({ title: "Match column A with column B" }))).toBe("matching");
    expect(detectWorksheetKind(draft({ title: "Label the diagram of the leaf" }))).toBe("label_diagram");
    expect(detectWorksheetKind(draft({ title: "Put the stages in order" }))).toBe("ordering");
    expect(detectWorksheetKind(draft({ title: "Sort these into groups" }))).toBe("categorize");
    expect(detectWorksheetKind(draft({ title: "Fill in the blanks" }))).toBe("cells");
    expect(detectWorksheetKind(draft({ title: "Write a paragraph" }))).toBe("other");
  });
});

describe("matching worksheets", () => {
  const matching = draft({
    id: "q3",
    title: "Match the following",
    pageNumber: 2,
    content: ["France - Paris", "Japan - Tokyo", "Egypt - Cairo", "Kenya - Nairobi"].join("\n"),
  });

  it("rebuilds the sheet's pairs as a graded activity", () => {
    const { spec, coverage } = extractWorksheetActivity(matching);
    expect(coverage.extraction).toBe("interactive");
    expect(spec?.kind).toBe("matching");
    expect(spec && validateActivitySpec(spec)).toEqual([]);
    expect(spec?.source?.page).toBe(2);
    const result = evaluateActivity(spec!, {
      matches: { l1: "r1", l2: "r2", l3: "r3", l4: "r4" },
    });
    expect(result.state).toBe("correct");
    expect(followUps(spec!, result).map((action) => action.id)).toContain("harder");
  });

  it("reads arrows, colons and pipes as the same relationship", () => {
    const mixed = draft({
      id: "q4",
      title: "Match column A with column B",
      content: ["Cell wall -> Support", "Nucleus: Instructions", "Vacuole | Water store"].join("\n"),
    });
    const { spec, coverage } = extractWorksheetActivity(mixed);
    expect(coverage.extraction).toBe("interactive");
    expect(spec?.kind).toBe("matching");
  });
});

describe("fill-in worksheets", () => {
  it("keeps the passage and turns each blank into a cell", () => {
    const cells = draft({
      id: "q5",
      title: "Fill in the blanks",
      content: "Water freezes at ____ degrees and boils at ____ degrees.\nzero, one hundred, fifty",
    });
    const { spec, coverage } = extractWorksheetActivity(cells);
    expect(coverage.extraction).toBe("interactive");
    expect(spec?.kind).toBe("cells");
    const result = evaluateActivity(spec!, { cells: { c1: "zero", c2: "one hundred" } });
    expect(result.items[0]!.state).toBe("correct");
    expect(followUps(spec!, result)).not.toHaveLength(0);
  });
});

describe("ordering worksheets", () => {
  it("rebuilds a numbered list as a sequence", () => {
    const ordering = draft({
      id: "q6",
      title: "Put the water cycle in order",
      content: ["1. Evaporation", "2. Condensation", "3. Precipitation", "4. Collection"].join("\n"),
    });
    const { spec, coverage } = extractWorksheetActivity(ordering);
    expect(coverage.extraction).toBe("interactive");
    expect(spec?.kind).toBe("ordering");
  });
});

describe("honest limitations", () => {
  it("lists a diagram question rather than guessing positions", () => {
    const diagram = draft({ id: "q7", title: "Label the diagram of the heart" });
    const { spec, coverage } = extractWorksheetActivity(diagram);
    expect(spec).toBeNull();
    expect(coverage.extraction).toBe("unsupported");
    expect(coverage.limitation).toContain("no extractable drawing");
  });

  it("refuses to grade a sorting question with no answer key", () => {
    const sorting = draft({
      id: "q8",
      title: "Sort these into groups",
      content: "Groups: renewable, non-renewable\nsolar, coal, wind, oil",
    });
    const { spec, coverage } = extractWorksheetActivity(sorting);
    expect(spec).toBeNull();
    expect(coverage.limitation).toContain("answer key");
  });

  it("keeps written questions as written activities", () => {
    const written = draft({ id: "q9", title: "Explain why the leaf is green" });
    const { spec, coverage } = extractWorksheetActivity(written);
    expect(spec).toBeNull();
    expect(coverage.extraction).toBe("unsupported");
    expect(coverage.limitation).toContain("not one of the interactive formats");
  });

  it("accounts for every question on the sheet", () => {
    const drafts: WorksheetActivityDraft[] = [
      draft({
        id: "1",
        title: "Match the following",
        content: "Alpha - Beta\nGamma - Delta\nEpsilon - Zeta",
      }),
      draft({ id: "2", title: "Fill in the blanks", content: "The ____ is hot.\nsun, moon" }),
      draft({ id: "3", title: "Explain your answer" }),
    ];
    const { activities, coverage } = extractWorksheetActivities(drafts);
    expect(coverage).toHaveLength(3);
    expect(activities).toHaveLength(2);
    expect(coverage.map((row) => row.extraction)).toEqual(["interactive", "interactive", "unsupported"]);
    expect(coverage[2]!.limitation).toBeTruthy();
  });
});
