/**
 * Phase 13 screenshot: an object on the board the student can change.
 *
 * Seeds a science session, has the tutor place a force diagram, then opens the
 * workspace so the interactive panel renders with its computed values, moves one
 * control through the real API, and captures the result.
 *
 * Usage: node scripts/screenshots-phase13.mjs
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

// A real science session, taught about the topic the student named.
const session = await api("POST", "/api/sessions", {
  subject: "science",
  title: "Forces on a trolley",
  helpLevel: "socratic",
});
await send(session.id, "Explain Newton’s second law of motion");

// The tutor places an object to change, then the student moves it.
await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
  actor: "tutor",
  strictVersion: false,
  baseRevision: 0,
  operations: [
    {
      objectId: "obj-trolley",
      type: "create_interactive",
      payload: {
        objectId: "obj-trolley",
        kind: "force_diagram",
        title: "Trolley: push it and watch",
        params: { mass: 5, force: 20 },
      },
    },
    {
      objectId: "obj-trolley-note",
      type: "write",
      payload: {
        objectId: "obj-trolley-note",
        x: 260,
        y: 150,
        text: "Change the force. Watch the acceleration.",
        kind: "key_idea",
      },
    },
  ],
});
const moved = await api("POST", `/api/sessions/${session.id}/board/interaction`, {
  objectId: "obj-trolley",
  property: "force",
  value: 40,
});
console.log("acceleration after 40 N:", moved.spec.computed.acceleration);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});

await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2600);

const panel = page.locator("[data-testid=interactive-object]").first();
const visible = await panel.isVisible().catch(() => false);
console.log("interactive panel visible:", visible);
if (visible) {
  await panel.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
}
await page.screenshot({ path: path.join(OUT, "phase13-interactive-board.png") });
await browser.close();
console.log("wrote", path.join(OUT, "phase13-interactive-board.png"));
