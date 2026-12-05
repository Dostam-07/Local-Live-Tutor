/**
 * Phase 4 screenshot: the Progress page reading the real learner model — a
 * proficient concept and an active misconception, not an XP number.
 *
 * Usage: node scripts/screenshots-phase4.mjs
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
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

const send = (id, content) =>
  api("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

fs.mkdirSync(OUT, { recursive: true });

const science = await api("POST", "/api/sessions", {
  subject: "science",
  title: "Photosynthesis",
});
await send(science.id, "quiz me on photosynthesis");
await send(science.id, "sunlight");
await send(
  science.id,
  "Sunlight is the energy source because chlorophyll absorbs light in the chloroplast, and that energy splits water and builds glucose for the plant.",
);

const math = await api("POST", "/api/sessions", { subject: "math", title: "Adding fractions" });
await send(math.id, "quiz me on fractions");
await send(math.id, "2/5");
await send(math.id, "2/5");

const learner = await api("GET", "/api/learner?profileId=local");
console.log(
  "learner:",
  learner.learner.concepts.map((entry) => `${entry.concept.name}=${entry.state.level}`).join(", "),
);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await page.goto(`${APP}/progress`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(OUT, "phase4-mastery.png"), fullPage: true });

const concepts = await page.getByText("Concepts you understand").count();
const misconception = await page.getByText(/Working on:/).count();
console.log(`concepts section: ${concepts}, misconception lines: ${misconception}`);

await browser.close();
