/**
 * Board flow layout (Phase 18).
 *
 * One engine owns every position on the board. It takes the lesson's blocks in
 * teaching order and returns a non-overlapping vertical document: sections,
 * reading-width text, wide media, and a media/text pair side by side when the
 * viewport can afford it.
 *
 * Pure on purpose. The renderer measures heights and hands them in; this module
 * decides where everything goes, so "nothing overlaps" is arithmetic rather
 * than a hope about CSS.
 */
export type BoardBlockKind = "section" | "text" | "equation" | "media" | "activity";

export interface BoardBlock {
  id: string;
  kind: BoardBlockKind;
  /** Measured height at the width this layout gives it, in board units. */
  height: number;
  /** width / height, when the block can be scaled (an image). */
  aspect?: number;
  /** A media block that may share a row with the text block that follows it. */
  pairWithNext?: boolean;
  /**
   * A floor for a visual's height: the room its frame needs for the heading and
   * caption around the drawing. A one-line diagram must not be squeezed below
   * its own furniture.
   */
  minHeight?: number;
}

export interface BoardLayoutOptions {
  /** Full viewport width in board units. */
  width: number;
  margin?: number;
  /** Comfortable reading measure for prose. */
  maxTextWidth?: number;
  /** How much room a diagram or image may take. */
  maxMediaWidth?: number;
  /**
   * The tallest a picture or diagram may be before it is scaled down. A visual
   * that is complete but taller than the window is not "visible by default", so
   * media keeps its ratio and gives up width rather than height.
   */
  maxMediaHeight?: number;
  /** Gap between two blocks in a row. */
  gutter?: number;
  /** Below this content width, nothing is placed side by side. */
  pairMinWidth?: number;
  /** Vertical gap after a section heading. */
  sectionGap?: number;
  /** Breathing room between two stacked blocks. */
  blockGap?: number;
}

export interface BoardBlockRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardLayout {
  blocks: BoardBlockRect[];
  /** Total document height, so the camera can tell where the end is. */
  height: number;
  /** The width the content column actually used. */
  contentWidth: number;
}

const DEFAULTS = {
  margin: 48,
  // A comfortable reading measure, wide enough to use a laptop screen.
  maxTextWidth: 880,
  maxMediaWidth: 1240,
  maxMediaHeight: Number.POSITIVE_INFINITY,
  gutter: 32,
  pairMinWidth: 980,
  sectionGap: 34,
  blockGap: 30,
};

function contentColumn(width: number, margin: number): number {
  // A narrow viewport (a phone, or any window at 200% zoom) gets a narrow
  // column: the old 280 floor pushed content wider than the screen it was
  // being shown on.
  return Math.max(120, width - margin * 2);
}

/**
 * Lay the lesson out top to bottom.
 *
 * Rules, in order:
 *  - a section heading starts a new block with extra space above it;
 *  - prose keeps a readable measure, aligned to the same left edge as media so
 *    the lesson reads as one document rather than two columns;
 *  - media (image, figure, table, graph, environment) may use the full content
 *    width and keeps its aspect ratio;
 *  - a media block flagged `pairWithNext` shares a row with the text block that
 *    follows it when the column is wide enough, so an explanation sits beside
 *    the diagram it explains;
 *  - everything else stacks.
 */
export function flowBoard(
  blocks: readonly BoardBlock[],
  options: BoardLayoutOptions,
): BoardLayout {
  const config = { ...DEFAULTS, ...options };
  const contentWidth = contentColumn(options.width, config.margin);
  const x0 = config.margin;
  /**
   * Media size: as wide as the column allows, but never taller than the
   * ceiling. When the height limit bites, the width shrinks with the ratio so
   * the drawing stays whole and undistorted.
   */
  const fitMedia = (
    naturalWidth: number,
    aspect: number | undefined,
    measuredHeight: number,
    minHeight = 0,
  ): { w: number; h: number } => {
    let w = naturalWidth;
    let h = aspect && aspect > 0 ? w / aspect : measuredHeight;
    h = Math.max(h, minHeight);
    if (h > config.maxMediaHeight) {
      h = config.maxMediaHeight;
      if (aspect && aspect > 0) w = Math.round(h * aspect);
    }
    return { w, h };
  };

  const rects: BoardBlockRect[] = [];
  let y = 0;

  let placedAny = false;
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;

    if (block.kind === "section") {
      const w = Math.min(contentWidth, config.maxTextWidth);
      if (y > 0) y += config.sectionGap;
      rects.push({ id: block.id, x: x0, y, w, h: block.height });
      y += block.height;
      placedAny = true;
      continue;
    }

    if (placedAny) y += config.blockGap;
    const next = blocks[index + 1];
    const canPair =
      block.kind === "media" &&
      Boolean(block.pairWithNext) &&
      next !== undefined &&
      (next.kind === "text" || next.kind === "equation") &&
      contentWidth >= config.pairMinWidth;

    if (canPair && next) {
      // The picture takes the larger share and keeps its aspect ratio; the
      // explanation keeps a readable measure beside it.
      const mediaWidth = Math.min(
        Math.round(contentWidth * 0.58),
        config.maxMediaWidth,
      );
      const fitted = fitMedia(mediaWidth, block.aspect, block.height, block.minHeight);
      const textWidth = Math.max(
        280,
        Math.min(config.maxTextWidth, contentWidth - fitted.w - config.gutter),
      );
      const mediaHeight = fitted.h;
      rects.push({ id: block.id, x: x0, y, w: fitted.w, h: mediaHeight });
      rects.push({
        id: next.id,
        x: x0 + fitted.w + config.gutter,
        y,
        w: textWidth,
        h: next.height,
      });
      y += Math.max(mediaHeight, next.height);
      placedAny = true;
      index += 1;
      continue;
    }

    if (block.kind === "media") {
      const fitted = fitMedia(
        Math.min(contentWidth, config.maxMediaWidth),
        block.aspect,
        block.height,
        block.minHeight,
      );
      rects.push({ id: block.id, x: x0, y, w: fitted.w, h: fitted.h });
      y += fitted.h;
      placedAny = true;
      continue;
    }

    // Prose, equations and activities keep their own comfortable width, on the
    // same left edge as the media above and below them.
    const w = Math.min(contentWidth, config.maxTextWidth);
    rects.push({ id: block.id, x: x0, y, w, h: block.height });
    y += block.height;
    placedAny = true;
  }

  return { blocks: rects, height: y, contentWidth };
}

/** Do two rectangles share any area? Used by the board's own assertions. */
export function rectsOverlap(a: BoardBlockRect, b: BoardBlockRect): boolean {
  return (
    a.x < b.x + b.w - 0.5 &&
    a.x + a.w > b.x + 0.5 &&
    a.y < b.y + b.h - 0.5 &&
    a.y + a.h > b.y + 0.5
  );
}

/** Every overlapping pair in a layout. Empty means the document is clean. */
export function findOverlaps(layout: BoardLayout): Array<[string, string]> {
  const overlaps: Array<[string, string]> = [];
  for (let i = 0; i < layout.blocks.length; i += 1) {
    for (let j = i + 1; j < layout.blocks.length; j += 1) {
      if (rectsOverlap(layout.blocks[i]!, layout.blocks[j]!)) {
        overlaps.push([layout.blocks[i]!.id, layout.blocks[j]!.id]);
      }
    }
  }
  return overlaps;
}
