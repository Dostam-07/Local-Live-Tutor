/**
 * Phase 2 screenshots: a real worksheet upload, the structured source summary
 * and the resulting activity tracker. Real backend + real fixture, no mocks.
 *
 * Usage: node scripts/screenshots-phase2.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const API = "http://127.0.0.1:8787";
const APP = "http://localhost:5173";
const OUT = path.resolve("docs/images");
const fixture = path.resolve("apps/backend/tests/fixtures/documents/worksheet-20.pdf");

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
  subject: "math",
  title: "Fractions worksheet",
});
const bytes = fs.readFileSync(fixture);
const uploaded = await api("POST", `/api/sessions/${session.id}/document`, {
  dataUrl: `data:application/pdf;base64,${bytes.toString("base64")}`,
});
console.log(
  `uploaded: ${uploaded.activities.length} activities, document=${JSON.stringify(uploaded.document)}`,
);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.screenshot({ path: path.join(OUT, "phase2-workspace.png") });

// First run shows the material confirmation overlay; confirm it so the rail
// is reachable (this is the same path a student takes).
const startButton = page.getByRole("button", { name: "Start the lesson" });
if (await startButton.isVisible().catch(() => false)) {
  await page.locator("textarea").first().fill("Teach me from this worksheet.");
  await startButton.click();
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(OUT, "phase2-workspace.png") });
}

await page.getByRole("button", { name: "Activities" }).click();
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, "phase2-activities.png") });

const sourceLine = await page.getByText(/^Source:/).first().textContent().catch(() => null);
const rows = await page.locator('[data-testid="activity-progress-tracker"] input[type="checkbox"]').count();
console.log(`source line: ${sourceLine}`);
console.log(`rendered activity rows (checkbox inputs): ${rows}`);

await browser.close();
