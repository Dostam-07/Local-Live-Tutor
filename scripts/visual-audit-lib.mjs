/**
 * Visual-rendering verification (Phase 19).
 *
 * Builds one lesson containing every kind of teaching visual the app can put on
 * the board -- portrait, landscape, square, dense labelled diagram, high
 * resolution worksheet, animated GIF, cell SVG, long flowchart, complex
 * diagram, chart with axes and a mathematical graph -- then measures, at seven
 * viewports and four zoom levels, that:
 *
 *   1. every image keeps its intrinsic aspect ratio (no squash, no stretch);
 *   2. every visual block fits between the app header and the chat dock once it
 *      is the step being taught (so nothing is half visible "by default");
 *   3. DOM visuals (cell/map panel, interactive card) fit inside their block,
 *      and their SVG drawing fits inside the panel;
 *   4. blocks never overlap, and the document still scrolls.
 *
 * Browser zoom is emulated the way a browser implements it for layout: the CSS
 * viewport shrinks by the zoom factor (1440x900 at 150% behaves as 960x600).
 *
 * Usage: node scripts/verify-visual-rendering.mjs [--quick]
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
const QUICK = process.argv.includes("--quick");

async function api(method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      `${method} ${url} -> ${response.status}: ${data?.ack?.message ?? data?.message ?? "no message"}`,
    );
  }
  return data;
}

const VISUALS = [
  { id: "v-portrait", url: "/visual-tests/portrait-600x900.png", label: "Portrait photograph" },
  { id: "v-landscape", url: "/visual-tests/landscape-1200x700.png", label: "Landscape photograph" },
  { id: "v-square", url: "/visual-tests/square-diagram-800.png", label: "Square labelled diagram" },
  { id: "v-dense", url: "/visual-tests/diagram-1200x900.png", label: "Dense labelled science diagram" },
  { id: "v-worksheet", url: "/visual-tests/worksheet-2000x2600.png", label: "High-resolution worksheet" },
  { id: "v-gif", url: "/visual-tests/animation-500x400.gif", label: "Animated GIF" },
];

/** The lesson the audit runs against: every visual kind, in teaching order. */
const OPERATIONS = [
  { objectId: "sec-1", type: "create_section", payload: { objectId: "sec-1", title: "Seeing whole visuals", subtitle: "Science" } },
  { objectId: "t-1", type: "write", payload: { objectId: "t-1", text: "A picture earns its place only if the learner can see all of it: every label, every axis, every row of the worksheet.", kind: "explanation" } },

  ...VISUALS.map((visual) => ({
    objectId: visual.id,
    type: "image",
    payload: { objectId: visual.id, url: visual.url, x: 0, y: 0, w: 420, label: visual.label },
  })),

  { objectId: "t-2", type: "write", payload: { objectId: "t-2", text: "The cell below is a vector diagram the tutor draws itself. Its whole drawing, including every organelle label, has to fit inside its block.", kind: "explanation" } },
  {
    objectId: "env-cell",
    type: "create_environment",
    payload: {
      objectId: "env-cell",
      kind: "cell",
      title: "Plant cell",
      entries: [
        { label: "cell wall", detail: "supports the cell", x: 0.08, y: 0.5 },
        { label: "nucleus", detail: "holds the DNA", x: 0.5, y: 0.42 },
        { label: "chloroplast", detail: "captures light", x: 0.24, y: 0.72 },
        { label: "vacuole", detail: "stores water", x: 0.72, y: 0.72 },
        { label: "mitochondrion", detail: "releases energy", x: 0.84, y: 0.3 },
      ],
    },
  },
  {
    objectId: "fig-flow",
    type: "create_figure",
    payload: {
      objectId: "fig-flow",
      kind: "flow",
      title: "From light to sugar",
      parts: [
        { label: "light is absorbed" },
        { label: "water is split" },
        { label: "oxygen leaves" },
        { label: "carbon dioxide enters" },
        { label: "glucose is built" },
        { label: "sugar is stored" },
      ],
    },
  },
  {
    objectId: "fig-dense",
    type: "create_figure",
    payload: {
      objectId: "fig-dense",
      kind: "diagram",
      title: "The parts of a leaf",
      parts: [
        { label: "waxy cuticle" },
        { label: "upper epidermis" },
        { label: "palisade layer" },
        { label: "spongy mesophyll" },
        { label: "vein with xylem" },
        { label: "vein with phloem" },
        { label: "guard cell" },
        { label: "stoma" },
        { label: "lower epidermis" },
      ],
    },
  },
  {
    objectId: "gr-chart",
    type: "create_graph",
    payload: {
      objectId: "gr-chart",
      title: "Rate of photosynthesis against light",
      expression: "12x/(x+3)",
      xMin: 0,
      xMax: 10,
      xLabel: "light",
      yLabel: "rate",
    },
  },
  {
    objectId: "gr-math",
    type: "create_graph",
    payload: {
      objectId: "gr-math",
      title: "y = x squared",
      points: [
        { x: -3, y: 9 },
        { x: -2, y: 4 },
        { x: -1, y: 1 },
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 4 },
        { x: 3, y: 9 },
      ],
      xMin: -4,
      xMax: 4,
      yMin: -1,
      yMax: 10,
      xLabel: "x",
      yLabel: "y",
    },
  },
  {
    objectId: "tbl-1",
    type: "create_table",
    payload: {
      objectId: "tbl-1",
      title: "What each part does",
      columns: ["Part", "Job"],
      rows: [
        ["Cuticle", "keeps water in"],
        ["Palisade", "captures the light"],
        ["Stoma", "lets gases through"],
        ["Vein", "carries water and sugar"],
      ],
    },
  },
  {
    objectId: "int-1",
    type: "create_interactive",
    payload: {
      objectId: "int-1",
      kind: "force_diagram",
      title: "Change the force and watch the acceleration",
      params: { mass: 5, force: 20 },
    },
  },
  { objectId: "t-3", type: "write", payload: { objectId: "t-3", text: "Question: why does the rate curve flatten even though the lamp gets brighter?", kind: "question" } },
];

async function buildLesson() {
  const session = await api("POST", "/api/sessions", {
    subject: "science",
    title: "Visual rendering audit",
    helpLevel: "socratic",
  });
  const result = await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: OPERATIONS,
  });
  return { id: session.id, applied: result.ack?.appliedCount ?? null };
}

/** In-page audit. Returns raw measurements; assertions live in Node. */
function collectInPage() {
  window.__tutorBoard?.();
  const editor = window.__tutorEditor;
  if (!editor) return null;

  const layout = window.__tutorBoard();
  const blocks = layout.blocks;
  const blockFor = (objectId) => {
    const shape = [...editor.getCurrentPageShapeIds()]
      .map((id) => editor.getShape(id))
      .find((candidate) => candidate?.meta?.objectId === objectId);
    return shape?.meta?.blockId ?? null;
  };

  // Images: rendered shape size against the asset's intrinsic size.
  const images = [];
  for (const id of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(id);
    if (shape?.type !== "image") continue;
    const bounds = editor.getShapePageBounds(id);
    const asset = editor.getAsset(shape.props.assetId);
    const dom = [...document.querySelectorAll(".tl-canvas img")].find((candidate) => candidate.closest("[data-shape-id]")?.getAttribute("data-shape-id") === id) ?? document.querySelector(".tl-canvas img");
    images.push({
      objectId: shape.meta?.objectId ?? null,
      shapeRatio: bounds ? bounds.w / Math.max(1, bounds.h) : null,
      naturalRatio: dom?.naturalWidth ? dom.naturalWidth / dom.naturalHeight : null,
      renderedW: bounds ? Math.round(bounds.w) : null,
      renderedH: bounds ? Math.round(bounds.h) : null,
      animated: asset?.props?.isAnimated ?? false,
      loaded: Boolean(dom?.complete && dom?.naturalWidth > 0),
    });
  }

  // DOM visuals: the panel and its drawing against the frame it lives in.
  const panels = [];
  for (const figure of document.querySelectorAll("figure[data-testid=environment-panel]")) {
    const rect = figure.getBoundingClientRect();
    const box = figure.querySelector("svg")?.getBoundingClientRect();
    panels.push({
      kind: "environment",
      rect: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
      drawing: box ? [box.left, box.top, box.width, box.height].map(Math.round) : null,
      overflows: figure.scrollHeight > figure.clientHeight + 1,
    });
  }
  for (const card of document.querySelectorAll("[data-testid=interactive-object]")) {
    const rect = card.getBoundingClientRect();
    panels.push({
      kind: "interactive",
      rect: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
      drawing: null,
      overflows: card.scrollHeight > card.clientHeight + 1,
    });
  }

  return { blocks, images, panels, blockFor: { "env-cell": blockFor("env-cell"), "int-1": blockFor("int-1") } };
}

/** Put one block at the top of the reading area, as the tutor would. */
function scrollToBlockInPage(blockId) {
  const editor = window.__tutorEditor;
  const layout = window.__tutorBoard();
  const block = layout.blocks.find((entry) => entry.id === blockId);
  if (!block) return null;
  const zoom = editor.getCamera().z || 1;
  const TOP = 124;
  // screen = (page + camera) * zoom
  editor.setCamera({ x: 24 / zoom, y: TOP / zoom - block.y, z: zoom });
  return { y: Math.round(block.y), h: Math.round(block.h), w: Math.round(block.w) };
}

const VIEWPORTS = [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet-portrait", width: 768, height: 1024 },
  { name: "tablet-landscape", width: 1024, height: 768 },
  { name: "laptop", width: 1366, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "large-desktop", width: 1920, height: 1080 },
  { name: "ultrawide", width: 2560, height: 1080 },
];

const ZOOMS = QUICK ? [1] : [1, 1.25, 1.5, 2];

export { API, APP, OUT, api, buildLesson, collectInPage, scrollToBlockInPage, VIEWPORTS, ZOOMS, VISUALS };
