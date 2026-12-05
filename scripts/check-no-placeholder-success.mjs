#!/usr/bin/env node
/**
 * Guard against the failure mode Phase 0 found in the wild: a route that
 * happily returns `{ success: true }` while doing nothing, with a comment
 * admitting it. The original worksheet toggle endpoint was exactly that.
 *
 * Rule: inside one route handler, a success response plus a placeholder
 * admission ("for now", "in a full implementation", "would require",
 * "not implemented") is allowed ONLY when the handler also touches a
 * dependency (a write/read through `deps.*` or a repo call). Otherwise it is a
 * stub pretending to work.
 *
 * Explicit `501 Not Implemented` responses and `throw new Error("Not
 * implemented")` are flagged too: report the dependency, do not fake success.
 *
 * Exit 0 when clean. `--json` prints machine-readable output.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TARGETS = [
  path.join(ROOT, "apps/backend/src/routes"),
  path.join(ROOT, "apps/backend/src/services"),
];

const PLACEHOLDER =
  /\b(for now|in a full implementation|would require|not implemented|placeholder)\b/i;
const SUCCESS = /\bsuccess\s*:\s*true\b/;
const PERSISTS =
  /\bdeps\.[a-zA-Z]+\.(create|update|upsert|delete|append|insert|set|save|replace|record|link|apply|write)\b|\.create\(|\.update\(|\.upsert\(|\.appendMany\(|\.delete\(|\.run\(\)/;
const HARD_STUB = /throw new Error\(\s*["'`]Not implemented|reply\.(status|code)\(501\)|statusCode\s*[:=]\s*501/;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && full.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Split a route file into handler-sized chunks at `app.<method>(` boundaries. */
function handlerChunks(text) {
  const starts = [];
  const marker = /\n\s*app\.(get|post|put|patch|delete)\(/g;
  let match;
  while ((match = marker.exec(text)) !== null) starts.push(match.index);
  if (starts.length === 0) return [{ start: 0, text }];
  return starts.map((start, index) => ({
    start,
    text: text.slice(start, index + 1 < starts.length ? starts[index + 1] : text.length),
  }));
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

const problems = [];
for (const file of TARGETS.flatMap(walk)) {
  const text = fs.readFileSync(file, "utf8");
  const relative = path.relative(ROOT, file);

  for (const chunk of handlerChunks(text)) {
    if (!SUCCESS.test(chunk.text)) continue;
    if (!PLACEHOLDER.test(chunk.text)) continue;
    if (PERSISTS.test(chunk.text)) continue;
    if (/phase0-allow/.test(chunk.text)) continue;
    problems.push({
      file: relative,
      line: lineOf(text, chunk.start + chunk.text.search(SUCCESS)),
      rule: "placeholder-success",
      detail:
        "handler returns a success payload with a placeholder admission and no persistence call",
    });
  }

  const lines = text.split("\n");
  lines.forEach((line, index) => {
    if (HARD_STUB.test(line)) {
      problems.push({
        file: relative,
        line: index + 1,
        rule: "not-implemented",
        detail: "explicit not-implemented path; report the dependency instead of returning it as success",
      });
    }
  });
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ ok: problems.length === 0, problems }, null, 2));
} else if (problems.length === 0) {
  console.log("OK: no placeholder success handlers or not-implemented paths in backend routes/services.");
} else {
  console.error(`FAIL: ${problems.length} placeholder handler(s):`);
  for (const problem of problems) {
    console.error(`  ${problem.file}:${problem.line}  ${problem.rule}  ${problem.detail}`);
  }
}
process.exit(problems.length === 0 ? 0 : 1);
