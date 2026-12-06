/**
 * Document study (ADR-0006): the student uploads a photo or PDF of anything
 * study-related — a worksheet, textbook page, notes, an essay prompt — and it
 * becomes the session's study material.
 *
 * - Images → vision extraction (free vision models on OpenRouter; mock in
 *   tests).
 * - PDFs → dependency-free text extraction. Scanned/image-only PDFs (little
 *   or no extractable text) return a clear "upload a screenshot instead"
 *   error — vision models do not accept PDF bytes, and rendering pages to
 *   images would need native dependencies.
<<<<<<< HEAD
 * - DOCX → mammoth text extraction with activity detection.
 * - PPTX → pptx2json slide extraction with activity detection.
 *
 * All document types now support structured activity extraction for worksheets
 * with multiple exercises.
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
 */
import fs from "node:fs";
import path from "node:path";

import type { Session } from "@local-live-tutor/shared";

import { loadEnv } from "../../config/env.js";
import { Errors } from "../../errors.js";
import type { AppDeps } from "../../routes/index.js";
import { extractPdfText } from "./pdfText.js";
<<<<<<< HEAD
import { processDocument, type ProcessedDocument } from "./documentProcessor.js";
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d

const MAX_DOC_BYTES = 15 * 1024 * 1024;
/** Below this many extracted chars, a PDF is treated as scanned/image-only. */
const MIN_PDF_TEXT_CHARS = 80;

export type DocumentExtractResult = {
  text: string;
<<<<<<< HEAD
  kind: "image" | "pdf" | "docx" | "pptx";
  storagePath: string;
  processedDocument?: ProcessedDocument;
=======
  kind: "image" | "pdf";
  storagePath: string;
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
};

const VISION_MATERIAL_PROMPT =
  "You extract study material from images for an AI tutor. This may be math, science, English, history, geography, or any other subject — a worksheet, textbook page, notes, or an essay prompt. NEVER solve or answer the material. Transcribe everything relevant verbatim (questions, text, diagrams described in words). Return ONLY JSON: {\"text\": string, \"unclear\": boolean, \"unclearNote\": string?}.";

export async function extractDocument(
  deps: AppDeps,
  sessionId: string,
  doc: { base64: string; mime: string; ext: string },
): Promise<DocumentExtractResult> {
  const session = deps.sessions.getById(sessionId);
  if (!session) throw Errors.notFound("Session");

  const env = loadEnv();
  fs.mkdirSync(env.uploadDir, { recursive: true });
  const storagePath = path.join(env.uploadDir, `${sessionId}-doc.${doc.ext}`);

  let text = "";
<<<<<<< HEAD
  let processedDocument: ProcessedDocument | undefined;
  let kind: DocumentExtractResult["kind"] = "image";

  const buf = Buffer.from(doc.base64, "base64");
  if (buf.byteLength > MAX_DOC_BYTES) {
    throw Errors.validation("Document exceeds the 15 MB limit.");
  }

  fs.writeFileSync(storagePath, buf);

  if (doc.mime === "application/pdf") {
    kind = "pdf";
    const pdf = extractPdfText(buf);
    if (pdf.text.length >= MIN_PDF_TEXT_CHARS) {
      text = pdf.text;
      // Process for activities
      processedDocument = await processDocument(buf, `session-${sessionId}.pdf`, doc.mime);
    } else if (pdf.images.length > 0) {
      // Scanned PDF: no text layer, but the page images are real. Read a
      // bounded number of pages with vision instead of rejecting the upload.
      const transcripts: string[] = [];
      for (const image of pdf.images.slice(0, 4)) {
        try {
          transcripts.push(
            await visionExtract(
              deps,
              session,
              image.base64,
              image.mime,
              `Transcribe page ${image.page} of this scanned worksheet. Include every question, instruction, label and visible table. Never solve anything.`,
            ),
          );
        } catch {
          // Try the next page; one bad page must not sink the document.
        }
      }
      if (!transcripts.join("").trim()) {
        throw Errors.ocrUnclear(
          "This scanned PDF could not be read. Upload a clearer photo of each page, or type the topic and we'll start from there.",
        );
      }
      text = transcripts.join("\n\n");
      kind = "pdf";
    } else {
      throw Errors.ocrUnclear(
        "This looks like a scanned PDF (no selectable text and no readable page images). Upload a screenshot of the page instead, or type the topic and we'll start from there.",
      );
    }
  } else if (doc.mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    kind = "docx";
    processedDocument = await processDocument(buf, `session-${sessionId}.docx`, doc.mime);
    text = processedDocument.fullText;
  } else if (doc.mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation") {
    kind = "pptx";
    processedDocument = await processDocument(buf, `session-${sessionId}.pptx`, doc.mime);
    text = processedDocument.fullText;
  } else {
    // Image - use vision
    kind = "image";
=======
  if (doc.mime === "application/pdf") {
    const buf = Buffer.from(doc.base64, "base64");
    if (buf.byteLength > MAX_DOC_BYTES) {
      throw Errors.validation("Document exceeds the 15 MB limit.");
    }
    fs.writeFileSync(storagePath, buf);
    const pdf = extractPdfText(buf);
    if (pdf.text.length >= MIN_PDF_TEXT_CHARS) {
      text = pdf.text;
    } else {
      // Scanned (image-only) PDF: we cannot render pages without native
      // dependencies, and vision models do not accept PDF bytes. Ask the
      // student for a screenshot or the typed topic instead (PRD §14 states).
      throw Errors.ocrUnclear(
        "This looks like a scanned PDF (no selectable text). Upload a screenshot of the page instead, or type the topic and we'll start from there.",
      );
    }
  } else {
    const buf = Buffer.from(doc.base64, "base64");
    if (buf.byteLength > MAX_DOC_BYTES) {
      throw Errors.validation("Image exceeds the 15 MB limit.");
    }
    fs.writeFileSync(storagePath, buf);
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
    text = await visionExtract(deps, session, doc.base64, doc.mime);
  }

  if (!text.trim()) {
    throw Errors.ocrUnclear(
      "I could not read the document. Try a clearer photo, or type the topic instead.",
    );
  }
<<<<<<< HEAD
  // Cache the structured document once; listing and lesson routes read it
  // instead of parsing the file again.
  if (processedDocument?.structured) {
    deps.documents.save(sessionId, processedDocument.structured, storagePath);
  }
  return { text, kind, storagePath, processedDocument };
=======
  return { text, kind: doc.mime === "application/pdf" ? "pdf" : "image", storagePath };
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
}

async function visionExtract(
  deps: AppDeps,
  session: Session,
  base64: string,
  mime: string,
<<<<<<< HEAD
  instruction = "Extract the study material from this document.",
=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
): Promise<string> {
  const { provider } = await deps.registry.resolve();
  if (typeof provider.vision !== "function") {
    throw Errors.visionUnsupported();
  }
  const response = await provider.vision({
    imageBase64: base64,
    imageMime: mime,
    forceJson: true,
    messages: [
      { role: "system", content: VISION_MATERIAL_PROMPT },
<<<<<<< HEAD
      { role: "user", content: instruction },
=======
      { role: "user", content: "Extract the study material from this document." },
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
    ],
  });
  const parsed = JSON.parse(response.text) as {
    text?: string;
    unclear?: boolean;
    unclearNote?: string;
  };
  if (parsed.unclear || !parsed.text?.trim()) {
    throw Errors.ocrUnclear(parsed.unclearNote);
  }
  return parsed.text;
}
