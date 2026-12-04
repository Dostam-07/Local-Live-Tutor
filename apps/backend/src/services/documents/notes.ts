/**
 * Study notes (user spec): everything the tutor explained, written down as
 * compact but complete notes the student can revise from — not just the chalk
 * lines. Used by the printable notes page (and the PDF's explanation section).
 *
 * Rules:
 * - Key ideas and worked steps come from the board, deduplicated.
 * - The explanation section includes ALL tutor turns, split into sentences and
 *   deduplicated, so repeated beats do not bloat the notes.
 * - Images keep the caption written for the student. Attribution is a footer
 *   line, never a tiny mark on the picture.
 */
import type { LessonExport } from "@local-live-tutor/shared";

export type StudyNotes = {
  title: string;
  problem: string | null;
  meta: string[];
  keyIdeas: string[];
  explanation: string[];
  worked: string[];
  images: Array<{ url: string; label: string; credit?: string }>;
  quiz: Array<{ question: string; correct: boolean; feedback: string }>;
  flashcards: Array<{ front: string; back: string }>;
};

const FILLER =
  /^(hey|hi|hello|okay|ok|exactly|right|correct|not quite|you got it|that'?s right|that'?s it|does that make sense|do you understand|are you ready|shall we|let'?s move on|let'?s continue|ready)\b/i;

/** Conversational glue: not something the student can study. */
const CHATTER =
  /^(sure|great|good|nice|awesome|perfect|absolutely|of course|no problem|sounds good|that'?s (a )?(great|good|interesting) (question|topic)|great (question|topic)|good (question|job)|well done|let'?s (get|start|begin|go|try|see|do)|i'?ll|i will|let me|would you like|do you want|are you ready|shall we|can you (tell|show|try|help)|what do you think|how are you)\b/i;

/** Session plumbing that is not lesson content. */
const META =
  /(we paused here|come back anytime|pick up right where|your board is saved|i had trouble formatting my last response|could you rephrase what you tried|i am your ai tutor|i'm your ai tutor|your ai tutor|i am your tutor|i'm your tutor|changed (on|while) the board|clear (the )?board|refresh(ed)? the board|board (is|was) (saved|synced)|मैं आपका|मैं आपको|आपका एआई|एआई ट्यूटर|ट्यूटर हूँ|ट्यूटर हूं)/i;

/** Words in a search phrase that are not part of a written caption. */
const CAPTION_DESCRIPTORS =
  /\b(diagram|labeled|labelled|illustration|picture|image|photo|showing|vector|chart)\b/i;

function captionFor(image: { label: string; credit?: string }): string {
  const title = /\u2014\s*([^(]+?)\s*(?:\(|$)/.exec(image.credit ?? "")?.[1]?.trim();
  // Older sessions carry the raw search phrase as the label; when it reads
  // like a request ("water cycle diagram labeled"), the article title is the
  // honest caption for the picture that was actually shown.
  if (title && CAPTION_DESCRIPTORS.test(image.label)) return title;
  return image.label || title || "Lesson visual";
}

function cleanText(raw: string): string {
  return raw
    .replace(/^\s*(You|Problem|Quiz)\s*:\s*/gim, (m, label: string) =>
      String(label).toLowerCase() === "problem" ? "Problem: " : "",
    )
    .replace(/[*_`#]/g, "")
    .replace(/\[(Quiz question[^\]]*)\]/gi, " ")
    .replace(/\(Marked:[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSentences(text: string): string[] {
  return cleanText(text)
    .split(/(?<=[.!?\u0964\u3002])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function key(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F=+\-*/^ ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

class Collector {
  private seen = new Set<string>();
  readonly items: string[] = [];

  add(text: string): void {
    const clean = cleanText(text);
    if (clean.length < 3) return;
    if (META.test(clean) || /^[\u23f8\u23f9\u23ef\u25b6]/.test(clean)) return;
    const k = key(clean);
    if (!k || this.seen.has(k)) return;
    // Skip a line that is already fully contained in an earlier one.
    for (const existing of this.seen) {
      if (existing.includes(k) && k.length >= 12) return;
    }
    this.seen.add(k);
    this.items.push(clean);
  }
}

export function buildStudyNotes(data: LessonExport): StudyNotes {
  const keyIdeas = new Collector();
  const explanation = new Collector();
  const worked = new Collector();

  for (const entry of data.chalkLog) {
    if (!entry.text) continue;
    for (const line of cleanText(entry.text).split(/\n+/)) {
      if (!line.trim() || /^[-\u2500]{3,}/.test(line.trim())) continue;
      if (entry.kind === "question" || entry.kind === "answer") {
        worked.add(line);
      } else {
        keyIdeas.add(line);
      }
    }
  }

  for (const turn of data.transcript) {
    if (turn.role !== "tutor") continue;
    for (const sentence of splitSentences(turn.content)) {
      const words = sentence.split(/\s+/).filter(Boolean);
      if (words.length < 3 && !/[=]/.test(sentence)) continue;
      if (FILLER.test(sentence) || CHATTER.test(sentence) || META.test(sentence)) continue;
      if (sentence.endsWith("?")) {
        // A pure check-in ("Does that make sense?") is not a note, but an
        // explanation with a tag question ("A base case stops it, right?")
        // carries real content — keep it, ending as a statement.
        const pureQuestion =
          /^(what|why|how|can|could|do|does|did|is|are|was|were|should|would|will|who|where|when|which|let'?s|shall|may|have|has)/i.test(
            sentence,
          );
        if (pureQuestion || words.length < 7) continue;
        explanation.add(sentence.replace(/\?+$/, "."));
        continue;
      }
      explanation.add(sentence);
    }
  }

  if (explanation.items.length === 0) {
    // Older lessons may have no transcript text: use the board's own
    // explanation lines so the notes are never blank.
    for (const line of data.boardLines) explanation.add(line);
  }

  const images = data.images.map((image) => ({
    url: image.url,
    label: image.label
      ? captionFor(image)
      : data.problem
        ? `Visual for ${data.problem.slice(0, 90)}`
        : "Lesson visual",
    credit: image.credit,
  }));

  return {
    title: data.title.replace(/\s*\u00b7\s*paused\s*$/i, ""),
    problem: data.problem,
    meta: [
      `Subject: ${data.session.subject}`,
      data.session.gradeLevel ? `Level: ${data.session.gradeLevel.replace("_", " ")}` : "",
      data.session.language ? `Language: ${data.session.language}` : "",
      `Date: ${data.session.createdAt.slice(0, 10)}`,
      `XP: ${data.xp}`,
      data.quizScore[1] > 0 ? `Quiz: ${data.quizScore[0]}/${data.quizScore[1]}` : "",
    ].filter(Boolean),
    keyIdeas: keyIdeas.items,
    explanation: explanation.items,
    // A lone "worked" line with no equation or verdict is just the student's
    // request echoed back — do not label it as a worked problem.
    worked:
      worked.items.length === 1 && !/[=]|^\s*(answer|result)/i.test(worked.items[0]!)
        ? []
        : worked.items,
    images,
    quiz: data.quizResults,
    flashcards: data.flashcards.map((card) => ({ front: card.front, back: card.back })),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function list(items: string[], className = ""): string {
  if (items.length === 0) return "";
  return `<ul${className ? ` class="${className}"` : ""}>${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("")}</ul>`;
}

/**
 * Printable notes page. The browser's own fonts handle every script (Hindi,
 * Arabic, ...), which the Latin-1 PDF fonts cannot — this is the primary
 * "download notes" surface now.
 */
export function renderNotesHtml(data: LessonExport): string {
  const notes = buildStudyNotes(data);
  const sources = [
    ...new Set(notes.images.map((image) => image.credit).filter(Boolean) as string[]),
  ];
  const date = new Date().toISOString().slice(0, 10);

  const sections: string[] = [];
  if (notes.problem) {
    sections.push(
      `<section><h2>What you studied</h2><p class="problem">${escapeHtml(notes.problem)}</p></section>`,
    );
  }
  if (notes.keyIdeas.length > 0) {
    sections.push(`<section><h2>Key ideas</h2>${list(notes.keyIdeas)}</section>`);
  }
  if (notes.explanation.length > 0) {
    sections.push(
      `<section><h2>Explained, step by step</h2>${list(notes.explanation, "steps")}</section>`,
    );
  }
  if (notes.worked.length > 0) {
    sections.push(`<section><h2>Worked problem</h2>${list(notes.worked)}</section>`);
  }
  if (notes.images.length > 0) {
    sections.push(
      `<section class="visuals"><h2>Visuals</h2>${notes.images
        .map(
          (image) =>
            `<figure><img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.label)}" loading="eager" /><figcaption>${escapeHtml(image.label)}</figcaption></figure>`,
        )
        .join("")}</section>`,
    );
  }
  if (notes.quiz.length > 0) {
    sections.push(
      `<section><h2>Quiz &amp; answers</h2>${notes.quiz
        .map(
          (q) =>
            `<div class="qa"><p class="q">${q.correct ? "✓" : "✗"} ${escapeHtml(q.question)}</p><p class="a">${escapeHtml(q.feedback)}</p></div>`,
        )
        .join("")}</section>`,
    );
  }
  if (notes.flashcards.length > 0) {
    sections.push(
      `<section><h2>Flashcards</h2>${notes.flashcards
        .map(
          (card) =>
            `<div class="card"><p class="front">${escapeHtml(card.front)}</p><p class="back">${escapeHtml(card.back)}</p></div>`,
        )
        .join("")}</section>`,
    );
  }
  if (sections.length === 0) {
    sections.push(
      `<section><p class="muted">No notes were captured in this lesson yet. Keep talking with the tutor, then download again.</p></section>`,
    );
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(notes.title)} — Study notes</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px 20px 56px;
    font: 15px/1.55 -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif;
    color: #22252b; background: #f4f2ec;
  }
  .sheet {
    max-width: 820px; margin: 0 auto; background: #fff;
    border: 1px solid #e2ded4; border-radius: 14px; padding: 34px 38px 42px;
    box-shadow: 0 10px 30px rgba(30, 30, 30, .06);
  }
  header { border-bottom: 3px solid #20362f; padding-bottom: 14px; margin-bottom: 22px; }
  h1 { font-size: 25px; line-height: 1.2; margin: 0 0 8px; color: #17211d; }
  .meta { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12.5px; color: #5c6360; }
  h2 { font-size: 15px; letter-spacing: .02em; text-transform: uppercase; color: #20362f; margin: 26px 0 10px; }
  p { margin: 0 0 8px; }
  ul { margin: 0; padding-left: 20px; }
  li { margin: 0 0 6px; }
  .problem { font-weight: 600; font-size: 16px; padding: 10px 12px; background: #f6f4ee; border-left: 4px solid #20362f; border-radius: 6px; }
  .qa, .card { border: 1px solid #e7e3d9; border-radius: 8px; padding: 9px 12px; margin: 0 0 8px; background: #fbfaf6; }
  .q, .front { font-weight: 600; margin: 0; }
  .a, .back { color: #4a524f; margin: 3px 0 0; }
  figure { margin: 0 0 18px; }
  figure img { display: block; width: 100%; max-height: 360px; object-fit: contain; background: #f6f4ee; border: 1px solid #cdc7b8; border-radius: 8px; box-shadow: 0 2px 8px rgba(30,30,30,.06); }
  figcaption { font-weight: 600; margin-top: 7px; color: #26302c; }
  .sources { margin-top: 30px; padding-top: 12px; border-top: 1px solid #e7e3d9; font-size: 11.5px; color: #6b7270; }
  .actions { max-width: 820px; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 8px; }
  .actions button {
    font: inherit; font-weight: 600; cursor: pointer; border: 0; border-radius: 9px;
    padding: 11px 18px; background: #20362f; color: #fff;
  }
  @media print {
    body { background: #fff; padding: 0; }
    .actions { display: none; }
    .sheet { max-width: none; border: 0; border-radius: 0; box-shadow: none; padding: 0 8mm; }
    h2 { page-break-after: avoid; }
    li, .qa, .card, figure { page-break-inside: avoid; }
    figure img { max-height: 70mm; }
    .sources { position: static; }
  }
</style>
</head>
<body>
  <div class="actions"><button type="button" onclick="window.print()">Print / Save as PDF</button></div>
  <main class="sheet">
    <header>
      <h1>${escapeHtml(notes.title)}</h1>
      <div class="meta">${notes.meta.map((part) => `<span>${escapeHtml(part)}</span>`).join("")}</div>
    </header>
    ${sections.join("\n    ")}
    <footer class="sources">
      ${sources.length > 0 ? `Image sources: ${escapeHtml(sources.join("; "))}. ` : ""}
      Compact study notes generated by Local Live Tutor on ${date}.
    </footer>
  </main>
</body>
</html>`;
}
