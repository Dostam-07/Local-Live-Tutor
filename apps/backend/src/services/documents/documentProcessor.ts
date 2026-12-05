/**
 * Document processor for study materials (PDF, PPTX, DOCX).
 * Extracts structured activities/exercises from educational documents
 * and provides a checklist for tracking completion.
 */
import * as mammoth from "mammoth";
import { extractPdfText } from "./pdfText.js";
import { parsePptx } from "./pptx.js";
import { splitActivities, type ActivityDraft } from "./activitySplitter.js";
import { buildStructuredDocument } from "./structuredDocument.js";
import type { DocumentFigure, StructuredDocument } from "@local-live-tutor/shared";

export interface DocumentActivity {
  id: string;
  type: "question" | "exercise" | "activity" | "task" | "problem" | "fill_blank" | "matching" | "multiple_choice" | "true_false" | "short_answer" | "essay" | "calculation" | "diagram" | "reading" | "other";
  title: string;
  description: string;
  content: string; // Full text of the activity
  order: number;
  pageNumber?: number;
  slideNumber?: number;
  section?: string;
  difficulty?: "easy" | "medium" | "hard";
  estimatedMinutes?: number;
  learningObjectives?: string[];
  prerequisites?: string[];
  expectedAnswer?: string;
  rubric?: string;
  completed: boolean;
  completedAt?: string;
  attempts: ActivityAttempt[];
}

export interface ActivityAttempt {
  id: string;
  timestamp: string;
  response: string;
  feedback?: string;
  score?: number;
  completed: boolean;
}

export interface ProcessedDocument {
  id: string;
  fileName: string;
  fileType: "pdf" | "pptx" | "docx";
  title: string;
  subject?: string;
  gradeLevel?: string;
  topics: string[];
  fullText: string;
  pages: DocumentPage[];
  activities: DocumentActivity[];
  activityChecklist: ActivityChecklist;
  /** Phase 2 structured representation (sections, blocks, figures). */
  structured?: StructuredDocument;
  extractedAt: string;
  wordCount: number;
  pageCount: number;
}

export interface DocumentPage {
  number: number;
  text: string;
  activities: string[]; // activity IDs on this page
}

export interface ActivityChecklist {
  total: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  byType: Record<string, { total: number; completed: number }>;
  byDifficulty: Record<string, { total: number; completed: number }>;
  estimatedTotalMinutes: number;
  completedMinutes: number;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Deterministic 32-bit hash (FNV-1a) for stable activity ids. Worksheet
 * progress is persisted per session and activity id, so re-processing the same
 * document has to produce the same ids or a reload would forget what was done.
 */
function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, "0");
}

function detectActivityType(text: string): DocumentActivity["type"] {
  const lower = text.toLowerCase();

  if (/^(question|q\.\d+|problem|exercise)\s*\d*[:.]/i.test(text)) return "question";
  if (/^(activity|task|exercise)\s*\d*[:.]/i.test(text)) return "activity";
  if (/fill\s*(in|the)\s*blank/i.test(text)) return "fill_blank";
  if (/match\s*(the\s*)?(following|columns|items)/i.test(text)) return "matching";
  if (/(multiple\s*choice|choose\s*(the\s*)?correct|select\s*(the\s*)?(best|right))/i.test(text)) return "multiple_choice";
  if (/(true|false)\s*(or|\/)\s*(true|false)/i.test(text)) return "true_false";
  if (/(short\s*answer|answer\s*in\s*\d+\s*(words?|sentences?))/i.test(text)) return "short_answer";
  if (/(essay|write\s*(a|an)\s*(paragraph|essay|response))/i.test(text)) return "essay";
  if (/(calculate|compute|solve|evaluate|simplify|find\s*(the\s*)?value)/i.test(text)) return "calculation";
  if (/(draw|diagram|label\s*(the\s*)?diagram|sketch)/i.test(text)) return "diagram";
  if (/(read|reading)\s*(the\s*)?(passage|text|article|chapter)/i.test(text)) return "reading";
  if (/(problem|exercise)\s*\d+/i.test(text)) return "problem";

  return "other";
}

/** Openers that describe the instruction, not the problem itself. */
const GENERIC_OPENER =
  /^(show your (working|work)|work out|solve|calculate|explain|describe|answer|complete|simplify|find|evaluate)\.?$/i;

function extractTitle(text: string, maxLen = 100): string {
  const lines = text.split("\n").filter(l => l.trim().length > 0);
  for (const line of lines) {
    const clean = line.trim().replace(/^(activity|exercise|question|task|problem)\s*\d*[:.]\s*/i, "");
    // "3. Show your working. A recipe uses..." should be titled by the problem,
    // not by the generic instruction.
    const sentences = clean.split(/(?<=[.!?])\s+/);
    const meaningful = sentences.find(
      (sentence) => sentence.length >= 10 && !GENERIC_OPENER.test(sentence.trim()),
    );
    const candidate = meaningful ?? clean;
    if (candidate.length >= 10 && candidate.length <= maxLen) return candidate.trim();
    if (candidate.length > maxLen) return candidate.slice(0, maxLen - 3).trim() + "...";
  }
  return "Untitled Activity";
}

function estimateDifficulty(text: string): "easy" | "medium" | "hard" {
  const lower = text.toLowerCase();
  const wordCount = text.split(/\s+/).length;

  // Hard indicators
  if (/(prove|derive|explain\s*why|analyze|evaluate|critique|design|create\s*a|synthesize)/i.test(text)) return "hard";
  if (wordCount > 200) return "hard";

  // Medium indicators
  if (/(explain|describe|compare|contrast|calculate|solve|find|determine)/i.test(text)) return "medium";
  if (wordCount > 80) return "medium";

  return "easy";
}

function estimateMinutes(text: string, type: DocumentActivity["type"]): number {
  const wordCount = text.split(/\s+/).length;
  const baseMinutes = Math.max(2, Math.ceil(wordCount / 50));

  const typeMultiplier: Record<string, number> = {
    "essay": 3,
    "calculation": 1.5,
    "diagram": 2,
    "reading": 1,
    "multiple_choice": 0.5,
    "true_false": 0.5,
    "fill_blank": 0.5,
    "matching": 0.7,
    "short_answer": 1,
    "problem": 2,
    "exercise": 2,
    "activity": 2,
    "question": 1,
    "other": 1.5,
  };

  return Math.round(baseMinutes * (typeMultiplier[type] || 1.5));
}

function extractLearningObjectives(text: string): string[] {
  const objectives: string[] = [];
  const patterns = [
    /(?:learning\s*(?:objective|goal|target|outcome)s?\s*[:;]?\s*)([^.]+)/gi,
    /(?:students?\s*(?:will|should|can)\s+)([^.]+)/gi,
    /(?:understand|learn|know|be\s*able\s*to)\s+([^.]+)/gi,
  ];

  for (const pattern of patterns) {
    const matches = text.matchAll(pattern);
    for (const match of matches) {
      const obj = match[1]?.trim().replace(/^(to\s+)?/i, "");
      if (obj && obj.length > 10 && obj.length < 200) {
        objectives.push(obj.charAt(0).toLowerCase() + obj.slice(1));
      }
    }
  }

  return [...new Set(objectives)].slice(0, 5);
}

function extractPrerequisites(text: string): string[] {
  const prereqs: string[] = [];
  const patterns = [
    /(?:prerequisite|prior\s*knowledge|before\s*this|already\s*know)\s*[:;]?\s*([^.]+)/gi,
    /(?:requires?|needs?)\s+([^.]+)/gi,
  ];

  for (const pattern of patterns) {
    const matches = text.matchAll(pattern);
    for (const match of matches) {
      const prereq = match[1]?.trim();
      if (prereq && prereq.length > 5 && prereq.length < 150) {
        prereqs.push(prereq);
      }
    }
  }

  return [...new Set(prereqs)].slice(0, 5);
}

type RawActivity = Omit<DocumentActivity, "id" | "completed" | "attempts" | "completedAt">;

type Extraction = {
  text: string;
  activities: RawActivity[];
  pages: Array<DocumentPage & { imageCount?: number }>;
  figures?: DocumentFigure[];
  warnings?: string[];
};

/** Enrich splitter drafts into legacy activity records. */
function draftsToActivities(drafts: ActivityDraft[], startOrder = 0): RawActivity[] {
  return drafts.map((draft, index) => {
    const type = detectActivityType(draft.content);
    return {
      type,
      title: draft.title,
      description: draft.description,
      content: draft.content,
      order: startOrder + index,
      pageNumber: draft.pageNumber,
      difficulty: estimateDifficulty(draft.content),
      estimatedMinutes: estimateMinutes(draft.content, type),
      learningObjectives: extractLearningObjectives(draft.content),
      prerequisites: extractPrerequisites(draft.content),
    };
  });
}

/**
 * Paragraph fallback for documents with no recognisable question markers.
 * Kept only as a last resort: it is what used to turn a whole worksheet into
 * one activity.
 */
function paragraphActivities(text: string, startOrder = 0): RawActivity[] {
  const activities: RawActivity[] = [];
  const paragraphs = text.split(/\n\s*\n/).filter((paragraph) => paragraph.trim().length > 20);
  let order = startOrder;
  for (const paragraph of paragraphs) {
    const type = detectActivityType(paragraph);
    if (type !== "other" || paragraph.length > 100) {
      activities.push({
        type,
        title: extractTitle(paragraph),
        description: paragraph.slice(0, 500),
        content: paragraph,
        order: order++,
        difficulty: estimateDifficulty(paragraph),
        estimatedMinutes: estimateMinutes(paragraph, type),
        learningObjectives: extractLearningObjectives(paragraph),
        prerequisites: extractPrerequisites(paragraph),
      });
    }
  }
  return activities;
}

async function extractDocxActivities(buffer: Buffer): Promise<Extraction> {
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value;
  // A DOCX has no reliable page boundaries without rendering, so the whole
  // document is page 1. Question markers still split it into activities.
  const drafts = splitActivities([{ number: 1, text }]);
  const activities =
    drafts.length > 0 ? draftsToActivities(drafts) : paragraphActivities(text);
  return {
    text,
    activities,
    pages: [
      {
        number: 1,
        text,
        activities: activities.map((activity) => `${activity.order}`),
      },
    ],
  };
}

async function extractPptxActivities(buffer: Buffer): Promise<Extraction> {
  const { slides } = await parsePptx(buffer);
  const activities: RawActivity[] = [];
  const pages: Array<DocumentPage & { imageCount?: number }> = [];
  const figures: DocumentFigure[] = [];
  let order = 0;

  for (const slide of slides) {
    const drafts = splitActivities([{ number: slide.index, text: slide.text }]);
    const slideActivities =
      drafts.length > 0
        ? draftsToActivities(drafts, order)
        : paragraphActivities(slide.text, order).map((activity) => ({
            ...activity,
            pageNumber: slide.index,
          }));
    activities.push(...slideActivities);
    order += slideActivities.length;
    pages.push({
      number: slide.index,
      text: slide.text,
      activities: slideActivities.map((activity) => `${activity.order}`),
    });

    if (slide.shapeTypes.length > 0 || slide.hasVisual) {
      figures.push({
        id: `figure-s${slide.index}`,
        slide: slide.index,
        kind: "diagram",
        description: slide.shapeTypes.length
          ? `Slide ${slide.index} diagram with shapes: ${slide.shapeTypes.join(", ")}`
          : `Slide ${slide.index} contains a picture or chart`,
        shapes: slide.shapeTypes,
        confidence: slide.shapeTypes.length > 0 ? 0.7 : 0.5,
      });
    }
  }

  return {
    text: slides.map((slide) => slide.text).join("\n\n"),
    activities,
    pages,
    figures,
  };
}

function extractActivitiesFromText(
  text: string,
  startOrder: number,
  slideNumber: number
): Omit<DocumentActivity, "id" | "completed" | "attempts" | "completedAt">[] {
  const activities: Omit<DocumentActivity, "id" | "completed" | "attempts" | "completedAt">[] = [];
  const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 20);

  let order = startOrder;
  for (const para of paragraphs) {
    const type = detectActivityType(para);
    if (type !== "other" || para.length > 100) {
      activities.push({
        type,
        title: extractTitle(para),
        description: para.slice(0, 500),
        content: para,
        order: order++,
        slideNumber,
        difficulty: estimateDifficulty(para),
        estimatedMinutes: estimateMinutes(para, type),
        learningObjectives: extractLearningObjectives(para),
        prerequisites: extractPrerequisites(para),
      });
    }
  }

  return activities;
}

async function extractPdfActivities(buffer: Buffer): Promise<Extraction> {
  const pdf = extractPdfText(buffer);
  const splitPages = pdf.pages.map((page) => ({ number: page.number, text: page.text }));
  const drafts = splitActivities(splitPages);
  const activities =
    drafts.length > 0 ? draftsToActivities(drafts) : paragraphActivities(pdf.text);

  const pages: Array<DocumentPage & { imageCount?: number }> =
    pdf.pages.length > 0
      ? pdf.pages.map((page) => ({
          number: page.number,
          text: page.text,
          imageCount: page.imageCount,
          activities: activities
            .filter((activity) => (activity.pageNumber ?? 1) === page.number)
            .map((activity) => `${activity.order}`),
        }))
      : [
          {
            number: 1,
            text: pdf.text,
            activities: activities.map((activity) => `${activity.order}`),
          },
        ];

  return {
    text: pdf.text,
    activities,
    pages,
    warnings: pdf.warnings,
  };
}

export function buildChecklist(activities: DocumentActivity[]): ActivityChecklist {
  const byType: Record<string, { total: number; completed: number }> = {};
  const byDifficulty: Record<string, { total: number; completed: number }> = {};
  let completed = 0;
  let inProgress = 0;
  let estimatedTotalMinutes = 0;
  let completedMinutes = 0;

  for (const act of activities) {
    estimatedTotalMinutes += act.estimatedMinutes || 0;

    const typeKey = act.type;
    if (!byType[typeKey]) byType[typeKey] = { total: 0, completed: 0 };
    byType[typeKey].total++;

    const diffKey = act.difficulty || "easy";
    if (!byDifficulty[diffKey]) byDifficulty[diffKey] = { total: 0, completed: 0 };
    byDifficulty[diffKey].total++;

    if (act.completed) {
      completed++;
      completedMinutes += act.estimatedMinutes || 0;
      byType[typeKey].completed++;
      byDifficulty[diffKey].completed++;
    } else if (act.attempts.length > 0) {
      inProgress++;
    }
  }

  return {
    total: activities.length,
    completed,
    inProgress,
    notStarted: activities.length - completed - inProgress,
    byType,
    byDifficulty,
    estimatedTotalMinutes,
    completedMinutes,
  };
}

export async function processDocument(
  fileBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<ProcessedDocument> {
  const ext = fileName.split(".").pop()?.toLowerCase();
  const fileType = ext === "pdf" ? "pdf" : ext === "pptx" ? "pptx" : ext === "docx" ? "docx" : "unknown";

  if (fileType === "unknown") {
    throw new Error(`Unsupported file type: ${mimeType}`);
  }

  let result: Extraction;

  switch (fileType) {
    case "pdf":
      result = await extractPdfActivities(fileBuffer);
      break;
    case "pptx":
      result = await extractPptxActivities(fileBuffer);
      break;
    case "docx":
      result = await extractDocxActivities(fileBuffer);
      break;
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }

  // Convert activities to full DocumentActivity with STABLE ids: a worksheet's
  // progress must survive a reload, so the id is derived from the activity's
  // position and a short content hash rather than a random token.
  const fullActivities: DocumentActivity[] = result.activities.map((act, index) => ({
    ...act,
    id: `act-${index}-${stableHash(`${act.title}\u0000${act.content}`).slice(0, 8)}`,
    completed: false,
    attempts: [],
  }));

  // Detect subject from content
  const subject = detectSubject(result.text);
  const topics = extractTopics(result.text);
  const gradeLevel = detectGradeLevel(result.text);

  const checklist = buildChecklist(fullActivities);
  const wordCount = result.text.split(/\s+/).filter(Boolean).length;
  const extractedAt = new Date().toISOString();
  const title = fileName.replace(/\.[^.]+$/, "");

  // Rebuild page activity references with the FINAL ids (progress is keyed by
  // activity id, so an order number would break the tracker).
  const pages = result.pages.map((page) => ({
    ...page,
    activities: fullActivities
      .filter((activity) => (activity.pageNumber ?? 1) === page.number)
      .map((activity) => activity.id),
  }));

  const structured = buildStructuredDocument({
    id: generateId(),
    fileType,
    title,
    subject,
    gradeLevel,
    topics,
    pages: result.pages.map((page) => ({
      number: page.number,
      text: page.text,
      imageCount: page.imageCount,
    })),
    activities: fullActivities,
    extraFigures: result.figures,
    warnings: result.warnings,
    extractedAt,
  });

  return {
    id: generateId(),
    fileName,
    fileType,
    title,
    subject,
    gradeLevel,
    topics,
    fullText: result.text,
    pages,
    activities: fullActivities,
    activityChecklist: checklist,
    structured,
    extractedAt,
    wordCount,
    pageCount: result.pages.length,
  };
}

function detectSubject(text: string): string {
  const lower = text.toLowerCase();
  const subjects: Record<string, string[]> = {
    "math": ["algebra", "geometry", "calculus", "equation", "formula", "calculate", "solve", "fraction", "decimal", "percentage", "graph", "function", "derivative", "integral", "matrix", "vector", "probability", "statistics"],
    "science": ["biology", "chemistry", "physics", "experiment", "hypothesis", "observation", "cell", "atom", "molecule", "force", "energy", "motion", "wave", "light", "sound", "electricity", "magnetism", "photosynthesis", "respiration", "evolution", "dna", "gene"],
    "english": ["grammar", "vocabulary", "reading", "writing", "essay", "paragraph", "sentence", "noun", "verb", "adjective", "punctuation", "spelling", "comprehension", "literature", "poem", "story", "character", "plot", "theme"],
    "history": ["history", "war", "revolution", "empire", "civilization", "ancient", "medieval", "modern", "century", "timeline", "cause", "effect", "treaty", "constitution", "democracy", "republic", "monarchy"],
    "geography": ["geography", "map", "country", "continent", "climate", "latitude", "longitude", "hemisphere", "ocean", "river", "mountain", "desert", "population", "urban", "rural", "coordinate"],
    "computer_science": ["programming", "algorithm", "code", "function", "variable", "loop", "condition", "array", "object", "class", "method", "debug", "syntax", "compile", "execute", "variable", "data structure"],
    "languages": ["conjugation", "tense", "gender", "article", "pronoun", "preposition", "vocabulary", "translation", "sentence", "dialogue", "conversation"],
  };

  const scores: Record<string, number> = {};
  for (const [subject, keywords] of Object.entries(subjects)) {
    scores[subject] = keywords.filter(k => lower.includes(k)).length;
  }

  const topSubject = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return topSubject && topSubject[1] > 0 ? topSubject[0] : "other";
}

function extractTopics(text: string): string[] {
  const lower = text.toLowerCase();
  const topics = new Set<string>();

  // Common educational topics
  const topicPatterns = [
    "fractions", "decimals", "percentages", "ratios", "proportions",
    "algebra", "linear equations", "quadratic equations", "polynomials",
    "geometry", "triangles", "circles", "angles", "area", "perimeter", "volume",
    "functions", "graphs", "coordinates", "slope", "intercept",
    "calculus", "derivatives", "integrals", "limits",
    "probability", "statistics", "mean", "median", "mode", "standard deviation",
    "cells", "dna", "genetics", "evolution", "ecosystem", "photosynthesis",
    "atoms", "molecules", "chemical reactions", "periodic table", "bonding",
    "forces", "motion", "energy", "waves", "electricity", "magnetism",
    "grammar", "parts of speech", "sentence structure", "punctuation",
    "essay writing", "creative writing", "reading comprehension",
    "world war", "ancient civilizations", "revolution", "constitution",
    "maps", "climate zones", "biomes", "population", "urbanization",
    "programming", "algorithms", "data structures", "object oriented",
  ];

  for (const topic of topicPatterns) {
    if (lower.includes(topic)) topics.add(topic);
  }

  return Array.from(topics).slice(0, 10);
}

function detectGradeLevel(text: string): string {
  const lower = text.toLowerCase();

  if (/(grade|year)\s*[1-3]\b/i.test(text) || /(elementary|primary)\s*school/i.test(text)) return "elementary";
  if (/(grade|year)\s*[4-6]\b/i.test(text) || /(middle|intermediate)\s*school/i.test(text)) return "middle_school";
  if (/(grade|year)\s*[7-9]\b/i.test(text) || /(high\s*school|secondary)\s*school/i.test(text)) return "high_school";
  if (/(grade|year)\s*1[0-2]\b/i.test(text) || /(college|university|undergraduate)/i.test(text)) return "college";

  // Default based on vocabulary complexity
  const complexWords = (text.match(/\b(analyze|evaluate|synthesize|hypothesis|derivative|integral|molecule|ecosystem|constitution|algorithm|synthesis)\b/gi) || []).length;
  if (complexWords > 5) return "college";
  if (complexWords > 2) return "high_school";

  return "middle_school";
}