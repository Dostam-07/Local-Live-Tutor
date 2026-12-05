/**
 * Structured-document cache (Phase 2).
 *
 * Re-processing a PDF on every `GET /activities` was both wasteful and a source
 * of drift: two code paths (upload and listing) had to agree on ids forever.
 * The structured document is now written once next to the upload and read back
 * with a size+mtime guard. If the source file changes, the cache is ignored.
 *
 * The cache never stores student progress; it is the extracted material only.
 */
import fs from "node:fs";
import path from "node:path";

import {
  buildDocumentBrief,
  type StructuredDocument,
  type Session,
} from "@local-live-tutor/shared";

interface CacheEnvelope {
  version: 1;
  source: { size: number; mtimeMs: number } | null;
  document: StructuredDocument;
}

export class DocumentCache {
  constructor(private readonly dir: string) {}

  private fileFor(sessionId: string): string {
    return path.join(this.dir, `${sessionId}-structured.json`);
  }

  save(sessionId: string, document: StructuredDocument, sourcePath?: string): void {
    try {
      let source: CacheEnvelope["source"] = null;
      if (sourcePath) {
        const stat = fs.statSync(sourcePath);
        source = { size: stat.size, mtimeMs: stat.mtimeMs };
      }
      const envelope: CacheEnvelope = { version: 1, source, document };
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.fileFor(sessionId), JSON.stringify(envelope), "utf8");
    } catch {
      // A cache failure must never fail an upload.
    }
  }

  load(sessionId: string, sourcePath?: string): StructuredDocument | undefined {
    try {
      const raw = fs.readFileSync(this.fileFor(sessionId), "utf8");
      const envelope = JSON.parse(raw) as CacheEnvelope;
      if (envelope.version !== 1 || !envelope.document) return undefined;
      if (sourcePath && fs.existsSync(sourcePath) && envelope.source) {
        const stat = fs.statSync(sourcePath);
        if (stat.size !== envelope.source.size || stat.mtimeMs !== envelope.source.mtimeMs) {
          return undefined;
        }
      }
      return envelope.document;
    } catch {
      return undefined;
    }
  }

  /** Tutor-facing brief for the context pack, when a document is cached. */
  brief(session: Session): string | undefined {
    if (!session.originalImagePath) return undefined;
    const document = this.load(session.id, session.originalImagePath);
    return document ? buildDocumentBrief(document) : undefined;
  }

  clear(sessionId: string): void {
    try {
      fs.rmSync(this.fileFor(sessionId), { force: true });
    } catch {
      // Best effort.
    }
  }
}
