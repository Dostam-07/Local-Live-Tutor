/**
 * Client-side stage-level latency instrumentation (Phase 0).
 * Records real wall-clock timings via performance.now() across user turn
 * submission, SSE first delta, SSE completion, first TTS audio, and board apply.
 */
import type { TurnLatencyMetrics } from "@local-live-tutor/shared";

export type ClientTurnLatency = {
  turnId: string;
  sessionId: string;
  submitToFirstDeltaMs: number | null;
  submitToDoneMs: number | null;
  submitToFirstAudioMs: number | null;
  doneToBoardAppliedMs: number | null;
  server?: TurnLatencyMetrics;
  recordedAt: string;
};

export class ClientLatencyTracker {
  private readonly startMs = performance.now();
  private firstDeltaMs: number | null = null;
  private doneMs: number | null = null;
  private firstAudioMs: number | null = null;
  private boardAppliedDeltaMs: number | null = null;
  private serverMetrics: TurnLatencyMetrics | undefined;

  constructor(
    private readonly turnId: string,
    private readonly sessionId: string,
  ) {}

  markFirstDelta(): void {
    if (this.firstDeltaMs === null) {
      this.firstDeltaMs = Math.round((performance.now() - this.startMs) * 100) / 100;
    }
  }

  markDone(server?: TurnLatencyMetrics): void {
    if (this.doneMs === null) {
      this.doneMs = Math.round((performance.now() - this.startMs) * 100) / 100;
    }
    if (server) this.serverMetrics = server;
  }

  markFirstAudio(): void {
    if (this.firstAudioMs === null) {
      this.firstAudioMs = Math.round((performance.now() - this.startMs) * 100) / 100;
    }
  }

  markBoardApplied(): void {
    if (this.doneMs !== null && this.boardAppliedDeltaMs === null) {
      const nowOffset = Math.round((performance.now() - this.startMs) * 100) / 100;
      this.boardAppliedDeltaMs = Math.max(0, Math.round((nowOffset - this.doneMs) * 100) / 100);
    }
  }

  snapshot(): ClientTurnLatency {
    return {
      turnId: this.turnId,
      sessionId: this.sessionId,
      submitToFirstDeltaMs: this.firstDeltaMs,
      submitToDoneMs: this.doneMs,
      submitToFirstAudioMs: this.firstAudioMs,
      doneToBoardAppliedMs: this.boardAppliedDeltaMs,
      server: this.serverMetrics,
      recordedAt: new Date().toISOString(),
    };
  }
}

const MAX_CLIENT_SAMPLES = 200;
const samples: ClientTurnLatency[] = [];

export function recordClientLatency(sample: ClientTurnLatency): void {
  samples.push(sample);
  if (samples.length > MAX_CLIENT_SAMPLES) {
    samples.splice(0, samples.length - MAX_CLIENT_SAMPLES);
  }
}

export function getClientLatencySamples(): ClientTurnLatency[] {
  return [...samples];
}

export function clearClientLatencySamples(): void {
  samples.length = 0;
}
