# Real-model attempt (Phase 8)

The Phase 8 exit criterion asks for the benchmark and acceptance scenarios to pass
on **mock and one real free model**. The mock matrix passes. The real-model row
could not be measured on this machine, and this file records exactly what was
tried and what was observed, so the gap is a fact rather than a claim.

## What was available

- Ollama is running locally at `http://127.0.0.1:11434` (HTTP 200 on `/api/tags`).
- Installed models include `llama3.2:latest` (3.2B, Q4_K_M), `qwen2.5:1.5b`,
  `qwen2.5:7b`, `gemma3:4b`, `phi4-mini`, and others.
- No `OPENROUTER_API_KEY` or `NVIDIA_API_KEY` is configured.

## Measurements

Direct `POST /api/generate`, no application in the loop:

| Model | Prompt | Output | Wall time |
|---|---|---|---|
| `llama3.2:latest` | "Say OK" | 8 tokens | 84.4 s (cold) |
| `qwen2.5:1.5b` | "Say OK" | 8 tokens | 8.45 s (cold) |
| `qwen2.5:1.5b` | "hi" | 1 token | 0.32 s (warm) |
| `qwen2.5:1.5b` | "Write a short JSON object..." | 120 tokens | 2.32 s (warm) |

A single application turn is larger than any of those: the tutor system prompt
plus the context pack plus the JSON response contract. With
`LLM_PROVIDER=ollama OLLAMA_MODEL=qwen2.5:1.5b`, one
`POST /api/sessions/:id/messages` did not complete within **300 s** (the provider's
own `AbortSignal.timeout(300_000)`), and a four-script benchmark run
(`S01,S04,S05,S06`, one persona) was still on its first turn after **16 minutes**
before being stopped.

The 240-turn mock matrix takes 138 s. A real-model row at this inference speed is
hours long, so it was not run to completion. Nothing in this repository reports a
real-model score.

## What *is* verified

- The benchmark harness selects the provider from the environment and writes the
  provider name into every row; it reports `realModelRow: false` when the provider
  was not actually used.
- Run it when a fast model or a hosted key is available:

```
LLM_PROVIDER=ollama OLLAMA_MODEL=qwen2.5:1.5b pnpm bench
OPENROUTER_API_KEY=... OPENROUTER_MODEL=... pnpm bench
```

- The acceptance scenarios (`pnpm scenarios`, A-J) pass on the deterministic mock.
- The floor gate (`pnpm eval:floor`) blocks a release when any measured dimension
  or persona parity regresses, whichever provider produced the report.

## Conclusion

Real-model parity is **unverified**, not failed. The blocker is local inference
speed (CPU-only Ollama), not the harness. Recording the timings here keeps the
Phase 8 report honest: the numbers in `pedagogy-benchmark.md` come from the mock.
