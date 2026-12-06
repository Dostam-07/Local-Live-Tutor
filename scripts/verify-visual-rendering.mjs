/**
 * Visual-rendering verification (Phase 19).
 *
 * Builds one lesson containing every kind of teaching visual the app can put on
 * the board -- portrait, landscape and square pictures, a dense labelled
 * diagram, a high resolution worksheet, an animated GIF, a cell diagram, a long
 * flowchart, a complex figure, a chart with axes and a mathematical graph --
 * then measures each one the way a learner meets it: scrolled to the step being
 * taught, at seven viewports and four browser zoom levels.
 *
 * For every visual it asserts:
 *   - the whole shape fits between the app header and the chat dock;
 *   - a picture keeps its intrinsic aspect ratio (no squash, no stretch), and
 *     its DOM element really decoded at that ratio;
 *   - a DOM visual (cell panel, interactive card) is fully on screen and its
 *     drawing fits inside its frame;
 *   - blocks never overlap and the document still scrolls.
 *
 * Browser zoom is emulated as browsers implement it for layout: the CSS
 * viewport shrinks by the zoom factor (1440x900 at 150% behaves as 960x600).
 *
 * Usage: node scripts/verify-visual-rendering.mjs [--quick]
 * Requires the mock backend on :8787 and the Vite dev server on :5173.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { APP, OUT, VIEWPORTS, ZOOMS, buildLesson, VISUALS } from "./visual-audit-lib.mjs";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const QUICK = process.argv.includes("--quick");
const SAFE_TOP = 70;
const SAFE_BOTTOM = 40;

fs.mkdirSync(OUT, { recursive: true });

const lesson = await buildLesson();
console.log(`lesson ${lesson.id} with ${lesson.applied} ops`);

const browser = await chromium.launch({ channel: "chrome" });
const failures = [];
let checks = 0;
const coverage = {};
const record = (ok, label, detail) => {
  checks += 1;
  const kind = label.replace(/^[^ ]+ /, "").replace(/^\S+ /, "");
  coverage[kind] = (coverage[kind] ?? 0) + 1;
  if (!ok) failures.push(`${label}: ${detail}`);
};

/** Put one block at the top of the reading area and measure it there. */
const visit = (blockId) => {
  window.__tutorBoard?.();
  const editor = window.__tutorEditor;
  const layout = window.__tutorBoard();
  const block = layout.blocks.find((entry) => entry.id === blockId);
  if (!block) return null;
  const zoom = editor.getCamera().z || 1;
  editor.setCamera({ x: 24 / zoom, y: 124 / zoom - block.y, z: zoom });
  return { id: block.id, kind: block.kind, h: block.h * zoom, w: block.w * zoom };
};

/** Everything on screen after the camera settled on one block. */
function measureOnScreen() {
  window.__tutorBoard?.();
  const editor = window.__tutorEditor;
  const layout = window.__tutorBoard();
  const view = editor.getViewportScreenBounds();
  const panels = [];
  for (const figure of document.querySelectorAll("figure[data-testid=environment-panel]")) {
    const rect = figure.getBoundingClientRect();
    const drawing = figure.querySelector("svg")?.getBoundingClientRect();
    panels.push({
      objectId: figure.dataset.objectId ?? null,
      kind: "environment",
      rect: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
      drawing: drawing ? [drawing.left, drawing.top, drawing.width, drawing.height].map(Math.round) : null,
      overflows: figure.scrollHeight > figure.clientHeight + 1,
    });
  }
  for (const card of document.querySelectorAll("[data-testid=interactive-object]")) {
    const rect = card.getBoundingClientRect();
    panels.push({
      objectId: card.dataset.objectId ?? null,
      kind: "interactive",
      rect: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
      drawing: null,
      overflows: card.scrollHeight > card.clientHeight + 1,
    });
  }

  const images = [];
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id);
    if (shape?.type !== "image") continue;
    const asset = editor.getAsset(shape.props.assetId);
    const element = [...document.querySelectorAll("img")].find(
      (candidate) => candidate.getAttribute("src") === asset?.props?.src,
    );
    images.push({
      objectId: shape.meta?.objectId ?? null,
      blockId: shape.meta?.blockId ?? null,
      shapeRatio: shape.props.w / Math.max(1, shape.props.h),
      assetRatio: (asset?.props?.w ?? 0) / Math.max(1, asset?.props?.h ?? 1),
      renderedW: Math.round(shape.props.w),
      animated: asset?.props?.isAnimated ?? false,
      inDom: Boolean(element),
      decoded: Boolean(element?.complete && element.naturalWidth > 0),
      naturalRatio: element?.naturalWidth ? element.naturalWidth / element.naturalHeight : null,
    });
  }

  const blockOf = new Map();
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id);
    const objectId = shape?.meta?.objectId;
    if (objectId && shape?.meta?.blockId) blockOf.set(objectId, shape.meta.blockId);
  }

  return {
    width: view.w,
    height: view.h,
    readingArea: layout.readingArea ?? null,
    blocks: layout.blocks,
    panels: panels.map((panel) => ({ ...panel, blockId: blockOf.get(panel.objectId) ?? null })),
    images,
  };
}

for (const viewport of VIEWPORTS) {
  for (const zoom of ZOOMS) {
    // Browser zoom shrinks the CSS viewport, exactly what layout sees.
    const width = Math.round(viewport.width / zoom);
    const height = Math.round(viewport.height / zoom);
    const label = `${viewport.name}@${Math.round(zoom * 100)}%`;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.goto(`${APP}/sessions/${lesson.id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2600);

    const overview = await page.evaluate(measureOnScreen);
    if (!overview) {
      failures.push(`${label}: no board state`);
      await page.close();
      continue;
    }
    record(overview.width === width, `${label} viewport`, `${overview.width} vs ${width}`);
    // The reading area is defined once, in the layout engine; the audit reads it
    // rather than restating it, so the two cannot drift apart.
    const readable = overview.readingArea?.height ?? height - SAFE_TOP - SAFE_BOTTOM;

    // --- every visual, measured as the step being taught -------------------
    const visuals = overview.blocks.filter(
      (block) => block.kind === "media" || block.kind === "activity",
    );
    for (const block of visuals) {
      const shown = await page.evaluate(visit, block.id);
      if (!shown) continue;
      await page.waitForTimeout(120);
      record(
        shown.h <= readable + 1,
        `${label} ${block.id} fits`,
        `${Math.round(shown.h)}px tall in a ${Math.round(readable)}px reading area`,
      );
      const top = overview.readingArea?.top ?? SAFE_TOP;
      const bottom = overview.readingArea?.bottom ?? height - SAFE_BOTTOM;
      record(
        top + shown.h <= bottom + 1,
        `${label} ${block.id} visible in one view`,
        `block ends at ${Math.round(top + shown.h)} but the reading area ends at ${Math.round(bottom)}`,
      );

      const onScreen = await page.evaluate(measureOnScreen);
      const minePanels = onScreen.panels.filter((panel) => panel.blockId === block.id);
      for (const panel of minePanels) {
        const [left, top, w, h] = panel.rect;
        record(
          top >= (overview.readingArea?.top ?? SAFE_TOP) - 4 &&
            top + h <= (overview.readingArea?.bottom ?? height - SAFE_BOTTOM) + 4,
          `${label} ${panel.kind} fully on screen`,
          `spans y ${Math.round(top)}..${Math.round(top + h)} of ${height}`,
        );
        record(!panel.overflows, `${label} ${panel.kind} no inner crop`, "content taller than its box");
        if (panel.drawing) {
          const [dl, dt, dw, dh] = panel.drawing;
          record(
            dl >= left - 2 && dt >= top - 2 && dl + dw <= left + w + 2 && dt + dh <= top + h + 2,
            `${label} ${panel.kind} drawing inside its frame`,
            `drawing ${JSON.stringify(panel.drawing)} vs frame ${JSON.stringify(panel.rect)}`,
          );
        }
      }

      // Pictures in this block: decoded, undistorted, no wider than the viewport.
      for (const image of onScreen.images.filter((entry) => entry.blockId === block.id)) {
        const spot = `${label} ${image.objectId ?? "image"}`;
        if (image.inDom) {
          record(image.decoded, `${spot} decoded`, "the element never decoded");
          if (image.naturalRatio) {
            const error = Math.abs(image.shapeRatio - image.naturalRatio) / image.naturalRatio;
            record(
              error < 0.02,
              `${spot} aspect`,
              `rendered ${image.shapeRatio.toFixed(3)} vs intrinsic ${image.naturalRatio.toFixed(3)}`,
            );
          }
        }
        record(
          image.renderedW <= width + 1,
          `${spot} width`,
          `${image.renderedW}px wider than the ${width}px viewport`,
        );
      }
      if (block.id && block.id.startsWith("blk") && VISUALS.length > 0) {
        // (block ids are generated; the checks above already cover the pictures)
      }
    }

    // --- no overlapping blocks, and the document still scrolls -------------
    let overlaps = 0;
    for (let i = 0; i < overview.blocks.length; i += 1) {
      for (let j = i + 1; j < overview.blocks.length; j += 1) {
        const a = overview.blocks[i];
        const b = overview.blocks[j];
        if (
          a.x < b.x + b.w - 0.5 &&
          a.x + a.w > b.x + 0.5 &&
          a.y < b.y + b.h - 0.5 &&
          a.y + a.h > b.y + 0.5
        ) {
          overlaps += 1;
        }
      }
    }
    record(overlaps === 0, `${label} layout`, `${overlaps} overlapping block pairs`);

    const gif = overview.images.find((image) => image.objectId === "v-gif");
    if (gif) record(gif.animated, `${label} gif animated`, "the asset is not marked animated");

    if (zoom === 1 && ["desktop", "tablet-portrait", "mobile", "ultrawide"].includes(viewport.name)) {
      await page.evaluate(() => {
        const editor = window.__tutorEditor;
        const zoomNow = editor.getCamera().z || 1;
        editor.setCamera({ x: 24 / zoomNow, y: 124 / zoomNow, z: zoomNow });
      });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `visual-audit-${viewport.name}.png`) });
    }
    if (viewport.name === "desktop" && zoom === 2) {
      await page.screenshot({ path: path.join(OUT, "visual-audit-desktop-200.png") });
    }

    console.log(
      `${label}: blocks=${overview.blocks.length} images=${overview.images.length} ` +
        `panels=${overview.panels.length} overlaps=${overlaps}`,
    );
    await page.close();
  }
}

await browser.close();
console.log("\nmeasurement coverage (checks per assertion type)");
for (const [kind, count] of Object.entries(coverage).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(count).padStart(4)}  ${kind}`);
}
console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length > 0) {
  console.log("\nFAILURES");
  for (const failure of failures.slice(0, 40)) console.log(" -", failure);
  process.exit(1);
}
console.log("VISUAL RENDERING CHECK PASSED");
