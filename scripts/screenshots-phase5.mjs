/**
 * Phase 5 screenshot: a lesson board carrying protocol v2 objects — a section,
 * a flow figure, a graph from an expression and a table — plus an annotation
 * anchored to the student's own words.
 *
 * Usage: node scripts/screenshots-phase5.mjs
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
  if (!response.ok) throw new Error(`${method} ${url} -> ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

fs.mkdirSync(OUT, { recursive: true });

const session = await api("POST", "/api/sessions", {
  subject: "science",
  title: "The water cycle",
});
const tx = await api("POST", `/api/sessions/${session.id}/whiteboard/transactions`, {
  operations: [
    {
      type: "create_section",
      objectId: "sec-cycle",
      payload: { title: "The water cycle", subtitle: "Grade 5 science" },
    },
    {
      type: "create_figure",
      objectId: "fig-cycle",
      payload: {
        sectionId: "sec-cycle",
        kind: "flow",
        title: "How water moves",
        parts: [
          { label: "Evaporation" },
          { label: "Condensation" },
          { label: "Precipitation" },
        ],
      },
    },
    {
      type: "create_graph",
      objectId: "graph-temp",
      payload: {
        sectionId: "sec-cycle",
        title: "Temperature through the day",
        expression: "-0.4*x^2 + 4*x + 8",
        xMin: 0,
        xMax: 10,
        yMin: 0,
        yMax: 20,
        xLabel: "hours",
        yLabel: "degrees C",
      },
    },
    {
      type: "create_table",
      objectId: "table-stages",
      payload: {
        sectionId: "sec-cycle",
        title: "Stages",
        columns: ["Stage", "What happens"],
        rows: [
          ["Evaporation", "Water becomes vapour"],
          ["Condensation", "Vapour forms droplets"],
          ["Precipitation", "Droplets fall as rain"],
        ],
      },
    },
    {
      type: "write",
      objectId: "student-note",
      payload: {
        text: "You: the sun heats the ocean and water rises",
        color: "student",
        kind: "answer",
      },
    },
    {
      type: "annotate",
      payload: {
        targetObjectId: "student-note",
        text: "Exactly: heat is the energy source. That rise is evaporation.",
        kind: "answer",
      },
    },
  ],
});
console.log("ack:", tx.ack.ok, "revision:", tx.ack.newRevision);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
await page.goto(`${APP}/sessions/${session.id}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

const startButton = page.getByRole("button", { name: "Start the lesson" });
if (await startButton.isVisible().catch(() => false)) {
  await page.locator("textarea").first().fill("Teach me the water cycle.");
  await startButton.click();
  await page.waitForTimeout(4000);
}
await page.screenshot({ path: path.join(OUT, "phase5-board.png"), fullPage: false });

const text = await page.locator("body").innerText();
console.log(
  "board text includes:",
  ["Evaporation", "Temperature through the day", "Stages", "Exactly"].filter((needle) =>
    text.includes(needle),
  ),
);

await browser.close();
