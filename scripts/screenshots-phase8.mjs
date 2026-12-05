import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire("C:/Users/dosta/.agents/ux-ui-agent-skills/");
const { chromium } = require("playwright");

const resolved = path.resolve("docs/eval/pedagogy-benchmark.html").split(path.sep).join("/");
const url = `file:///${resolved}`;
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 2 });
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(400);
await page.screenshot({ path: "docs/images/phase8-benchmark.png" });
console.log("kpis", await page.locator(".kpi b").allTextContents());
console.log("dimension rows", await page.locator("section table tr").count());
await browser.close();
