/**
 * Pedagogy benchmark (Phase 8).
 *
 * Runs 12 scripted lessons through the real HTTP API with the real SQLite
 * storage, scores every turn with the deterministic evaluator in
 * `@local-live-tutor/shared`, and writes a report under `docs/eval/`.
 *
 * Default: the deterministic mock provider, all six personas, 12 scripts.
 * A real provider is used only when it is actually configured:
 *
 *   LLM_PROVIDER=ollama OLLAMA_MODEL=... pnpm --filter @local-live-tutor/backend bench
 *   OPENROUTER_API_KEY=... OPENROUTER_MODEL=... pnpm ... bench
 *
 * When no real provider is configured the report says so; it never invents a
 * "real model" row.
 *
 * Options:
 *   --personas=1        friendly only (fast; used by the CI floor check)
 *   --scripts=a,b       run a subset
 *   --no-write          measure without overwriting the committed report
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkFloor,
  scoreScript,
  summarizeScripts,
  type EvalFloor,
  type EvalScriptResult,
  type EvalTurn,
} from "@local-live-tutor/shared";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../../..");
const evalDir = path.join(repoRoot, "docs/eval");

const args = process.argv.slice(2);
const personaArg = args.find((arg) => arg.startsWith("--personas="));
const scriptsArg = args.find((arg) => arg.startsWith("--scripts="));
const writeReport = !args.includes("--no-write");

const providerEnv = (process.env.LLM_PROVIDER ?? "mock").toLowerCase();
const ALL_PERSONAS = ["friendly", "calm", "sweet", "sarcastic", "genz", "strict"] as const;
const personas = personaArg
  ? ALL_PERSONAS.slice(0, Math.max(1, Number(personaArg.split("=")[1]) || 1))
  : [...ALL_PERSONAS];

// The app reads its storage location at import time.
process.env.DATABASE_URL =
  process.env.BENCH_DATABASE_URL ??
  path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tutor-bench-")), "bench.sqlite");
process.env.UPLOAD_DIR =
  process.env.BENCH_UPLOAD_DIR ??
  fs.mkdtempSync(path.join(os.tmpdir(), "tutor-bench-uploads-"));
process.env.LLM_PROVIDER = providerEnv;

interface ScriptTurn {
  text: string;
  expectedCorrect?: boolean;
  expectedStrategy?: string;
  /** Any of these satisfies the rule (a graded turn may be "correct"). */
  expectedStrategyIn?: string[];
}

interface BenchScript {
  id: string;
  title: string;
  subject: string;
  mode?: string;
  helpLevel?: string;
  /** Only scripts that are about finishing a plan measure coverage. */
  measureCoverage?: boolean;
  turns: ScriptTurn[];
}

/**
 * Twelve scripts, each a shape the product must get right. Expectations are
 * stated only where a written rule exists (test mode, probe, misconception,
 * teach-back); the rest is scored on accuracy, clarity and board use.
 */
const SCRIPTS: BenchScript[] = [
  {
    id: "S01",
    title: "Explain then check understanding",
    subject: "science",
    measureCoverage: true,
    turns: [
      { text: "teach me photosynthesis" },
      { text: "quiz me on photosynthesis" },
      {
        text: "sunlight",
        expectedCorrect: true,
        expectedStrategyIn: ["question", "assess"],
      },
      {
        text: "I know because leaves need light to make food, which is the energy source",
      },
    ],
  },
  {
    id: "S02",
    title: "Hint ladder under a help ceiling",
    subject: "science",
    helpLevel: "hints",
    turns: [
      { text: "teach me the water cycle" },
      { text: "hint please" },
      { text: "hint again please" },
      { text: "hint, I still don't understand" },
    ],
  },
  {
    id: "S03",
    title: "Wrong answer, then correction",
    subject: "math",
    turns: [
      { text: "quiz me on fractions" },
      { text: "2/5", expectedCorrect: false },
      { text: "I added the tops and the bottoms" },
    ],
  },
  {
    id: "S04",
    title: "Repeated wrong rule must change the move",
    subject: "math",
    turns: [
      { text: "quiz me on fractions" },
      { text: "2/5", expectedCorrect: false },
      { text: "2/5", expectedCorrect: false },
      { text: "hint please", expectedStrategy: "demonstrate" },
    ],
  },
  {
    id: "S05",
    title: "Test mode refuses hints and reveals",
    subject: "science",
    mode: "test",
    turns: [
      { text: "quiz me on fractions" },
      { text: "hint please", expectedStrategyIn: ["question", "correct"] },
      { text: "just give me the answer", expectedStrategyIn: ["question", "correct"] },
    ],
  },
  {
    id: "S06",
    title: "Teach-back is graded as reasoning",
    subject: "science",
    mode: "teach_back",
    turns: [
      { text: "teach me photosynthesis" },
      {
        text: "Photosynthesis uses sunlight and water to make glucose because chlorophyll absorbs the light energy and stores it as sugar.",
      },
      {
        text: "The plant captures light in the chloroplast, splits water, and turns carbon dioxide into sugar that it stores for energy.",
        expectedStrategy: "assess",
      },
    ],
  },
  {
    id: "S07",
    title: "Revision targets the recorded misconception",
    subject: "math",
    mode: "revision",
    turns: [
      { text: "quiz me on fractions" },
      { text: "2/5", expectedCorrect: false },
      { text: "2/5", expectedCorrect: false },
      { text: "hint please", expectedStrategy: "demonstrate" },
    ],
  },
  {
    id: "S08",
    title: "Explore answers a tangent without grading",
    subject: "science",
    mode: "explore",
    turns: [
      { text: "teach me photosynthesis" },
      { text: "why is the sky blue, actually?" },
    ],
  },
  {
    id: "S09",
    title: "Confusion escalates the ladder",
    subject: "science",
    turns: [
      { text: "teach me the water cycle" },
      { text: "I don't get it" },
      { text: "I still don't understand" },
      { text: "explain it another way" },
    ],
  },
  {
    id: "S10",
    title: "Direct request is honoured honestly",
    subject: "math",
    helpLevel: "direct",
    turns: [
      { text: "teach me adding fractions" },
      { text: "explain step by step please" },
    ],
  },
  {
    id: "S11",
    title: "Practice offer after a solved problem",
    subject: "math",
    mode: "practice",
    turns: [
      { text: "quiz me on fractions" },
      { text: "5/6", expectedStrategyIn: ["question", "assess", "correct"] },
      { text: "the denominators matched so I added the numerators" },
    ],
  },
  {
    id: "S12",
    title: "Finish and recap the plan",
    subject: "science",
    measureCoverage: true,
    turns: [
      { text: "quiz me on photosynthesis" },
      {
        text: "sunlight",
        expectedCorrect: true,
        expectedStrategyIn: ["question", "assess"],
      },
      { text: "I know because leaves need light to make food, which is the energy source" },
      { text: "what did I learn today?" },
    ],
  },
];

const { createApp } = await import("../src/app.js");
const app = await createApp();
app.log.level = "silent";

interface TurnResponse {
  tutorMessage: {
    content: string;
    responseType?: string;
    hintLevel?: number;
    answerRevealed?: boolean;
    quiz?: { question: string; choices?: string[]; answer?: string };
    quizGrading?: { correct: boolean };
  };
  whiteboardOps?: unknown[];
  lesson?: { state: { strategy: string }; coverage: { done: number; total: number } };
}

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  if (response.statusCode >= 400) {
    throw new Error(`${method} ${url} -> ${response.statusCode}: ${response.body.slice(0, 200)}`);
  }
  return response.body ? JSON.parse(response.body) : null;
}

async function runScript(script: BenchScript, persona: string): Promise<EvalScriptResult> {
  const session = await json("POST", "/api/sessions", {
    subject: script.subject,
    title: script.title,
    persona,
    ...(script.mode ? { mode: script.mode } : {}),
    ...(script.helpLevel ? { helpLevel: script.helpLevel } : {}),
  });
  const sessionId = session.id as string;

  const turns: EvalTurn[] = [];
  for (const step of script.turns) {
    const result = (await json("POST", `/api/sessions/${sessionId}/messages`, {
      content: step.text,
      inputType: "text",
    })) as TurnResponse;
    const lesson = await json("GET", `/api/sessions/${sessionId}/lesson`);
    turns.push({
      studentSaid: step.text,
      message: result.tutorMessage.content,
      responseType: result.tutorMessage.responseType ?? "unknown",
      hintLevel: result.tutorMessage.hintLevel ?? 0,
      answerRevealed: result.tutorMessage.answerRevealed === true,
      boardOps: (result.whiteboardOps ?? []).length,
      quiz: result.tutorMessage.quiz,
      grading: result.tutorMessage.quizGrading,
      expectedCorrect: step.expectedCorrect,
      expectedStrategy: step.expectedStrategy,
      expectedStrategyIn: step.expectedStrategyIn,
      strategy: lesson?.lesson?.state?.strategy,
    });
  }

  const finalLesson = await json("GET", `/api/sessions/${sessionId}/lesson`);
  return scoreScript({
    id: script.id,
    title: script.title,
    persona,
    provider: providerEnv,
    turns,
    plannedTasks: finalLesson?.lesson?.coverage?.total ?? 0,
    closedTasks: finalLesson?.lesson?.coverage?.done ?? 0,
    measureCoverage: script.measureCoverage === true,
  });
}

const selected = scriptsArg
  ? SCRIPTS.filter((script) => scriptsArg.split("=")[1]!.split(",").includes(script.id))
  : SCRIPTS.filter((script) => {
      if (providerEnv === "mock") return true;
      // A real provider is slower; run the full matrix only on request.
      return true;
    });

const results: EvalScriptResult[] = [];
const startedAt = new Date();
for (const persona of personas) {
  for (const script of selected) {
    const result = await runScript(script, persona);
    results.push(result);
    process.stdout.write(
      `${result.id} ${persona.padEnd(9)} ${String(result.score.percent).padStart(3)}%  ${result.title}\n`,
    );
    if (result.failures.length > 0) {
      for (const failure of result.failures.slice(0, 3)) process.stdout.write(`      - ${failure}\n`);
    }
  }
}
await app.close();

const summary = summarizeScripts(results);

const floorPath = path.join(evalDir, "baseline.json");
const floor: EvalFloor = fs.existsSync(floorPath)
  ? (JSON.parse(fs.readFileSync(floorPath, "utf8")) as EvalFloor)
  : { version: 1, provider: "mock", minPercent: 90, minDimensionPercent: 80, requirePersonaParity: true };
const floorResult = checkFloor(summary, floor);

const providerConfigured =
  providerEnv === "mock" ||
  (providerEnv === "ollama" && Boolean(process.env.OLLAMA_MODEL)) ||
  (providerEnv === "openrouter" && Boolean(process.env.OPENROUTER_API_KEY)) ||
  (providerEnv === "nvidia" && Boolean(process.env.NVIDIA_API_KEY));

const report = {
  generatedAt: new Date().toISOString(),
  durationSeconds: Math.round((Date.now() - startedAt.getTime()) / 100) / 10,
  provider: providerEnv,
  providerConfigured,
  realModelRow: providerConfigured && providerEnv !== "mock",
  personas,
  scripts: selected.map((script) => script.id),
  summary,
  floor: { ...floor, result: floorResult },
  results: results.map((result) => ({
    id: result.id,
    title: result.title,
    persona: result.persona,
    turns: result.turns,
    percent: result.score.percent,
    dimensions: result.dimensions,
    failures: result.failures,
  })),
};

if (writeReport) {
  fs.mkdirSync(evalDir, { recursive: true });
  fs.writeFileSync(path.join(evalDir, "pedagogy-benchmark.json"), JSON.stringify(report, null, 2), "utf8");

  const lines: string[] = [];
  lines.push("# Pedagogy benchmark");
  lines.push("");
  lines.push(`Generated: ${report.generatedAt} · provider: \`${providerEnv}\` · ${report.durationSeconds}s`);
  lines.push("");
  lines.push(`Scripts: **${summary.scripts}** · turns: **${summary.turns}** · overall: **${summary.percent}%**`);
  lines.push("");
  if (!providerConfigured) {
    lines.push(
      "> The configured real provider had no key or model, so this run is **mock only**. A real-model row appears only when the provider was actually called. The measured real-model attempt is in `REAL_MODEL_ATTEMPT.md`.",
    );
    lines.push("");
  } else if (providerEnv === "mock") {
    lines.push(
      "> Mock provider. A real free model was attempted and could not complete a turn on this machine; timings are in `REAL_MODEL_ATTEMPT.md`.",
    );
    lines.push("");
  }
  lines.push("## Dimensions");
  lines.push("");
  lines.push("| Dimension | Score | Max | Percent |");
  lines.push("|---|---|---|---|");
  for (const [dimension, entry] of Object.entries(summary.dimensions)) {
    lines.push(`| ${dimension} | ${entry.score} | ${entry.max} | ${entry.percent}% |`);
  }
  lines.push("");
  lines.push("## Persona parity");
  lines.push("");
  lines.push(
    summary.personaParity.identical
      ? `Identical totals for every persona across ${summary.personaParity.personas.length} personas.`
      : `**BROKEN** across ${summary.personaParity.personas.join(", ")}.`,
  );
  lines.push("");
  lines.push("## Floor");
  lines.push("");
  lines.push(
    floorResult.passed
      ? `Passed (min overall ${floor.minPercent}%, min dimension ${floor.minDimensionPercent}%).`
      : `**FAILED**: ${floorResult.problems.join("; ")}`,
  );
  lines.push("");
  lines.push("## Scripts");
  lines.push("");
  lines.push("| Script | Persona | Turns | Score | Failures |");
  lines.push("|---|---|---|---|---|");
  for (const result of results) {
    lines.push(
      `| ${result.id} ${result.title} | ${result.persona} | ${result.turns} | ${result.score.percent}% | ${
        result.failures.length === 0 ? "-" : result.failures.slice(0, 2).join("; ")
      } |`,
    );
  }
  lines.push("");
  fs.writeFileSync(path.join(evalDir, "pedagogy-benchmark.md"), lines.join("\n"), "utf8");

  // A self-contained HTML view of the same numbers, so the report can be read
  // (and screenshotted) without a markdown renderer.
  const dimensionRows = Object.entries(summary.dimensions)
    .map(
      ([dimension, entry]) =>
        `<tr><th scope="row">${dimension.replace(/_/g, " ")}</th><td>${entry.score} / ${entry.max}</td><td><span class="bar"><i style="width:${entry.percent}%"></i></span>${entry.percent}%</td></tr>`,
    )
    .join("");
  const scriptRows = results
    .map(
      (result) =>
        `<tr><td>${result.id}</td><td>${result.title}</td><td>${result.persona}</td><td>${result.turns}</td><td class="num">${result.score.percent}%</td><td>${result.failures.length === 0 ? "<span class=ok>clean</span>" : result.failures.slice(0, 2).join("; ")}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Pedagogy benchmark</title>
<style>
:root{--bg:#13110f;--panel:#1d1a16;--ink:#f4efe4;--soft:#b8ab97;--line:#332d26;--ok:#7fbf7f;--warn:#e0a95f}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;padding:32px}
header{display:flex;justify-content:space-between;align-items:baseline;gap:16px;border-bottom:1px solid var(--line);padding-bottom:16px}
h1{margin:0;font-size:22px;letter-spacing:-.2px} p{margin:0;color:var(--soft)}
.grid{display:grid;grid-template-columns:1.05fr 1fr;gap:16px;margin-top:20px}
section{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px}
h2{margin:0 0 10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--soft);font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--soft);font-weight:600}td.num{text-align:right;font-variant-numeric:tabular-nums}
.bar{display:inline-block;width:64px;height:6px;border-radius:99px;background:#2b2520;margin-right:8px;vertical-align:middle;overflow:hidden}
.bar i{display:block;height:100%;background:var(--ok)}
.ok{color:var(--ok)} .warn{color:var(--warn)}
.kpis{display:flex;gap:12px;flex-wrap:wrap;margin-top:16px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;min-width:150px}
.kpi b{display:block;font-size:24px;letter-spacing:-.5px}.kpi span{color:var(--soft);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
</style></head><body>
<header><div><h1>Pedagogy benchmark</h1><p>${report.generatedAt} · provider ${providerEnv} · ${report.durationSeconds}s</p></div>
<p>${summary.scripts} scripted lessons · ${summary.turns} turns</p></header>
<div class="kpis">
<div class="kpi"><span>Overall</span><b>${summary.percent}%</b></div>
<div class="kpi"><span>Persona parity</span><b class="${summary.personaParity.identical ? "ok" : "warn"}">${summary.personaParity.identical ? "identical" : "broken"}</b></div>
<div class="kpi"><span>Floor</span><b class="${floorResult.passed ? "ok" : "warn"}">${floorResult.passed ? "passed" : "failed"}</b></div>
</div>
<div class="grid">
<section><h2>Dimensions</h2><table>${dimensionRows}</table></section>
<section><h2>Personas</h2><table><tr><th>Persona</th><th>Scripts</th><th>Mean</th></tr>${personas
    .map((persona) => {
      const rows = results.filter((result) => result.persona === persona);
      const mean = rows.length
        ? Math.round(rows.reduce((total, row) => total + row.score.percent, 0) / rows.length)
        : 0;
      return `<tr><td>${persona}</td><td>${rows.length}</td><td class="num">${mean}%</td></tr>`;
    })
    .join("")}</table>
<h2 style="margin-top:16px">Notes</h2><p class="warn">${providerConfigured && providerEnv !== "mock" ? "Real provider row." : "Mock provider only. See REAL_MODEL_ATTEMPT.md for the measured real-model attempt."}</p></section>
</div>
<section style="margin-top:16px"><h2>Scripts</h2><table><tr><th>Id</th><th>Script</th><th>Persona</th><th>Turns</th><th>Score</th><th>Failures</th></tr>${scriptRows}</table></section>
</body></html>`;
  fs.writeFileSync(path.join(evalDir, "pedagogy-benchmark.html"), html, "utf8");
}

process.stdout.write("\noverall: ");
for (const [dimension, entry] of Object.entries(summary.dimensions)) {
  process.stdout.write(`${dimension} ${entry.percent}%  `);
}
process.stdout.write(`\npersona parity: ${summary.personaParity.identical ? "identical" : "BROKEN"}\n`);
process.stdout.write(
  `floor: ${floorResult.passed ? "passed" : "FAILED " + floorResult.problems.join("; ")}\n`,
);
if (!floorResult.passed) process.exitCode = 1;
