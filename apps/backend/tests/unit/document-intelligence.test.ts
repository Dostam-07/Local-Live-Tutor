/**
 * Phase 2 document intelligence: page-aware extraction, question segmentation,
 * structured blocks and the per-session cache. Real fixtures, no mocks.
 */
import fs from "node:fs";
import { mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { extractPdfText } from "../../src/services/documents/pdfText.js";
import { splitActivities } from "../../src/services/documents/activitySplitter.js";
import { processDocument } from "../../src/services/documents/documentProcessor.js";
import { buildStructuredDocument } from "../../src/services/documents/structuredDocument.js";
import { DocumentCache } from "../../src/services/documents/documentCache.js";

const FIXTURES = resolve(__dirname, "../fixtures/documents");
const fixture = (name: string) => fs.readFileSync(join(FIXTURES, name));

describe("PDF page extraction", () => {
  it("returns each page separately with its own text", () => {
    const pdf = extractPdfText(fixture("worksheet-20.pdf"));
    expect(pdf.pages).toHaveLength(4);
    expect(pdf.pages[0]?.text).toContain("Page 1");
    expect(pdf.pages[1]?.text).toContain("Page 2");
    expect(pdf.pages[3]?.text).toContain("18.");
    expect(pdf.scanned).toBe(false);
  });

  it("flags an image-only PDF as scanned and exposes the page image", () => {
    const pdf = extractPdfText(fixture("scanned-no-text.pdf"));
    expect(pdf.text.trim()).toHaveLength(0);
    expect(pdf.scanned).toBe(true);
    expect(pdf.images.length).toBeGreaterThanOrEqual(1);
    expect(pdf.images[0]?.mime).toBe("image/png");
    expect(pdf.images[0]?.page).toBe(1);
  });

  it("does not treat decimals or dates as question markers", () => {
    const pdf = extractPdfText(fixture("worksheet-5.pdf"));
    const drafts = splitActivities(pdf.pages.map((page) => ({ number: page.number, text: page.text })));
    expect(drafts).toHaveLength(5);
    expect(drafts.every((draft) => draft.marker.length > 0)).toBe(true);
  });
});

describe("activity segmentation", () => {
  it("splits a 20-question worksheet into 20 page-referenced activities", () => {
    const pdf = extractPdfText(fixture("worksheet-20.pdf"));
    const drafts = splitActivities(pdf.pages.map((page) => ({ number: page.number, text: page.text })));
    expect(drafts).toHaveLength(20);
    expect(drafts[0]?.pageNumber).toBe(1);
    expect(drafts[19]?.pageNumber).toBe(4);
    expect(drafts[0]?.title).toContain("Calculate");
    expect(drafts[19]?.content.length).toBeGreaterThan(30);
  });

  it("returns no drafts for prose without markers", () => {
    expect(
      splitActivities([
        { number: 1, text: "Water moves between the ocean and the atmosphere in a continuous cycle." },
      ]),
    ).toEqual([]);
  });
});

describe("structured document", () => {
  it("builds question-group blocks with activity ids", async () => {
    const doc = await processDocument(fixture("worksheet-20.pdf"), "worksheet-20.pdf", "application/pdf");
    expect(doc.structured).toBeDefined();
    const structured = doc.structured!;
    expect(structured.activities).toHaveLength(20);
    const groups = structured.blocks.filter((block) => block.kind === "question_group");
    expect(groups).toHaveLength(20);
    expect(groups[0]?.activityId).toBe(structured.activities[0]?.id);
    expect(groups[0]?.page).toBe(1);
    expect(structured.sections.length).toBeGreaterThanOrEqual(1);
  });

  it("keeps only real diagram shapes as slide figures", async () => {
    const doc = await processDocument(
      fixture("lesson-with-diagram.pptx"),
      "lesson-with-diagram.pptx",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );
    expect(doc.pages).toHaveLength(3);
    expect(doc.structured?.figures).toHaveLength(1);
    expect(doc.structured?.figures[0]?.slide).toBe(2);
    expect(doc.structured?.figures[0]?.description).toContain("ellipse");
  });

  it("detects tables without inventing them", () => {
    const structured = buildStructuredDocument({
      id: "d1",
      fileType: "pdf",
      title: "Table test",
      topics: [],
      pages: [
        {
          number: 1,
          text: "Results\nName | Value\nMass | 12 g\nVolume | 4 ml\n",
        },
      ],
      activities: [],
      extractedAt: new Date().toISOString(),
    });
    const table = structured.blocks.find((block) => block.kind === "table");
    expect(table).toBeDefined();
    expect(table?.rows).toHaveLength(3);
  });
});

describe("structured document cache", () => {
  const dir = mkdtempSync(join(tmpdir(), "llt-doccache-"));
  const cache = new DocumentCache(dir);

  afterAll(() => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Best effort.
    }
  });

  it("round-trips a document and ignores it when the source changes", async () => {
    const source = join(dir, "source.pdf");
    writeFileSync(source, fixture("worksheet-5.pdf"));
    const doc = await processDocument(fixture("worksheet-5.pdf"), "worksheet-5.pdf", "application/pdf");
    cache.save("s1", doc.structured!, source);

    const loaded = cache.load("s1", source);
    expect(loaded?.activities).toHaveLength(5);

    // Touch the file: size/mtime guard must reject the stale cache.
    const future = new Date(Date.now() + 5_000);
    utimesSync(source, future, future);
    expect(cache.load("s1", source)).toBeUndefined();
  });

  it("returns undefined when nothing was cached", () => {
    expect(cache.load("missing")).toBeUndefined();
  });
});
