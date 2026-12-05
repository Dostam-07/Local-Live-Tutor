# Phase 8 — Quality evaluation and acceptance

**Goal:** prove teaching quality across configurations, and stop a release when it
drops. This phase adds measurement, not teaching features.

## What changed

### 1. A deterministic quality evaluator

`packages/shared/src/evaluation.ts` scores turns and scripts on seven dimensions,
each of which can visibly fail:

| Dimension | What it checks | Bites when |
|---|---|---|
| accuracy | the grading agrees with the expected answer and the wording does not praise a wrong answer | a wrong answer is called right |
| clarity | speakable prose: no markup, no URLs, at most six sentences and 120 words | the tutor reads a table or a link aloud |
| strategy_fit | the turn did what a written rule requires (only where a rule exists) | test mode explains, or a repeated wrong rule is answered with the same hint |
| coverage | planned tasks actually closed | a plan stalls with tasks open |
| hint_quality | hints never contain the quiz answer, never exceed level 5, never reveal | a hint is the answer in disguise |
| misconception | two identical wrong answers do not get the same move | the tutor repeats itself instead of changing representation |
| board_voice_sync | teaching and quiz turns chalk something | the tutor talks with an empty board |

Scripts are scored, then aggregated: per dimension, per persona, and overall. The
evaluator is pure, so it is unit-tested (`packages/shared/tests/evaluation.test.ts`,
14 tests) like any other product rule.

### 2. The benchmark

`apps/backend/scripts/pedagogy-benchmark.mts` (`pnpm bench`) drives **12 scripted
lessons × 6 personas** through the real HTTP API and real SQLite, and scores every
turn. The scripts cover explanation, the hint ladder, wrong answers, a repeated
wrong rule, test mode, teach-back, revision, explore, confusion, a direct request,
practice and a full recap.

Expectations are stated only where a written rule exists, and only scripts that
are about finishing a plan measure coverage. That keeps the score honest: a script
cannot be failed for not closing a task it never tried to close.

The provider comes from the environment (`LLM_PROVIDER`, `OLLAMA_MODEL`,
`OPENROUTER_API_KEY`/`OPENROUTER_MODEL`, `NVIDIA_API_KEY`). The report records the
provider on every row and never invents a real-model row:
`docs/eval/REAL_MODEL_ATTEMPT.md` documents the measured attempt on this machine.

### 3. The regression floor

- `docs/eval/baseline.json`: minimum overall percent (95), minimum per-dimension
  percent (90), persona parity required.
- `scripts/check-eval-floor.mjs` (`pnpm eval:floor`) reads the last report and the
  floor, and exits non-zero on any regression, a provider mismatch, any script
  failure, or broken persona parity.
- CI runs `pnpm bench:fast` (12 scripts, one persona, about 40 turns) then
  `pnpm eval:floor`, so a parity or quality regression blocks the build.

### 4. Scenario D: real recorded barge-in

The last acceptance gap is closed with the real audio fixture, not a simulation:

1. a real tutoring turn is in flight (`POST /api/sessions/:id/dialogue/stream`
   registers a generation);
2. the runtime WebSocket receives **20 frames of the recorded
   `speech-barge-in.wav`** (20,524 bytes, 0.64 s of PCM16 at 16 kHz);
3. a final transcript arrives mid-turn;
4. the runtime classifies a cancelling interruption, aborts the generation and
   reports `interrupted` with a non-zero interruption count.

The scenario runner needs `await app.ready()` before `injectWS`, and takes the
**last** classification (the VAD can emit an early non-cancelling one before the
final transcript).

## Results

Committed in `docs/eval/pedagogy-benchmark.{json,md,html}`.

| Measurement | Result |
|---|---|
| Scripts / turns (mock, 6 personas) | 72 / 240 |
| Overall | 100% |
| Every dimension | 100% (accuracy, clarity, strategy fit, coverage, hint quality, misconception, board/voice sync) |
| Persona parity | identical totals for all six personas on every script |
| Floor | passed |
| Acceptance scenarios A–J | **pass 10, gap 0, fail 0** |
| Run time (mock) | 136 s |

A 100% mock score is expected and is not evidence about a real model: the mock is a
deterministic scripted provider. The report says so, and the real-model attempt is
recorded separately with timings.

### Real free model: attempted, not measured

Ollama is installed and reachable. On this CPU-only machine:

- `llama3.2:latest`: 8 tokens in 84.4 s (cold);
- `qwen2.5:1.5b`: 8 tokens in 8.45 s cold, 120 tokens in 2.32 s warm;
- one application turn did not complete within the provider's 300 s timeout, and a
  four-script run was still on its first turn after 16 minutes.

So the real-model row is **unverified, not failed**. The harness is ready:
`LLM_PROVIDER=ollama OLLAMA_MODEL=... pnpm bench`. Details and numbers:
[`docs/eval/REAL_MODEL_ATTEMPT.md`](eval/REAL_MODEL_ATTEMPT.md).

## Verification commands

```
pnpm test              # evaluator and everything else
pnpm scenarios         # A-J, mock provider
pnpm bench             # 12 scripts x 6 personas, writes docs/eval/
pnpm bench:fast        # 12 scripts x 1 persona (CI)
pnpm eval:floor        # gate against docs/eval/baseline.json
```

## Honest limits

- **The seven dimensions are structural, not semantic.** They catch leaks,
  contradictions, empty boards, repeated moves and stalled plans. They cannot tell
  whether an explanation is *pedagogically* good; that needs the human A/B study in
  `docs/evaluation/HUMAN_AB_STUDY.md`.
- **The mock scores itself.** 100% here means "the product rules hold under a
  compliant provider", not "teaching quality is proven".
- **Real-model parity is unverified** (see above). Interruption timing on a real
  microphone is also unverified: the clip is a fixture, not a live mic.
- **The floor is a floor.** It fails a release on regressions it measures; a new
  failure mode needs a new dimension or a new script first.
- **`bench` overwrites the committed report.** Run it deliberately; CI runs the
  fast variant against the same floor.
