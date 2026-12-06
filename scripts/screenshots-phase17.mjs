/**
 * Phase 17 screenshot: a living cell environment on the board.
 *
 * Builds a session, has the tutor place a plant cell and grow it by two entries
 * through the real API, then captures the workspace with the environment panel.
 *
 * Usage: node scripts/screenshots-phase17.mjs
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
  subject: "science",
  title: "The plant cell",
  helpLevel: "socratic",
});
await api("POST", `/api/sessions/${session.id}/messages`, {
  content: "Teach me about the plant cell.",
  inputType: "text",
});

const created = await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
  actor: "tutor",
  strictVersion: false,
  baseRevision: 0,
  operations: [
    {
      objectId: "env-cell",
      type: "create_environment",
      payload: {
        objectId: "env-cell",
        kind: "cell",
        title: "Plant cell",
        entries: [
          { label: "nucleus", detail: "holds the DNA", x: 0.5, y: 0.42 },
          { label: "chloroplast", detail: "captures light", x: 0.24, y: 0.68 },
        ],
      },
    },
  ],
});
const revision = created.ack.newRevision;
await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
  actor: "tutor",
  strictVersion: false,
  baseRevision: revision,
  operations: [
    {
      objectId: "env-cell",
      type: "environment_entry",
      payload: {
        targetObjectId: "env-cell",
        label: "mitochondrion",
        detail: "releases energy",
        x: 0.74,
        y: 0.34,
      },
    },
  ],
});

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 2,
});
await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2600);

const panel = page.getByTestId("environment-panel");
console.log("environment panel visible:", await panel.isVisible().catch(() => false));
await page.screenshot({ path: path.join(OUT, "phase17-cell.png") });
await browser.close();
console.log("wrote", path.join(OUT, "phase17-cell.png"));
