/**
 * Phase 14 screenshot: predict, run, compare.
 *
 * Opens the What if page, answers the cooling prediction, runs the simulation
 * and its doubled control, then captures the chart and the comparison table.
 *
 * Usage: node scripts/screenshots-phase14.mjs
 * Requires the mock backend on :8787 and the Vite dev server on :5173.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const APP = "http://localhost:5173";
const OUT = path.resolve("docs/images");

fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1100 },
  deviceScaleFactor: 2,
});

await page.goto(`${APP}/what-if`, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);

// Pick the cooling drink so the screenshot has a real, familiar curve.
await page.getByRole("button", { name: /Cooling drink/ }).click();
await page.waitForTimeout(300);

// Predict first (the page refuses to draw before that).
await page.locator('input[name="whatif-prediction"]').first().check();
await page.getByRole("button", { name: "Check my prediction" }).click();
await page.waitForTimeout(500);

// Then run and compare against double the starting temperature.
await page.getByRole("button", { name: /Start temperature doubled/i }).click();
await page.waitForTimeout(900);

const chart = page.locator("figure svg");
console.log("chart visible:", await chart.isVisible().catch(() => false));
const table = page.locator("table");
console.log("comparison visible:", await table.isVisible().catch(() => false));

const panel = page.locator("section").first();
await panel.scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await panel.screenshot({ path: path.join(OUT, "phase14-what-if.png") });
await browser.close();
console.log("wrote", path.join(OUT, "phase14-what-if.png"));
