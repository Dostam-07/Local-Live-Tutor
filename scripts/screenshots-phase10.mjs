/**
 * Phase 10 screenshot: the learner's teaching settings on the board.
 *
 * Seeds a lesson whose first two explanations were rejected, so the popover
 * shows the style suggestion honestly (offered, not applied), plus the teaching
 * approach and the explanation depth selects.
 *
 * Usage: node scripts/screenshots-phase10.mjs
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

const session = await api("POST", "/api/sessions", {
  subject: "science",
  title: `Leaf colour and light (${new Date().toISOString().slice(0, 16)})`,
  helpLevel: "hints",
});
await send(session.id, "Explain photosynthesis to me.");
await send(session.id, "I'm sorry, I still don't understand that explanation.");
await send(session.id, "I'm still confused about this.");

const before = await api("GET", `/api/sessions/${session.id}/lesson`);
console.log("level:", JSON.stringify(before.explanationLevel));
console.log("suggestion:", before.styleSuggestion ?? "none");

// A learner choice, so the screenshot shows both a chosen depth and the advice.
await api("PATCH", `/api/sessions/${session.id}`, {
  teachingStyle: "patient_guide",
  explanationLevel: "beginner",
  explanationTwist: "real_world",
});

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});

await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const startButton = page.getByRole("button", { name: "Start the lesson" });
if (await startButton.isVisible().catch(() => false)) {
  await startButton.click();
  await page.waitForTimeout(3000);
}

const pill = page.locator('button[aria-label^="Lesson settings"]').first();
await pill.click();
await page.waitForTimeout(600);
console.log("teaching approach:", await page.locator('select[aria-label="Teaching approach"]').inputValue());
console.log("explanation level:", await page.locator('select[aria-label="Explanation level"]').inputValue());
console.log("suggestion visible:", await page.locator("text=Try The").isVisible().catch(() => false));
await page.screenshot({ path: path.join(OUT, "phase10-levels.png") });

await browser.close();
