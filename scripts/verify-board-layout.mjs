/**
 * Phase 18 verification: build a long, mixed lesson on the real board and prove
 * the layout is a non-overlapping, full-width document that scrolls.
 *
 * Checks, per viewport:
 *  - the engine's block rectangles do not overlap;
 *  - the SHAPES on the board (what a learner actually sees) do not overlap
 *    across blocks, excluding text sitting on its own frame;
 *  - content uses most of the viewport width;
 *  - the lesson is taller than the viewport, and the camera scrolls.
 *
 * Usage: node scripts/verify-board-layout.mjs
 * Requires the mock backend on :8787 and the Vite dev server on :5173.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const API = "http://127.0.0.1:8787";
const APP = "http://localhost:5173";
const OUT = path.resolve("docs/images");

async function api(method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}`);
  return data;
}

fs.mkdirSync(OUT, { recursive: true });

const session = await api("POST", "/api/sessions", {
  subject: "science",
  title: "The plant cell",
  helpLevel: "socratic",
});

const ops = [
  {
    objectId: "sec-1",
    type: "create_section",
    payload: { objectId: "sec-1", title: "What a plant cell is", subtitle: "Science" },
  },
  {
    objectId: "t-1",
    type: "write",
    payload: {
      objectId: "t-1",
      text: "A plant cell is the smallest unit that can carry out all the jobs of a plant. It is bounded by a wall, filled with cytoplasm, and organised by a nucleus that holds the instructions.",
      kind: "explanation",
    },
  },
  {
    objectId: "fig-1",
    type: "create_figure",
    payload: {
      objectId: "fig-1",
      kind: "flow",
      title: "Light to sugar",
      parts: [
        { label: "light is absorbed" },
        { label: "water is split" },
        { label: "glucose is built" },
      ],
    },
  },
  {
    objectId: "t-2",
    type: "write",
    payload: {
      objectId: "t-2",
      text: "The three steps above happen inside chloroplasts. That is why a leaf is green and why a plant in the dark cannot make food.",
      kind: "explanation",
    },
  },
  {
    objectId: "env-cell",
    type: "create_environment",
    payload: {
      objectId: "env-cell",
      kind: "cell",
      title: "Plant cell",
      entries: [
        { label: "nucleus", detail: "holds the DNA", x: 0.5, y: 0.42 },
        { label: "chloroplast", detail: "captures light", x: 0.24, y: 0.68 },
        { label: "vacuole", detail: "stores water", x: 0.68, y: 0.68 },
      ],
    },
  },
  {
    objectId: "tbl-1",
    type: "create_table",
    payload: {
      objectId: "tbl-1",
      title: "Parts and jobs",
      columns: ["Part", "Job"],
      rows: [
        ["Nucleus", "holds the instructions"],
        ["Chloroplast", "captures light"],
        ["Vacuole", "stores water"],
      ],
    },
  },
  {
    objectId: "gr-1",
    type: "create_graph",
    payload: {
      objectId: "gr-1",
      title: "Rate of photosynthesis against light",
      expression: "10x/(x+2)",
      xMin: 0,
      xMax: 10,
      xLabel: "light",
      yLabel: "rate",
    },
  },
  {
    objectId: "eq-1",
    type: "draw_equation",
    payload: { objectId: "eq-1", latex: "6CO_2 + 6H_2O \\to C_6H_{12}O_6 + 6O_2" },
  },
  {
    objectId: "t-3",
    type: "write",
    payload: {
      objectId: "t-3",
      text: "Read the equation left to right: six carbon dioxide and six water become one glucose and six oxygen. Count the atoms on both sides and the numbers match.",
      kind: "explanation",
    },
  },
  {
    objectId: "int-1",
    type: "create_interactive",
    payload: {
      objectId: "int-1",
      kind: "force_diagram",
      title: "Change the light and watch the rate",
      params: { mass: 5, force: 20 },
    },
  },
  {
    objectId: "sec-2",
    type: "create_section",
    payload: { objectId: "sec-2", title: "Check yourself", subtitle: "Three questions" },
  },
  {
    objectId: "t-4",
    type: "write",
    payload: {
      objectId: "t-4",
      text: "Question 1: which organelle captures the light, and what happens inside it first?",
      kind: "question",
    },
  },
  {
    objectId: "t-5",
    type: "write",
    payload: {
      objectId: "t-5",
      text: "Question 2: a plant is kept in the dark for a week. Explain what happens to photosynthesis and why, using the equation.",
      kind: "question",
    },
  },
];

const created = await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
  actor: "tutor",
  strictVersion: false,
  baseRevision: 0,
  operations: ops,
});
console.log("ops applied:", created.ack?.appliedCount ?? "?");

const browser = await chromium.launch({ channel: "chrome" });
const viewports = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "mobile", width: 390, height: 844 },
];

let failed = false;
for (const viewport of viewports) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);

  const report = await page.evaluate(() => {
    window.__tutorBoard?.();
    const debug = window.__tutorBoard;
    const editor = window.__tutorEditor;
    if (!debug || !editor) return null;
    const layout = debug();
    const items = [];
    for (const id of editor.getCurrentPageShapeIds()) {
      const shape = editor.getShape(id);
      const bounds = editor.getShapePageBounds(id);
      if (!shape || !bounds || shape.meta?.hidden) continue;
      items.push({
        block: shape.meta?.blockId ?? null,
        type: shape.type,
        x: bounds.x,
        y: bounds.y,
        w: bounds.w,
        h: bounds.h,
      });
    }
    const shapeOverlaps = [];
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.block && a.block === b.block) continue;
        if (
          a.x < b.x + b.w - 1 &&
          a.x + a.w > b.x + 1 &&
          a.y < b.y + b.h - 1 &&
          a.y + a.h > b.y + 1
        ) {
          shapeOverlaps.push(`${a.type}/${b.type}`);
        }
      }
    }
    const blockOverlaps = [];
    for (let i = 0; i < layout.blocks.length; i += 1) {
      for (let j = i + 1; j < layout.blocks.length; j += 1) {
        const a = layout.blocks[i];
        const b = layout.blocks[j];
        if (a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5) {
          blockOverlaps.push(`${a.id}/${b.id}`);
        }
      }
    }
    return {
      blocks: layout.blocks,
      height: layout.height,
      shapeOverlaps,
      blockOverlaps,
      camera: editor.getCamera(),
    };
  });

  if (!report) {
    console.log(`${viewport.name}: FAIL - no layout report`);
    failed = true;
    await page.close();
    continue;
  }

  const { blocks, shapeOverlaps, blockOverlaps, camera } = report;
  const contentWidth =
    Math.max(...blocks.map((block) => block.x + block.w)) -
    Math.min(...blocks.map((block) => block.x));
  const widthShare = contentWidth / viewport.width;
  const scrolls = report.height > viewport.height;

  await page.screenshot({ path: path.join(OUT, `board-layout-${viewport.name}-top.png`) });

  // Scroll to the end of the lesson the way a learner would.
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  for (let i = 0; i < 14; i += 1) await page.mouse.wheel(0, 700);
  await page.waitForTimeout(700);
  const afterScroll = await page.evaluate(() => window.__tutorEditor?.getCamera().y ?? 0);
  await page.screenshot({ path: path.join(OUT, `board-layout-${viewport.name}-bottom.png`) });

  console.log(
    `${viewport.name}: blocks=${blocks.length} blockOverlaps=${blockOverlaps.length} ` +
      `shapeOverlaps=${shapeOverlaps.length} widthShare=${widthShare.toFixed(2)} ` +
      `height=${Math.round(report.height)} cameraStart=${Math.round(camera.y)} ` +
      `cameraEnd=${Math.round(afterScroll)}`,
  );
  if (blockOverlaps.length > 0 || shapeOverlaps.length > 0) {
    console.log("  overlap sample:", [...blockOverlaps, ...shapeOverlaps].slice(0, 5).join(", "));
    failed = true;
  }
  if (widthShare < 0.6) {
    console.log("  FAIL: content uses too little of the width");
    failed = true;
  }
  if (!scrolls) {
    console.log("  FAIL: the lesson does not exceed the viewport");
    failed = true;
  }
  // tldraw's camera shrinks as the lesson scrolls towards its end.
  if (scrolls && Math.abs(afterScroll - camera.y) < 40) {
    console.log("  FAIL: the board did not scroll");
    failed = true;
  }
  await page.close();
}

await browser.close();
console.log(failed ? "LAYOUT CHECK FAILED" : "LAYOUT CHECK PASSED");
process.exit(failed ? 1 : 0);
