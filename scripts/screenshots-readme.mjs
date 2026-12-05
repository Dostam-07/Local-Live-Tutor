/**
 * Refreshes the three README screenshots that still showed the old UI:
 *
 *   docs/screenshots/03-quiz.png      a live quiz on the board with its answer card
 *   docs/screenshots/04-settings.png  Settings -> Tutor persona (own style notes,
 *                                     speaking rate, voice accent)
 *   docs/screenshots/05-history.png   My learning (resume, completed, review)
 *
 * Usage: node scripts/screenshots-readme.mjs
 * Requires the mock backend on :8787 and the Vite dev server on :5173, both on an
 * empty database so the notebook shown is the one this script seeds.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const API = "http://127.0.0.1:8787";
const APP = "http://localhost:5173";
const OUT = path.resolve("docs/screenshots");
const FIXTURES = path.resolve("apps/backend/tests/fixtures/documents");

async function api(method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

const send = (id, content) =>
  api("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });

fs.mkdirSync(OUT, { recursive: true });

// ---- Seed a realistic notebook -------------------------------------------

const quizSession = await api("POST", "/api/sessions", {
  subject: "science",
  title: "Photosynthesis",
  gradeLevel: "middle_school",
});

const science = await api("POST", "/api/sessions", {
  subject: "science",
  title: "The water cycle",
  gradeLevel: "middle_school",
});
await send(science.id, "teach me the water cycle");
await send(science.id, "quiz me on the water cycle");
await send(science.id, "sunlight");
await send(
  science.id,
  "I know because the sun heats the water and makes it evaporate, which is the energy source",
);
await api("PATCH", `/api/sessions/${science.id}`, { status: "completed" });

const fractions = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Adding fractions",
  gradeLevel: "middle_school",
});
await send(fractions.id, "quiz me on fractions");
await send(fractions.id, "2/5");
await send(fractions.id, "2/5");

const history = await api("POST", "/api/sessions", {
  subject: "history",
  title: "The French Revolution",
  gradeLevel: "high_school",
});
await send(history.id, "teach me the French Revolution");
await send(history.id, "why did the Bastille matter?");
await api("PATCH", `/api/sessions/${history.id}`, { status: "completed" });

const essay = await api("POST", "/api/sessions", {
  subject: "english",
  title: "Macbeth: ambition and guilt",
  gradeLevel: "high_school",
});
await send(essay.id, "teach me Macbeth");

const worksheet = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Fractions worksheet",
});
const pdf = fs.readFileSync(path.join(FIXTURES, "worksheet-5.pdf")).toString("base64");
await api("POST", `/api/sessions/${worksheet.id}/document`, {
  dataUrl: `data:application/pdf;base64,${pdf}`,
  fileName: "worksheet-5.pdf",
});
await send(worksheet.id, "let's start with activity 1");

// Tidy titles: the tutor derives a working title from the first message, so the
// notebook is given human titles last (this is the state the screenshot shows).
for (const [id, title, goal] of [
  [science.id, "The water cycle", "Explain how water moves through the cycle."],
  [fractions.id, "Adding fractions", "Add fractions with different denominators."],
  [history.id, "The French Revolution", "Explain why the Bastille mattered."],
  [essay.id, "Macbeth: ambition and guilt", "Trace ambition and guilt through the play."],
  [worksheet.id, "Fractions worksheet", "Finish activities 1 to 5."],
  [quizSession.id, "Photosynthesis", "Name the energy source a plant needs."],
]) {
  await api("PATCH", `/api/sessions/${id}`, { title, currentGoal: goal });
}

// Presentation settings the Settings screenshot should show as chosen.
await api("PATCH", "/api/settings", {
  tutorPersona: "calm",
  customPersonaText: "Use football examples and keep it short.",
  speakingRate: 1.05,
  voiceAccent: "en-GB",
});

const listed = await api("GET", "/api/sessions");
const sessionList = Array.isArray(listed) ? listed : listed.sessions;
console.log(
  "seeded sessions:",
  sessionList.length,
  "| completed:",
  sessionList.filter((session) => session.status === "completed").length,
);

// ---- Screenshots ---------------------------------------------------------

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});

/**
 * Open a lesson and make sure the tutor has spoken: the answer bar only exists
 * once the lesson started, and a quiz card only appears on a quiz turn.
 */
async function openLesson(sessionId, message) {
  await page.goto(`${APP}/sessions/${sessionId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2000);
  const start = page.getByRole("button", { name: /Start the lesson/i });
  if (await start.isVisible().catch(() => false)) {
    await start.click();
    await page.waitForTimeout(2500);
  }
  const confirm = page.getByRole("button", { name: /Start lesson|Begin|Continue/i }).first();
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.click().catch(() => undefined);
    await page.waitForTimeout(2000);
  }
  const input = page.locator("#answer-input");
  await input.waitFor({ state: "visible", timeout: 15000 });
  await input.fill(message);
  await input.press("Enter");
  await page.waitForTimeout(2600);
}

// 1. Quiz on the board, with its answer card.
await openLesson(quizSession.id, "quiz me on photosynthesis");
const quizCard = page.locator('[data-testid="quiz-card"]');
const quizVisible = await quizCard.isVisible().catch(() => false);
const choices = quizVisible ? await page.locator(".quiz-choice").count() : 0;
console.log("quiz card visible:", quizVisible, "| choices:", choices);
await page.screenshot({ path: path.join(OUT, "03-quiz.png") });

// 2. Settings: the delivery controls the README paragraph describes.
await page.goto(`${APP}/settings`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
const personaPanel = page.locator("section", { hasText: "Tutor persona" }).first();
if ((await personaPanel.count()) > 0) {
  await personaPanel.scrollIntoViewIfNeeded();
} else {
  await page.getByText("Tutor persona").first().scrollIntoViewIfNeeded();
}
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(OUT, "04-settings.png") });
console.log(
  "settings: style notes",
  JSON.stringify(await page.locator('textarea[aria-label="Your own style notes"]').inputValue()),
  "| rate",
  await page.locator('select[aria-label="Speaking rate"]').inputValue(),
  "| accent",
  await page.locator('select[aria-label="Voice accent"]').inputValue(),
);

// 3. My learning: real sessions from this run.
await page.goto(`${APP}/learning`, { waitUntil: "networkidle" });
await page.waitForTimeout(1600);
console.log("learning: session links", await page.locator("a[href^='/sessions/']").count());
await page.screenshot({ path: path.join(OUT, "05-history.png") });

await browser.close();
