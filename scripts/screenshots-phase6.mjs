/**
 * Phase 6 screenshots: the lesson-mode picker on the board, and the delivery
 * settings (own style notes, speaking rate, voice accent) in Settings.
 *
 * Usage: node scripts/screenshots-phase6.mjs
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

// A live lesson switched into revision mode: the board pill shows the mode.
const session = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Adding fractions",
  helpLevel: "hints",
  mode: "revision",
});
await send(session.id, "quiz me on fractions");
await send(session.id, "2/5");
console.log("session:", session.id, session.mode);

// Delivery settings that are presentation only.
await api("PATCH", "/api/settings", {
  customPersonaText: "Use football examples and keep it short.",
  speakingRate: 1.05,
  voiceAccent: "en-GB",
  subjectDefaults: { math: { helpLevel: "step_by_step", mode: "practice" } },
});

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});

// 1. The board's lesson popover, with the mode select.
await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const startButton = page.getByRole("button", { name: "Start the lesson" });
if (await startButton.isVisible().catch(() => false)) {
  await startButton.click();
  await page.waitForTimeout(3000);
}
const pill = page.locator('button[aria-label^="Lesson settings"]').first();
await pill.click();
await page.waitForTimeout(500);
const modeSelect = page.locator('select[aria-label="Lesson mode"]');
const modeValue = await modeSelect.inputValue();
console.log("mode select value:", modeValue);
await page.screenshot({ path: path.join(OUT, "phase6-modes.png") });

// 2. Settings: the persona panel with the new delivery controls.
await page.goto(`${APP}/settings`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
const notes = page.locator('textarea[aria-label="Your own style notes"]');
await notes.scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
const notesValue = await notes.inputValue();
const rate = await page.locator('select[aria-label="Speaking rate"]').inputValue();
const accent = await page.locator('select[aria-label="Voice accent"]').inputValue();
console.log("style notes:", JSON.stringify(notesValue.slice(0, 40)));
console.log("speaking rate:", rate, "accent:", accent);
const panel = page.locator("section", { hasText: "Tutor persona" }).first();
await (await panel.count()) > 0
  ? await panel.screenshot({ path: path.join(OUT, "phase6-persona.png") })
  : await page.screenshot({ path: path.join(OUT, "phase6-persona.png") });

await browser.close();
