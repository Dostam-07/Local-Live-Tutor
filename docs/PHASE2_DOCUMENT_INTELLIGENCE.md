# Phase 2 — Document intelligence v2

Status: **complete** (rule-based path). Date: 2026-12-05.

## Goal

Stop scraping a document as one blob of text. Understand its pages, sections,
question boundaries, tables and figures, and give every extracted activity a
real page reference, so the tutor can say "activity 7 on page 2" and mean it.

## What shipped

### 1. Page-aware PDF extraction (`services/documents/pdfText.ts`)

`extractPdfText` now returns:

```ts
interface PdfExtract {
  text: string;
  pageCount: number;
  pages: PdfPageText[];      // number, text, imageCount
  images: PdfPageImage[];    // page, mime, base64 (bounded)
  scanned: boolean;
  warnings: string[];
}
```

- Walks page objects, resolves `/Contents` streams and `/Resources` → `/XObject`
  image references per page.
- Preserves line breaks (`T*`, `ET`, vertical `Td`/`TD`, small negative `TJ`
  kerning becomes a space) instead of flattening a worksheet into one line.
- Images: JPEG (`/DCTDecode`) pass-through; raw 8-bit `/DeviceGray` and
  `/DeviceRGB` FlateDecode data encoded to PNG with a minimal built-in writer.
- Caps extracted images at 6 per document and records unsupported codecs in
  `warnings` rather than failing the upload.
- `scanned` is true when the text layer is tiny but page images exist.
- Still no native PDF dependency (ADR-0006).

### 2. Question segmentation (`services/documents/activitySplitter.ts`)

`splitActivities(pages)` splits on numbered and labelled markers (`3.`, `12)`,
`Q4:`, `Activity 5.`) across pages, tracks the page for each draft, filters
non-prose (>25 chars, ≥10 letters), and returns no drafts when it cannot find at
least two real questions. `splitSlideActivities` handles a single slide.

The old whole-document paragraph split remains only as a fallback, so prose
handouts still produce activities.

### 3. Structured document (`packages/shared/src/documents.ts`, `structuredDocument.ts`)

`StructuredDocument` = sections + blocks + activities + figures + warnings.

- Blocks: heading (level 1/2), paragraph, list, table (rows parsed), equation,
  question_group (linked by `activityId`), with page/slide references.
- Sections group level-1 headings with from/to page ranges.
- Figures come from page image counts and PPTX non-text shapes (a text box no
  longer counts as a diagram); each has a description and confidence.
- `buildDocumentBrief(doc)` renders the compact tutor brief: title, sections with
  pages, figures with captions, activity count with first/last page, warnings.
  It never contains the full document text.
- `summarizeStructuredDocument` feeds the UI badge.

### 4. Cache per session (`services/documents/documentCache.ts`)

- Upload writes `<sessionId>-structured.json` next to the upload.
- `GET /api/sessions/:id/activities` and `/lesson` read the cache instead of
  re-parsing the file.
- A size + mtime guard invalidates the cache if the source file changes; a cache
  failure never fails an upload.
- Progress is never stored in the cache; completion still merges from
  `activity_progress`.

### 5. Scanned PDFs and tutor context

- A scanned PDF is no longer a 422. Its first four page images go through the
  configured vision provider and the transcripts become the lesson material.
  If no page can be read, the honest `ocr_unclear` error remains.
- The tutor's context pack now includes the document brief, directly after the
  problem statement.

### 6. UI

The worksheet tracker shows the source shape: `Source: 4 pages · 1 section ·
32 blocks` (plus figures when present), from the same API response.

## Measured results

| Check | Before | After |
|---|---|---|
| `worksheet-20.pdf` activities | 1 | **20**, pages 1 to 4 |
| `worksheet-5.pdf` activities | 1 | **5** |
| `worksheet-3.docx` activities | 1 | **3** |
| `lesson-with-diagram.pptx` figures | 0 | **1** (slide 2, ellipse + arrow) |
| `scanned-no-text.pdf` upload | 422 `ocr_unclear` | **200**, vision transcript |
| `GET /activities` | re-parsed the file | cached, size+mtime guarded |
| Scenario A | `full-coverage` gap | **PASS** (9/9 checks) |
| Scenario H | `diagram-understanding` gap | **PASS** |

Test totals after Phase 2: shared 134, backend 221, frontend 102, all passing.
`pnpm typecheck` clean, `pnpm check:placeholders` clean, scenarios
`pass 2 | gap 6 | fail 0`.

## Deliberately not done

- **LLM refinement of segmentation.** The rule-based splitter passes every
  fixture; an LLM pass adds cost and a failure mode without evidence it is
  needed. Revisit when a real worksheet defeats the rules.
- **Vision description of figures inside text PDFs.** Figures are recorded with
  page and confidence but no semantic caption. Reading them costs one vision
  call per figure; that belongs with the Phase 5 visual-teaching work.
- **Teaching long documents in sections.** Sections exist in the model, but the
  lesson plan still orders by activity. Section-grained teaching is Phase 7.
- **Multi-column PDF layout.** Text order is stream order, which is correct for
  these fixtures and wrong for two-column academic PDFs.

## Decisions taken

- **Vision budget:** first 4 page images of a scanned PDF per upload, no
  retries, failures skipped. A per-page retry budget was rejected as a silent
  cost multiplier.
- **One model call per vision page** and zero extra calls for text PDFs.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm check:placeholders
pnpm scenarios
pnpm --filter @local-live-tutor/frontend build
node scripts/screenshots-phase2.mjs   # needs backend + vite dev running
```

Screenshots: `docs/images/phase2-workspace.png`,
`docs/images/phase2-activities.png`.
