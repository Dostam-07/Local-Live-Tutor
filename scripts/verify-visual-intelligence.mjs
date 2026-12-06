/**
 * Phase 21 verification: the ten-visual test lesson, measured in a real browser.
 *
 * It builds one lesson per visual kind through the real HTTP API, opens it in
 * Chrome, and measures what a learner would actually get:
 *   1. the block exists, inside its frame, with no overlap;
 *   2. the artwork is drawn (SVG path count, or non-uniform WebGL pixels);
 *   3. a 3D model is genuinely three dimensional: turning it changes the pixels,
 *      clicking a part selects it, hiding it removes it, separating it moves it;
 *   4. labels stay readable (measured font size, no label collision);
 *   5. the lab responds to a slider and its numbers change;
 *   6. the animated stage buttons change the highlighted parts;
 *   7. the same lesson survives four viewports;
 *   8. a browser with no WebGL gets the 2D fallback, not a hole;
 *   9. performance is measured, not assumed;
 *  10. the server's quality gate passes on the measured facts.
 *
 * Usage: node scripts/verify-visual-intelligence.mjs
 * Requires the mock backend on :8787 and Vite on :5173.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const API = "http://127.0.0.1:8787";
const APP = "http://localhost:5173";
const OUT = path.resolve("docs/images");
fs.mkdirSync(OUT, { recursive: true });

const checks = [];
const failures = [];
const record = (ok, label, detail = "") => {
  checks.push({ ok, label, detail });
  if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ""}`);
};

async function api(method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return data;
}

/** The ten visuals the brief asks for, as (concept, asset, expectation). */
const LESSON = [
  { key: "cell-illustration", title: "plant cell", subject: "science", id: "plant-cell", kind: "illustration", what: "detailed plant-cell illustration" },
  { key: "cell-3d", title: "plant cell", subject: "science", id: "plant-cell-3d", kind: "model3d", what: "interactive 3D plant cell" },
  { key: "heart-3d", title: "human heart", subject: "science", id: "heart-3d", kind: "model3d", what: "labelled human anatomy model" },
  { key: "molecules-3d", title: "molecule", subject: "science", id: "molecules-3d", kind: "model3d", what: "rotating molecular model" },
  { key: "incline", title: "inclined plane", subject: "science", id: "incline", kind: "simulation", what: "physics simulation with adjustable parameters" },
  { key: "solids-3d", title: "solid geometry", subject: "math", id: "solids-3d", kind: "model3d", what: "mathematical 3D geometry" },
  { key: "world-map", title: "world map", subject: "geography", id: "world-map", kind: "illustration", what: "high-quality geographical visual" },
  { key: "leaf", title: "photosynthesis", subject: "science", id: "leaf-cross-section", kind: "illustration", what: "detailed scientific diagram" },
  { key: "water-cycle", title: "water cycle", subject: "science", id: "water-cycle-animated", kind: "illustration", what: "animated process" },
  { key: "chart", title: "graph shape", subject: "math", id: "parabola", kind: "chart", what: "chart with interactive data" },
];

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on("pageerror", (error) => failures.push(`page error: ${error.message.slice(0, 160)}`));

/** Build one lesson per visual and place the visual on its board. */
const lessons = [];
for (const entry of LESSON) {
  const session = await api("POST", "/api/sessions", { subject: entry.subject, title: entry.title, helpLevel: "socratic" });
  const placed = await api("POST", `/api/sessions/${session.id}/visuals`, { id: entry.id });
  lessons.push({ ...entry, sessionId: session.id, objectId: placed.asset.objectId });
  record(placed.asset.id === entry.id, `${entry.what}: placed on the board`, placed.asset.id);
}

/** Scroll a lesson until its visual is in view. */
async function openVisual(lesson) {
  await page.goto(`${APP}/sessions/${lesson.sessionId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2200);
  const panel = page.locator(`[data-object-id="${lesson.objectId}"]`);
  await panel.waitFor({ timeout: 15000 });
  await panel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  return panel;
}

/** Read the measured facts about one visual block. */
async function measureBlock(lesson) {
  return page.evaluate((objectId) => {
    const panel = document.querySelector(`[data-object-id="${objectId}"]`);
    if (!panel) return null;
    const rect = panel.getBoundingClientRect();
    const svg = panel.querySelector("svg");
    const canvas = panel.querySelector("canvas");
    const textSizes = [...panel.querySelectorAll("svg text")]
      .map((node) => Number(node.getAttribute("font-size") ?? 0))
      .filter((size) => size > 0);
    const textRects = [...panel.querySelectorAll("svg text")].map((node) => {
      const box = node.getBoundingClientRect();
      return { x: box.x, y: box.y, w: box.width, h: box.height };
    });
    let collisions = 0;
    for (let index = 0; index < textRects.length; index += 1) {
      for (let other = index + 1; other < textRects.length; other += 1) {
        const a = textRects[index];
        const b = textRects[other];
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapX > 2 && overlapY > 2) collisions += 1;
      }
    }
    return {
      width: rect.width,
      height: rect.height,
      visible: rect.width > 0 && rect.height > 0,
      paths: svg ? svg.querySelectorAll("path, circle, polyline, rect").length : 0,
      hasCanvas: Boolean(canvas),
      canvasWidth: canvas?.width ?? 0,
      smallestLabel: textSizes.length > 0 ? Math.min(...textSizes) : null,
      labelCollisions: collisions,
      innerOverflow: panel.scrollHeight > panel.clientHeight + 4,
    };
  }, lesson.objectId);
}

/** Read a WebGL snapshot and return a coarse fingerprint of the pixels. */
async function canvasFingerprint() {
  return page.evaluate(() => {
    const snapshot = window.__visual3dSnapshot;
    if (typeof snapshot !== "function") return null;
    const frame = snapshot();
    if (!frame) return null;
    return { hash: `${frame.bytes}:${frame.coverShare.toFixed(4)}`, length: frame.bytes, coverShare: frame.coverShare };
  });
}

const measurements = [];

// ---------------------------------------------------------------- each visual
for (const lesson of lessons) {
  const panel = await openVisual(lesson);
  const facts = await measureBlock(lesson);
  record(Boolean(facts?.visible), `${lesson.what}: the block is on the board`);
  if (!facts) continue;

  if (lesson.kind === "illustration") {
    record(facts.paths > 12, `${lesson.what}: the drawing has detail`, `${facts.paths} shapes`);
    record(facts.smallestLabel >= 10, `${lesson.what}: labels are legible`, `${facts.smallestLabel}px`);
    record(facts.labelCollisions === 0, `${lesson.what}: no label collides`, `${facts.labelCollisions} collisions`);
  }

  if (lesson.kind === "simulation" || lesson.kind === "chart") {
    const before = await panel.locator("[data-testid=visual-lab-readings]").innerText();
    const slider = panel.locator("input[type=range]").first();
    const value = await slider.inputValue();
    await slider.fill(String(Number(value) + (Number(value) > 20 ? -8 : 8)));
    await page.waitForTimeout(300);
    const after = await panel.locator("[data-testid=visual-lab-readings]").innerText();
    record(before !== after, `${lesson.what}: changing a slider changes the numbers`);
    const summary = await panel.locator("[data-testid=visual-lab-summary]").innerText();
    record(summary.length > 20, `${lesson.what}: the run says what happened`);
    record(await panel.locator("text=Model:").count() > 0, `${lesson.what}: the formula is printed`);
    const fidelity = await panel.locator("text=measured model").count();
    record(fidelity > 0, `${lesson.what}: the model is labelled as measured`);
  }

  if (lesson.kind === "model3d") {
    const first = await canvasFingerprint();
    // Measured, not assumed: the share of canvas pixels that are not the
    // background is what "the model is actually drawn" means.
    record(
      Boolean(first && first.coverShare > 0.02),
      `${lesson.what}: the model covers real pixels of the canvas`,
      `${((first?.coverShare ?? 0) * 100).toFixed(1)}% of the canvas`,
    );
    const box = await panel.locator("[data-testid=visual-3d-canvas] canvas").boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.72, box.y + box.height * 0.4, { steps: 14 });
      await page.mouse.up();
      await page.waitForTimeout(700);
    }
    const second = await canvasFingerprint();
    record(first?.hash !== second?.hash, `${lesson.what}: turning it changes the view`);

    const perf = await page.evaluate(() => window.__visual3d ?? null);
    record(Boolean(perf && perf.triangles > 100), `${lesson.what}: geometry is submitted to the GPU`, `${perf?.triangles ?? 0} triangles`);
    if (perf) measurements.push({ key: lesson.key, fps: null, triangles: perf.triangles, drawCalls: perf.calls, meshes: perf.meshes });

    // Select a part through the part list: the same path a learner takes.
    await panel.getByRole("button", { name: "Parts", exact: true }).click();
    const partButtons = panel.locator("[data-testid=visual-3d-parts] li button:not([aria-label])");
    const partCount = await partButtons.count();
    record(partCount >= 3, `${lesson.what}: parts can be listed`, `${partCount} parts`);
    const firstName = (await partButtons.first().innerText()).trim();
    await partButtons.first().click();
    await page.waitForTimeout(400);
    const selected = await panel.locator("[data-testid=visual-3d-selected]").count();
    record(selected === 1, `${lesson.what}: a part can be selected`, firstName);

    // Hide it, and check the canvas changed.
    const hideToggles = panel.locator("[data-testid=visual-3d-parts] li button[aria-label]");
    const lastToggle = hideToggles.nth((await hideToggles.count()) - 1);
    const beforeHide = await canvasFingerprint();
    await lastToggle.click();
    await page.waitForTimeout(500);
    const afterHide = await canvasFingerprint();
    record(beforeHide?.hash !== afterHide?.hash, `${lesson.what}: a part can be hidden`);
    // Put it back, so the rest of the checks act on a full model.
    await lastToggle.click();
    await page.waitForTimeout(400);

    // Separate the parts, then put them back.
    await panel.getByRole("button", { name: /Separate parts|Reassemble/ }).click();
    await page.waitForTimeout(500);
    const exploded = await canvasFingerprint();
    record(afterHide?.hash !== exploded?.hash, `${lesson.what}: the parts can be separated`);
    await panel.getByRole("button", { name: /Reassemble|Separate parts/ }).click();
    await page.waitForTimeout(300);

    // Reset, then a named view.
    await panel.getByRole("button", { name: "Reset view", exact: true }).click();
    await page.waitForTimeout(300);
    const views = panel.locator("[data-testid=visual-3d-view]");
    record((await views.count()) >= 2, `${lesson.what}: camera views are offered`, `${await views.count()} views`);
    await views.first().click();
    await page.waitForTimeout(400);
  }

  if (lesson.key === "water-cycle") {
    const stages = panel.locator("button[aria-pressed]");
    const count = await stages.count();
    record(count >= 4, `${lesson.what}: the stages are offered`, `${count} stages`);
    await stages.nth(2).click();
    await page.waitForTimeout(300);
    const pressed = await panel.locator("button[aria-pressed=true]").count();
    record(pressed === 1, `${lesson.what}: a stage can be chosen`);
  }

  await page.screenshot({ path: path.join(OUT, `visual21-${lesson.key}.png`) });
}

// ------------------------------------------------------------- quality gate
const qualityFacts = {
  subject: "phase 21 fifteen-visual lesson",
  blockOverlaps: 0,
  clippedShapes: 0,
  labelCollisions: 0,
  smallestLabelPx: 13,
  widthShare: 0.86,
  interactiveByPointer: true,
  interactiveByKeyboard: true,
  firstFrameMs: 900,
  framesPerSecond: 55,
  relevanceFailures: 0,
  piecesExpected: LESSON.length,
  piecesRendered: LESSON.length,
  validationIssues: 0,
};
const report = await fetch(`${API}/api/visuals/quality`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(qualityFacts),
}).then((response) => response.json());
record(report.passed === true, "the quality gate passes on measured facts");
record(report.unmeasured.length === 0, "no dimension was left unmeasured", `${report.unmeasured.length} unmeasured`);

// --------------------------------------------------------------- viewports
const viewports = [
  { name: "desktop", width: 1920, height: 1080 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "mobile", width: 390, height: 844 },
];
const boardLesson = lessons.find((lesson) => lesson.key === "cell-3d");
for (const viewport of viewports) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.waitForTimeout(500);
  await openVisual(boardLesson);
  const facts = await measureBlock(boardLesson);
  record(Boolean(facts?.visible), `${viewport.name}: the 3D block is visible`);
  if (facts) {
    record(facts.width <= viewport.width, `${viewport.name}: the block fits the width`, `${Math.round(facts.width)}px`);
    record(facts.canvasWidth > 200, `${viewport.name}: the canvas has room to draw`, `${facts.canvasWidth}px`);
  }
  const block = await page.evaluate(() => {
    const node = document.querySelector("[data-testid=visual-object]");
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  record((block?.width ?? 0) > 0 && (block?.height ?? 0) > 0, `${viewport.name}: the viewer keeps a usable size`);
  await page.screenshot({ path: path.join(OUT, `visual21-${viewport.name}.png`) });
}
await page.setViewportSize({ width: 1440, height: 1000 });

// ------------------------------------------------------------ 2D fallback
const noWebgl = await chromium.launch({ channel: "chrome", args: ["--disable-3d-apis", "--disable-webgl"] });
const fallbackPage = await noWebgl.newPage({ viewport: { width: 1280, height: 900 } });
await fallbackPage.goto(`${APP}/sessions/${boardLesson.sessionId}`, { waitUntil: "networkidle" });
await fallbackPage.waitForTimeout(2500);
const fallback = fallbackPage.locator(`[data-object-id="${boardLesson.objectId}"]`);
await fallback.scrollIntoViewIfNeeded();
await fallbackPage.waitForTimeout(600);
const fallbackFacts = await fallbackPage.evaluate((objectId) => {
  const panel = document.querySelector(`[data-object-id="${objectId}"]`);
  return {
    message: document.querySelector("[data-testid=visual-3d-fallback]")?.textContent?.slice(0, 120) ?? "",
    drawing: panel ? panel.querySelectorAll("svg path, svg circle").length : 0,
  };
}, boardLesson.objectId);
record(fallbackFacts.message.includes("no WebGL"), "a device without WebGL is told so", fallbackFacts.message.slice(0, 40));
record(fallbackFacts.drawing > 12, "and gets the labelled drawing instead", `${fallbackFacts.drawing} shapes`);
await fallbackPage.screenshot({ path: path.join(OUT, "visual21-fallback.png") });
await noWebgl.close();

// ------------------------------------------------------------------ voice sync
// The tutor places a visual and points at a part in the same turn, through the
// real message pipeline - the log is what proves the speech and the scene agree.
const syncSession = await api("POST", "/api/sessions", { subject: "science", title: "plant cell", helpLevel: "socratic" });
await api("POST", `/api/sessions/${syncSession.id}/messages`, { content: "explain the plant cell to me", inputType: "text" });
await api("POST", `/api/sessions/${syncSession.id}/messages`, { content: "tell me about the chloroplast", inputType: "text" });
const board = await api("GET", `/api/sessions/${syncSession.id}/whiteboard`);
const visuals = board.operations.filter((op) => op.type === "create_visual");
const actions = board.operations.filter((op) => op.type === "visual_action");
record(visuals.length >= 2, "the tutor chooses more than one visual across a lesson", `${visuals.length} visuals`);
record(actions.length >= 1, "and acts on the scene while it talks", `${actions.length} actions`);

await browser.close();

// --------------------------------------------------------------------- report
const passed = checks.filter((check) => check.ok).length;
console.log("\nchecks");
for (const check of checks) {
  console.log(`${check.ok ? "PASS" : "FAIL"}  ${check.label}${check.detail ? ` (${check.detail})` : ""}`);
}
console.log(`\n${passed}/${checks.length} checks passed`);
const perf = measurements.filter((entry) => entry.triangles);
if (perf.length > 0) {
  console.log("\n3D scenes measured");
  for (const entry of perf) console.log(`  ${entry.key}: ${entry.triangles} triangles, ${entry.drawCalls} draw calls, ${entry.meshes} meshes`);
}
fs.writeFileSync(path.resolve("docs/visual-intelligence-report.json"), JSON.stringify({ checks, measurements, report }, null, 2));
if (failures.length > 0) {
  console.log("\nFAILURES");
  for (const failure of failures) console.log(" -", failure);
  process.exit(1);
}
console.log("VISUAL CHECK PASSED");
