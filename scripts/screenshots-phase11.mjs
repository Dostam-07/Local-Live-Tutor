/**
 * Phase 11 screenshot: a claim turned into an understanding check.
 *
 * Seeds a lesson where the student said "I get it" after being taught, so the
 * popover shows the check that is now pending and the level it demonstrates.
 *
 * Usage: node scripts/screenshots-phase11.mjs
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
  title: `Why leaves are green (${new Date().toISOString().slice(0, 16)})`,
  helpLevel: "hints",
});
await send(session.id, "Explain photosynthesis to me.");
await send(session.id, "I get it");

const checked = await api("GET", `/api/sessions/${session.id}/lesson`);
console.log("strategy:", checked.lesson.state.strategy);
console.log("check:", JSON.stringify(checked.verification));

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

const moveChip = page.locator("span", { hasText: /^Move:/ }).first();
console.log("move chip:", (await moveChip.textContent().catch(() => ""))?.trim());

const pill = page.locator('button[aria-label^="Lesson settings"]').first();
await pill.click();
await page.waitForTimeout(600);
const checkLine = page.locator("text=/Next check/").first();
console.log("check line visible:", await checkLine.isVisible().catch(() => false));
await page.screenshot({ path: path.join(OUT, "phase11-check.png") });

await browser.close();
