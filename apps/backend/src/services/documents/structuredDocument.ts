/**
 * Build a StructuredDocument from extracted pages and activities (Phase 2).
 *
 * This is rule-based on purpose: it needs no model call, runs in milliseconds,
 * and is fully testable. It classifies what the extraction can actually prove
 * (headings, lists, tables, equations, figures, question groups) and records a
 * confidence per block. Ambiguous prose stays a paragraph.
 */
import type {
  DocumentActivity,
  DocumentBlock,
  DocumentFigure,
  DocumentFileType,
  DocumentSection,
  StructuredDocument,
} from "@local-live-tutor/shared";

export interface BuildStructuredInput {
  id: string;
  fileType: DocumentFileType;
  title: string;
  subject?: string;
  gradeLevel?: string;
  topics: string[];
  pages: Array<{ number: number; text: string; imageCount?: number }>;
  activities: DocumentActivity[];
  extraFigures?: DocumentFigure[];
  warnings?: string[];
  extractedAt: string;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function headingLevel(text: string): 0 | 1 | 2 {
  const clean = text.trim();
  if (!clean) return 0;
  if (/^(chapter|unit|lesson|part|module)\b/i.test(clean)) return 1;
  if (
    /^(learning objectives?|objectives?|activity|worksheet|instructions?|name|date|class|subject|topic)\b/i.test(
      clean,
    )
  ) {
    return 2;
  }
  if (/[.!?]$/.test(clean)) return 0;
  const words = clean.split(/\s+/).length;
  if (words <= 10 && clean.length <= 90) return 2;
  return 0;
}

function splitTable(lines: string[]): string[][] | null {
  if (lines.length < 2) return null;
  const rows: string[][] = [];
  for (const line of lines) {
    let cells: string[];
    if (line.includes("|")) {
      const raw = line.split("|").map((cell) => cell.trim());
      while (raw.length > 1 && raw[0] === "") raw.shift();
      while (raw.length > 1 && raw[raw.length - 1] === "") raw.pop();
      cells = raw;
    } else if (line.includes("\t")) {
      cells = line.split(/\t+/).map((cell) => cell.trim());
    } else {
      cells = line.split(/\s{2,}/).map((cell) => cell.trim());
    }
    if (cells.length < 2) return null;
    if (cells.every((cell) => /^[-:| ]+$/.test(cell))) continue; // separator row
    rows.push(cells);
  }
  return rows.length >= 2 ? rows : null;
}

function looksLikeEquation(text: string): boolean {
  const clean = text.trim();
  if (clean.length > 120) return false;
  if (/\\(frac|sqrt|sum|int|lim|begin)\b/.test(clean)) return true;
  if (!/[=<>≤≥×÷]/.test(clean)) return false;
  const letters = clean.replace(/[^A-Za-z]/g, "");
  // A short variable expression, not a sentence with an equals sign.
  return letters.length <= 12;
}

function isListChunk(text: string): boolean {
  return /^\s*(?:[-*•]|[a-z][.)]|\(\d+\))\s+/i.test(text);
}

function classifyChunk(chunk: string): {
  kind: DocumentBlock["kind"];
  level?: 1 | 2;
  rows?: string[][];
} {
  const lines = chunk.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return { kind: "paragraph" };

  const table = splitTable(lines);
  if (table) return { kind: "table", rows: table };

  const level = headingLevel(lines[0] ?? "");
  if (level > 0 && lines.length <= 2) return { kind: "heading", level: level === 1 ? 1 : 2 };

  if (lines.every((line) => isListChunk(line)) || (lines.length > 1 && lines.slice(1).every(isListChunk))) {
    return { kind: "list" };
  }

  if (lines.length === 1 && looksLikeEquation(lines[0] ?? "")) {
    return { kind: "equation" };
  }

  return { kind: "paragraph" };
}

/**
 * Content chunks: blank-line separated for PDFs, one paragraph per line for
 * slides. A question that wraps across lines stays one chunk.
 */
function pageChunks(text: string): string[] {
  const byBlank = text.split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean);
  if (byBlank.length > 1) return byBlank;

  // No blank lines: build chunks from lines so tables stay together and a
  // numbered question starts its own chunk.
  const chunks: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length > 0) chunks.push(current.join("\n"));
    current = [];
  };
  const isTableLine = (line: string) =>
    (line.match(/\|/g)?.length ?? 0) >= 1 || line.includes("\t");
  const startsQuestion = (line: string) =>
    /^\s*(?:\d{1,2}[.)]|(?:Q|Question)\s*\d|(?:Activity|Exercise|Task)\s*\d)/i.test(line);

  for (const line of text.split("\n")) {
    if (!line.trim()) {
      flush();
      continue;
    }
    const tableLine = isTableLine(line);
    const currentTable =
      current.some(isTableLine) || (current.length > 0 && isTableLine(current[0] ?? ""));
    if (current.length > 0 && tableLine !== currentTable) flush();
    if (current.length > 0 && startsQuestion(line) && !currentTable) flush();
    current.push(line.trim());
  }
  flush();
  return chunks;
}

function matchesActivity(chunk: string, activity: DocumentActivity): boolean {
  const a = normalize(activity.content).slice(0, 80);
  const c = normalize(chunk).slice(0, 80);
  if (!a || !c) return false;
  return a.startsWith(c) || c.startsWith(a);
}

export function buildStructuredDocument(input: BuildStructuredInput): StructuredDocument {
  const blocks: DocumentBlock[] = [];
  const figures: DocumentFigure[] = [...(input.extraFigures ?? [])];
  const warnings = [...(input.warnings ?? [])];
  const activitiesByPage = new Map<number, DocumentActivity[]>();
  for (const activity of input.activities) {
    const page = activity.pageNumber ?? 1;
    const list = activitiesByPage.get(page) ?? [];
    list.push(activity);
    activitiesByPage.set(page, list);
  }

  let blockSeq = 0;
  for (const page of input.pages) {
    if (page.number < 1) continue;
    if (page.imageCount && page.imageCount > 0) {
      figures.push({
        id: `figure-p${page.number}`,
        page: page.number,
        kind: "image",
        description: `Embedded image on page ${page.number} (caption not extracted)`,
        confidence: 0.4,
      });
    }

    const placedActivities = new Set<string>();
    for (const chunk of pageChunks(page.text)) {
      const pageActivities = activitiesByPage.get(page.number) ?? [];
      const matched = pageActivities.find(
        (activity) => !placedActivities.has(activity.id) && matchesActivity(chunk, activity),
      );
      if (matched) {
        placedActivities.add(matched.id);
        blocks.push({
          id: `block-${page.number}-${blockSeq++}`,
          kind: "question_group",
          text: matched.title,
          page: matched.pageNumber ?? page.number,
          activityId: matched.id,
          confidence: 0.95,
        });
        continue;
      }
      const classified = classifyChunk(chunk);
      blocks.push({
        id: `block-${page.number}-${blockSeq++}`,
        kind: classified.kind,
        text: chunk,
        page: page.number,
        level: classified.level,
        rows: classified.rows,
        confidence: classified.kind === "paragraph" ? 0.6 : 0.85,
      });
    }

    // Activities whose text did not match a chunk still belong to the page.
    for (const activity of activitiesByPage.get(page.number) ?? []) {
      if (placedActivities.has(activity.id)) continue;
      blocks.push({
        id: `block-${page.number}-${blockSeq++}`,
        kind: "question_group",
        text: activity.title,
        page: page.number,
        activityId: activity.id,
        confidence: 0.8,
      });
    }
  }

  // Sections: a level-1 heading opens one; otherwise the document is a section.
  const sections: DocumentSection[] = [];
  let current: DocumentSection | null = null;
  const openSection = (title: string, page?: number) => {
    current = {
      id: `section-${sections.length}`,
      title,
      fromPage: page,
      toPage: page,
      blocks: [],
    };
    sections.push(current);
    return current;
  };

  for (const block of blocks) {
    if (block.kind === "heading" && block.level === 1) {
      openSection(block.text, block.page);
      current!.blocks.push(block);
      continue;
    }
    if (!current) current = openSection(input.title || "Document", block.page);
    current.blocks.push(block);
    if (block.page !== undefined) {
      current.toPage = block.page;
      if (current.fromPage === undefined) current.fromPage = block.page;
    }
  }
  if (sections.length === 0) {
    openSection(input.title || "Document", input.pages[0]?.number);
  }

  const wordCount = input.pages
    .map((page) => page.text)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;

  const seenFigures = new Set<string>();
  const uniqueFigures = figures.filter((figure) => {
    const key = figure.id;
    if (seenFigures.has(key)) return false;
    seenFigures.add(key);
    return true;
  });

  if (input.activities.length > 0 && uniqueFigures.some((figure) => figure.confidence < 0.5)) {
    warnings.push("Some figures have no extracted caption; describe them only if asked.");
  }

  return {
    id: input.id,
    fileType: input.fileType,
    title: input.title,
    subject: input.subject,
    gradeLevel: input.gradeLevel,
    topics: input.topics,
    pageCount: input.pages.length,
    wordCount,
    sections,
    blocks,
    activities: input.activities,
    figures: uniqueFigures,
    warnings: [...new Set(warnings)],
    extractedAt: input.extractedAt,
  };
}
