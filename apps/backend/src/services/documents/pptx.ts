/**
 * PPTX text extraction.
 *
 * `pptx2json` returns a map of package part path -> parsed XML, and its parser
 * is a class. Both details are easy to get wrong, and a wrong call here fails
 * silently for every slide deck a student uploads. This module is the single
 * adapter: it unwraps the class, reads only the slide parts, and pulls text and
 * shape kinds out of the DrawingML tree.
 *
 * It does not attempt to understand a diagram. It records that a slide HAS one
 * (the shape's preset geometry) so later phases can route that page to vision.
 */
import PPTX2Json from "pptx2json";

export interface PptxSlide {
  /** 1-based slide number. */
  index: number;
  text: string;
  /** Preset geometry names found on the slide (rect, ellipse, rightArrow, ...). */
  shapeTypes: string[];
  /** True when the slide contains a picture or chart part reference. */
  hasVisual?: boolean;
}

export interface ParsedPptx {
  slides: PptxSlide[];
}

type XmlNode = Record<string, unknown>;

function asArray(value: unknown): XmlNode[] {
  if (Array.isArray(value)) return value as XmlNode[];
  if (value && typeof value === "object") return [value as XmlNode];
  return [];
}

function first(node: XmlNode, key: string): XmlNode | undefined {
  return asArray(node[key])[0];
}

/** Collect every a:t run inside one a:p paragraph, preserving order. */
function paragraphText(paragraph: XmlNode): string {
  const parts: string[] = [];
  for (const run of asArray(paragraph["a:r"])) {
    for (const text of asArray(run["a:t"])) {
      if (typeof text === "string") parts.push(text);
      else if (text && typeof text === "object" && "_" in text) {
        parts.push(String((text as { _?: unknown })._ ?? ""));
      }
    }
  }
  // Field runs (slide numbers, dates) carry their text in a:t too.
  for (const field of asArray(paragraph["a:fld"])) {
    for (const text of asArray(field["a:t"])) {
      if (typeof text === "string") parts.push(text);
    }
  }
  return parts.join("").trim();
}

function slideText(slideRoot: XmlNode): string {
  const cSld = first(slideRoot, "p:cSld");
  const spTree = cSld ? first(cSld, "p:spTree") : undefined;
  if (!spTree) return "";
  const paragraphs: string[] = [];
  for (const shape of asArray(spTree["p:sp"])) {
    const txBody = first(shape, "p:txBody");
    if (!txBody) continue;
    for (const paragraph of asArray(txBody["a:p"])) {
      const text = paragraphText(paragraph);
      if (text) paragraphs.push(text);
    }
  }
  return paragraphs.join("\n").replace(/[ \t]+/g, " ").trim();
}

function slideShapeTypes(slideRoot: XmlNode): string[] {
  const cSld = first(slideRoot, "p:cSld");
  const spTree = cSld ? first(cSld, "p:spTree") : undefined;
  const shapes = spTree ? asArray(spTree["p:sp"]) : [];
  const types = new Set<string>();
  for (const shape of shapes) {
    // Text boxes also carry a rect preset; only non-text shapes describe a
    // diagram, otherwise every slide would look like a figure.
    if (first(shape, "p:txBody")) continue;
    const spPr = first(shape, "p:spPr");
    const geometry = spPr ? first(spPr, "a:prstGeom") : undefined;
    const preset = geometry?.["$"] as { prst?: string } | undefined;
    if (preset?.prst) types.add(preset.prst);
  }
  return [...types];
}

/**
 * Parse a .pptx buffer. Slides are returned in presentation order; a part that
 * cannot be read is skipped rather than failing the whole upload.
 */
export async function parsePptx(buffer: Buffer): Promise<ParsedPptx> {
  const parser = new PPTX2Json({});
  const json = (await parser.buffer2json(buffer)) as Record<string, unknown>;
  const slideKeys = Object.keys(json)
    .map((key) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/.exec(key);
      return match ? { key, index: Number(match[1]) } : null;
    })
    .filter((entry): entry is { key: string; index: number } => entry !== null)
    .sort((a, b) => a.index - b.index);

  const slides: PptxSlide[] = [];
  for (const { key, index } of slideKeys) {
    const document = json[key] as XmlNode | undefined;
    const root = document ? first(document, "p:sld") : undefined;
    if (!root) continue;
    slides.push({
      index,
      text: slideText(root),
      shapeTypes: slideShapeTypes(root),
      hasVisual: shapeTypesIncludeVisual(root),
    });
  }
  return { slides };
}

function shapeTypesIncludeVisual(slideRoot: XmlNode): boolean {
  const cSld = first(slideRoot, "p:cSld");
  const spTree = cSld ? first(cSld, "p:spTree") : undefined;
  if (!spTree) return false;
  return asArray(spTree["p:pic"]).length > 0 || asArray(spTree["p:graphicFrame"]).length > 0;
}
