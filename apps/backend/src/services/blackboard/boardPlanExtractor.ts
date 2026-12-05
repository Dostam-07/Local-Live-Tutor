/**
 * Incremental Board Plan Extractor (Phase 4).
 * Watches streaming JSON deltas for the top-level `"whiteboard_operations"`
 * array and yields each complete operation object as soon as its closing brace
 * arrives — allowing concurrent board planning alongside speech generation.
 */
import { inferChalkKind } from "@local-live-tutor/shared";

export type ExtractedRawBoardOp = {
  objectId?: string;
  type: string;
  payload: Record<string, unknown>;
};

export class BoardPlanExtractor {
  private buffer = "";
  private arrayStart = -1;
  private cursor = 0;
  private finished = false;

  push(delta: string): ExtractedRawBoardOp[] {
    if (this.finished || !delta) return [];
    this.buffer += delta;

    if (this.arrayStart === -1) {
      const idx = this.findArrayStart(this.buffer);
      if (idx === -1) return [];
      this.arrayStart = idx;
      this.cursor = idx + 1;
    }

    const out: ExtractedRawBoardOp[] = [];
    while (this.cursor < this.buffer.length) {
      // Skip whitespace and commas
      while (
        this.cursor < this.buffer.length &&
        /[\s,]/.test(this.buffer[this.cursor] ?? "")
      ) {
        this.cursor++;
      }
      if (this.cursor >= this.buffer.length) break;

      const ch = this.buffer[this.cursor];
      if (ch === "]") {
        this.finished = true;
        break;
      }
      if (ch !== "{") {
        // Malformed element; bail out to full-turn repair
        this.finished = true;
        break;
      }

      const endIdx = this.findMatchingBrace(this.buffer, this.cursor);
      if (endIdx === -1) {
        // Object still streaming
        break;
      }

      const slice = this.buffer.slice(this.cursor, endIdx + 1);
      this.cursor = endIdx + 1;

      try {
        const parsed = JSON.parse(slice) as Record<string, unknown>;
        const normalized = normalizeParsedOp(parsed);
        if (normalized) out.push(normalized);
      } catch {
        // Ignore unparseable partial slice; full validation catches at end
      }
    }

    return out;
  }

  private findArrayStart(raw: string): number {
    const key = '"whiteboard_operations"';
    let pos = 0;
    while (pos < raw.length) {
      const idx = raw.indexOf(key, pos);
      if (idx === -1) return -1;
      // Ensure top-level object depth === 1
      let depth = 0;
      let inString = false;
      let escape = false;
      for (let i = 0; i < idx; i++) {
        const c = raw[i];
        if (inString) {
          if (escape) escape = false;
          else if (c === "\\") escape = true;
          else if (c === '"') inString = false;
        } else {
          if (c === '"') inString = true;
          else if (c === "{" || c === "[") depth++;
          else if (c === "}" || c === "]") depth--;
        }
      }
      if (!inString && depth === 1) {
        let i = idx + key.length;
        while (i < raw.length && /\s/.test(raw[i] ?? "")) i++;
        if (raw[i] !== ":") {
          pos = idx + key.length;
          continue;
        }
        i++;
        while (i < raw.length && /\s/.test(raw[i] ?? "")) i++;
        if (raw[i] === "[") return i;
        return -1;
      }
      pos = idx + key.length;
    }
    return -1;
  }

  private findMatchingBrace(raw: string, start: number): number {
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < raw.length; i++) {
      const c = raw[i];
      if (inString) {
        if (escape) escape = false;
        else if (c === "\\") escape = true;
        else if (c === '"') inString = false;
      } else {
        if (c === '"') inString = true;
        else if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) return i;
        }
      }
    }
    return -1;
  }
}

export function normalizeParsedOp(raw: Record<string, unknown>): ExtractedRawBoardOp | null {
  if (typeof raw.type !== "string" || !raw.type.trim()) return null;
  if (raw.type === "clear_region") return null; // append-only board rule
  const payload =
    raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
      ? { ...(raw.payload as Record<string, unknown>) }
      : Object.fromEntries(
          Object.entries(raw).filter(([k]) => k !== "type" && k !== "objectId"),
        );

  if ((raw.type === "write" || raw.type === "draw_equation") && !payload.kind) {
    const txt = String(payload.text ?? payload.latex ?? "");
    if (txt) payload.kind = inferChalkKind(txt);
  }
  const objectId =
    typeof raw.objectId === "string"
      ? raw.objectId
      : typeof payload.objectId === "string"
        ? payload.objectId
        : undefined;
  return { objectId, type: raw.type, payload };
}
