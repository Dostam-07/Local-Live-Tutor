import { describe, expect, it } from "vitest";
import { LatencyRecorder, TurnLatencyTimer } from "../../src/services/metrics/latency.js";

describe("stage-level latency instrumentation (Phase 0)", () => {
  it("records real stage timings and computes p50/p95 summaries", async () => {
    const recorder = new LatencyRecorder(10);
    const timer = new TurnLatencyTimer("t1", "s1", "message");

    timer.measureSync("contextBuildMs", () => {
      let sum = 0;
      for (let i = 0; i < 10_000; i++) sum += i;
      return sum;
    });

    await timer.measureAsync("providerResolveMs", async () => {
      await new Promise((r) => setTimeout(r, 5));
    });

    const llm = timer.startLlmStream();
    await new Promise((r) => setTimeout(r, 5));
    llm.markFirstToken();
    await new Promise((r) => setTimeout(r, 5));
    llm.finish();

    const sample = timer.finalize({
      provider: "mock",
      model: "mock-model",
      fellBackToText: false,
    });

    expect(sample.turnId).toBe("t1");
    expect(sample.llmFirstTokenMs).not.toBeNull();
    expect(sample.llmTotalMs).toBeGreaterThanOrEqual(sample.llmFirstTokenMs ?? 0);
    expect(sample.totalServerMs).toBeGreaterThanOrEqual(sample.llmTotalMs);

    recorder.record(sample);
    const summary = recorder.summary();
    expect(summary.count).toBe(1);
    expect(summary.stages.totalServerMs.p50Ms).toBe(sample.totalServerMs);
    expect(summary.recent[0]?.turnId).toBe("t1");
  });
});
