/**
 * Screenshots for the Phase 19 visual-rendering report.
 *
 * Opens the audit lesson created by scripts/verify-visual-rendering.mjs and
 * photographs each kind of visual with its whole block in the reading area.
 *
 * Usage: node scripts/screenshots-phase19.mjs <sessionId>
 * Requires the mock backend on :8787 and the Vite dev server on :5173.
 */
import path from "node:path";
import { createRequire } from "node:module";

import { APP, OUT } from "./visual-audit-lib.mjs";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const sessionId = process.argv[2];
if (!sessionId) {
  console.error("usage: node scripts/screenshots-phase19.mjs <sessionId>");
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome" });

/**
 * Put one object's block at the top of the reading area and hold it there: the
 * board re-flows when the webfont lands, and that pass would scroll away again.
 * Setting the camera a few times beats the race deterministically.
 */
const visit = async (objectId) => {
  window.__tutorBoard?.();
  const editor = window.__tutorEditor;
  const layout = window.__tutorBoard();
  let block = null;
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id);
    if ((shape?.meta?.objectId ?? null) === objectId) {
      block = layout.blocks.find((entry) => entry.id === shape.meta.blockId) ?? null;
    }
  }
  if (!block) return null;
  const zoom = editor.getCamera().z || 1;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    editor.setCamera({ x: 24 / zoom, y: 124 / zoom - block.y, z: zoom });
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  return { id: block.id, kind: block.kind, h: Math.round(block.h), w: Math.round(block.w) };
};

const shots = [
  { name: "portrait", objectId: "v-portrait" },
  { name: "landscape", objectId: "v-landscape" },
  { name: "dense-diagram", objectId: "v-dense" },
  { name: "worksheet", objectId: "v-worksheet" },
  { name: "gif", objectId: "v-gif" },
  { name: "cell", objectId: "env-cell" },
  { name: "flowchart", objectId: "fig-flow" },
  { name: "chart", objectId: "gr-chart" },
  { name: "interactive", objectId: "int-1" },
];

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  await page.goto(`${APP}/sessions/${sessionId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2800);
  const wanted = viewport.name === "desktop" ? shots : shots.filter((shot) => ["portrait", "cell", "worksheet"].includes(shot.name));
  for (const shot of wanted) {
    const visited = await page.evaluate(visit, shot.objectId);
    if (!visited) {
      console.log(`${viewport.name} ${shot.name}: block not found`);
      continue;
    }
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, `phase19-${shot.name}-${viewport.name}.png`) });
    console.log(`${viewport.name} ${shot.name}: ${visited.kind} ${visited.w}x${visited.h}px`);
  }
  await page.close();
}

await browser.close();
