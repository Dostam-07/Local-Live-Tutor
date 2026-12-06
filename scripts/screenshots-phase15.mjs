/**
 * Phase 15 screenshot: a lesson that is off the plan, with the control block.
 *
 * Creates a session, teaches one turn, starts a detour through the real API,
 * then opens the lesson settings popover so the control block and the "Off the
 * plan" chip are visible together.
 *
 * Usage: node scripts/screenshots-phase15.mjs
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
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}`);
  return data;
}

fs.mkdirSync(OUT, { recursive: true });

const session = await api("POST", "/api/sessions", {
  subject: "math",
  title: "Adding fractions",
  helpLevel: "socratic",
});
await api("POST", `/api/sessions/${session.id}/messages`, {
  content: "Teach me how to add fractions.",
  inputType: "text",
});
await api("POST", `/api/sessions/${session.id}/lesson/control`, {
  action: "explore",
  topic: "why the sky is blue",
});

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});
await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2200);

const chip = page.getByTestId("lesson-control-chip");
console.log("chip visible:", await chip.isVisible().catch(() => false));

await page.getByRole("button", { name: /Lesson settings/ }).click();
await page.waitForTimeout(400);
const panel = page.getByRole("dialog", { name: "Lesson settings" });
console.log("popover visible:", await panel.isVisible().catch(() => false));
await page.screenshot({ path: path.join(OUT, "phase15-lesson-control.png") });
await browser.close();
console.log("wrote", path.join(OUT, "phase15-lesson-control.png"));
