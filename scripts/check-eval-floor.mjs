/**
 * Evaluation floor check (Phase 8).
 *
 * Reads the committed benchmark report and the committed floor, and exits 1 when
 * the last measured run fell below either. It never re-runs the benchmark: CI
 * runs the benchmark first (fast mode), then this gate.
 *
 *   node scripts/check-eval-floor.mjs [--report=path] [--floor=path]
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const found = args.find((arg) => arg.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};

const reportPath = path.resolve(argValue("report", "docs/eval/pedagogy-benchmark.json"));
const floorPath = path.resolve(argValue("floor", "docs/eval/baseline.json"));

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(reportPath)) fail(`no report at ${reportPath} (run pnpm bench first)`);
if (!fs.existsSync(floorPath)) fail(`no floor at ${floorPath}`);

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const floor = JSON.parse(fs.readFileSync(floorPath, "utf8"));

if (report.provider !== floor.provider) {
  // A real-provider row is allowed to be judged by its own floor file, but a
  // mock run must never be compared against a real-model floor.
  fail(`report provider "${report.provider}" does not match the floor provider "${floor.provider}"`);
}

const problems = [];
if (typeof report.summary?.percent !== "number") problems.push("report has no overall percent");
else if (report.summary.percent < floor.minPercent) {
  problems.push(`overall ${report.summary.percent}% < floor ${floor.minPercent}%`);
}

for (const [dimension, entry] of Object.entries(report.summary?.dimensions ?? {})) {
  if (!entry || entry.max === 0) continue;
  if (entry.percent < floor.minDimensionPercent) {
    problems.push(`${dimension} ${entry.percent}% < floor ${floor.minDimensionPercent}%`);
  }
}

if (floor.requirePersonaParity && report.summary?.personaParity?.identical !== true) {
  problems.push("persona parity is broken");
}

const failures = (report.results ?? []).filter((result) => (result.failures ?? []).length > 0);
if (failures.length > 0) {
  problems.push(
    `${failures.length} script(s) reported failures: ${failures
      .slice(0, 3)
      .map((result) => `${result.id}/${result.persona}`)
      .join(", ")}`,
  );
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`FAIL: ${problem}`);
  process.exit(1);
}

console.log(
  `OK: ${report.summary.scripts} scripts, ${report.summary.turns} turns, overall ${report.summary.percent}%, ` +
    `every dimension at or above ${floor.minDimensionPercent}%, persona parity ${
      report.summary.personaParity.identical ? "identical" : "n/a"
    }.`,
);
