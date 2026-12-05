/**
 * Tolerant JSON extraction from model output (PRD §9 invalid-JSON handling).
 */

/** Removes markdown fences and trims whitespace. */
export function stripFences(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? text;
  return candidate.trim();
}

/** Extracts the first balanced JSON object from text, if any. */
export function extractJsonObject(text: string): string | undefined {
  const cleaned = stripFences(text);
  const start = cleaned.indexOf("{");
  if (start === -1) return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i += 1) {
    const char = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return cleaned.slice(start, i + 1);
    }
  }
  return undefined;
}

export function tryParseJsonObject(text: string): Record<string, unknown> | undefined {
  const candidate = extractJsonObject(text);
  if (!candidate) return undefined;
  try {
    const parsed = JSON.parse(candidate) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? sanitizeTutorCandidate(parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Strips empty placeholder fields that OpenRouter/Ollama models frequently
 * emit (`quiz: {}`, `quiz_grading: {}`, `subject: ""`) so schema validation
 * succeeds instead of falling back to raw JSON text.
 */
export function sanitizeTutorCandidate(raw: Record<string, unknown>): Record<string, unknown> {
  const out = { ...raw };
  for (const k of ["topic", "subject", "student_action", "misconception", "detected_progress"] as const) {
    if (typeof out[k] === "string" && out[k].trim() === "") {
      delete out[k];
    }
  }
  if (out.quiz && typeof out.quiz === "object") {
    const q = out.quiz as Record<string, unknown>;
    if (typeof q.question !== "string" || !q.question.trim() || typeof q.answer !== "string" || !q.answer.trim()) {
      delete out.quiz;
    }
  } else if (out.quiz !== undefined) {
    delete out.quiz;
  }
  if (out.quiz_grading && typeof out.quiz_grading === "object") {
    const g = out.quiz_grading as Record<string, unknown>;
    if (typeof g.correct !== "boolean" || typeof g.feedback !== "string") {
      delete out.quiz_grading;
    }
  } else if (out.quiz_grading !== undefined) {
    delete out.quiz_grading;
  }
  if (Array.isArray(out.flashcards)) {
    out.flashcards = out.flashcards.filter(
      (f) =>
        f &&
        typeof f === "object" &&
        typeof (f as Record<string, unknown>).front === "string" &&
        typeof (f as Record<string, unknown>).back === "string",
    );
  }
  return out;
}
