/**
 * Phase 20 end-to-end check in a real browser.
 *
 * Proves the interaction itself, not that a panel renders:
 *   1. generate a match-the-following activity for the lesson;
 *   2. connect every pair by TAP and check a line is drawn for each link;
 *   3. change one answer before submitting, then put it back;
 *   4. submit a swapped pair: partial result, feedback naming the right answer,
 *      a named misconception, and real teaching actions;
 *   5. fix it and submit again: the clean run is acknowledged and offers harder;
 *   6. ask for a hint and check it escalates without leaking an answer;
 *   7. fill-the-cells: drag an option onto a cell;
 *   8. reload and resume the half-done activity with its answer intact;
 *   9. keyboard: activity controls take focus.
 *
 * Usage: node scripts/verify-activities.mjs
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

const checks = [];
const record = (ok, label, detail = "") => {
  checks.push({ ok, label, detail });
  if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ""}`);
};
const failures = [];

async function api(method, url, body) {
  const response = await fetch(`${API}${url}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${method} ${url} -> ${response.status}: ${data?.error?.message ?? ""}`);
  }
  return data;
}

async function newLesson(title, subject) {
  const session = await api("POST", "/api/sessions", { subject, title, helpLevel: "socratic" });
  await api("POST", `/api/sessions/${session.id}/messages`, {
    content: `teach me ${title}`,
    inputType: "text",
  });
  return session.id;
}

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 2 });

/** Open the activities panel on a lesson. */
async function openPanel(sessionId) {
  await page.goto(`${APP}/sessions/${sessionId}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2400);
  await page.getByRole("button", { name: "Activities", exact: true }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 10000 });
}

/** Ask for an activity of one kind and wait for its board. */
async function startActivity(kind, titleText) {
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Format").selectOption(kind);
  await dialog.getByRole("button", { name: /Start an activity/i }).click();
  await page.waitForFunction(
    (expected) => document.querySelector('[role="dialog"]')?.textContent?.includes(expected),
    titleText,
    { timeout: 30000 },
  );
  await page.waitForTimeout(400);
  return dialog;
}

// ---------------------------------------------------------------- matching
const sessionId = await newLesson("plant cell", "science");
await openPanel(sessionId);
const dialog = await startActivity("matching", "Match the following");
record(true, "the activity renders on the board");
await page.screenshot({ path: path.join(OUT, "phase20-match-start.png") });

const run = await api("POST", `/api/sessions/${sessionId}/activity-runs`, { kind: "matching" });
const spec = run.activity;
const rightText = new Map(spec.right.map((option) => [option.id, option.text]));
const leftText = new Map(spec.left.map((item) => [item.id, item.text]));
const leftIds = spec.left.map((item) => item.id);

record((await dialog.locator("button[draggable=true]").count()) >= 3, "prompt cards are draggable");

const tapLeft = (id) =>
  dialog.getByRole("button", { name: new RegExp(`^${escape(leftText.get(id))}`) }).first().click();
const tapRight = (text) =>
  dialog.getByRole("button", { name: new RegExp(`^${escape(text)}`) }).last().click();
const linkLines = dialog.locator("svg.absolute line");

// 2. Connect every pair by tapping, exactly as a touch learner would.
for (const id of leftIds) {
  await tapLeft(id);
  await tapRight(rightText.get(spec.answers[id][0]));
  await page.waitForTimeout(80);
}
const lines = await linkLines.count();
record(lines === leftIds.length, "tap-to-connect draws a line for each link", `${lines} lines`);
await page.screenshot({ path: path.join(OUT, "phase20-match-linked.png") });

// 3. Change one answer, then put it back.
await dialog.getByRole("button", { name: /^Remove the answer/ }).first().click();
record((await linkLines.count()) === lines - 1, "a link can be removed before submitting");
await tapLeft(leftIds[0]);
await tapRight(rightText.get(spec.answers[leftIds[0]][0]));
record((await linkLines.count()) === lines, "the answer can be changed back");

// 4. A real mistake: swap the first two answers and submit.
await dialog.getByRole("button", { name: /^Remove the answer/ }).first().click();
await dialog.getByRole("button", { name: /^Remove the answer/ }).first().click();
await tapLeft(leftIds[0]);
await tapRight(rightText.get(spec.answers[leftIds[1]][0]));
await tapLeft(leftIds[1]);
await tapRight(rightText.get(spec.answers[leftIds[0]][0]));
await dialog.getByRole("button", { name: "Submit", exact: true }).click();
await page.waitForTimeout(1800);

const graded = (await dialog.textContent()) ?? "";
record(/part of this is right|not right yet/i.test(graded), "a partial run is reported in words");
record(
  graded.includes(rightText.get(spec.answers[leftIds[0]][0])),
  "the feedback names the answer that belongs there",
);
record(/What this shows:/.test(graded), "the misconception behind the mistake is named");
record(
  (await dialog.getByRole("button", { name: "Explain again" }).count()) === 1 &&
    (await dialog.getByRole("button", { name: "Why is this wrong?" }).count()) === 1 &&
    (await dialog.getByRole("button", { name: "Try again" }).count()) === 1,
  "a wrong answer offers real teaching actions",
);
await page.screenshot({ path: path.join(OUT, "phase20-match-wrong.png") });

// 5. Fix it and submit again.
await dialog.getByRole("button", { name: "Try again" }).click();
await page.waitForTimeout(300);
await dialog.getByRole("button", { name: /^Remove the answer/ }).first().click();
await dialog.getByRole("button", { name: /^Remove the answer/ }).first().click();
await tapLeft(leftIds[0]);
await tapRight(rightText.get(spec.answers[leftIds[0]][0]));
await tapLeft(leftIds[1]);
await tapRight(rightText.get(spec.answers[leftIds[1]][0]));
await dialog.getByRole("button", { name: "Submit", exact: true }).click();
await page.waitForTimeout(1800);
const clean = (await dialog.textContent()) ?? "";
record(/every answer is right|all \d+ right/i.test(clean), "the corrected run is marked correct");
record(
  (await dialog.getByRole("button", { name: "Make it harder" }).count()) === 1,
  "a clean run offers a harder challenge",
);
await page.screenshot({ path: path.join(OUT, "phase20-match-graded.png") });

// 6. Hint ladder, on a comparably fresh activity.
const hintDialog = await (async () => {
  await dialog.getByRole("button", { name: "Activities", exact: true }).click();
  await page.waitForTimeout(400);
  return startActivity("matching", "Match the following");
})();
await hintDialog.getByRole("button", { name: "Hint", exact: true }).click();
await page.waitForTimeout(900);
const hintText = (await hintDialog.locator("text=Hint:").last().textContent()) ?? "";
record(hintText.length > 10, "the first hint is shown", hintText.slice(0, 40));
record(
  ![...rightText.values()].some((value) => hintText.includes(value)),
  "the hint does not leak an answer",
);

// ------------------------------------------------------------- fill cells
const cellsLesson = await newLesson("fractions", "math");
await openPanel(cellsLesson);
const cellsDialog = await startActivity("cells", "Fill the empty cells");
await page.waitForSelector('[aria-label*=": empty"]', { timeout: 15000 });
const emptyCells = await page.locator('[aria-label*=": empty"]').count();
record(emptyCells >= 2, "the passage has empty cells", `${emptyCells} cells`);

const chips = cellsDialog.locator("button[draggable=true]");
const chipText = (await chips.first().textContent())?.trim() ?? "";
await chips.first().dragTo(page.locator('[aria-label*=": empty"]').first());
await page.waitForTimeout(900);
const filled = await page.locator(`[aria-label$=": ${chipText}"]`).count();
record(filled >= 1, "drag and drop fills a cell", chipText);
await page.screenshot({ path: path.join(OUT, "phase20-cells.png") });

// 8. Reload: the half-done activity is offered and keeps its answer.
await page.waitForTimeout(1300);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(2400);
await page.getByRole("button", { name: "Activities", exact: true }).first().click();
await page.waitForSelector("text=Pick up where you stopped", { timeout: 12000 });
record(true, "an unfinished activity is offered for resume");
await page.screenshot({ path: path.join(OUT, "phase20-resume.png") });
await page.getByRole("dialog").getByRole("button", { name: /Fill the empty cells/ }).first().click();
await page.waitForTimeout(1200);
const restored = await page.locator(`[aria-label$=": ${chipText}"]`).count();
record(restored >= 1, "the saved answer comes back after a reload", chipText);

// 9. Keyboard reachability.
const keyboardOk = await page.evaluate(() => {
  const dialogEl = document.querySelector('[role="dialog"]');
  if (!dialogEl) return false;
  const button = [...dialogEl.querySelectorAll("button")].find((entry) => !entry.disabled);
  if (!button) return false;
  button.focus();
  return document.activeElement === button;
});
record(keyboardOk, "activity controls take keyboard focus");

await browser.close();

const passed = checks.filter((check) => check.ok).length;
console.log("\nchecks");
for (const check of checks) {
  console.log(`${check.ok ? "PASS" : "FAIL"}  ${check.label}${check.detail ? ` (${check.detail})` : ""}`);
}
console.log(`\n${passed}/${checks.length} checks passed`);
if (failures.length > 0) {
  console.log("\nFAILURES");
  for (const failure of failures) console.log(" -", failure);
  process.exit(1);
}
console.log("ACTIVITY CHECK PASSED");
