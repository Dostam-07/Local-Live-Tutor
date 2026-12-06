/**
<<<<<<< HEAD
 * PDF text and page-image extraction without native dependencies (ADR-0006).
 *
 * Phase 2 needs more than "some text": activities must carry page numbers,
 * questions must stay separable (so line structure has to survive), and a
 * scanned page must yield an image the vision model can read.
 *
 * The parser walks indirect objects, resolves each page's /Contents streams in
 * document order, and harvests text with line breaks. Images referenced by a
 * page's /XObject resources are returned as JPEG (passthrough) or PNG (encoded
 * from raw grayscale/RGB samples). Unsupported image codecs are reported, not
 * silently dropped.
 */
import { deflateSync, inflateSync, inflateRawSync } from "node:zlib";

const MAX_STREAM_BYTES = 20 * 1024 * 1024;
const MAX_IMAGES = 6;

export interface PdfPageText {
  number: number;
  text: string;
  imageCount: number;
}

export interface PdfPageImage {
  page: number;
  mime: "image/jpeg" | "image/png";
  base64: string;
  width?: number;
  height?: number;
}

export type PdfExtract = {
  /** Whole-document text, pages joined by a blank line (legacy callers). */
  text: string;
  pageCount: number;
  pages: PdfPageText[];
  images: PdfPageImage[];
  /** True when the document has pages but almost no text layer (a scan). */
  scanned: boolean;
  warnings: string[];
};

interface PdfObject {
  number: number;
  /** Offset of the object body in the latin1 string. */
  bodyStart: number;
  bodyEnd: number;
  dict: string;
  /** Raw (still encoded) stream bytes, when the object has a stream. */
  stream?: Buffer;
}

=======
 * PDF text extraction without native dependencies (ADR-0006).
 *
 * Walks the raw PDF for stream objects, inflates FlateDecode streams with
 * node:zlib, and harvests text from the content-stream text-showing operators
 * (Tj / TJ / ' / "). Handles the vast majority of text PDFs (word processors,
 * exports, slides). Scanned/image PDFs yield little text — the caller detects
 * that and falls back to vision extraction or asks the student to rephrase.
 */
import { inflateSync, inflateRawSync } from "node:zlib";

const MAX_STREAM_BYTES = 20 * 1024 * 1024;

/** Inflates a stream body when a known filter is present; passes text through. */
function decodeStream(raw: Buffer, dict: string): Buffer | null {
  try {
    if (/\/FlateDecode/.test(dict)) {
      // Some producers emit RawDeflate; try standard, then raw.
      try {
        return inflateSync(raw);
      } catch {
        return inflateRawSync(raw);
      }
    }
    if (/\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode|\/JBIG2Decode/.test(dict)) {
      return null; // image data — no text to harvest here
    }
    if (dict.includes("/Filter")) return null; // unknown filter
    return raw; // uncompressed
  } catch {
    return null;
  }
}

/** Extracts literal strings from a decoded content stream, in order. */
function harvestText(content: string): string {
  const out: string[] = [];
  // (string) Tj  |  (string) '  |  (string) "
  const simple = /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")/g;
  // [(s1) num (s2) ...] TJ
  const array = /\[((?:\\.|[^\]])*)\]\s*TJ/g;
  // td/Td/T*/ET movement → whitespace (keeps words from gluing across lines)
  const breaks = /(?:(?:-?\d+(?:\.\d+)?\s+){2}(?:Td|TD)|T\*|ET|BT)/g;

  let match: RegExpExecArray | null;
  while ((match = simple.exec(content)) !== null) {
    out.push(unescapePdfString(match[1] ?? ""));
  }
  while ((match = array.exec(content)) !== null) {
    const inner = match[1] ?? "";
    const parts: string[] = [];
    const partRe = /\(((?:\\.|[^\\()])*)\)|(-?\d+(?:\.\d+)?)/g;
    let part: RegExpExecArray | null;
    while ((part = partRe.exec(inner)) !== null) {
      if (part[1] !== undefined) {
        parts.push(unescapePdfString(part[1]));
      } else if (Number(part[2]) < -180) {
        parts.push(" "); // large kern = word/line gap
      }
    }
    out.push(parts.join(""));
  }
  if (out.length === 0) return "";
  // Insert breaks where positioning operators appear.
  const spaced = content.replace(breaks, "\n");
  void spaced; // breaks are informational only; operator order already preserved
  return out.join(" ").replace(/\s+/g, " ").trim();
}

/** Resolves PDF string escapes (\n \r \t \b \f \( \) \\ and octal). */
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
function unescapePdfString(s: string): string {
  return s
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\b/g, "\b")
    .replace(/\\f/g, "\f")
    .replace(/\\([()\\])/g, "$1");
}

<<<<<<< HEAD
function decodeStream(raw: Buffer, dict: string): Buffer | null {
  try {
    if (/\/FlateDecode/.test(dict)) {
      try {
        return inflateSync(raw);
      } catch {
        return inflateRawSync(raw);
      }
    }
    if (/\/DCTDecode/.test(dict)) return raw; // JPEG bytes, used as an image
    if (/\/JPXDecode|\/CCITTFaxDecode|\/JBIG2Decode/.test(dict)) return null;
    if (dict.includes("/Filter")) return null;
    return raw;
  } catch {
    return null;
  }
}

/**
 * Harvest text while preserving line breaks. Text-positioning operators
 * (`T*`, `ET`, and a Td/TD with vertical movement) start a new line; x-only
 * moves do not, because they are often kerning within one line.
 */
function harvestText(content: string): string {
  const out: string[] = [];
  const token =
    /\(((?:\\.|[^\\()])*)\)\s*(?:Tj|'|")|\[((?:\\.|[^\]])*)\]\s*TJ|(T\*|ET)|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(?:Td|TD)/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(content)) !== null) {
    if (match[1] !== undefined) {
      out.push(unescapePdfString(match[1]));
      continue;
    }
    if (match[2] !== undefined) {
      const inner = match[2];
      const partRe = /\(((?:\\.|[^\\()])*)\)|(-?\d+(?:\.\d+)?)/g;
      let part: RegExpExecArray | null;
      while ((part = partRe.exec(inner)) !== null) {
        if (part[1] !== undefined) out.push(unescapePdfString(part[1]));
        else if (Number(part[2]) < -180) out.push(" ");
      }
      continue;
    }
    if (match[3] !== undefined) {
      out.push("\n");
      continue;
    }
    // Td / TD: a vertical move means a new line.
    if (Number(match[5]) !== 0) out.push("\n");
  }

  return out
    .join("")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function parseObjects(buf: Buffer, latin: string): Map<number, PdfObject> {
  const objects = new Map<number, PdfObject>();
  const objectRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;
  while ((match = objectRe.exec(latin)) !== null) {
    const number = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const endObj = latin.indexOf("endobj", bodyStart);
    const bodyEnd = endObj === -1 ? latin.length : endObj;
    const body = latin.slice(bodyStart, bodyEnd);
    const streamAt = body.indexOf("stream");
    let dict = body;
    let stream: Buffer | undefined;
    if (streamAt >= 0) {
      dict = body.slice(0, streamAt);
      let dataStart = bodyStart + streamAt + "stream".length;
      if (latin.charAt(dataStart) === "\r") dataStart++;
      if (latin.charAt(dataStart) === "\n") dataStart++;
      const endStream = latin.indexOf("endstream", dataStart);
      if (endStream > dataStart) {
        stream = buf.subarray(dataStart, endStream);
      }
    }
    objects.set(number, { number, bodyStart, bodyEnd, dict, stream });
  }
  return objects;
}

function resolveRef(dict: string, key: string): number | undefined {
  const match = new RegExp(`/${key}\\s+(\\d+)\\s+\\d+\\s+R`).exec(dict);
  return match ? Number(match[1]) : undefined;
}

function contentRefs(pageDict: string): number[] {
  const array = /\/Contents\s*\[([^\]]*)\]/.exec(pageDict);
  if (array) {
    const refs: number[] = [];
    const re = /(\d+)\s+\d+\s+R/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(array[1] ?? "")) !== null) refs.push(Number(match[1]));
    return refs;
  }
  const single = /\/Contents\s+(\d+)\s+\d+\s+R/.exec(pageDict);
  return single ? [Number(single[1])] : [];
}

function pageImageRefs(
  pageDict: string,
  objects: Map<number, PdfObject>,
): number[] {
  let resources = pageDict;
  const resourceRef = resolveRef(pageDict, "Resources");
  if (resourceRef !== undefined) {
    resources = objects.get(resourceRef)?.dict ?? "";
  }
  const xobject = /\/XObject\s*<<([\s\S]*?)>>/.exec(resources)?.[1];
  if (!xobject) return [];
  const refs: number[] = [];
  const re = /(\d+)\s+\d+\s+R/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xobject)) !== null) refs.push(Number(match[1]));
  return refs.filter((ref) => {
    const dict = objects.get(ref)?.dict ?? "";
    return /\/Subtype\s*\/Image/.test(dict);
  });
}

// ---------------------------------------------------------------------------
// PNG encoding for raw image samples
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(
  samples: Buffer,
  width: number,
  height: number,
  channels: 1 | 3,
): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 1 ? 0 : 2; // color type: gray / truecolor
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    samples.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function numberFromDict(dict: string, key: string): number | undefined {
  const match = new RegExp(`/${key}\\s+(\\d+)`).exec(dict);
  return match ? Number(match[1]) : undefined;
}

function extractImage(object: PdfObject): PdfPageImage | null {
  if (!object.stream) return null;
  const dict = object.dict;
  const width = numberFromDict(dict, "Width");
  const height = numberFromDict(dict, "Height");
  if (/\/Filter\s*\/DCTDecode/.test(dict)) {
    return {
      page: 0,
      mime: "image/jpeg",
      base64: Buffer.from(object.stream).toString("base64"),
      width,
      height,
    };
  }
  if (!/\/FlateDecode/.test(dict)) return null;
  if (!/\/DeviceGray|\/DeviceRGB/.test(dict)) return null;
  if (numberFromDict(dict, "BitsPerComponent") !== 8) return null;
  if (!width || !height) return null;
  const decoded = decodeStream(object.stream, dict);
  if (!decoded) return null;
  const channels: 1 | 3 = /\/DeviceRGB/.test(dict) ? 3 : 1;
  if (decoded.length < width * height * channels) return null;
  const png = encodePng(
    decoded.subarray(0, width * height * channels),
    width,
    height,
    channels,
  );
  return {
    page: 0,
    mime: "image/png",
    base64: png.toString("base64"),
    width,
    height,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function extractPdfText(buf: Buffer): PdfExtract {
  const latin = buf.toString("latin1");
  const objects = parseObjects(buf, latin);
  const warnings: string[] = [];

  const pageObjects = [...objects.values()]
    .filter((object) => /\/Type\s*\/Page\b(?!s)/.test(object.dict))
    .sort((a, b) => a.bodyStart - b.bodyStart);

  if (pageObjects.length === 0) {
    // Fallback: no page tree we can read; harvest every content-like stream.
    const texts: string[] = [];
    for (const object of objects.values()) {
      if (!object.stream) continue;
      if (object.stream.byteLength > MAX_STREAM_BYTES) continue;
      const decoded = decodeStream(object.stream, object.dict);
      if (!decoded) continue;
      const asText = decoded.toString("latin1");
      if (/(Tj|TJ|')\s/.test(asText) || /BT/.test(asText)) {
        const text = harvestText(asText);
        if (text) texts.push(text);
      }
    }
    const text = texts.join("\n\n").trim();
    return {
      text,
      pageCount: text ? 1 : 0,
      pages: text ? [{ number: 1, text, imageCount: 0 }] : [],
      images: [],
      scanned: false,
      warnings: pageObjects.length === 0 ? ["No page objects found; text recovered from streams."] : [],
    };
  }

  const pages: PdfPageText[] = [];
  const images: PdfPageImage[] = [];

  for (let index = 0; index < pageObjects.length; index++) {
    const page = pageObjects[index]!;
    const parts: string[] = [];
    for (const ref of contentRefs(page.dict)) {
      const content = objects.get(ref);
      if (!content?.stream) continue;
      if (content.stream.byteLength > MAX_STREAM_BYTES) continue;
      const decoded = decodeStream(content.stream, content.dict);
      if (!decoded) continue;
      const text = harvestText(decoded.toString("latin1"));
      if (text) parts.push(text);
    }
    const imageRefs = pageImageRefs(page.dict, objects);
    for (const ref of imageRefs) {
      const object = objects.get(ref);
      if (!object) continue;
      const image = extractImage(object);
      if (!image) {
        if (images.length < MAX_IMAGES) {
          warnings.push(`Unsupported embedded image on page ${index + 1}; skipped.`);
        }
        continue;
      }
      if (images.length >= MAX_IMAGES) continue;
      image.page = index + 1;
      images.push(image);
    }
    pages.push({
      number: index + 1,
      text: parts.join("\n").trim(),
      imageCount: imageRefs.length,
    });
  }

  const text = pages.map((page) => page.text).filter(Boolean).join("\n\n").trim();
  return {
    text,
    pageCount: pages.length,
    pages,
    images,
    scanned: pages.length > 0 && text.replace(/\s/g, "").length < 80 && images.length > 0,
    warnings,
  };
=======
export type PdfExtract = {
  text: string;
  pageCount: number;
};

/**
 * Extracts readable text from a PDF buffer. Best-effort: returns whatever
 * text operators were found (empty string when the PDF is image-only).
 */
export function extractPdfText(buf: Buffer): PdfExtract {
  const latin = buf.toString("latin1");
  const pageCount = (latin.match(/\/Type\s*\/Page[^s]/g) ?? []).length || 1;

  const texts: string[] = [];
  const streamRe = /stream\r?\n?/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin)) !== null) {
    const bodyStart = match.index + match[0].length;
    const dictStart = latin.lastIndexOf("<<", match.index);
    const dict = dictStart >= 0 ? latin.slice(dictStart, match.index) : "";
    const endIdx = latin.indexOf("endstream", bodyStart);
    if (endIdx < 0) break;
    const raw = buf.subarray(bodyStart, endIdx);
    if (raw.byteLength > MAX_STREAM_BYTES) continue;
    const decoded = decodeStream(raw, dict);
    if (!decoded) continue;
    // Content streams are either plain text or binary; only keep decodings
    // that actually look like text operators.
    const asText = decoded.toString("latin1");
    if (/(Tj|TJ|')\s/.test(asText) || /BT/.test(asText)) {
      const text = harvestText(asText);
      if (text) texts.push(text);
    }
    streamRe.lastIndex = endIdx;
  }

  return { text: texts.join("\n").trim(), pageCount };
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
}
