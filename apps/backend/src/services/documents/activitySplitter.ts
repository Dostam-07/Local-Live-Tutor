/**
 * Worksheet activity segmentation (Phase 2).
 *
 * The old extractor treated a whole page (or a whole document) as one activity
 * when no paragraph break looked like a question. A 20-question worksheet
 * became a single task, which made complete coverage impossible.
 *
 * This splitter works on text that preserves line breaks. It finds numbered or
 * labelled question starts ("3.", "12)", "Q4:", "Activity 5.") and cuts the
 * document at each one, so every question keeps its own text and page number.
 * It deliberately avoids bare numbers ("3/4", "2024.") by requiring a line
 * start, a separator, and real prose after the marker.
 */

export interface SplitPage {
  /** 1-based page number. */
  number: number;
  text: string;
}

export interface ActivityDraft {
  /** 1-based page the question starts on. */
  pageNumber?: number;
  title: string;
  description: string;
  content: string;
  order: number;
  /** The marker text, for debugging and stable titles ("3"). */
  marker: string;
}

const MARKER =
  /(?:^|\n)[ \t]*(?:(\d{1,2})[.)]|(?:Q|Question)[ \t]*(\d{1,2})[.:)]|(?:Activity|Exercise|Task)[ \t]*(\d{1,2})[.:)])\s+/g;

const MIN_ACTIVITY_CHARS = 25;

function cleanLine(text: string): string {
  return text.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();
}

function titleFrom(content: string): string {
  const first = cleanLine(content).split(/\n/)[0] ?? "";
  const sentence = first.split(/(?<=[.?!])\s/)[0] ?? first;
  const title = sentence.length > 96 ? `${sentence.slice(0, 93)}...` : sentence;
  return title || "Activity";
}

function looksLikeProse(segment: string): boolean {
  const text = cleanLine(segment);
  if (text.length < MIN_ACTIVITY_CHARS) return false;
  // At least a few letters and one space: filters out marker-only lines and
  // stray page numbers such as "2024." or "3.14".
  return (text.match(/[A-Za-z\u00C0-\u024F\u0900-\u097F]/g) ?? []).length >= 10;
}

/** Page number for an absolute offset in the concatenated document. */
function pageAt(offsets: Array<{ start: number; number: number }>, index: number): number | undefined {
  let page: number | undefined;
  for (const entry of offsets) {
    if (entry.start <= index) page = entry.number;
    else break;
  }
  return page;
}

/**
 * Split pages into activities. Returns an empty array when the document has no
 * recognisable question markers; callers keep their paragraph fallback.
 */
export function splitActivities(pages: SplitPage[]): ActivityDraft[] {
  const usable = pages.filter((page) => page.text.trim().length > 0);
  if (usable.length === 0) return [];

  const parts: string[] = [];
  const offsets: Array<{ start: number; number: number }> = [];
  let cursor = 0;
  for (const page of usable) {
    offsets.push({ start: cursor, number: page.number });
    parts.push(page.text);
    cursor += page.text.length + 2;
  }
  const document = parts.join("\n\n");

  const starts: Array<{ index: number; marker: string; end: number }> = [];
  MARKER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKER.exec(document)) !== null) {
    // match.index includes the leading newline in the pattern.
    const markerStart = match.index + (match[0].startsWith("\n") ? 1 : 0);
    const marker = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    starts.push({ index: markerStart, marker, end: MARKER.lastIndex });
  }
  if (starts.length === 0) return [];

  // A single marker near the end is usually a footer, not a worksheet.
  const drafts: ActivityDraft[] = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!;
    const next = starts[i + 1];
    const content = cleanLine(document.slice(start.end, next ? next.index : document.length));
    if (!looksLikeProse(content)) continue;
    drafts.push({
      pageNumber: pageAt(offsets, start.index),
      title: titleFrom(content),
      description: content.length > 500 ? `${content.slice(0, 497)}...` : content,
      content,
      order: drafts.length,
      marker: start.marker,
    });
  }

  // One hit is not a segmented worksheet; let the paragraph fallback decide.
  return drafts.length >= 2 ? drafts : [];
}

/**
 * Split a slide's text into activities. Slides are already page-like, so the
 * marker rule applies within one slide, with the slide number as the page.
 */
export function splitSlideActivities(slide: { number: number; text: string }): ActivityDraft[] {
  return splitActivities([{ number: slide.number, text: slide.text }]);
}
