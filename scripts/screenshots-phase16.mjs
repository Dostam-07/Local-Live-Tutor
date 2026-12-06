/**
 * Phase 16 screenshots: the mistake museum and the forecast on the progress
 * page, and the six-axis assessment on the workspace.
 *
 * Usage: node scripts/screenshots-phase16.mjs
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

const send = (id, content) =>
  api("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

fs.mkdirSync(OUT, { recursive: true });

// A repeated wrong rule, so the museum has something real to show.
const fractions = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Equivalent fractions",
  helpLevel: "hints",
});
await send(fractions.id, "quiz me on fractions");
await send(fractions.id, "2/5");
await send(fractions.id, "2/5");

// A teach-back explanation, so the six-axis card has a real assessment.
const teachBack = await api("POST", "/api/sessions", {
  subject: "science",
  mode: "teach_back",
  title: "Photosynthesis",
});
await send(teachBack.id, "teach me photosynthesis");
const explained = await send(
  teachBack.id,
  "Photosynthesis first captures light in chlorophyll, then uses that energy because it splits water and builds glucose, for example in a leaf.",
);
console.log("axes:", explained.teachBack?.axes?.length ?? 0);

const browser = await chromium.launch({ channel: "chrome" });

const progress = await browser.newPage({
  viewport: { width: 1100, height: 1500 },
  deviceScaleFactor: 2,
});
await progress.goto(`${APP}/progress`, { waitUntil: "networkidle" });
await progress.waitForTimeout(2200);
const museumCard = progress.locator("div", { hasText: "Mistake museum" }).last();
console.log("museum card:", await museumCard.isVisible().catch(() => false));
if (await museumCard.isVisible().catch(() => false)) {
  await museumCard.scrollIntoViewIfNeeded();
  await progress.waitForTimeout(300);
  await museumCard.screenshot({ path: path.join(OUT, "phase16-mistake-museum.png") });
}
const forecastCard = progress.locator("div", { hasText: "What to work on next" }).last();
console.log("forecast card:", await forecastCard.isVisible().catch(() => false));
if (await forecastCard.isVisible().catch(() => false)) {
  await forecastCard.scrollIntoViewIfNeeded();
  await progress.waitForTimeout(300);
  await forecastCard.screenshot({ path: path.join(OUT, "phase16-forecast.png") });
}

const workspace = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});
await workspace.goto(`${APP}/sessions/${teachBack.id}`, { waitUntil: "networkidle" });
await workspace.waitForTimeout(2600);
const card = workspace.getByTestId("teach-back-card");
console.log("teach-back card:", await card.isVisible().catch(() => false));
await workspace.screenshot({ path: path.join(OUT, "phase16-teach-back.png") });

await browser.close();
console.log("wrote phase16 screenshots");
