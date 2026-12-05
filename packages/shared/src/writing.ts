/**
 * Writing assistance: diagnose the student's writing, never rewrite it.
 *
 * The product rule is deliberate. A rewrite is a black box that produces a
 * better paragraph and teaches nothing; the student learns by seeing what is
 * weak, why it is weak, and what question to ask of their own sentence.
 *
 * Every finding therefore carries an explanation and a guiding question, and
 * no field on any type in this module can hold replacement prose. The route
 * rejects any model output that tries to sneak one in.
 */

export type WritingFocus = "all" | "clarity" | "structure" | "grammar" | "evidence";

export type WritingSeverity = "strength" | "suggestion" | "priority";

export type WritingCategory =
  | "clarity"
  | "structure"
  | "grammar"
  | "word_choice"
  | "evidence"
  | "voice"
  | "mechanics";

export interface WritingMetrics {
  words: number;
  sentences: number;
  paragraphs: number;
  /** Mean words per sentence, rounded to one decimal. */
  averageSentenceWords: number;
  /** Sentences longer than 28 words. */
  longSentences: number;
  /** Longest sentence, in words. */
  longestSentenceWords: number;
  /** "to be" forms followed by a past participle, a reliable passive signal. */
  passiveHits: number;
  /** -ly adverbs (excluding common non-adverbs). */
  adverbHits: number;
  /** Words used three or more times, most frequent first. */
  repeatedWords: Array<{ word: string; count: number }>;
  /** Sentence openers used more than once. */
  repeatedOpeners: Array<{ word: string; count: number }>;
  /** Hedges: very, really, quite, basically, actually, just. */
  hedgeHits: number;
  /** Transition words used, in order of first appearance. */
  transitions: string[];
}

export interface WritingFinding {
  id: string;
  category: WritingCategory;
  severity: WritingSeverity;
  /** What the student should notice, in plain words. */
  title: string;
  /** Why it matters for a reader. Teaching, not a correction. */
  explanation: string;
  /** The student's own words, quoted verbatim (never a replacement). */
  excerpt: string;
  /** The question to ask of their own draft. */
  question: string;
  /** A concrete revision move the student performs themselves. */
  practice: string;
}

export interface WritingChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface WritingAnalysis {
  metrics: WritingMetrics;
  /** Ordered: strengths first, then priority, then suggestions. */
  findings: WritingFinding[];
  strengths: string[];
  /** The three highest-value revision moves, in order. */
  nextSteps: string[];
  /** Self-review checklist the student ticks off before resubmitting. */
  checklist: WritingChecklistItem[];
  /** Questions the student should be able to answer about their draft. */
  revisionQuestions: string[];
  /** Empty when the draft is too short to analyse. */
  notice?: string;
}

export interface AnalyzeWritingOptions {
  focus?: WritingFocus;
  /** Controls the reading-level expectation for long-sentence advice. */
  gradeLevel?: "elementary" | "middle_school" | "high_school" | "college";
  /** Cap on findings returned (default 8). */
  maxFindings?: number;
}

const HEDGES = ["very", "really", "quite", "basically", "actually", "just", "totally", "literally"];
const NON_ADVERBS = new Set([
  "only",
  "family",
  "early",
  "daily",
  "friendly",
  "likely",
  "lonely",
  "lovely",
  "silly",
  "holy",
  "reply",
  "apply",
  "supply",
  "rely",
]);
const BE_VERBS = ["is", "are", "was", "were", "be", "been", "being"];
const IRREGULAR_PARTICIPLES = new Set([
  "done",
  "made",
  "given",
  "taken",
  "seen",
  "known",
  "written",
  "spoken",
  "broken",
  "chosen",
  "driven",
  "eaten",
  "fallen",
  "forgotten",
  "got",
  "gotten",
  "held",
  "kept",
  "left",
  "lost",
  "meant",
  "met",
  "paid",
  "read",
  "run",
  "said",
  "sold",
  "sent",
  "shown",
  "shut",
  "sung",
  "spent",
  "stolen",
  "taught",
  "thought",
  "thrown",
  "told",
  "understood",
  "won",
]);
const TRANSITIONS = [
  "however",
  "therefore",
  "because",
  "although",
  "meanwhile",
  "furthermore",
  "consequently",
  "in addition",
  "for example",
  "for instance",
  "as a result",
  "in contrast",
  "on the other hand",
  "finally",
  "first",
  "second",
  "then",
];
const VAGUE_WORDS = ["thing", "things", "stuff", "something", "nice", "good", "bad", "a lot", "many"];

function words(text: string): string[] {
  return text.match(/[\p{L}\p{N}][\p{L}\p{N}'\-]*/gu) ?? [];
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/u)
    .map((s) => s.trim())
    .filter((s) => words(s).length > 0);
}

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z']/g, "");
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Count passive-voice signals: a "to be" form plus a past participle. */
export function countPassiveSignals(text: string): number {
  const tokens = words(text).map(normalizeWord);
  let hits = 0;
  for (let i = 0; i < tokens.length - 1; i++) {
    const current = tokens[i] ?? "";
    if (!BE_VERBS.includes(current)) continue;
    const next = tokens[i + 1] ?? "";
    if (IRREGULAR_PARTICIPLES.has(next) || /ed$/.test(next) || /en$/.test(next)) {
      hits++;
    }
  }
  return hits;
}

function countAdverbs(text: string): number {
  return words(text).filter((w) => {
    const n = normalizeWord(w);
    if (!n.endsWith("ly") || n.length < 5) return false;
    return !NON_ADVERBS.has(n);
  }).length;
}

function repeated(tokens: string[], minCount: number): Array<{ word: string; count: number }> {
  const counts = new Map<string, number>();
  const ignore = new Set([
    "the",
    "a",
    "an",
    "and",
    "or",
    "but",
    "of",
    "to",
    "in",
    "on",
    "at",
    "for",
    "with",
    "is",
    "are",
    "was",
    "were",
    "be",
    "it",
    "its",
    "this",
    "that",
    "i",
    "you",
    "we",
    "they",
    "he",
    "she",
    "my",
    "your",
    "our",
    "their",
    "as",
    "by",
    "from",
    "not",
    "have",
    "has",
    "had",
    "do",
    "does",
    "did",
    "so",
    "if",
    "then",
    "than",
    "there",
    "here",
    "what",
    "when",
    "which",
    "who",
    "how",
  ]);
  for (const token of tokens) {
    const word = normalizeWord(token);
    if (word.length < 4 || ignore.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([word, count]) => ({ word, count }));
}

function repeatedOpeners(list: string[]): Array<{ word: string; count: number }> {
  const counts = new Map<string, number>();
  for (const sentence of list) {
    const first = normalizeWord(words(sentence)[0] ?? "");
    if (!first) continue;
    counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([word, count]) => ({ word, count }));
}

/** Metrics only: cheap enough to run on every keystroke (debounced). */
export function measureWriting(text: string): WritingMetrics {
  const allWords = words(text);
  const sentenceList = splitSentences(text);
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean).length || (text.trim() ? 1 : 0);
  const sentenceWordCounts = sentenceList.map((s) => words(s).length);
  const lower = text.toLowerCase();

  return {
    words: allWords.length,
    sentences: sentenceList.length,
    paragraphs,
    averageSentenceWords: sentenceList.length
      ? round1(allWords.length / sentenceList.length)
      : 0,
    longSentences: sentenceWordCounts.filter((n) => n > 28).length,
    longestSentenceWords: sentenceWordCounts.reduce((max, n) => Math.max(max, n), 0),
    passiveHits: countPassiveSignals(text),
    adverbHits: countAdverbs(text),
    repeatedWords: repeated(allWords, 3),
    repeatedOpeners: repeatedOpeners(sentenceList),
    hedgeHits: allWords.filter((w) => HEDGES.includes(normalizeWord(w))).length,
    transitions: TRANSITIONS.filter((t) => lower.includes(t)),
  };
}

function excerpt(sentence: string, maxWords = 18): string {
  const parts = sentence.trim().split(/\s+/);
  if (parts.length <= maxWords) return sentence.trim();
  return `${parts.slice(0, maxWords).join(" ")}...`;
}

function longestSentence(text: string): string {
  return splitSentences(text).reduce((longest, s) => (words(s).length > words(longest).length ? s : longest), "");
}

function firstSentenceWith(text: string, predicate: (s: string) => boolean): string {
  return splitSentences(text).find(predicate) ?? longestSentence(text);
}

/**
 * Produce the nine-or-fewer findings, ordered by value to the student.
 * Never returns replacement prose: every field either describes a pattern,
 * quotes the student's own words, or asks a question.
 */
export function analyzeWriting(text: string, options: AnalyzeWritingOptions = {}): WritingAnalysis {
  const clean = text.trim();
  const focus = options.focus ?? "all";
  const maxFindings = options.maxFindings ?? 8;
  const gradeLevel = options.gradeLevel ?? "middle_school";
  const metrics = measureWriting(clean);
  const findings: WritingFinding[] = [];
  const strengths: string[] = [];

  if (metrics.words < 12) {
    return {
      metrics,
      findings: [],
      strengths: [],
      nextSteps: ["Write at least three sentences, then ask for a review of what you have."],
      checklist: [],
      revisionQuestions: [],
      notice: "There is not enough text to review yet. Aim for a few sentences first.",
    };
  }

  // ---- Strengths first (a review that opens with flaws teaches avoidance) ---
  if (metrics.sentences >= 4 && metrics.averageSentenceWords <= 20) {
    strengths.push("Your sentences are short enough to follow on one breath.");
  }
  if (metrics.paragraphs >= 2) {
    strengths.push(`You separated the draft into ${metrics.paragraphs} paragraphs, so the reader gets breaks.`);
  }
  if (metrics.transitions.length >= 2) {
    strengths.push(`You connect ideas with signposts (${metrics.transitions.slice(0, 3).join(", ")}).`);
  }
  if (metrics.passiveHits === 0) {
    strengths.push("You write in active voice almost everywhere, so someone is doing each action.");
  }
  if (metrics.hedgeHits <= 1 && metrics.words >= 40) {
    strengths.push("You commit to your claims instead of hedging every sentence.");
  }

  const longLimit = gradeLevel === "college" ? 125 : 28;
  if (metrics.longestSentenceWords > 28) {
    const sentence = longestSentence(clean);
    findings.push({
      id: "long-sentence",
      category: "clarity",
      severity: metrics.longestSentenceWords > 40 ? "priority" : "suggestion",
      title: `One sentence runs ${metrics.longestSentenceWords} words`,
      explanation:
        "Around 28 words a reader has to hold the start of the sentence in memory while finishing it. Splitting an idea into two sentences does not make it simpler; it makes it findable.",
      excerpt: excerpt(sentence),
      question: "How many separate claims are packed into this sentence?",
      practice: "Read it aloud. Every time you take a breath, consider a full stop.",
    });
  }

  if (metrics.paragraphs === 1 && metrics.words > 120) {
    findings.push({
      id: "single-block",
      category: "structure",
      severity: "priority",
      title: "The whole draft is one paragraph",
      explanation:
        "A paragraph is a promise about what is being discussed. Without breaks the reader has no map and cannot skip back to a point.",
      excerpt: excerpt(firstSentenceWith(clean, () => true)),
      question: "Where does the topic change from describing to arguing, or from cause to effect?",
      practice: "Put a blank line before each place where the subject changes. You will probably find two or three.",
    });
  }

  if (metrics.passiveHits >= 2) {
    const sentence = firstSentenceWith(clean, (s) => countPassiveSignals(s) > 0);
    findings.push({
      id: "passive-voice",
      category: "voice",
      severity: "suggestion",
      title: `${metrics.passiveHits} sentences hide who acts`,
      explanation:
        "Passive voice is not wrong, but it removes the actor. In an argument the reader wants to know who decided, who benefited, or who was responsible.",
      excerpt: excerpt(sentence),
      question: "Who or what actually performed this action?",
      practice: "Name the actor at the front of the sentence and see whether the meaning gets sharper or weaker.",
    });
  }

  if (metrics.adverbHits >= 3) {
    findings.push({
      id: "adverb-cushion",
      category: "word_choice",
      severity: "suggestion",
      title: `${metrics.adverbHits} -ly adverbs are doing the verb's job`,
      explanation:
        "Adverbs often patch a verb that was not precise enough. Replacing the pair with one exact verb usually shortens the sentence and strengthens it at the same time.",
      excerpt: excerpt(firstSentenceWith(clean, (s) => /\w+ly\b/i.test(s))),
      question: "Which single verb would make the adverb unnecessary?",
      practice: "Delete each adverb. If the sentence still says what you meant, it was padding.",
    });
  }

  const topRepeated = metrics.repeatedWords[0];
  if (topRepeated) {
    const top = topRepeated;
    findings.push({
      id: "repetition",
      category: "word_choice",
      severity: "suggestion",
      title: `"${top.word}" appears ${top.count} times`,
      explanation:
        "Repetition is not automatically a flaw: a repeated key term can be the thread of an argument. It becomes a flaw when the repetition is unconscious and the sentence needed a different word.",
      excerpt: excerpt(firstSentenceWith(clean, (s) => new RegExp(`\\b${top.word}\\b`, "i").test(s))),
      question: "Is this word the topic, or is it a habit?",
      practice: "Keep the repeats where the term is the subject. Rewrite the rest with a more exact word or a pronoun.",
    });
  }

  const topOpener = metrics.repeatedOpeners[0];
  if (topOpener) {
    const top = topOpener;
    findings.push({
      id: "opener-rut",
      category: "structure",
      severity: "suggestion",
      title: `${top.count} sentences start with "${top.word}"`,
      explanation:
        "Parallel openings are a rhythm choice. When every sentence starts the same way, the paragraph reads as a list rather than as thinking.",
      excerpt: excerpt(firstSentenceWith(clean, (s) => normalizeWord(words(s)[0] ?? "") === top.word)),
      question: "Could this sentence start with the thing being acted on, or with the reason?",
      practice: "Rewrite exactly one of these openers. Leave the others; contrast is the point.",
    });
  }

  if (metrics.hedgeHits >= 3) {
    findings.push({
      id: "hedging",
      category: "clarity",
      severity: "suggestion",
      title: `${metrics.hedgeHits} hedges soften your claims`,
      explanation:
        "Words like very, really, and basically add emphasis but not information. On paper they often signal that the writer is not sure the claim will hold.",
      excerpt: excerpt(firstSentenceWith(clean, (s) => HEDGES.some((h) => new RegExp(`\\b${h}\\b`, "i").test(s)))),
      question: "Does removing this word change what the reader knows?",
      practice: "Cut one hedge per sentence and read the claim back. If it overstates, replace it with a specific number or example.",
    });
  }

  const vagueHits = VAGUE_WORDS.filter((v) => new RegExp(`\\b${v}\\b`, "i").test(clean));
  if (vagueHits.length >= 2) {
    findings.push({
      id: "vague-nouns",
      category: "clarity",
      severity: "suggestion",
      title: "Vague nouns leave the reader guessing",
      explanation:
        `Words like ${vagueHits.slice(0, 3).join(", ")} point at an idea without naming it. The reader supplies their own meaning, which is rarely yours.`,
      excerpt: excerpt(firstSentenceWith(clean, (s) => new RegExp(`\\b(${vagueHits.join("|")})\\b`, "i").test(s))),
      question: "What specifically is the thing, and can you name it in three words or fewer?",
      practice: "Underline each vague noun and write the precise noun above it.",
    });
  }

  if (metrics.transitions.length === 0 && metrics.sentences >= 4) {
    findings.push({
      id: "no-signposts",
      category: "structure",
      severity: "suggestion",
      title: "The ideas are not linked to each other",
      explanation:
        "A reader follows an argument through its joins: because, however, as a result. Without them every sentence looks equally important and equally unrelated.",
      excerpt: excerpt(firstSentenceWith(clean, () => true)),
      question: "Is the next sentence adding to the last one, contradicting it, or giving its cause?",
      practice: "Add one signpost where the relationship changes. One per paragraph is usually enough.",
    });
  }

  const grammarIssues: string[] = [];
  if (/\s{2,}/.test(clean)) grammarIssues.push("double spaces");
  if (/([.!?])\1{1,}/.test(clean)) grammarIssues.push("repeated punctuation");
  if (/\b(\w+)\s+\1\b/i.test(clean)) grammarIssues.push("a doubled word");
  if (/(^|[.!?]\s+)[a-z]/.test(clean)) grammarIssues.push("a sentence starting in lowercase");
  if (clean.length > 40 && !/[.!?]$/.test(clean)) grammarIssues.push("a missing final full stop");
  if (grammarIssues.length > 0) {
    findings.push({
      id: "mechanics",
      category: "mechanics",
      severity: "suggestion",
      title: "Small mechanical slips interrupt the reading",
      explanation:
        `A reader stumbles on mechanics before they can judge an idea. Found: ${grammarIssues.join(", ")}. These are proofreading fixes, not thinking fixes, so do them last.`,
      excerpt: excerpt(clean),
      question: "Which of these would a careful read-aloud have caught?",
      practice: "Read the draft backwards, sentence by sentence. It is easier to see the surface when the meaning is out of order.",
    });
  }

  if (focus === "evidence" && metrics.words >= 40) {
    findings.push({
      id: "evidence-check",
      category: "evidence",
      severity: "suggestion",
      title: "Check what each claim rests on",
      explanation:
        "Every factual sentence needs a source the reader can check: a date, a named study, a quoted line, or an observation. The claim and the evidence are different sentences, and both are needed.",
      excerpt: excerpt(firstSentenceWith(clean, (s) => /\b(is|are|was|were|will|causes?|proves?|shows?)\b/i.test(s))),
      question: "Which sentence here would you have to defend out loud, and with what?",
      practice: "Mark each claim with an S for sourced or an O for opinion. Unmarked claims are the gaps.",
    });
  }

  const order: Record<WritingSeverity, number> = { priority: 0, suggestion: 1, strength: 2 };
  const focusCategory: Partial<Record<WritingFocus, WritingCategory>> = {
    clarity: "clarity",
    structure: "structure",
    grammar: "mechanics",
    evidence: "evidence",
  };
  const ranked = [...findings]
    .filter((f) => focus === "all" || f.category === focusCategory[focus])
    .sort((a, b) => order[a.severity] - order[b.severity])
    .slice(0, maxFindings);

  const nextSteps = ranked
    .filter((f) => f.severity === "priority")
    .slice(0, 2)
    .map((f) => f.practice);
  for (const finding of ranked) {
    if (nextSteps.length >= 3) break;
    if (!nextSteps.includes(finding.practice)) nextSteps.push(finding.practice);
  }
  if (nextSteps.length === 0) {
    nextSteps.push("Pick the one sentence you are least happy with and explain to yourself why. Revise only that.");
  }

  const checklist: WritingChecklistItem[] = [
    { id: "read-aloud", label: "Read the draft aloud once", done: false },
    { id: "topic-sentence", label: "Each paragraph has a sentence that states its point", done: metrics.paragraphs >= 2 },
    { id: "breaths", label: "No sentence needs more than one breath", done: metrics.longestSentenceWords <= 28 },
    { id: "actor", label: "Every action has a named actor", done: metrics.passiveHits < 2 },
    { id: "examples", label: "Each claim has an example or a source", done: false },
    { id: "mechanics", label: "Final proofread after the ideas are settled", done: false },
  ];

  const revisionQuestions = [
    "What is the one sentence you would keep if you could keep only one?",
    "Who is reading this, and what do they already know?",
    "Which paragraph would you cut if you had to lose one?",
    "Where does your evidence stop and your opinion start?",
  ];

  return {
    metrics,
    findings: ranked,
    strengths,
    nextSteps,
    checklist,
    revisionQuestions,
    notice: undefined,
  };
}

/**
 * Compare two drafts of the student's own work. This is the assessment half of
 * the mode: it reports what improved and what did not, and never produces the
 * next draft.
 */
export interface RevisionComparison {
  before: WritingMetrics;
  after: WritingMetrics;
  improved: string[];
  unchanged: string[];
  regressed: string[];
  verdict: string;
}

export function compareRevisions(before: string, after: string): RevisionComparison {
  const a = measureWriting(before);
  const b = measureWriting(after);
  const improved: string[] = [];
  const regressed: string[] = [];
  const unchanged: string[] = [];

  const compare = (label: string, from: number, to: number, lowerIsBetter: boolean) => {
    if (from === to) {
      unchanged.push(`${label}: no change (${to})`);
      return;
    }
    const better = lowerIsBetter ? to < from : to > from;
    const line = `${label}: ${from} to ${to}`;
    if (better) improved.push(line);
    else regressed.push(line);
  };

  compare("Average sentence length", a.averageSentenceWords, b.averageSentenceWords, true);
  compare("Long sentences", a.longSentences, b.longSentences, true);
  compare("Passive signals", a.passiveHits, b.passiveHits, true);
  compare("Adverbs", a.adverbHits, b.adverbHits, true);
  compare("Hedges", a.hedgeHits, b.hedgeHits, true);
  compare("Word count", a.words, b.words, false);
  compare("Transition signposts", a.transitions.length, b.transitions.length, false);

  const verdict =
    improved.length > regressed.length
      ? "The revision moved the draft forward. Keep the changes you can explain."
      : regressed.length > improved.length
        ? "This revision traded one problem for another. Go back to the sentence that started it and try a smaller change."
        : "The revision is a lateral move: some things got clearer, some got tighter, and the core problem is still there.";

  return { before: a, after: b, improved, unchanged, regressed, verdict };
}

/**
 * Used by the route: reject any model output that smuggles in a rewritten
 * passage instead of an explanation.
 */
export function findRewriteLeak(value: unknown): string | null {
  const forbiddenKeys = /^(rewrite|rewritten|revisedText|replacement|suggestedText|fixedText|correctedText|newText)$/i;
  const walk = (node: unknown, path: string): string | null => {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const found = walk(node[i], `${path}[${i}]`);
        if (found) return found;
      }
      return null;
    }
    if (node && typeof node === "object") {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        if (forbiddenKeys.test(key)) return `${path}.${key}`;
        const found = walk(child, `${path}.${key}`);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(value, "$");
}

/**
 * The writing-mode prompt block. It is appended to the tutor's system prompt
 * when the lesson is in writing-assistance mode, and states the boundary the
 * route enforces.
 */
export const WRITING_COACH_PROMPT = `WRITING ASSISTANCE MODE
The student is improving their own writing. You are a writing coach, not a ghostwriter.

Hard rule: NEVER produce a rewritten sentence, paragraph, or draft. If you are about to output prose the student could paste in, stop. That includes "here is a better version", a corrected paragraph, or a short demonstration rewrite.

Instead, for each issue:
1. Name the pattern in plain words (what the reader experiences).
2. Quote the student's own words, briefly, as the example.
3. Explain why it affects the reader, in one or two sentences.
4. Ask one question that makes the student decide the fix.
5. Suggest a concrete revision MOVE (split, reorder, name the actor, add the source), never the revised text.

Open with one genuine strength. Keep the total to the three highest-value issues; a long list of flaws is not feedback. Treat mechanics as last: ideas before commas. Before you respond, run the ten-point quality checklist in your head.`;

const WRITING_REQUEST_PATTERNS = [
  /\b(review|check|improve|edit|proofread|feedback on)\b[^.?!]{0,50}\b(essay|paragraph|draft|writing|sentence|story|report)\b/i,
  /\bhow (can|could|do) i (improve|make .{0,24}better|strengthen)\b/i,
  /\b(give me|what) (feedback|notes) on (my|this) (writing|draft|essay)\b/i,
  /\bhelp me (revise|edit|improve) (my|this)\b/i,
  /\bwhat is wrong with (my|this) (writing|draft|essay|paragraph)\b/i,
];

/**
 * True when the student is asking for writing coaching rather than subject
 * teaching. The backend uses it to switch the tutor into Writing Assistance
 * Mode for that turn: a prompt layer on the same model, not a second tutor.
 */
export function isWritingAssistanceRequest(text: string): boolean {
  return WRITING_REQUEST_PATTERNS.some((pattern) => pattern.test(text));
}
