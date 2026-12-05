/**
 * Phase 3 screenshot: the teaching-move chip after the assistance ladder has
 * climbed from a hint to a representation change. Real backend, real turn.
 *
 * Usage: node scripts/screenshots-phase3.mjs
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

fs.mkdirSync(OUT, { recursive: true });

const session = await api("POST", "/api/sessions", {
  subject: "science",
  helpLevel: "socratic",
  title: "Why the sky is blue",
});
for (const content of [
  "teach me why the sky is blue",
  "hint please",
  "hint again please",
  "hint, I still don't understand",
]) {
  await api("POST", `/api/sessions/${session.id}/messages`, { content, inputType: "text" });
}
const lesson = await api("GET", `/api/sessions/${session.id}/lesson`);
console.log("state before UI turn:", lesson.lesson.state.strategy, lesson.lesson.state.assistanceRung);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);

const startButton = page.getByRole("button", { name: "Start the lesson" });
if (await startButton.isVisible().catch(() => false)) {
  await page.locator("textarea").first().fill("Why is the sky blue?");
  await startButton.click();
  await page.waitForTimeout(3500);
}

const input = page.locator("#answer-input");
await input.fill("hint, I still don't get it");
await input.press("Enter");
await page.waitForTimeout(4500);
await page.screenshot({ path: path.join(OUT, "phase3-strategy.png") });

const chip = await page.getByText(/^Move:/).first().textContent().catch(() => null);
const after = await api("GET", `/api/sessions/${session.id}/lesson`);
console.log("chip:", chip, "| state:", after.lesson.state.strategy, after.lesson.state.modality);

await browser.close();
