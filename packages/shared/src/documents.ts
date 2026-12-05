/**
 * Structured document model (Phase 2).
 *
 * Text extraction is not document understanding. This model keeps the parts a
 * teacher actually uses: sections, headings, paragraphs, lists, tables,
 * equations, figures and question groups, each with its source page or slide.
 *
 * The backend builds it; the tutor receives a compact brief; the UI and tests
 * can read the same shape. The legacy flat `ProcessedDocument` remains for the
 * tracker and older routes.
 */
import type { DocumentActivity } from "./activities.js";

export type DocumentFileType = "pdf" | "pptx" | "docx" | "image";

export type DocumentBlockKind =
  | "heading"
  | "paragraph"
  | "list"
  | "table"
  | "equation"
  | "figure"
  | "question_group";

export interface DocumentBlock {
  id: string;
  kind: DocumentBlockKind;
  /** Plain text of the block (table rows joined, list items joined). */
  text: string;
  /** 1-based source page, when known. */
  page?: number;
  /** 1-based slide number, when known. */
  slide?: number;
  /** Heading level: 1 for chapter/unit/lesson, 2 for sub-headings. */
  level?: 1 | 2;
  /** Parsed table rows, when kind is "table". */
  rows?: string[][];
  /** The activity this question-group block refers to. */
  activityId?: string;
  /** How sure the extractor is about the classification (0 to 1). */
  confidence: number;
}

export interface DocumentSection {
  id: string;
  title: string;
  fromPage?: number;
  toPage?: number;
  blocks: DocumentBlock[];
}

export interface DocumentFigure {
  id: string;
  page?: number;
  slide?: number;
  kind: "image" | "diagram" | "chart" | "table";
  description: string;
  /** Preset shape names for slide diagrams (ellipse, rightArrow, ...). */
  shapes?: string[];
  confidence: number;
}

export interface StructuredDocument {
  id: string;
  fileType: DocumentFileType;
  title: string;
  subject?: string;
  gradeLevel?: string;
  topics: string[];
  pageCount: number;
  wordCount: number;
  sections: DocumentSection[];
  blocks: DocumentBlock[];
  activities: DocumentActivity[];
  figures: DocumentFigure[];
  warnings: string[];
  extractedAt: string;
}

export interface DocumentSummary {
  pageCount: number;
  sectionCount: number;
  figureCount: number;
  blockCount: number;
}

export interface StructuredDocumentSummary {
  fileType: DocumentFileType;
  title: string;
  pageCount: number;
  wordCount: number;
  sectionCount: number;
  blockCount: number;
  figureCount: number;
  activityCount: number;
}

/** A compact, prompt-safe summary (no full text, no student data). */
export function summarizeStructuredDocument(doc: StructuredDocument): StructuredDocumentSummary {
  return {
    fileType: doc.fileType,
    title: doc.title,
    pageCount: doc.pageCount,
    wordCount: doc.wordCount,
    sectionCount: doc.sections.length,
    blockCount: doc.blocks.length,
    figureCount: doc.figures.length,
    activityCount: doc.activities.length,
  };
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

/**
 * The tutor-facing brief. It states what the source contains and where, which
 * is what makes "turn to page 2" and "activity 7" possible. It never contains
 * the whole document: the plan and the current task carry the detail.
 */
export function buildDocumentBrief(doc: StructuredDocument, maxChars = 1000): string {
  const lines: string[] = [];
  lines.push(`SOURCE DOCUMENT: ${clip(doc.title, 80)} (${doc.fileType}, ${doc.pageCount} page(s), ${doc.wordCount} words)`);

  const sectionNames = doc.sections
    .map((section) => {
      const range =
        section.fromPage !== undefined
          ? ` (p${section.fromPage}${section.toPage && section.toPage !== section.fromPage ? `-${section.toPage}` : ""})`
          : "";
      return `${clip(section.title, 60)}${range}`;
    })
    .slice(0, 6);
  if (sectionNames.length > 0) {
    lines.push(`Sections: ${sectionNames.join("; ")}`);
  }

  if (doc.figures.length > 0) {
    const figures = doc.figures
      .slice(0, 5)
      .map((figure) => {
        const ref =
          figure.page !== undefined
            ? `page ${figure.page}`
            : figure.slide !== undefined
              ? `slide ${figure.slide}`
              : "figure";
        return `${ref}: ${clip(figure.description, 70)}`;
      });
    lines.push(`Figures: ${figures.join(" | ")}`);
  }

  if (doc.activities.length > 0) {
    const first = doc.activities[0];
    const last = doc.activities[doc.activities.length - 1];
    const firstRef = first?.pageNumber ? `, p${first.pageNumber}` : "";
    const lastRef = last?.pageNumber ? `, p${last.pageNumber}` : "";
    lines.push(
      `Activities: ${doc.activities.length}. First: "${clip(first?.title ?? "", 60)}"${firstRef}. Last: "${clip(last?.title ?? "", 60)}"${lastRef}.`,
    );
    lines.push(
      "Teach from this source. Use activity and page references when you name them, and do not invent material that is not in the document.",
    );
  }

  if (doc.warnings.length > 0) {
    lines.push(`Notes: ${doc.warnings.slice(0, 3).join("; ")}`);
  }

  const brief = lines.join("\n");
  return brief.length > maxChars ? `${brief.slice(0, maxChars - 3)}...` : brief;
}
