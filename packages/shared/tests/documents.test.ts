import { describe, expect, it } from "vitest";

import {
  buildDocumentBrief,
  summarizeStructuredDocument,
  type StructuredDocument,
} from "../src/documents.js";

const document: StructuredDocument = {
  id: "doc-1",
  title: "Fractions Worksheet",
  fileType: "pdf",
  subject: "math",
  gradeLevel: "grade_5",
  topics: ["fractions"],
  pageCount: 4,
  wordCount: 400,
  sections: [
    { id: "s1", title: "Adding fractions", level: 1, page: 1, blockIds: ["b1"] },
    { id: "s2", title: "Word problems", level: 1, page: 3, blockIds: ["b2"] },
  ],
  blocks: [
    { id: "b1", kind: "question_group", page: 1, text: "1. 2/3 + 1/4", activityId: "a1" },
    { id: "b2", kind: "question_group", page: 3, text: "14. Sam eats 2/5", activityId: "a2" },
    { id: "b3", kind: "table", page: 2, text: "| a | b |", rows: [["a", "b"]] },
  ],
  figures: [
    { id: "f1", page: 2, kind: "diagram", description: "Fraction bar split into four", confidence: 0.6 },
  ],
  activities: [
    {
      id: "a1",
      type: "calculation",
      title: "Add fractions",
      description: "2/3 + 1/4",
      content: "1. 2/3 + 1/4",
      order: 0,
      pageNumber: 1,
      completed: false,
      attempts: [],
    },
    {
      id: "a2",
      type: "question",
      title: "Word problem",
      description: "Sam eats 2/5",
      content: "14. Sam eats 2/5",
      order: 1,
      pageNumber: 3,
      completed: false,
      attempts: [],
    },
  ],
  warnings: ["one image used an unsupported codec"],
  extractedAt: new Date().toISOString(),
};

describe("structured document summary", () => {
  it("counts every block kind and activity", () => {
    const summary = summarizeStructuredDocument(document);
    expect(summary.pageCount).toBe(4);
    expect(summary.sectionCount).toBe(2);
    expect(summary.figureCount).toBe(1);
    expect(summary.blockCount).toBe(3);
    expect(summary.activityCount).toBe(2);
    expect(summary.fileType).toBe("pdf");
  });

  it("renders a brief with page ranges and figures but no full text", () => {
    const brief = buildDocumentBrief(document);
    expect(brief).toContain("Fractions Worksheet");
    expect(brief).toContain("Adding fractions");
    expect(brief).toContain("p1");
    expect(brief).toContain("Fraction bar split into four");
    expect(brief).toContain("Activities: 2");
    expect(brief).not.toContain("Sam eats 2/5");
  });

  it("truncates at the character budget and says so", () => {
    const brief = buildDocumentBrief(document, 120);
    expect(brief.length).toBeLessThanOrEqual(120);
    expect(brief.endsWith("...")).toBe(true);
  });
});
