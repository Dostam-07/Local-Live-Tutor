/**
 * README screenshot capture (real app, real model — no mock data).
 * Drives the RUNNING dev servers (frontend 5173, backend 8787 with the live
 * OpenRouter provider) and saves PNGs to docs/screenshots/ for the README.
 *
 * Run: pnpm --filter @local-live-tutor/frontend exec playwright test --config=playwright.capture.config.ts
 * (or: node --import tsx this-file) — kept as a standalone script, not a test.
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const OUT = resolve("../../docs/screenshots");
mkdirSync(OUT, { recursive: true });

const BASE = process.env.SHOT_BASE ?? "http://localhost:5174";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });

// ---------- 1. Welcome board ----------
await page.goto(BASE);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/01-welcome.png` });
console.log("shot: 01-welcome");

// ---------- 2. Live lesson: pick a starter topic, wait for tutor chalk ----------
await page.locator(".topic-card").filter({ hasText: "Photosynthesis" }).click();
await page.waitForURL(/\/sessions\//, { timeout: 15_000 });
const sessionId = page.url().split("/").pop() ?? "";
await page.waitForFunction(
  () => {
    const bubble = document.querySelector('[data-testid="speech-bubble"]');
    return bubble && bubble.textContent && bubble.textContent.length > 80;
  },
  { timeout: 90_000 },
);
await page.waitForTimeout(6000);
await page.screenshot({ path: `${OUT}/02-lesson.png` });
console.log("shot: 02-lesson");

// ---------- 3. Printable study notes ----------
const notes = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
await notes.goto(`${BASE.replace("5174", "8787")}/api/sessions/${sessionId}/export.notes.html`);
await notes.waitForTimeout(1200);
await notes.screenshot({ path: `${OUT}/03-notes.png` });
await notes.close();
console.log("shot: 03-notes");

// ---------- 4. A live quiz with its answer card ----------
await page.goto(`${BASE}/sessions/${sessionId}`);
await page.waitForTimeout(2500);
const answer = page.locator("#answer-input");
if (await answer.isVisible().catch(() => false)) {
  await answer.fill("quiz me on photosynthesis");
  await answer.press("Enter");
  // The card only exists once the tutor has actually posed a quiz.
  await page
    .locator('[data-testid="quiz-card"]')
    .waitFor({ state: "visible", timeout: 60_000 })
    .catch(() => undefined);
  await page.waitForTimeout(1200);
}
await page.screenshot({ path: `${OUT}/03-quiz.png` });
console.log("shot: 03-quiz");

// ---------- 5. Settings: the delivery controls ----------
await page.goto(`${BASE}/settings`);
await page.waitForTimeout(1500);
const personaPanel = page.locator("section", { hasText: "Tutor persona" }).first();
if ((await personaPanel.count()) > 0) {
  await personaPanel.scrollIntoViewIfNeeded();
} else {
  await page.getByText("Tutor persona").first().scrollIntoViewIfNeeded();
}
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/04-settings.png` });
console.log("shot: 04-settings");

// ---------- 6. My learning ----------
await page.goto(`${BASE}/learning`);
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/05-history.png` });
console.log("shot: 05-history");

await browser.close();
console.log("done →", OUT);
