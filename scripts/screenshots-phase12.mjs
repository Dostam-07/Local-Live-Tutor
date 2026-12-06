/**
 * Phase 12 screenshot: the prerequisite picture on the progress page.
 *
 * Seeds a learner who is weak at equivalent fractions, then captures the
 * "What this builds on" card with the chain, the unknown prerequisites and the
 * forget-history control.
 *
 * Usage: node scripts/screenshots-phase12.mjs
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
  if (!response.ok) {
    throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

const send = (id, content) =>
  api("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

fs.mkdirSync(OUT, { recursive: true });

// A real record: two wrong attempts at the fraction quiz, plus one concept that
// was actually taught, so the page has something honest to show.
const weak = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Equivalent fractions",
  helpLevel: "hints",
});
await send(weak.id, "Quiz me on fractions");
await send(weak.id, "2/5");
await send(weak.id, "2/5");

const advanced = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Fraction addition",
  helpLevel: "hints",
});
await send(advanced.id, "Teach me how to add fractions.");

const graph = await api("GET", "/api/learner/graph?concept=Fraction%20addition");
console.log("chains:", graph.chains.length, "| calibration:", JSON.stringify(graph.calibration));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1100 },
  deviceScaleFactor: 2,
});

await page.goto(`${APP}/progress`, { waitUntil: "networkidle" });
await page.waitForTimeout(1800);
const card = page.locator("div", { hasText: "What this builds on" }).last();
const visible = await card.isVisible().catch(() => false);
console.log("card visible:", visible);
if (visible) {
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
}
await page.screenshot({ path: path.join(OUT, "phase12-prerequisites.png") });
await browser.close();
