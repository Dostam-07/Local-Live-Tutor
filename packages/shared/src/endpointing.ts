/**
 * Semantic + Acoustic Endpointing (Phase 1).
 * Combines VAD silence duration with linguistic/mathematical completeness cues
 * so thinking pauses do not prematurely cut off the student, while complete
 * answers commit briskly.
 */

export type EndpointReason =
  | "waiting"
  | "terminal_punctuation"
  | "complete_short_utterance"
  | "incomplete_clause"
  | "incomplete_math"
  | "filler_pause"
  | "max_silence_cap";

export type EndpointDecision = {
  shouldCommit: boolean;
  recommendedSilenceMs: number;
  reason: EndpointReason;
  confidence: number;
};

export type EndpointInput = {
  transcript: string;
  silenceMs: number;
  isSpeaking: boolean;
  baseSilenceMs?: number;
  maxSilenceMs?: number;
};

const INCOMPLETE_MATH_RE =
  /(?:[+\-*/=^,(]\s*$|\b(?:plus|minus|times|divided by|multiplied by|equals|equal to|over|to the|squared|cubed|root of)\s*$|\bopen (?:parenthesis|paren|bracket)\b(?!.*\bclose (?:parenthesis|paren|bracket)\b))/i;

const FILLER_PAUSE_RE =
  /\b(?:um+|uh+|er+|ah+|hmm+|like|so|well|wait|hold on|let me think|one sec)\s*$/i;

const INCOMPLETE_CLAUSE_RE =
  /\b(?:and|or|but|because|since|although|though|if|when|while|unless|until|that|which|who|where|the|a|an|of|to|for|in|on|with|by|from|as)\s*$/i;

const TERMINAL_PUNCT_RE = /[.!?…।॥。！？]["')\]]*\s*$/;

function hasUnclosedDelimiter(text: string): boolean {
  let parens = 0;
  let brackets = 0;
  for (const ch of text) {
    if (ch === "(") parens++;
    else if (ch === ")" && parens > 0) parens--;
    else if (ch === "[") brackets++;
    else if (ch === "]" && brackets > 0) brackets--;
  }
  return parens > 0 || brackets > 0;
}

export function evaluateEndpointing(input: EndpointInput): EndpointDecision {
  const baseSilenceMs = input.baseSilenceMs ?? 800;
  const maxSilenceMs = input.maxSilenceMs ?? 2200;
  const text = input.transcript.trim();

  if (input.isSpeaking || text.length === 0) {
    return {
      shouldCommit: false,
      recommendedSilenceMs: baseSilenceMs,
      reason: "waiting",
      confidence: 0,
    };
  }

  if (input.silenceMs >= maxSilenceMs) {
    return {
      shouldCommit: true,
      recommendedSilenceMs: maxSilenceMs,
      reason: "max_silence_cap",
      confidence: 0.95,
    };
  }

  if (INCOMPLETE_MATH_RE.test(text) || hasUnclosedDelimiter(text)) {
    const threshold = Math.min(maxSilenceMs, Math.max(baseSilenceMs * 1.85, 1500));
    return {
      shouldCommit: input.silenceMs >= threshold,
      recommendedSilenceMs: threshold,
      reason: "incomplete_math",
      confidence: 0.85,
    };
  }

  if (FILLER_PAUSE_RE.test(text)) {
    const threshold = Math.min(maxSilenceMs, Math.max(baseSilenceMs * 2.0, 1700));
    return {
      shouldCommit: input.silenceMs >= threshold,
      recommendedSilenceMs: threshold,
      reason: "filler_pause",
      confidence: 0.85,
    };
  }

  if (TERMINAL_PUNCT_RE.test(text)) {
    // Give a spoken answer ~1s to continue: committing every sentence
    // separately turned one explanation into a new "problem" each time.
    const threshold = Math.min(baseSilenceMs, 1000);
    return {
      shouldCommit: input.silenceMs >= threshold,
      recommendedSilenceMs: threshold,
      reason: "terminal_punctuation",
      confidence: 0.92,
    };
  }

  if (INCOMPLETE_CLAUSE_RE.test(text)) {
    const threshold = Math.min(maxSilenceMs, Math.max(baseSilenceMs * 1.65, 1350));
    return {
      shouldCommit: input.silenceMs >= threshold,
      recommendedSilenceMs: threshold,
      reason: "incomplete_clause",
      confidence: 0.8,
    };
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 4) {
    const threshold = Math.min(baseSilenceMs, 900);
    return {
      shouldCommit: input.silenceMs >= threshold,
      recommendedSilenceMs: threshold,
      reason: "complete_short_utterance",
      confidence: 0.78,
    };
  }

  return {
    shouldCommit: input.silenceMs >= baseSilenceMs,
    recommendedSilenceMs: baseSilenceMs,
    reason: "waiting",
    confidence: 0.7,
  };
}
