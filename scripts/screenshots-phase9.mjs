/**
 * Phase 9 screenshot: the reflection verdict on the board.
 *
 * It seeds a lesson whose first explanation the student rejected, so the
 * screenshot shows the real state: the move chip names the NEW approach, and
 * the lesson popover says which approaches already failed on this concept.
 *
 * Usage: node scripts/screenshots-phase9.mjs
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

// A lesson whose explanation was rejected twice: the ledger now holds two
// failed approaches and the engine has moved to a third.
const session = await api("POST", "/api/sessions", {
  subject: "science",
  title: `Why leaves are green (${new Date().toISOString().slice(0, 16)})`,
  helpLevel: "hints",
});
await send(session.id, "Explain photosynthesis to me.");
await send(session.id, "I'm sorry, I still don't understand that explanation.");
await send(session.id, "I'm still confused about this.");

const lesson = await api("GET", `/api/sessions/${session.id}/lesson`);
console.log("move:", lesson.lesson.state.strategy, "| approach:", lesson.lesson.state.approach);
console.log("reflection:", JSON.stringify(lesson.reflection));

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

// The move chip should now carry the approach, not just the strategy.
const chip = page.locator("span", { hasText: /^Move:/ }).first();
console.log("move chip:", (await chip.textContent().catch(() => ""))?.trim());

const pill = page.locator('button[aria-label^="Lesson settings"]').first();
await pill.click();
await page.waitForTimeout(600);
const reflectionBlock = page.locator("text=How the last move went").first();
const visible = await reflectionBlock.isVisible().catch(() => false);
console.log("reflection block visible:", visible);
if (visible) {
  const box = await reflectionBlock.boundingBox();
  console.log("panel position:", JSON.stringify(box));
}
await page.screenshot({ path: path.join(OUT, "phase9-reflection.png") });

await browser.close();
