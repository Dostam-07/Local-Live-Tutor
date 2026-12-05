/**
 * Phase 7 screenshots: worksheet coverage with a resume marker, and an
 * exercise generated from the worksheet's own text.
 *
 * Usage: node scripts/screenshots-phase7.mjs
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
const FIXTURES = path.resolve("apps/backend/tests/fixtures/documents");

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
  subject: "math",
  title: "Fractions worksheet",
  helpLevel: "hints",
});
const pdf = fs.readFileSync(path.join(FIXTURES, "worksheet-25.pdf")).toString("base64");
await api("POST", `/api/sessions/${session.id}/document`, {
  dataUrl: `data:application/pdf;base64,${pdf}`,
  fileName: "worksheet-25.pdf",
});

// Close the first two activities so the resume marker has something to show.
for (let index = 0; index < 2; index++) {
  await send(session.id, "quiz me on photosynthesis");
  await send(session.id, "sunlight");
  await send(
    session.id,
    "I know because leaves need light to make food, which is the energy source",
  );
}

const lesson = await api("GET", `/api/sessions/${session.id}/lesson`);
const listing = await api("GET", `/api/sessions/${session.id}/activities`);
console.log(
  "plan:",
  lesson.lesson.tasks.length,
  "tasks, resume",
  lesson.lesson.resumeAt,
  "of",
  lesson.lesson.coverage.total,
  "| exercises:",
  (listing.exercises ?? []).map((entry) => entry.exercise.kind).join(", "),
);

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
  await page.waitForTimeout(2500);
}

// 1. The worksheet tracker: resume marker plus a Practise affordance.
const activitiesButton = page.getByRole("button", { name: /Activities/i }).first();
if (await activitiesButton.isVisible().catch(() => false)) {
  await activitiesButton.click();
  await page.waitForTimeout(1200);
}
const here = page.getByText("You are here").first();
const practise = page.getByRole("button", { name: /^Practise/ }).first();
console.log(
  "resume marker visible:",
  await here.isVisible().catch(() => false),
  "| practise button visible:",
  await practise.isVisible().catch(() => false),
);
await page.screenshot({ path: path.join(OUT, "phase7-coverage.png") });

// 2. A generated exercise, opened from the worksheet.
if (await practise.isVisible().catch(() => false)) {
  await practise.click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, "phase7-exercise.png") });
  console.log("exercise kind on screen:", await page.getByText(/Steps:/).count(), "numeric titles");
}

await browser.close();
