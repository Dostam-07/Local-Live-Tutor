/**
 * Real stage-level latency instrumentation (Phase 0).
 * Measures actual wall-clock durations via performance.now() across every
 * production tutoring stage and aggregates ring-buffered percentiles.
 */
import type {
  LatencyMetricsSummary,
  LatencyStagePercentiles,
  TurnLatencyMetrics,
} from "@local-live-tutor/shared";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return round2(sorted[idx] ?? 0);
}

function summarizeStage(values: number[]): LatencyStagePercentiles {
  if (values.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    minMs: round2(sorted[0] ?? 0),
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    maxMs: round2(sorted[sorted.length - 1] ?? 0),
  };
}

export class TurnLatencyTimer {
  private readonly startMs = performance.now();
  private contextBuildMs = 0;
  private providerResolveMs = 0;
  private llmFirstTokenMs: number | null = null;
  private llmTotalMs = 0;
  private validationRepairMs = 0;
  private imageResolveMs = 0;
  private dbPersistMs = 0;

  constructor(
    private readonly turnId: string,
    private readonly sessionId: string,
    private readonly operation: TurnLatencyMetrics["operation"],
  ) {}

  measureSync<T>(stage: "contextBuildMs" | "dbPersistMs", fn: () => T): T {
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      this[stage] += performance.now() - t0;
    }
  }

  async measureAsync<T>(
    stage: "providerResolveMs" | "validationRepairMs" | "imageResolveMs" | "dbPersistMs",
    fn: () => Promise<T>,
  ): Promise<T> {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      this[stage] += performance.now() - t0;
    }
  }

  startLlmStream(): { markFirstToken: () => void; finish: () => void } {
    const llmStart = performance.now();
    let gotFirst = false;
    return {
      markFirstToken: () => {
        if (!gotFirst) {
          gotFirst = true;
          this.llmFirstTokenMs = round2(performance.now() - llmStart);
        }
      },
      finish: () => {
        this.llmTotalMs += performance.now() - llmStart;
      },
    };
  }

  finalize(meta: {
    provider: string;
    model: string;
    fellBackToText: boolean;
  }): TurnLatencyMetrics {
    return {
      turnId: this.turnId,
      sessionId: this.sessionId,
      operation: this.operation,
      provider: meta.provider,
      model: meta.model,
      contextBuildMs: round2(this.contextBuildMs),
      providerResolveMs: round2(this.providerResolveMs),
      llmFirstTokenMs: this.llmFirstTokenMs,
      llmTotalMs: round2(this.llmTotalMs),
      validationRepairMs: round2(this.validationRepairMs),
      imageResolveMs: round2(this.imageResolveMs),
      dbPersistMs: round2(this.dbPersistMs),
      totalServerMs: round2(performance.now() - this.startMs),
      fellBackToText: meta.fellBackToText,
      recordedAt: new Date().toISOString(),
    };
  }
}

export class LatencyRecorder {
  private samples: TurnLatencyMetrics[] = [];

  constructor(private readonly windowSize = 500) {}

  record(sample: TurnLatencyMetrics): void {
    this.samples.push(sample);
    if (this.samples.length > this.windowSize) {
      this.samples = this.samples.slice(-this.windowSize);
    }
  }

  clear(): void {
    this.samples = [];
  }

  summary(recentLimit = 20): LatencyMetricsSummary {
    const firstTokens = this.samples
      .map((s) => s.llmFirstTokenMs)
      .filter((v): v is number => typeof v === "number");
    return {
      count: this.samples.length,
      windowSize: this.windowSize,
      stages: {
        contextBuildMs: summarizeStage(this.samples.map((s) => s.contextBuildMs)),
        providerResolveMs: summarizeStage(this.samples.map((s) => s.providerResolveMs)),
        llmFirstTokenMs: summarizeStage(firstTokens),
        llmTotalMs: summarizeStage(this.samples.map((s) => s.llmTotalMs)),
        validationRepairMs: summarizeStage(this.samples.map((s) => s.validationRepairMs)),
        imageResolveMs: summarizeStage(this.samples.map((s) => s.imageResolveMs)),
        dbPersistMs: summarizeStage(this.samples.map((s) => s.dbPersistMs)),
        totalServerMs: summarizeStage(this.samples.map((s) => s.totalServerMs)),
      },
      recent: this.samples.slice(-recentLimit).reverse(),
    };
  }
}
