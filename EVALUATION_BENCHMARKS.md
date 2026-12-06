# Evaluation & Quality Benchmarks

> **Phase 0 Truthful Baseline Notice**
>
> Earlier revisions of this repository contained synthetic benchmark scripts (`benchmark-*.mts`) that used `sleep()`, sine waves, and hardcoded placeholder assertions rather than real runtime measurements or human-annotated corpora. Those scripts have been quarantined to `archive/disconnected-prototypes/` and removed from `package.json`.
>
> **Do not treat target numbers below as measured results.** Real measurements come from:
> 1. Stage-level latency instrumentation in the live backend (`GET /api/metrics/latency`) and frontend (`latencyMetrics.ts`),
> 2. Automated correctness, interruption, and blackboard tests (Phases 1–5), and
> 3. Real recorded-audio evaluation corpora and human A/B study protocols (Phase 5).

---

<<<<<<< HEAD
## Measured pedagogy results (Phase 8)

`pnpm bench` runs 12 scripted lessons for all six personas (72 runs, 240 turns)
through the real HTTP API and scores every turn on seven dimensions. The committed
report is `docs/eval/pedagogy-benchmark.{json,md,html}`.

| Dimension | Mock result |
|---|---|
| accuracy | 100% |
| clarity | 100% |
| strategy fit | 100% |
| coverage | 100% |
| hint quality | 100% |
| misconception handling | 100% |
| board/voice sync | 100% |
| persona parity | identical totals for all six personas |

These are structural checks over a deterministic provider. They are **not** a
measurement of teaching quality and they are **not** a real-model result: the
real-model attempt is recorded, with timings, in `docs/eval/REAL_MODEL_ATTEMPT.md`.
`pnpm eval:floor` enforces a minimum (overall 95%, each dimension 90%, parity
required) and fails CI on a regression.

=======
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
## Design Latency Targets (Unverified until measured per release)

| Stage / Metric | Target (p95) | Target (p99) | How It Is Measured |
|---|---|---|---|
| **Context build** | < 50ms | < 100ms | `TurnLatencyMetrics.contextBuildMs` (`performance.now()`) |
| **Provider resolve** | < 100ms | < 250ms | `TurnLatencyMetrics.providerResolveMs` |
| **LLM first token** | < 400ms (cloud) / < 800ms (local) | < 1500ms | `TurnLatencyMetrics.llmFirstTokenMs` |
| **Validation & repair** | < 20ms (valid) | < 1500ms (repair) | `TurnLatencyMetrics.validationRepairMs` |
| **DB persist** | < 15ms | < 50ms | `TurnLatencyMetrics.dbPersistMs` |
| **Total server turn** | < 1500ms | < 3000ms | `TurnLatencyMetrics.totalServerMs` |
| **Interruption cancel latency** | < 100ms | < 200ms | Client barge-in trigger -> audio stop + server `AbortController` abort |
| **Blackboard ack latency** | < 150ms | < 300ms | Client/tool plan emit -> server versioned commit ack |

## Quality Evaluation Plan (Phase 5)

- **Endpointing corpus**: Recorded speech turns with human-annotated turn boundaries (evaluating false end-of-turn and delayed-commit rates).
- **Interruption suite**: Real recorded barge-in audio clips across early, mid, and late tutor utterance positions.
- **Blackboard correctness suite**: Automated tests verifying object ID stability, atomic rollback, version conflict rejection, and concurrent planning/speech completion.
- **Prosody & backchannel evaluation**: Pacing, pause placement, mathematical verbalization, and backchannel timing checks.
- **Human A/B study**: Protocol and scoring rubric comparing baseline vs. Phase 1–5 runtime with real participants.
