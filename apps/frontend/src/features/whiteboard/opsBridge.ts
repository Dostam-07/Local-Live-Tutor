/**
 * Op bridge (PRD §5.4): validated ops → tldraw shapes.
 * Board space is a normalized 0–1000 grid; the renderer scales it to the
 * actual canvas. Tutor ink is blue, student ink red (PRD palette).
 */
import {
  createShapeId,
  toRichText,
  type Editor,
  type TLShape,
  type TLShapeId,
  type TLDefaultColorStyle,
} from "tldraw";
import {
  INTERACTIVE_CONTROLS,
  flowBoard,
  illustrationById,
  sceneById,
  figureGeometry,
  graphGeometry,
  isRtlLanguage,
  tableGeometry,
  type BoardBlock,
  type BoardBlockKind,
  type LessonLanguage,
  type WhiteboardOperation,
} from "@local-live-tutor/shared";

/**
 * The lesson language for board rendering (roadmap: RTL board layout). The
 * workspace sets it once per session load/change; RTL languages mirror the
 * chalk flow (right-side column, right-aligned text).
 */
let boardLanguage: LessonLanguage | undefined;
export function setBoardLanguage(language: LessonLanguage | undefined): void {
  boardLanguage = language;
}
export function getBoardLanguage(): LessonLanguage | undefined {
  return boardLanguage;
}
function boardIsRtl(): boolean {
  return isRtlLanguage(boardLanguage);
}

export const BOARD_SPACE = 1000;

/** Chalk palette (ADR-0005): tutor white, student pink, accents yellow. */
export const COLORS = {
  tutor: "#F4F7F2",
  student: "#F9A8C2",
  highlight: "#FBD870",
};

/** Content-kind → tldraw color (user spec: color-coded chalk).
 *  question=blue · fact=white · answer=green · explanation=violet · key_idea=gold (boxed). */
const KIND_TL_COLORS: Record<string, TLDefaultColorStyle> = {
  question: "light-blue",
  fact: "white",
  answer: "light-green",
  explanation: "light-violet",
  key_idea: "yellow",
};

const TL_COLORS: Record<"tutor" | "student" | "highlight", TLDefaultColorStyle> = {
  tutor: "white",
  student: "light-red",
  highlight: "yellow",
};

function scale(value: number, size: number): number {
  return Math.round((value / BOARD_SPACE) * size);
}

function scalePair(pair: [number, number], size: number): { x: number; y: number } {
  return { x: scale(pair[0], size), y: scale(pair[1], size) };
}

function payloadColor(
  payload: Record<string, unknown>,
  actor: "tutor" | "student",
): TLDefaultColorStyle {
  // Content kind wins for tutor chalk (user spec: color-coded by type);
  // student ink stays pink so the student's own words are always findable.
  const kind = typeof payload.kind === "string" ? payload.kind : undefined;
  if (kind && kind in KIND_TL_COLORS && actor === "tutor") return KIND_TL_COLORS[kind]!;
  const custom = typeof payload.color === "string" ? payload.color : undefined;
  if (custom === COLORS.tutor) return TL_COLORS.tutor;
  if (custom === COLORS.student) return TL_COLORS.student;
  if (custom === COLORS.highlight) return TL_COLORS.highlight;
  return actor === "tutor" ? TL_COLORS.tutor : TL_COLORS.student;
}

/**
 * Slides a freshly created shape horizontally so its rendered bounds sit fully
 * on the board (LLMs emit x≈0 or long lines that overflow either edge).
 */
function fitXInsideBoard(
  editor: Editor,
  id: TLShapeId,
  canvasWidth: number,
  size: number,
): void {
  const b = editor.getShapePageBounds(id);
  if (!b) return;
  const margin = scale(30, size);
  let nx = b.x;
  if (b.x < margin) nx = margin;
  if (b.x + b.w > canvasWidth - margin) nx = Math.max(margin, canvasWidth - margin - b.w);
  if (Math.round(nx) !== Math.round(b.x)) {
    editor.updateShapes([{ id, type: editor.getShape(id)?.type ?? "text", x: nx }]);
  }
}

function newId(): TLShapeId {
  return createShapeId();
}

// ---- Deterministic chalk flow layout (user fix: overlapping, oversized,
// overflowing chalk). Model-emitted coordinates are IGNORED for text: every
// write lands in one left column, top-down, sized to the actual canvas —
// screen-size agnostic. Row advance uses the shape's REAL measured bounds
// right after creation (tldraw measures wrapped text synchronously for
// fixed-width boxes), so lines never collide. THE BOARD IS APPEND-ONLY
// (user spec: "a permanent record of the entire session — the question, every
// step, every attempt stays visible"): nothing is ever auto-erased. When the
// column grows past the viewport the board panel pans/zooms to the latest
// chalk instead of deleting the oldest. Erasing happens ONLY through the
// explicit Clear orb / end-of-lesson ritual.

/** Chalk size (user: it was too big and got cut). */
const CHALK_SCALE = 0.68;
const CHALK_LINE_PX = 26;
const CHALK_CHAR_PX = 11.5; // conservative estimate until real bounds are read

/** The answer bar overlays the lower part of the board — keep chalk above it. */
const BOTTOM_FRACTION = 0.66;

const layoutCursors = new WeakMap<Editor, number>();

/**
 * Phase 18: the board is one document. Every shape created by an op belongs to
 * a BLOCK, and `reflowBoard` owns where blocks go. The registry keeps them in
 * teaching order, which is what makes the sequence unbreakable.
 */
interface BoardBlockRecord {
  id: string;
  kind: BoardBlockKind;
  pair: boolean;
  /**
   * Intrinsic width / height of a visual block that can scale to the column
   * (an environment diagram, an interactive card). The layout uses it to give
   * the block its natural height instead of a fixed one, which is what used to
   * crop a diagram inside a frame that was too short for it.
   */
  aspect?: number;
}
const blockRegistry = new WeakMap<Editor, BoardBlockRecord[]>();
/**
 * A picture's true height is only known once it decodes, which can be after the
 * blocks below it were placed. This hook lets the renderer ask the panel for a
 * fresh pass, so a late-arriving size can never leave two blocks overlapping.
 */
const relayoutHooks = new WeakMap<Editor, () => void>();

export function onRelayoutRequest(editor: Editor, handler: () => void): void {
  relayoutHooks.set(editor, handler);
}

function requestRelayout(editor: Editor): void {
  try {
    relayoutHooks.get(editor)?.();
  } catch {
    // A layout hint must never break the op that asked for it.
  }
}
let blockSequence = 0;
const lastZoom = new WeakMap<Editor, number>();
/** Screen space reserved for the fixed app header above the board. */
const TOP_CHROME = 124;
/** Screen space reserved for the chat dock below the lesson. */
const BOTTOM_CHROME = 250;
const BOTTOM_CHROME_COMPACT = 240;

/**
 * The part of the window a lesson may use: below the app header and above the
 * chat dock. Everything that has to be visible at once (a whole picture, a
 * whole diagram) is sized against this, and the verification script reads the
 * same numbers from the board report instead of guessing its own.
 */
export function readingArea(canvas: { width: number; height: number }): {
  top: number;
  bottom: number;
  height: number;
  width: number;
} {
  const compact = canvas.width < 900;
  const dock = Math.min(compact ? BOTTOM_CHROME_COMPACT : BOTTOM_CHROME, canvas.height * 0.28);
  const top = TOP_CHROME;
  const bottom = Math.max(top + 60, canvas.height - dock);
  return { top, bottom, height: bottom - top, width: canvas.width };
}
/** Height of the laid-out document, so scrolling stops at the lesson end. */
const lastLayout = new WeakMap<Editor, { height: number; blocks: BoardDebugBlock[] }>();

function blockKindFor(op: WhiteboardOperation): BoardBlockKind {
  switch (op.type) {
    case "create_section":
      return "section";
    case "image":
    case "create_table":
    case "create_graph":
    case "create_figure":
    case "create_environment":
    case "create_interactive":
    case "create_visual":
    case "rectangle":
      return "media";
    case "draw_equation":
      return "equation";
    default:
      return "text";
  }
}

/**
 * The intrinsic shape of a visual block (Phase 19).
 *
 * An environment diagram and an interactive card are drawn to a known ratio,
 * so their block can be sized from its width instead of guessed at a fixed
 * height. Undefined means "measure the shapes and keep their own height".
 */
function visualAspectFor(op: WhiteboardOperation): number | undefined {
  if (op.type === "create_environment") {
    const kind = String(op.payload.kind ?? "cell");
    if (kind === "map") return 16 / 9;
    if (kind === "timeline") return undefined;
    return 3 / 2;
  }
  if (op.type === "create_visual") {
    // A 3D scene, a lab, a chart and a labelled plate each declare their own
    // shape: the plate keeps its drawn ratio, the others are UI that grows.
    const assetId = String(op.payload.id ?? "");
    const illustration = illustrationById(assetId);
    if (illustration) return illustration.width / illustration.height;
    return undefined;
  }
  // An interactive card is UI, not a picture: its height comes from the number
  // of controls it carries (see create_interactive), never from a ratio.
  return undefined;
}

/** Media that reads better with the explanation that follows it beside it. */
function pairsWithNext(op: WhiteboardOperation): boolean {
  return op.type === "image" || op.type === "create_figure" || op.type === "create_graph";
}

void BOTTOM_FRACTION; // kept for the clear_region ritual geometry
/** Created chalk ids (oldest first) per editor, in board order. */
const chalkQueue = new WeakMap<Editor, TLShapeId[]>();
/** Stable board objectId -> tldraw TLShapeId map (Phase 3). */
const objectShapeMap = new WeakMap<Editor, Map<string, TLShapeId>>();

function getObjectMap(editor: Editor): Map<string, TLShapeId> {
  let map = objectShapeMap.get(editor);
  if (!map) {
    map = new Map<string, TLShapeId>();
    objectShapeMap.set(editor, map);
  }
  return map;
}

function registerObjectShape(
  editor: Editor,
  op: WhiteboardOperation,
  shapeId: TLShapeId,
): void {
  const objId =
    op.objectId ??
    (typeof op.payload.objectId === "string" ? op.payload.objectId : undefined);
  if (objId) {
    getObjectMap(editor).set(objId, shapeId);
  }
}

function estimateChalkHeight(text: string, w: number): number {
  let lines = 0;
  for (const seg of text.split("\n")) {
    const per = Math.max(14, Math.floor(w / CHALK_CHAR_PX));
    lines += Math.max(1, Math.ceil(seg.length / per));
  }
  return lines * CHALK_LINE_PX + 10;
}

/**
 * No-op placeholder kept for API compatibility: the board is append-only, so
 * no room ever needs to be made. The camera pans to the latest chalk instead
 * (see scheduleChalkRelayout → panToLatestChalk).
 */
/**
 * Append-only placement: every block lands at the flow cursor, even below
 * the fold — the camera pans to the latest chalk instead of anything being
 * squeezed back on top of existing chalk (which would overlap).
 */
function placeAtCursor(y: number): number {
  return y;
}

/**
 * Where a board object currently is on SCREEN. Panels (environment, interactive)
 * use this so they sit inside their own block and scroll with the document
 * instead of floating over unrelated content.
 */
export function getObjectScreenRect(
  editor: Editor,
  objectId: string,
): { left: number; top: number; width: number; height: number } | undefined {
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id);
    if ((shape?.meta as { objectId?: string } | undefined)?.objectId !== objectId) continue;
    const b = editor.getShapePageBounds(id);
    if (!b) continue;
    const topLeft = editor.pageToScreen({ x: b.x, y: b.y });
    const zoom = editor.getZoomLevel();
    return {
      left: topLeft.x,
      top: topLeft.y,
      width: b.w * zoom,
      height: b.h * zoom,
    };
  }
  return undefined;
}

/** Subscribe a panel to camera and shape changes (used by the two panels). */
export function onBoardViewChange(
  editor: Editor,
  listener: () => void,
): () => void {
  const unsubscribe = editor.store.listen(listener, { scope: "session" });
  return unsubscribe;
}

export interface BoardDebugReport {
  height: number;
  blocks: BoardDebugBlock[];
  readingArea: { top: number; bottom: number; height: number; width: number };
}

export interface BoardDebugBlock {
  id: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface BlockGeometry {
  record: BoardBlockRecord;
  ids: TLShapeId[];
  x: number;
  y: number;
  w: number;
  h: number;
  imageIds: TLShapeId[];
  otherIds: TLShapeId[];
}

/**
 * Phase 18: the one layout pass.
 *
 * Measures each block (its shapes already exist), asks the shared engine where
 * every block belongs for this viewport, then moves the block's shapes together.
 * Because the engine returns a non-overlapping document, the board cannot end up
 * with content on top of content — no matter what order the model chalked it in.
 *
 * Media that can keep its proportions (a single image) is resized to the width
 * the engine assigns; everything else is translated, never distorted.
 */
export function reflowBoard(
  editor: Editor,
  canvasSize: { width: number; height: number },
): BoardDebugReport {
  const registry = blockRegistry.get(editor) ?? [];
  const byBlock = new Map<string, TLShapeId[]>();
  for (const id of editor.getCurrentPageShapeIds()) {
    const meta = editor.getShape(id)?.meta as { blockId?: string } | undefined;
    const blockId = meta?.blockId;
    if (!blockId) continue;
    const list = byBlock.get(blockId) ?? [];
    list.push(id);
    byBlock.set(blockId, list);
  }

  const geometry: BlockGeometry[] = [];
  for (const record of registry) {
    const ids = byBlock.get(record.id) ?? [];
    if (ids.length === 0) continue;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const imageIds: TLShapeId[] = [];
    const otherIds: TLShapeId[] = [];
    for (const id of ids) {
      const bounds = editor.getShapePageBounds(id);
      if (!bounds) continue;
      minX = Math.min(minX, bounds.x);
      minY = Math.min(minY, bounds.y);
      maxX = Math.max(maxX, bounds.x + bounds.w);
      maxY = Math.max(maxY, bounds.y + bounds.h);
      if (editor.getShape(id)?.type === "image") imageIds.push(id);
      else otherIds.push(id);
    }
    if (!Number.isFinite(minX) || maxX <= minX) continue;
    geometry.push({
      record,
      ids,
      x: minX,
      y: minY,
      w: maxX - minX,
      h: Math.max(1, maxY - minY),
      imageIds,
      otherIds,
    });
  }

  if (geometry.length === 0) {
    return { height: 0, blocks: [], readingArea: readingArea(canvasSize) };
  }

  /**
   * A picture's ratio comes from the ASSET, not from the shape's current size: a
   * shape once placed at the wrong height would otherwise teach the layout its
   * own distortion and keep it forever.
   */
  const intrinsicAspect = (shapeId: TLShapeId): number | undefined => {
    const shape = editor.getShape(shapeId);
    if (!shape || shape.type !== "image") return undefined;
    const recorded = shape.meta as { naturalW?: number; naturalH?: number };
    if ((recorded.naturalW ?? 0) > 0 && (recorded.naturalH ?? 0) > 0) {
      return recorded.naturalW! / recorded.naturalH!;
    }
    const props = shape.props as { assetId?: unknown; w?: number; h?: number };
    const asset = props.assetId
      ? (editor.getAsset(props.assetId as never) as { props?: { w?: number; h?: number } } | undefined)
      : undefined;
    const assetWidth = asset?.props?.w ?? 0;
    const assetHeight = asset?.props?.h ?? 0;
    if (assetWidth > 0 && assetHeight > 0) return assetWidth / assetHeight;
    const shapeWidth = props.w ?? 0;
    const shapeHeight = props.h ?? 0;
    return shapeWidth > 0 && shapeHeight > 0 ? shapeWidth / shapeHeight : undefined;
  };

  const blocks: BoardBlock[] = geometry.map((entry) => {
    const aspect =
      entry.record.kind === "media" && entry.imageIds.length > 0
        ? intrinsicAspect(entry.imageIds[0]!)
        : entry.record.aspect;
    return {
      id: entry.record.id,
      kind: entry.record.kind,
      height: entry.h,
      aspect,
      // 56 units: the panel's heading and its two-line caption.
      minHeight: entry.record.aspect ? 56 : undefined,
      // Only a single-image block is safe to pair: a figure or table keeps its
      // internal geometry, so squeezing it beside prose would overlap.
      pairWithNext: entry.record.pair && entry.imageIds.length > 0,
    };
  });

  // Widths come from the engine's own defaults: one source of truth for the
  // reading measure and the media ceiling (a local override here silently
  // defeated the widths the rest of the board was created at).
  const layout = flowBoard(blocks, {
    width: Math.max(180, canvasSize.width),
    // A visual may be complete yet taller than the window, and a visual taller
    // than the reading area is not visible by default. Cap it there; it keeps
    // its ratio and gives up width instead of losing its bottom.
    maxMediaHeight: readingArea(canvasSize).height,
  });
  const targets = new Map(layout.blocks.map((block) => [block.id, block]));

  const updates: Array<{ id: TLShapeId; type: string; x: number; y: number }> = [];
  for (const entry of geometry) {
    const target = targets.get(entry.record.id);
    if (!target) continue;

    let offsetY = 0;
    // A picture can be resized to the width the layout gave it.
    if (entry.imageIds.length > 0) {
      const imageId = entry.imageIds[0]!;
      const bounds = editor.getShapePageBounds(imageId);
      if (bounds && bounds.w > 0) {
        // Use BOTH numbers the engine decided: when the height ceiling bit, the
        // width shrank with the ratio, and deriving one from the other would
        // put the picture back at a height the block below did not reserve.
        const width = target.w;
        const height = target.h;
        editor.updateShapes([
          { id: imageId, type: "image", props: { w: width, h: height } },
        ] as never);
        // The caption (any non-image shape in the same block) sits under the
        // resized picture, not where the old height left it.
        const newBottom = target.y + height;
        for (const otherId of entry.otherIds) {
          const otherBounds = editor.getShapePageBounds(otherId);
          const shape = editor.getShape(otherId);
          if (!otherBounds || !shape) continue;
          updates.push({
            id: otherId,
            type: shape.type,
            x: target.x + (otherBounds.x - entry.x),
            y: newBottom + 10,
          });
        }
        offsetY = height - (entry.y + entry.h - (entry.y + entry.h));
        offsetY = 0;
      }
    }

    // A visual with a declared ratio (a cell, a map) is scaled to the width the
    // layout gave it, so the frame and the block agree on height.
    if (entry.record.aspect && entry.otherIds.length === 1) {
      const frameId = entry.otherIds[0]!;
      const frame = editor.getShape(frameId);
      if (frame && frame.type === "geo") {
        editor.updateShapes([
          {
            id: frameId,
            type: "geo",
            props: { w: target.w, h: target.h },
          },
        ] as never);
      }
    }

    const dx = target.x - entry.x;
    const dy = target.y - entry.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    for (const id of entry.ids) {
      if (entry.imageIds.length > 0 && id === entry.imageIds[0]) {
        const shape = editor.getShape(id);
        if (shape) updates.push({ id, type: shape.type, x: target.x, y: target.y });
        continue;
      }
      // Shapes already repositioned above (captions) are not moved twice.
      if (updates.some((update) => update.id === id)) continue;
      const shape = editor.getShape(id);
      const bounds = editor.getShapePageBounds(id);
      if (!shape || !bounds) continue;
      updates.push({ id, type: shape.type, x: bounds.x + dx, y: bounds.y + dy });
    }
  }

  if (updates.length > 0) editor.updateShapes(updates as never);

  // The next append starts below the whole document.
  layoutCursors.set(editor, layout.height + 40);
  panelCursors.set(editor, layout.height + 40);

  return {
    height: layout.height,
    readingArea: readingArea(canvasSize),
    blocks: layout.blocks.map((block) => {
      const record = geometry.find((entry) => entry.record.id === block.id)?.record;
      return {
        id: block.id,
        kind: record?.kind ?? "text",
        x: block.x,
        y: block.y,
        w: block.w,
        h: block.h,
      };
    }),
  };
}

/**
 * Keep the newest teaching step in view without shrinking the lesson: the board
 * scrolls, it does not zoom out to a thumbnail. The zoom is set once from the
 * content width and then left alone, so a learner who zooms keeps their zoom.
 */
/** Put the start of the lesson at the top of the viewport (on load). */
export function scrollToStart(
  editor: Editor,
  layout: { height: number; blocks: BoardDebugBlock[] },
): void {
  if (layout.blocks.length === 0) return;
  const screen = editor.getViewportScreenBounds();
  const sideRail = screen.width < 900 ? 16 : 168;
  const usableWidth = Math.max(240, screen.width - sideRail - 24);
  const contentWidth = Math.max(
    1,
    Math.max(...layout.blocks.map((block) => block.x + block.w)),
  );
  const zoom = Math.min(1, Math.max(0.55, usableWidth / (contentWidth + 96)));
  lastZoom.set(editor, zoom);
  lastLayout.set(editor, { height: layout.height, blocks: layout.blocks });
  // Start below the fixed app header rather than under it. A lesson short
  // enough to fit the window is centred in the space above the chat dock, so
  // the dock never covers the end of it.
  const visible = Math.max(200, screen.height - BOTTOM_CHROME) / zoom;
  const documentHeight = layout.height + 48;
  const slack = Math.max(0, visible - documentHeight);
  editor.setCamera({ x: 24 / zoom, y: TOP_CHROME / zoom + slack / 2 / zoom, z: zoom });
}

/**
 * Pan the lens by a screen-space delta (Phase 18).
 *
 * The whole board is one vertically scrolling document: a wheel turn moves the
 * lesson, and the camera is clamped to it so a learner can never scroll into
 * endless blank space above or below the teaching content.
 */
export function panBoard(editor: Editor, dxScreen: number, dyScreen: number): void {
  const camera = editor.getCamera();
  const zoom = camera.z || 1;
  const screen = editor.getViewportScreenBounds();
  const layout = lastLayout.get(editor);
  const visible = Math.max(200, screen.height - BOTTOM_CHROME) / zoom;
  // tldraw maps a page point to the screen as `(page + camera) * zoom`, so the
  // document's top sits at `TOP_CHROME` when the camera is positive, and
  // scrolling towards later content DECREASES the camera.
  const maxY = TOP_CHROME / zoom;
  const minY = layout ? Math.min(maxY, visible - (layout.height + 48)) : Number.NEGATIVE_INFINITY;
  const nextY = Math.min(Math.max(camera.y - dyScreen / zoom, minY), maxY);
  const nextX = camera.x - dxScreen / zoom;
  if (Math.abs(nextY - camera.y) < 0.5 && Math.abs(nextX - camera.x) < 0.5) return;
  editor.setCamera({ x: nextX, y: nextY, z: zoom });
}

export function scrollToNewest(
  editor: Editor,
  layout: { height: number; blocks: BoardDebugBlock[] },
): void {
  if (layout.blocks.length === 0) return;
  const screen = editor.getViewportScreenBounds();
  const compact = screen.width < 900;
  const sideRail = compact ? 16 : 168;
  const usableWidth = Math.max(240, screen.width - sideRail - 24);
  const contentWidth = Math.max(
    1,
    Math.max(...layout.blocks.map((block) => block.x + block.w)),
  );
  const fitZoom = Math.min(1, Math.max(0.55, usableWidth / (contentWidth + 96)));
  const zoom = lastZoom.get(editor) ?? fitZoom;
  lastZoom.set(editor, zoom);

  const visible =
    Math.max(200, screen.height - (compact ? BOTTOM_CHROME_COMPACT : BOTTOM_CHROME)) / zoom;
  // Bottom-align the document: the newest block sits just above the bottom
  // chrome, and the camera is clamped so the lesson never scrolls past its end.
  lastLayout.set(editor, { height: layout.height, blocks: layout.blocks });
  const documentBottom = layout.height + 48;
  const targetY = Math.min(TOP_CHROME / zoom, visible - documentBottom);
  editor.setCamera({
    x: 24 / zoom,
    y: Math.max(-documentBottom, targetY),
    z: zoom,
  });
}

export interface BoardDebugBlock {
  id: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Next free y in the chalk column; initializes below existing chalk so a
 *  reloaded board keeps writing underneath what is already there. */
function flowY(
  editor: Editor,
  size: number,
  canvasSize: { width: number; height: number },
): number {
  const top = Math.round(canvasSize.height * 0.2);
  const cached = layoutCursors.get(editor);
  if (cached !== undefined) return Math.max(cached, top);
  let y = top;
  for (const id of editor.getCurrentPageShapeIds()) {
    const b = editor.getShapePageBounds(id);
    if (b && b.x < scale(760, size)) y = Math.max(y, b.y + b.h + 12);
  }
  layoutCursors.set(editor, y);
  return y;
}

/**
 * Placement for structural panels (tables, graphs, figures). Their position is
 * derived from the bottom of the last structural panel, not from the chalk
 * cursor: the chalk column re-stacks text and must never drag a data panel
 * into another one.
 */
/** Cursor for data panels, kept per editor so replay order is deterministic. */
const panelCursors = new WeakMap<Editor, number>();

function structuralY(editor: Editor, canvasSize: { height: number }): number {
  const top = Math.round(canvasSize.height * 0.2);
  return Math.max(panelCursors.get(editor) ?? top, top);
}

/** Reserve the height a finished panel occupies before the next one is placed. */
function commitPanel(editor: Editor, bottomY: number): void {
  panelCursors.set(editor, bottomY);
}

function advanceCursor(editor: Editor, y: number): void {
  layoutCursors.set(editor, y);
}

/**
 * Spec §8–§9 (mark the part being explained, follow the explanation
 * visually): draws a bright annotation ring over the relative (0–1) focus
 * rectangle the tutor declared for the current image. The ring is part of
 * the chalk queue (animates in with the rest) and carries tutor actor
 * metadata so erase/clear treats it like tutor ink.
 */
function drawFocusRing(
  editor: Editor,
  imageId: TLShapeId,
  focus: unknown,
): void {
  if (!focus || typeof focus !== "object") return;
  const f = focus as { x?: number; y?: number; w?: number; h?: number };
  const bx = Number(f.x);
  const by = Number(f.y);
  const bw = Number(f.w);
  const bh = Number(f.h);
  if (![bx, by, bw, bh].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  if (bw <= 0 || bh <= 0) return;
  const b = editor.getShapePageBounds(imageId);
  if (!b) return;
  const ringId = `shape:${crypto.randomUUID()}` as TLShapeId;
  try {
    editor.createShapes([
      {
        id: ringId,
        type: "ellipse",
        x: b.x + bx * b.w - 6,
        y: b.y + by * b.h - 6,
        props: {
          w: Math.max(bw * b.w + 12, 24),
          h: Math.max(bh * b.h + 12, 24),
          fill: "none" as never,
          color: "orange" as never,
          dash: "dashed" as never,
          size: "m" as never,
        },
      },
    ]);
    const ring = editor.getShape(ringId);
    if (ring) {
      editor.updateShapes([
        { id: ringId, type: "ellipse", meta: { ...ring.meta, actor: "tutor", kind: "explanation" } },
      ]);
      enqueueChalk(editor, ringId);
    }
  } catch {
    // A failed annotation must never take down the board render.
  }
}

function enqueueChalk(editor: Editor, id: TLShapeId): void {
  const queue = chalkQueue.get(editor) ?? [];
  queue.push(id);
  chalkQueue.set(editor, queue);
}

/**
 * The single chalk column: fixed margin (LEFT in LTR lessons, RIGHT in RTL
 * lessons — roadmap: right-to-left chalk flow for Arabic/Hebrew), width
 * capped to the canvas.
 */
/**
 * The dock's width in board units, when it sits beside the lesson rather than
 * under it. Content starts after it, so a persistent panel can never cover the
 * chalk (WCAG 2.2 focus-not-obscured, and plain good manners).
 */
function dockInset(size: number): number {
  if (typeof window === "undefined" || window.innerWidth < 1024) return 0;
  const dock = document.querySelector(".chat-dock");
  if (!dock) return 0;
  const width = dock.getBoundingClientRect().width;
  return Math.round((width + 16) * (BOARD_SPACE / Math.max(1, size)));
}

function chalkColumn(
  canvasSize: { width: number },
  size: number,
  mode: "text" | "media" = "text",
): { x: number; w: number; rtl: boolean } {
  // The board is a document, not a column: prose keeps a readable measure
  // (~720 units, centred) and media may use the whole content width. Phase 18
  // moved the old 86%-of-canvas strip to these two widths so the layout engine
  // and the shapes agree on where a block starts.
  // A wide screen keeps the tutor panel beside the lesson, so the content column
  // starts after it instead of running underneath.
  const inset = dockInset(size);
  const marginX = scale(48, size) + inset;
  const contentW = Math.max(140, canvasSize.width - marginX - scale(48, size) - inset);
  // These caps must match packages/shared/src/boardLayout.ts (maxTextWidth /
  // maxMediaWidth), or a block is created at one width and laid out at another.
  const w =
    mode === "media"
      ? Math.min(contentW, scale(1240, size))
      : Math.min(contentW, scale(880, size));
  // Everything shares one left margin, so the lesson reads as one document.
  return { x: marginX, w, rtl: boardIsRtl() };
}

// ---- Post-render chalk relayout (the real no-overlap guarantee).
// tldraw wraps text asynchronously and re-wraps it AGAIN when the webfont
// finishes loading, so bounds read at creation time are stale — rows collided
// by a line or more. relayoutChalk re-stacks the whole chalk column from the
// REAL post-wrap bounds, in queue order. The column may extend below the
// fold; the panel pans the camera to the latest chalk (append-only board —
// nothing is ever erased to fit).
function relayoutChalk(
  editor: Editor,
  canvasSize: { width: number; height: number },
  _rolling: boolean,
): void {
  const top = Math.round(canvasSize.height * 0.2);
  const gap = 10;
  const queue = (chalkQueue.get(editor) ?? []).filter((id) => Boolean(editor.getShape(id)));
  chalkQueue.set(editor, queue);

  // Real, current heights (post-wrap, post-font-load).
  const oldBounds = new Map<TLShapeId, { x: number; y: number; w: number; h: number }>();
  for (const id of queue) {
    const b = editor.getShapePageBounds(id);
    if (b) oldBounds.set(id, { x: b.x, y: b.y, w: b.w, h: b.h });
  }

  // Target positions: one clean column from the top. It may grow past the
  // fold — that is BY DESIGN (append-only timeline); the camera handles it.
  const targets = new Map<TLShapeId, number>();
  let y = top;
  for (const id of queue) {
    const b = oldBounds.get(id);
    if (!b) continue;
    targets.set(id, y);
    y += b.h + gap;
  }

  const updates: Array<{ id: TLShapeId; type: string; y: number }> = [];
  const movedBy = new Map<TLShapeId, number>();
  for (const [id, targetY] of targets) {
    const b = oldBounds.get(id);
    if (!b) continue;
    const dy = Math.round(targetY - b.y);
    if (Math.abs(dy) >= 1) {
      updates.push({ id, type: editor.getShape(id)?.type ?? "text", y: b.y + dy });
      movedBy.set(id, dy);
    }
  }

  // Decorations (highlight ellipses, underlines) are not in the chalk queue;
  // keep them glued to the text they circle when that text re-stacks.
  const decor: Array<{ id: TLShapeId; type: string; y: number }> = [];
  if (movedBy.size > 0) {
    for (const sid of editor.getCurrentPageShapeIds()) {
      if (targets.has(sid)) continue;
      // Graph axes, figure boxes and table rules are STRUCTURAL: they are
      // positioned from data and must not be dragged along when chalk
      // re-stacks (that is what put a y-axis under the plot).
      if ((editor.getShape(sid)?.meta as { structural?: boolean } | undefined)?.structural) continue;
      const b = editor.getShapePageBounds(sid);
      if (!b) continue;
      for (const [tid, t] of oldBounds) {
        const intersects =
          b.x < t.x + t.w && b.x + b.w > t.x && b.y < t.y + t.h && b.y + b.h > t.y;
        if (intersects) {
          const dy = movedBy.get(tid);
          if (dy) decor.push({ id: sid, type: editor.getShape(sid)?.type ?? "geo", y: b.y + dy });
          break;
        }
      }
    }
  }

  if (updates.length + decor.length > 0) {
    editor.updateShapes([...updates, ...decor] as never);
  }
  layoutCursors.set(editor, y);
}

/**
 * Keeps the WHOLE session on screen (user spec: "all the info of that session
 * will be on the blackboard until it's a new session"). Instead of following
 * only the newest chalk, the camera zooms out to frame every board shape —
 * older questions and steps stay visible as the new ones are added. Below a
 * readable zoom floor (very long lessons) it falls back to following the
 * newest chalk, because 8% zoom is worse than scrolling; nothing is erased.
 */
function frameAllChalk(editor: Editor): void {
  const ids = Array.from(editor.getCurrentPageShapeIds());
  if (ids.length === 0) return;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const b = editor.getShapePageBounds(id);
    if (!b) continue;
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return;

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const vp = editor.getViewportPageBounds();
  const fitZoom = Math.min(vp.width / (width + 80), vp.height / (height + 80));

  // Fit the WHOLE lesson into the area between the floating header, the
  // right action rail and the chat dock. This keeps every AI explanation
  // visible instead of hiding the lower lines behind the dock.
  {
    const screen = editor.getViewportScreenBounds();
    const mobile = screen.width < 768;
    const topSafe = mobile ? 156 : 76;
    const bottomSafe = mobile ? 210 : 200;
    const leftSafe = mobile ? 16 : 24;
    const rightSafe = mobile ? 16 : 104;
    const availW = Math.max(200, screen.width - leftSafe - rightSafe);
    const availH = Math.max(200, screen.height - topSafe - bottomSafe);
    const zoom = Math.min(availW / (width + 60), availH / (height + 60), 1);
    if (zoom >= 0.25) {
      const camX = (leftSafe + (availW - width * zoom) / 2) / zoom - minX;
      const camY = (topSafe + (availH - height * zoom) / 2) / zoom - minY;
      editor.setCamera({ x: camX, y: camY, z: zoom });
      return;
    }
  }

  // Very long lesson: keep the readable zoom, follow the newest line.
  const queue = chalkQueue.get(editor) ?? [];
  let maxBottom = 0;
  for (const id of queue) {
    const b = editor.getShapePageBounds(id);
    if (b) maxBottom = Math.max(maxBottom, b.y + b.h);
  }
  const targetBottom = vp.y + vp.height * 0.62;
  if (maxBottom > targetBottom) {
    const cam = editor.getCamera();
    editor.setCamera({ x: cam.x, y: cam.y - (maxBottom - targetBottom), z: cam.z });
  }
}

/**
 * Schedules the post-render chalk relayout: once after paint (wrap settled),
 * once when the webfont finishes loading (tldraw re-wraps every text shape
 * then, which is what made rows collide), and once more as a safety net.
 * Idempotent — safe to call after every applied batch. `rolling` is retained
 * for call-site compatibility but ignored: the board is append-only, so the
 * relayout NEVER deletes shapes; the camera pans to the latest chalk instead.
 */
export function scheduleChalkRelayout(
  editor: Editor,
  canvasSize: { width: number; height: number },
  opts: { rolling?: boolean; frameAll?: boolean; follow?: boolean } = {},
): void {
  const run = () => {
    try {
      const layout = reflowBoard(editor, canvasSize);
      // On a reload the learner starts at the top of the lesson; new teaching
      // content scrolls into view as it lands.
      if (opts.follow !== false) scrollToNewest(editor, layout);
    } catch {
      // Layout is cosmetic — never let it take the board down.
    }
  };
  requestAnimationFrame(run);
  if (typeof document !== "undefined" && document.fonts?.ready) {
    void document.fonts.ready.then(() => run());
  }
  window.setTimeout(run, 400);
  window.setTimeout(run, 1100);
}

/**
 * Applies one validated op, then records everything it created as ONE block in
 * teaching order. Blocks - not individual shapes - are what the layout engine
 * moves, so a figure's boxes, arrows and caption can never drift apart.
 */
export function applyOpToEditor(
  editor: Editor,
  op: WhiteboardOperation,
  canvasSize: { width: number; height: number },
  opts: { rolling?: boolean } = {},
): TLShape[] {
  const before = new Set(editor.getCurrentPageShapeIds());
  const created = applyOpToEditorUnlaid(editor, op, canvasSize, opts);

  // Every shape the op added belongs to this block, including frames, focus
  // rings, table rules and figure arrows that the op creates internally.
  const fresh = Array.from(editor.getCurrentPageShapeIds()).filter((id) => !before.has(id));
  if (fresh.length === 0) return created;

  const block: BoardBlockRecord = {
    id: `blk-${(blockSequence += 1).toString(36)}`,
    kind: blockKindFor(op),
    pair: pairsWithNext(op),
    aspect: visualAspectFor(op),
  };
  const registry = blockRegistry.get(editor) ?? [];
  registry.push(block);
  blockRegistry.set(editor, registry);

  // The op's own objectId goes on every shape it created too, so an image or a
  // table is as addressable as a frame (reveal, hide, annotate, focus).
  const objectId =
    op.objectId ??
    (typeof op.payload.objectId === "string" ? op.payload.objectId : undefined);
  const tagged = fresh.flatMap((id) => {
    const shape = editor.getShape(id);
    if (!shape) return [];
    return [
      {
        id,
        type: shape.type,
        meta: {
          ...shape.meta,
          blockId: block.id,
          blockKind: block.kind,
          ...(objectId ? { objectId } : {}),
        },
      },
    ];
  });
  if (tagged.length > 0) editor.updateShapes(tagged as never);
  return created;
}

/**
 * Slides a target y down until the row is clear of existing shapes whose
 * x-range overlaps. Works in rendered pixels, so tutor chalk stays legible
 * regardless of the coordinates the model emits (LLMs repeat rows often).
 */
function nudgeRow(
  editor: Editor,
  x: number,
  y: number,
  size: number,
): number {
  const row = scale(115, size);
  const tolerance = scale(60, size);
  const bounds = Array.from(editor.getCurrentPageShapeIds()).flatMap((id) => {
    const b = editor.getShapePageBounds(id);
    return b ? [{ x: b.x, y: b.y, w: b.w, h: b.h }] : [];
  });
  let ty = y;
  for (let guard = 0; guard < 12; guard += 1) {
    const blocked = bounds.some(
      (b) =>
        b.x < x + scale(240, size) &&
        b.x + b.w > x &&
        Math.abs(b.y - ty) < Math.max(b.h * 0.75, tolerance),
    );
    if (!blocked) break;
    ty += row;
  }
  return ty;
}

/**
 * Applies one validated op to the editor. Returns the created shapes (if any)
 * so callers can track them for undo. Throws on impossible geometry so the
 * caller can drop the op safely (§15: invalid ops are rejected safely).
 *
 * The board is APPEND-ONLY (user spec: the chalkboard is the permanent record
 * of the whole session). `rolling` is retained for call-site compatibility
 * but ignored — nothing is auto-erased, ever. Content flows downward and the
 * camera pans to the newest chalk; erasing happens only via the explicit
 * Clear orb or the end-of-lesson ritual.
 */
/** Chart proportions: the same box for every graph, so charts line up. */
function chartGeometryFor(width: number): {
  width: number;
  height: number;
  marginLeft: number;
  marginRight: number;
  marginTop: number;
  marginBottom: number;
  titleHeight: number;
  plotWidth: number;
  plotHeight: number;
} {
  const marginLeft = 54;
  const marginRight = 20;
  const marginTop = 14;
  const marginBottom = 40;
  const titleHeight = 34;
  const height = Math.round(width * 0.62);
  return {
    width,
    height,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    titleHeight,
    plotWidth: Math.max(80, width - marginLeft - marginRight),
    plotHeight: Math.max(60, height - titleHeight - marginTop - marginBottom),
  };
}

/** Compact number for a tick label: 0, 2.5, 10 (never 2.5000000001). */
function tickText(value: number): string {
  if (Math.abs(value) >= 100) return String(Math.round(value));
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

/**
 * Draw a complete chart (Phase 19).
 *
 * A chart is not "a title and two lines": the learner needs the axes with their
 * numbers, both axis labels and the curve itself, all inside the frame. The old
 * version drew two bare axis rectangles, no ticks, a combined "x / y" caption
 * under the plot, and a `draw` curve that tldraw never rendered. This builds
 * every part with real shapes and returns the height it actually used.
 */
function drawChart(
  editor: Editor,
  input: {
    geometry: ReturnType<typeof graphGeometry>;
    x: number;
    y: number;
    width: number;
    color: TLDefaultColorStyle;
  },
): { y: number; height: number; shapes: TLShape[] } {
  const { geometry, x, y, color } = input;
  const box = chartGeometryFor(input.width);
  const shapes: TLShape[] = [];
  const keep = (id: TLShapeId) => {
    const shape = editor.getShape(id);
    if (shape) shapes.push(shape);
    return shape;
  };

  const plotLeft = x + box.marginLeft;
  const plotTop = y + box.titleHeight + box.marginTop;
  const toX = (u: number) => plotLeft + u * box.plotWidth;
  const toY = (v: number) => plotTop + v * box.plotHeight;
  const axisX = toX(geometry.axes.x0);
  const axisY = toY(geometry.axes.y0);

  if (geometry.title) {
    const titleId = newId();
    editor.createShapes([
      {
        id: titleId,
        type: "text",
        x,
        y,
        props: {
          richText: toRichText(geometry.title),
          color,
          autoSize: false,
          w: box.width,
          scale: CHALK_SCALE,
        },
      },
    ]);
    keep(titleId);
  }

  // The two axes, drawn as arrows so each one shows its direction.
  const xAxisId = newId();
  editor.createShapes([
    {
      id: xAxisId,
      type: "arrow",
      x: toX(0),
      y: axisY,
      props: {
        start: { x: 0, y: 0 },
        end: { x: box.plotWidth, y: 0 },
        color,
        arrowheadEnd: "arrow",
        arrowheadStart: "none",
      },
    },
  ]);
  keep(xAxisId);
  const yAxisId = newId();
  editor.createShapes([
    {
      id: yAxisId,
      type: "arrow",
      x: axisX,
      y: plotTop,
      props: {
        // From the bottom of the plot up to the top, arrowhead at the top.
        start: { x: 0, y: box.plotHeight },
        end: { x: 0, y: 0 },
        color,
        arrowheadEnd: "arrow",
        arrowheadStart: "none",
      },
    },
  ]);
  keep(yAxisId);

  // Tick marks with their numbers, so the reader can name a value.
  for (const tick of geometry.xTicks) {
    const tickX = toX(tick.position);
    if (tickX < plotLeft - 1 || tickX > plotLeft + box.plotWidth + 1) continue;
    const markId = newId();
    editor.createShapes([
      {
        id: markId,
        type: "line",
        x: tickX,
        y: axisY,
        props: {
          color,
          dash: "solid",
          size: "s",
          spline: "line",
          scale: 1,
          points: {
            a: { id: "a", index: "a1" as never, x: 0, y: 0 },
            b: { id: "b", index: "a2" as never, x: 0, y: 6 },
          },
        },
      },
    ]);
    keep(markId);
    const textId = newId();
    editor.createShapes([
      {
        id: textId,
        type: "text",
        x: tickX - 30,
        y: axisY + 8,
        props: {
          richText: toRichText(tickText(tick.value)),
          color,
          autoSize: false,
          w: 60,
          scale: CHALK_SCALE * 0.55,
        },
      },
    ]);
    keep(textId);
  }
  for (const tick of geometry.yTicks) {
    const tickY = toY(tick.position);
    if (tickY < plotTop - 1 || tickY > plotTop + box.plotHeight + 1) continue;
    const markId = newId();
    editor.createShapes([
      {
        id: markId,
        type: "line",
        x: axisX - 6,
        y: tickY,
        props: {
          color,
          dash: "solid",
          size: "s",
          spline: "line",
          scale: 1,
          points: {
            a: { id: "a", index: "a1" as never, x: 0, y: 0 },
            b: { id: "b", index: "a2" as never, x: 6, y: 0 },
          },
        },
      },
    ]);
    keep(markId);
    const textId = newId();
    editor.createShapes([
      {
        id: textId,
        type: "text",
        x: plotLeft - box.marginLeft - 2,
        y: tickY - 9,
        props: {
          richText: toRichText(tickText(tick.value)),
          color,
          autoSize: false,
          w: box.marginLeft + 4,
          scale: CHALK_SCALE * 0.55,
        },
      },
    ]);
    keep(textId);
  }

  // The curve: one polyline per unbroken run, in the plot's own coordinates.
  let run: Array<{ x: number; y: number }> = [];
  const flush = () => {
    if (run.length < 2) {
      run = [];
      return;
    }
    const minX = Math.min(...run.map((point) => point.x));
    const minY = Math.min(...run.map((point) => point.y));
    const curveId = newId();
    const points: Record<string, { id: string; index: never; x: number; y: number }> = {};
    run.forEach((point, index) => {
      // The index key is what orders the polyline: "a10" sorts before "a2", so
      // unpadded keys joined the samples out of order and drew a scribble
      // instead of a curve.
      const key = String(index + 1).padStart(4, "0");
      points[`p${key}`] = {
        id: `p${key}`,
        index: `a${key}` as never,
        x: point.x - minX,
        y: point.y - minY,
      };
    });
    editor.createShapes([
      {
        id: curveId,
        type: "line",
        x: minX,
        y: minY,
        props: { color, dash: "solid", size: "m", spline: "line", scale: 1, points },
      },
    ]);
    keep(curveId);
    run = [];
  };
  for (const point of geometry.points) {
    if (!point.valid) {
      flush();
      continue;
    }
    run.push({ x: toX(point.x), y: toY(point.y) });
  }
  flush();

  // Axis names, beside the axis each one belongs to.
  if (geometry.xLabel) {
    const labelId = newId();
    editor.createShapes([
      {
        id: labelId,
        type: "text",
        x: plotLeft,
        y: plotTop + box.plotHeight + 22,
        props: {
          richText: toRichText(geometry.xLabel),
          color,
          autoSize: false,
          w: box.plotWidth,
          scale: CHALK_SCALE * 0.6,
        },
      },
    ]);
    keep(labelId);
  }
  if (geometry.yLabel) {
    const labelId = newId();
    editor.createShapes([
      {
        id: labelId,
        type: "text",
        x,
        y: plotTop - 16,
        props: {
          richText: toRichText(geometry.yLabel),
          color,
          autoSize: false,
          w: box.marginLeft + 40,
          scale: CHALK_SCALE * 0.6,
        },
      },
    ]);
    keep(labelId);
  }

  return { y, height: box.height + 24, shapes };
}

function applyOpToEditorUnlaid(
  editor: Editor,
  op: WhiteboardOperation,
  canvasSize: { width: number; height: number },
  opts: { rolling?: boolean } = {},
): TLShape[] {
  void opts;
  const size = Math.min(canvasSize.width, canvasSize.height);
  const props = op.payload;
  const color = payloadColor(props, op.actor);
  const created: TLShape[] = [];

  const push = (shape: TLShape) => {
    registerObjectShape(editor, op, shape.id);
    created.push(shape);
  };

  switch (op.type) {
    case "write": {
      // Deterministic flow placement: the model's x/y are ignored for text
      // (they caused overlaps); each block flows top-down in one column sized
      // to the real canvas, at readable chalk scale. RTL lessons (roadmap:
      // Arabic/Hebrew) mirror the column to the right edge and right-align
      // the text so lines read right-to-left naturally.
      const { x, w, rtl } = chalkColumn(canvasSize, size);
      const text = String(props.text ?? "");
      const y = flowY(editor, size, canvasSize);
      const placeY = placeAtCursor(y);
      const id = newId();
      const isKeyIdea = typeof props.kind === "string" && props.kind === "key_idea";

      // For key_idea, we add a box/frame around it
      if (isKeyIdea) {
        // First create the text shape
        editor.createShapes([
          {
            id,
            type: "text",
            x,
            y: placeY,
            props: {
              richText: toRichText(text),
              color: "yellow", // Gold color for key ideas
              autoSize: false,
              w,
              scale: CHALK_SCALE,
              ...(rtl ? { horizontalAlign: "end" as const } : {}),
            },
          },
        ]);

        // Then create a frame/box around it (tldraw frame shape)
        const frameId = newId();
        editor.createShapes([
          {
            id: frameId,
            type: "frame",
            x: x - 12,
            y: placeY - 12,
            props: {
              w: w + 24,
              h: 80, // Initial estimate, will be adjusted after text bounds known
              name: "KEY IDEA",
              color: "yellow",
            },
          },
        ]);

        const shape = editor.getShape(id);
        if (shape) {
          const b = editor.getShapePageBounds(id);
          if (b) {
            // Update frame height to match actual text height
            const frame = editor.getShape(frameId);
            if (frame) {
              editor.updateShapes([
                {
                  id: frameId,
                  type: "frame",
                  x: frame.x,
                  y: frame.y,
                  props: {
                    ...frame.props,
                    h: b.h + 24
                  }
                }
              ]);
            }
            advanceCursor(editor, b.y + b.h + 20); // Extra space for frame
          }
          enqueueChalk(editor, id);
          enqueueChalk(editor, frameId);
          push(editor.getShape(id) ?? shape);
          if (editor.getShape(frameId)) push(editor.getShape(frameId)!);
        }
      } else {
        // Normal write
        editor.createShapes([
          {
            id,
            type: "text",
            x,
            y: placeY,
            props: {
              richText: toRichText(text),
              color,
              autoSize: false,
              w,
              scale: CHALK_SCALE,
              ...(rtl ? { horizontalAlign: "end" as const } : {}),
            },
          },
        ]);
        const shape = editor.getShape(id);
        if (shape) {
          // Advance by the REAL wrapped height (not the estimate) — this is what
          // actually guarantees no overlap between rows.
          const b = editor.getShapePageBounds(id);
          if (b) advanceCursor(editor, b.y + b.h + 10);
          enqueueChalk(editor, id);
          push(editor.getShape(id) ?? shape);
        }
      }
      break;
    }
    case "draw_equation": {
      const { x, w, rtl } = chalkColumn(canvasSize, size);
      const latex = String(props.latex ?? "");
      // KaTeX-style LaTeX in a text shape; math stays human-readable.
      const display = latex
        .replace(/\\frac{([^}]+)}{([^}]+)}/g, "($1)/($2)")
        .replace(/\\times/g, "×")
        .replace(/\\div/g, "÷")
        .replace(/[{}\\]/g, "");
      const y = flowY(editor, size, canvasSize);
      const placeY = placeAtCursor(y);
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "text",
          x,
          y: placeY,
          props: {
            richText: toRichText(display),
            color,
            autoSize: false,
            w,
            scale: CHALK_SCALE,
            ...(rtl ? { horizontalAlign: "end" as const } : {}),
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        const b = editor.getShapePageBounds(id);
        if (b) advanceCursor(editor, b.y + b.h + 10);
        enqueueChalk(editor, id);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "highlight": {
      // Phase 3: prefer targetObjectId; fall back to substring match for legacy ops.
      const targetObjId = typeof props.targetObjectId === "string" ? props.targetObjectId : undefined;
      const mappedId = targetObjId ? getObjectMap(editor).get(targetObjId) : undefined;
      let bounds = mappedId ? editor.getShapePageBounds(mappedId) : undefined;
      if (!bounds) {
        const target = String(props.target ?? "").toLowerCase();
        const candidates = Array.from(editor.getCurrentPageShapeIds())
          .map((id) => editor.getShape(id))
          .filter((shape): shape is TLShape => Boolean(shape));
        const match = candidates
          .filter((s) => s.type === "text")
          .map((s) => {
            const richText = (s.props as { richText?: { type: string } }).richText;
            const content = JSON.stringify(richText ?? {}).toLowerCase();
            return { s, index: target ? content.indexOf(target) : -1 };
          })
          .filter((entry) => entry.index >= 0)
          .sort((a, b) => a.index - b.index)[0];
        bounds = match?.s
          ? editor.getShapePageBounds(match.s.id)
          : editor.getCurrentPageBounds();
      }
      if (!bounds) break;
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x: bounds.x - 4,
          y: bounds.y - 4,
          props: {
            geo: "ellipse",
            w: bounds.w + 8,
            h: bounds.h + 8,
            fill: "none",
            dash: "draw",
            color: TL_COLORS.highlight,
            size: "m",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "circle": {
      const targetObjId = typeof props.targetObjectId === "string" ? props.targetObjectId : undefined;
      const mappedId = targetObjId ? getObjectMap(editor).get(targetObjId) : undefined;
      const targetBounds = mappedId ? editor.getShapePageBounds(mappedId) : undefined;
      const cx = targetBounds ? targetBounds.x + targetBounds.w / 2 : scale(Number(props.cx ?? 500), size);
      const cy = targetBounds ? targetBounds.y + targetBounds.h / 2 : scale(Number(props.cy ?? 500), size);
      const rx = targetBounds ? Math.max(12, targetBounds.w / 2 + 8) : Math.max(8, scale(Number(props.rx ?? 60), size));
      const ry = targetBounds ? Math.max(12, targetBounds.h / 2 + 6) : Math.max(8, scale(Number(props.ry ?? 60), size));
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x: cx - rx,
          y: cy - ry,
          props: {
            geo: "ellipse",
            w: rx * 2,
            h: ry * 2,
            fill: "none",
            dash: "draw",
            color,
            size: "m",
            labelColor: "black",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "underline":
    case "line": {
      const targetObjId = typeof props.targetObjectId === "string" ? props.targetObjectId : undefined;
      const mappedId = targetObjId ? getObjectMap(editor).get(targetObjId) : undefined;
      const targetBounds = mappedId ? editor.getShapePageBounds(mappedId) : undefined;
      const from = targetBounds
        ? { x: targetBounds.x, y: targetBounds.y + targetBounds.h + 4 }
        : scalePair((props.from as [number, number]) ?? [0, 0], size);
      const to = targetBounds
        ? { x: targetBounds.x + targetBounds.w, y: targetBounds.y + targetBounds.h + 4 }
        : scalePair((props.to as [number, number]) ?? [100, 100], size);
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "line",
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          props: {
            points: {
              a: {
                id: "a" as TLShapeId,
                index: "a0" as never,
                x: from.x - Math.min(from.x, to.x),
                y: from.y - Math.min(from.y, to.y),
              },
              b: {
                id: "b" as TLShapeId,
                index: "a1" as never,
                x: to.x - Math.min(from.x, to.x),
                y: to.y - Math.min(from.y, to.y),
              },
            },
            color,
            size: "m",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "arrow": {
      const fromObjId = typeof props.fromObjectId === "string" ? props.fromObjectId : undefined;
      const toObjId = typeof props.toObjectId === "string" ? props.toObjectId : undefined;
      const fromShapeId = fromObjId ? getObjectMap(editor).get(fromObjId) : undefined;
      const toShapeId = toObjId ? getObjectMap(editor).get(toObjId) : undefined;
      const fromBounds = fromShapeId ? editor.getShapePageBounds(fromShapeId) : undefined;
      const toBounds = toShapeId ? editor.getShapePageBounds(toShapeId) : undefined;

      const from = fromBounds
        ? { x: fromBounds.x + fromBounds.w / 2, y: fromBounds.y + fromBounds.h }
        : scalePair((props.from as [number, number]) ?? [0, 0], size);
      const to = toBounds
        ? { x: toBounds.x + toBounds.w / 2, y: toBounds.y }
        : scalePair((props.to as [number, number]) ?? [100, 100], size);
      if (!fromBounds && !toBounds) {
        // Slide coordinate-only arrows to a free row (never over existing chalk).
        const freeY = nudgeRow(editor, Math.min(from.x, to.x), Math.min(from.y, to.y), size);
        const dy = freeY - Math.min(from.y, to.y);
        from.y += dy;
        to.y += dy;
      }
      const label = typeof props.label === "string" ? props.label : undefined;
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "arrow",
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          props: {
            start: { x: from.x - Math.min(from.x, to.x), y: from.y - Math.min(from.y, to.y) },
            end: { x: to.x - Math.min(from.x, to.x), y: to.y - Math.min(from.y, to.y) },
            color,
            size: "m",
            // tldraw v3 arrow labels take plain text (not richText) at creation.
            ...(label ? { text: label } : {}),
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        // Arrow labels center on the line and overflow its bounds — clamp the
        // arrow so the *label* also stays on the board (estimated width).
        if (label) {
          const b = editor.getShapePageBounds(id);
          if (b) {
            const margin = scale(30, size);
            const labelW = label.length * 8.5 + 24;
            const mid = b.x + b.w / 2;
            const lo = margin + labelW / 2;
            const hi = canvasSize.width - margin - labelW / 2;
            const target = Math.min(Math.max(mid, lo), Math.max(lo, hi));
            if (Math.round(target - mid) !== 0) {
              editor.updateShapes([{ id, type: "arrow", x: shape.x + (target - mid) }]);
            }
          }
        }
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "rectangle": {
      const x = scale(Number(props.x ?? 0), size);
      const y = scale(Number(props.y ?? 0), size);
      const w = Math.max(8, scale(Number(props.w ?? 100), size));
      const h = Math.max(8, scale(Number(props.h ?? 80), size));
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x,
          y,
          props: { geo: "rectangle", w, h, fill: "none", dash: "draw", color, size: "m" },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    case "clear_region": {
      const region = String(props.region ?? "all");
      const all = Array.from(editor.getCurrentPageShapeIds());
      const toDelete = all.filter((id) => {
        if (region === "all") return true;
        const shape = editor.getShape(id);
        const meta = (shape?.meta as { actor?: string } | undefined) ?? {};
        return region === "tutor" ? meta.actor === "tutor" : meta.actor === "student";
      });
      if (toDelete.length > 0) editor.deleteShapes(toDelete);
      // Reset the flow layout so the next chalk starts at the top (the ritual
      // erase → recap choreography depends on this).
      if (region !== "student") {
        layoutCursors.delete(editor);
        chalkQueue.set(editor, []);
        if (region === "all") getObjectMap(editor).clear();
      }
      break;
    }
    case "update_object": {
      const targetId = typeof props.targetObjectId === "string" ? props.targetObjectId : undefined;
      const shapeId = targetId ? getObjectMap(editor).get(targetId) : undefined;
      if (!shapeId) break;
      const existing = editor.getShape(shapeId);
      if (!existing) break;
      if (existing.type === "text") {
        const nextText =
          typeof props.text === "string"
            ? props.text
            : typeof props.latex === "string"
              ? props.latex
              : undefined;
        if (nextText) {
          editor.updateShapes([
            {
              id: shapeId,
              type: "text",
              props: { richText: toRichText(nextText) },
            },
          ]);
        }
      } else if (existing.type === "image" && props.focus) {
        drawFocusRing(editor, shapeId, props.focus);
      }
      break;
    }
    case "delete_object": {
      const targetId = typeof props.targetObjectId === "string" ? props.targetObjectId : undefined;
      const map = getObjectMap(editor);
      const shapeId = targetId ? map.get(targetId) : undefined;
      if (shapeId) {
        editor.deleteShapes([shapeId]);
        map.delete(targetId!);
      }
      break;
    }
    case "image": {
      // Tutor-fetched illustration (user spec: as many as help understanding).
      // tldraw v3 requires image shapes to reference a created ASSET — an
      // inline `src` prop throws (board-killing error screen), so create the
      // asset first, then the shape. Sits in the chalk flow like text so it
      // never overlaps other chalk; caption chalked under the picture.
      const url = String(props.url ?? "");
      // Phase 19: a remote https illustration, an uploaded file served by this
      // app, or a bundled asset. A protocol-relative "//host" is still refused.
      if (!/^https:\/\//.test(url) && !/^\/(?!\/)/.test(url)) break;
      const mime = /\.gif(?:$|\?)/i.test(url)
        ? "image/gif"
        : /\.jpe?g(?:$|\?)/i.test(url)
          ? "image/jpeg"
          : /\.webp(?:$|\?)/i.test(url)
            ? "image/webp"
            : /\.svg(?:$|\?)/i.test(url)
              ? "image/svg+xml"
              : "image/png";
      const animated = mime === "image/gif" || mime === "image/webp";
      const { x, w: colW } = chalkColumn(canvasSize, size, "media");
      // Phase 19: an educational picture uses the whole media column and keeps
      // its own aspect ratio. The old code also capped the height by a fraction
      // of the VIEWPORT, which shrank a tall picture to a stamp for no reason;
      // the document now grows instead.
      const imgW = Math.round(colW);
      const declared = Number(props.aspect);
      const imgH = Math.round(
        imgW / (Number.isFinite(declared) && declared > 0 ? declared : 4 / 3),
      );
      const y = flowY(editor, size, canvasSize);
      const placeY = placeAtCursor(y);
      // tldraw v3.15 has no createAssetId export — ids are the plain
      // `asset:<uuid>` string form (cast; the store accepts it).
      const assetId = `asset:${crypto.randomUUID()}` as never;
      editor.createAssets([
        {
          id: assetId,
          type: "image",
          typeName: "asset",
          props: {
            src: url,
            name: "tutor illustration",
            w: imgW,
            h: imgH,
            mimeType: mime,
            isAnimated: animated,
          },
          meta: {},
        } as never,
      ]);
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "image",
          x,
          y: placeY,
          props: { w: imgW, h: imgH, assetId },
        },
      ]);
      // Self-healing + aspect-ratio correction in one load: measure the real
      // image once it loads (spec §7 — no squashed diagrams), resize the
      // shape to match, and lower the cursor by the true height. If it can
      // never load (offline, blocked, source hiccup), remove the shape +
      // asset so one broken URL can never take down the board render.
      const probe = new Image();
      probe.onerror = () => {
        try {
          editor.deleteShapes([id]);
          editor.deleteAssets([assetId as never]);
          const queue = chalkQueue.get(editor) ?? [];
          chalkQueue.set(editor, queue.filter((q) => q !== id));
        } catch {
          // Never let cleanup crash the caller.
        }
      };
      probe.onload = () => {
        try {
          // Decode before the shape counts as ready, so a half-painted image is
          // never shown as finished artwork.
          const natural = probe.naturalWidth || 1;
          const naturalH = probe.naturalHeight || 1;
          const realW = imgW;
          const realH = Math.max(1, Math.round((imgW * naturalH) / natural));
          const current = editor.getShape(id);
          editor.updateShapes([
            {
              id,
              type: "image",
              props: { w: realW, h: realH },
              // The intrinsic size is the reference the layout trusts from now
              // on, whatever the shape is later scaled to.
              meta: { ...current?.meta, naturalW: natural, naturalH },
            },
          ] as never);
          // Keep the asset honest too, so tldraw's own placeholder box matches.
          const asset = editor.getAsset(assetId as never) as
            | { id: unknown; type: "image"; typeName: "asset"; props: Record<string, unknown>; meta: unknown }
            | undefined;
          if (asset) {
            editor.updateAssets([
              {
                ...asset,
                props: { ...asset.props, w: natural, h: naturalH },
              },
              ] as never);
          }
          const b = editor.getShapePageBounds(id);
          if (b) {
            advanceCursor(editor, b.y + b.h + 30);
            if (captionId) {
              editor.updateShapes([{ id: captionId, type: "text", y: b.y + b.h + 10 }]);
            }
          }
          requestRelayout(editor);
          drawFocusRing(editor, id, props.focus);
        } catch {
          // Never let resize/cleanup crash the caller.
        }
      };
      probe.src = url;
      let captionId: TLShapeId | null = null;
      advanceCursor(editor, placeY + imgH + 30);
      enqueueChalk(editor, id);
      const shape = editor.getShape(id);
      if (shape) push(editor.getShape(id) ?? shape);
      const label = typeof props.label === "string" ? props.label : "";
      if (label) {
        captionId = newId();
        const capY = (layoutCursors.get(editor) ?? placeY) ;
        editor.createShapes([
          {
            id: captionId,
            type: "text",
            x,
            y: capY,
            props: {
              richText: toRichText(label.slice(0, 120)),
              color,
              autoSize: false,
              w: colW,
              scale: CHALK_SCALE,
              ...(boardIsRtl() ? { horizontalAlign: "end" as const } : {}),
            },
          },
        ]);
        const caption = editor.getShape(captionId);
        if (caption) {
          const cb = editor.getShapePageBounds(captionId);
          if (cb) advanceCursor(editor, cb.y + cb.h + 10);
          enqueueChalk(editor, captionId);
          created.push(caption);
        }
      }
      // Attribution stays in the exported notes footer. On the board it was a
      // tiny, hard-to-read mark (user spec: do not show it) — the written
      // caption above the picture is the only text students see.
      break;
    }
    case "draw": {
      // Student freehand ink (never model-generated).
      const points = Array.isArray(props.points)
        ? (props.points as Array<{ x: number; y: number }>)
        : [];
      if (points.length < 2) break;
      const scaled = points.map((p) => ({
        x: scale(p.x, size),
        y: scale(p.y, size),
      }));
      const minX = Math.min(...scaled.map((p) => p.x));
      const minY = Math.min(...scaled.map((p) => p.y));
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "draw",
          x: minX,
          y: minY,
          props: {
            segments: [
              {
                type: "free",
                points: scaled.map((p) => ({
                  x: p.x - minX,
                  y: p.y - minY,
                  z: 0.5,
                })),
              },
            ],
            color,
            size: "m",
            fill: false,
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        fitXInsideBoard(editor, id, canvasSize.width, size);
        push(editor.getShape(id) ?? shape);
      }
      break;
    }
    // ---- Phase 5: semantic protocol v2 ----
    case "create_environment": {
      // Phase 18: an environment is a BLOCK in the document, not a fixed
      // overlay. A chalk frame reserves its space in the flow; the live panel
      // renders inside that frame (see getObjectScreenRect).
      const { x, w } = chalkColumn(canvasSize, size, "media");
      const y = flowY(editor, size, canvasSize);
      const kind = String(props.kind ?? "cell");
      // The frame reserves the height the diagram actually needs at this
      // width (a fixed 260 units cropped every cell that was drawn larger).
      const entries = Array.isArray(props.entries) ? props.entries.length : 0;
      const height =
        kind === "timeline"
          ? Math.max(scale(190, size), scale(96, size) + entries * scale(26, size))
          : Math.round(w / (kind === "map" ? 16 / 9 : 3 / 2));
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x,
          y,
          props: {
            geo: "rectangle",
            w,
            h: height,
            color,
            fill: "none",
            dash: "dashed",
            // The live panel inside the frame owns the heading, so the frame
            // itself stays blank (no duplicated title).
            richText: toRichText(""),
            labelColor: color,
            align: "start",
            verticalAlign: "start",
            size: "s",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        editor.updateShapes([
          {
            id,
            type: shape.type,
            meta: { ...shape.meta, structural: true, objectId: op.objectId },
          },
        ]);
        push(shape);
        const b = editor.getShapePageBounds(id);
        if (b) advanceCursor(editor, b.y + b.h + 24);
        commitPanel(editor, b ? b.y + b.h + 24 : y + height);
      }
      break;
    }

    case "create_interactive": {
      // Same contract as an environment: a frame in the flow, with the live
      // controls rendered inside it.
      const kind = String(props.kind ?? "force_diagram");
      const { x, w } = chalkColumn(canvasSize, size, "media");
      const y = flowY(editor, size, canvasSize);
      // Content-sized frame: title + readouts + one row per control, so the
      // controls inside can never be clipped by a guessed height.
      const controlRows = INTERACTIVE_CONTROLS[kind as keyof typeof INTERACTIVE_CONTROLS]?.length ?? 2;
      const height = Math.min(
        Math.round(scale(132 + controlRows * 46, size)),
        // Never taller than the space a learner can actually see at once.
        readingArea(canvasSize).height,
      );
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x,
          y,
          props: {
            geo: "rectangle",
            w,
            h: height,
            color,
            fill: "none",
            dash: "dotted",
            // The anchored controls inside the frame render the heading.
            richText: toRichText(""),
            labelColor: color,
            align: "start",
            verticalAlign: "start",
            size: "s",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        editor.updateShapes([
          {
            id,
            type: shape.type,
            meta: { ...shape.meta, structural: true, objectId: op.objectId },
          },
        ]);
        push(shape);
        const b = editor.getShapePageBounds(id);
        if (b) advanceCursor(editor, b.y + b.h + 24);
        commitPanel(editor, b ? b.y + b.h + 24 : y + height);
      }
      break;
    }

    case "create_visual": {
      // Phase 21: a visual is a block in the document, like an environment. The
      // frame reserves the room its own content needs; the live panel renders
      // inside it. A plate keeps its drawn ratio, a viewer keeps a usable height.
      const assetId = String(op.payload.id ?? "");
      const illustration = illustrationById(assetId);
      const scene = sceneById(assetId);
      const isLab = String(op.payload.kind ?? "") === "simulation" || String(op.payload.kind ?? "") === "chart";
      const column = chalkColumn(canvasSize, size, "media");
      const y = flowY(editor, size, canvasSize);
      const available = readingArea(canvasSize);
      // A 3D viewer or a lab is UI, not a poster: a narrower block keeps it from
      // becoming an extreme letterbox where the model is a small object in the
      // middle of a wide strip.
      const interactive = !illustrationById(assetId);
      const w = interactive ? Math.min(column.w, Math.round(scale(1000, size))) : column.w;
      const x = interactive ? column.x + Math.round((column.w - w) / 2) : column.x;
      let height: number;
      if (illustration) {
        height = Math.min(Math.round(w / (illustration.width / illustration.height)), Math.round(available.height * 0.92));
      } else if (isLab) {
        height = Math.min(Math.round(scale(680, size)), Math.round(available.height));
      } else if (scene) {
        // A 3D viewer needs vertical room: a wide, short strip makes any model
        // look like a speck between two bands of empty space.
        height = Math.min(Math.round(scale(760, size)), Math.round(available.height));
      } else {
        height = Math.min(Math.round(scale(420, size)), Math.round(available.height));
      }
      height = Math.max(height, Math.round(scale(300, size)));
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "geo",
          x,
          y,
          props: {
            geo: "rectangle",
            w,
            h: height,
            color,
            fill: "none",
            dash: "dashed",
            // The anchored panel owns the heading, so the frame stays blank.
            richText: toRichText(""),
            labelColor: color,
            align: "start",
            verticalAlign: "start",
            size: "s",
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        editor.updateShapes([
          {
            id,
            type: shape.type,
            meta: { ...shape.meta, structural: true, objectId: op.objectId },
          },
        ]);
        push(shape);
        const b = editor.getShapePageBounds(id);
        if (b) advanceCursor(editor, b.y + b.h + 24);
        commitPanel(editor, b ? b.y + b.h + 24 : y + height);
      }
      break;
    }

    case "visual_action": {
      // Scene actions change no shape: the panel folds the log into the scene.
      break;
    }

    case "create_section": {
      const { x, w } = chalkColumn(canvasSize, size, "media");
      const y = placeAtCursor(flowY(editor, size, canvasSize));
      const title = String(props.title ?? "Section");
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "text",
          x,
          y,
          props: {
            richText: toRichText(title),
            color,
            autoSize: false,
            w,
            scale: CHALK_SCALE,
          },
        },
      ]);
      const ruleId = newId();
      editor.createShapes([
        {
          id: ruleId,
          type: "geo",
          x,
          y: y + 46,
          props: { geo: "rectangle", w, h: 3, color, fill: "solid", dash: "solid" },
        },
      ]);
      const sectionObjectId =
        op.objectId ?? (typeof props.objectId === "string" ? props.objectId : undefined);
      const shape = editor.getShape(id);
      if (shape) {
        if (sectionObjectId) getObjectMap(editor).set(sectionObjectId, id);
        for (const part of [shape, editor.getShape(ruleId)].filter(Boolean) as TLShape[]) {
          editor.updateShapes([
            {
              id: part.id,
              type: part.type,
              meta: {
                ...part.meta,
                actor: op.actor,
                ...(sectionObjectId ? { sectionId: sectionObjectId } : {}),
                role: "section",
              },
            },
          ]);
        }
        advanceCursor(editor, y + 58);
        enqueueChalk(editor, id);
        enqueueChalk(editor, ruleId);
        created.push(shape);
      }
      break;
    }

    case "create_table": {
      const geometry = tableGeometry({
        title: typeof props.title === "string" ? props.title : undefined,
        columns: Array.isArray(props.columns) ? props.columns.map(String) : [],
        rows: Array.isArray(props.rows)
          ? (props.rows as unknown[]).map((row) => (Array.isArray(row) ? row.map(String) : []))
          : [],
      });
      if (geometry.columns.length === 0) break;
      const { x, w } = chalkColumn(canvasSize, size, "media");
      const y = structuralY(editor, canvasSize);
      const lines = [
        geometry.title ? geometry.title.toUpperCase() : "",
        geometry.columns.join("   |   "),
        geometry.columns.map(() => "----------").join("-+-"),
        ...geometry.rows.map((row) => row.join("   |   ")),
      ].filter(Boolean);
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "text",
          x,
          y,
          props: {
            richText: toRichText(lines.join("\n")),
            color,
            autoSize: false,
            w,
            scale: CHALK_SCALE,
          },
        },
      ]);
      const shape = editor.getShape(id);
      if (shape) {
        const bounds = editor.getShapePageBounds(id);
        if (bounds) {
          advanceCursor(editor, bounds.y + bounds.h + 14);
          commitPanel(editor, bounds.y + bounds.h + 40);
        }
        enqueueChalk(editor, id);
        created.push(shape);
      }
      break;
    }

    case "create_graph": {
      const geometry = graphGeometry({
        title: typeof props.title === "string" ? props.title : undefined,
        expression: typeof props.expression === "string" ? props.expression : undefined,
        points: Array.isArray(props.points)
          ? (props.points as Array<{ x: number; y: number }>)
          : undefined,
        xMin: typeof props.xMin === "number" ? props.xMin : undefined,
        xMax: typeof props.xMax === "number" ? props.xMax : undefined,
        yMin: typeof props.yMin === "number" ? props.yMin : undefined,
        yMax: typeof props.yMax === "number" ? props.yMax : undefined,
        xLabel: typeof props.xLabel === "string" ? props.xLabel : undefined,
        yLabel: typeof props.yLabel === "string" ? props.yLabel : undefined,
      });
      const { x: columnX, w: columnW } = chalkColumn(canvasSize, size, "media");
      const chart = drawChart(editor, {
        geometry,
        x: columnX,
        y: structuralY(editor, canvasSize),
        // The chart scales with the column, and its height follows its own
        // ratio instead of a fraction of a stale canvas size.
        width: Math.min(columnW, 760),
        color,
      });
      for (const shape of chart.shapes) {
        editor.updateShapes([
          { id: shape.id, type: shape.type, meta: { ...shape.meta, structural: true } } as never,
        ]);
      }
      advanceCursor(editor, chart.y + chart.height);
      commitPanel(editor, chart.y + chart.height + 16);
      break;
    }

    case "create_figure": {
      const geometry = figureGeometry({
        title: typeof props.title === "string" ? props.title : undefined,
        kind: (typeof props.kind === "string" ? props.kind : "diagram") as
          | "diagram"
          | "flow"
          | "timeline"
          | "map",
        parts: Array.isArray(props.parts)
          ? (props.parts as Array<{ id?: string; label: string; detail?: string }>)
          : [],
      });
      if (geometry.parts.length === 0) break;
      const { x, w } = chalkColumn(canvasSize, size, "media");
      const top = structuralY(editor, canvasSize);
      if (geometry.title) {
        const titleId = newId();
        editor.createShapes([
          {
            id: titleId,
            type: "text",
            x,
            y: top,
            props: {
              richText: toRichText(geometry.title),
              color,
              autoSize: false,
              w,
              scale: CHALK_SCALE,
            },
          },
        ]);
        if (editor.getShape(titleId)) enqueueChalk(editor, titleId);
      }
      const plotTop = top + (geometry.title ? 44 : 0);
      // The figure's own coordinates are fractions of a plot area. That area
      // used to be a hard-coded 160 units tall with 64-unit boxes, so a long
      // flowchart's last row fell outside it and a wrapped label spilled out of
      // its box. The area now grows with the number of rows the geometry asks
      // for, and every box takes its own share of it.
      const largestY = Math.max(...geometry.parts.map((part) => part.y));
      const plotH = Math.round(
        Math.max(240, ((largestY + 0.26) / 0.62) * 240),
      );
      const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
      for (const part of geometry.parts) {
        const px = x + part.x * w;
        const py = plotTop + part.y * plotH;
        const pw = Math.max(90, part.w * w);
        const ph = Math.max(64, Math.round(part.h * plotH));
        const boxId = newId();
        editor.createShapes([
          {
            id: boxId,
            type: "geo",
            x: px,
            y: py,
            props: {
              geo: "rectangle",
              w: pw,
              h: ph,
              color,
              fill: "none",
              dash: "solid",
              richText: toRichText(part.label),
              labelColor: color,
              align: "middle",
              verticalAlign: "middle",
              size: "s",
            },
          },
        ]);
        placed.push({ x: px, y: py, w: pw, h: ph });
        const shape = editor.getShape(boxId);
        if (shape) {
          editor.updateShapes([
            { id: boxId, type: shape.type, meta: { ...shape.meta, structural: true } } as never,
          ]);
          created.push(shape);
        }
      }
      if (geometry.connected) {
        for (let index = 1; index < placed.length; index += 1) {
          const from = placed[index - 1]!;
          const to = placed[index]!;
          const arrowId = newId();
          editor.createShapes([
            {
              id: arrowId,
              type: "arrow",
              x: from.x + from.w,
              y: from.y + from.h / 2,
              props: {
                start: { x: 0, y: 0 },
                end: { x: Math.max(12, to.x - (from.x + from.w)), y: 0 },
                color,
                arrowheadEnd: "arrow",
              },
            },
          ]);
          const arrow = editor.getShape(arrowId);
          if (arrow) {
            editor.updateShapes([
              { id: arrowId, type: arrow.type, meta: { ...arrow.meta, structural: true } } as never,
            ]);
          }
        }
      }
      advanceCursor(editor, plotTop + plotH + 24);
      commitPanel(editor, plotTop + plotH + 40);
      break;
    }

    case "reveal":
    case "hide": {
      const targetId = String(props.targetObjectId ?? "");
      const shapeId = getObjectMap(editor).get(targetId);
      const shape = shapeId ? editor.getShape(shapeId) : undefined;
      if (shape) {
        editor.updateShapes([
          {
            id: shape.id,
            type: shape.type,
            opacity: op.type === "hide" ? 0 : 1,
            meta: { ...shape.meta, hidden: op.type === "hide" },
          },
        ]);
      }
      break;
    }

    case "annotate": {
      const targetId = String(props.targetObjectId ?? "");
      const shapeId = getObjectMap(editor).get(targetId);
      const shape = shapeId ? editor.getShape(shapeId) : undefined;
      const bounds = shape ? editor.getShapePageBounds(shape.id) : undefined;
      if (!shape || !bounds) break;
      const id = newId();
      editor.createShapes([
        {
          id,
          type: "text",
          x: bounds.x,
          y: bounds.y + bounds.h + 2,
          props: {
            richText: toRichText(String(props.text ?? "")),
            color: props.kind === "answer" ? "green" : color,
            autoSize: false,
            w: Math.max(220, bounds.w),
            scale: CHALK_SCALE * 0.75,
          },
        },
      ]);
      const note = editor.getShape(id);
      if (note) {
        editor.updateShapes([
          {
            id: note.id,
            type: note.type,
            meta: {
              ...note.meta,
              actor: op.actor,
              kind: "answer",
              annotationOf: targetId,
            },
          },
        ]);
        enqueueChalk(editor, id);
        created.push(note);
      }
      break;
    }

    case "reorder": {
      const targetId = String(props.targetObjectId ?? "");
      const shapeId = getObjectMap(editor).get(targetId);
      const shape = shapeId ? editor.getShape(shapeId) : undefined;
      if (!shape) break;
      const sectionId = String(props.sectionId ?? "");
      const bounds = editor.getShapePageBounds(shape.id);
      if (!bounds) break;
      const sectionBounds = editor
        .getCurrentPageShapes()
        .filter((candidate) => candidate.meta?.sectionId === sectionId)
        .map((candidate) => editor.getShapePageBounds(candidate.id))
        .filter(Boolean) as Array<{ y: number; h: number }>;
      const position = Number(props.position ?? 0);
      const targetY =
        position === 0
          ? Math.min(...sectionBounds.map((b) => b.y), bounds.y) - bounds.h - 16
          : Math.max(...sectionBounds.map((b) => b.y + b.h), bounds.y + bounds.h) + 16;
      editor.updateShapes([
        {
          id: shape.id,
          type: shape.type,
          y: shape.y + (targetY - bounds.y),
          meta: { ...shape.meta, sectionId, role: "reordered" },
        },
      ]);
      break;
    }

    default:
      // Unknown op types are dropped, never crash (PRD §9, §15).
      break;
  }

  // Tag actor metadata so clear_region can distinguish tutor/student ink,
  // and the chalk kind so the rolling erase protects questions (user bug:
  // the question disappeared while explanations kept coming — questions are
  // erased LAST, only when nothing else can make room).
  const kind = typeof props.kind === "string" ? props.kind : undefined;
  const sectionId =
    op.type === "create_section"
      ? (op.objectId ?? (typeof props.objectId === "string" ? props.objectId : undefined))
      : typeof props.sectionId === "string"
        ? props.sectionId
        : undefined;
  for (const shape of created) {
    editor.updateShapes([
      {
        id: shape.id,
        type: shape.type,
        meta: {
          ...shape.meta,
          actor: op.actor,
          ...(kind ? { kind } : {}),
          ...(sectionId ? { sectionId } : {}),
          ...(typeof props.role === "string" ? { role: props.role } : {}),
        },
      },
    ]);
  }
  return created;
}
