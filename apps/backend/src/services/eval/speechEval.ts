/**
 * Prosody, Pacing & Backchannel Evaluation Helpers (Phase 5).
 */
import { classifyInterruption } from "@local-live-tutor/shared";

export type BackchannelEvalCase = {
  id: string;
  text: string;
  expectedCancel: boolean;
  expectedKind: string;
};

export type BackchannelEvalReport = {
  total: number;
  passed: number;
  falseCancelRate: number;
  missedBargeInRate: number;
  failures: Array<{ id: string; expectedCancel: boolean; actualCancel: boolean; actualKind: string }>;
};

export function evaluateBackchannels(cases: BackchannelEvalCase[]): BackchannelEvalReport {
  let passed = 0;
  let falseCancels = 0;
  let missedBargeIns = 0;
  const failures: BackchannelEvalReport["failures"] = [];

  for (const c of cases) {
    const res = classifyInterruption({
      text: c.text,
      isTutorActive: true,
      inputSource: "voice",
      speechDurationMs: c.expectedCancel ? 600 : 250,
    });
    if (res.shouldCancelGeneration === c.expectedCancel) {
      passed++;
    } else {
      failures.push({
        id: c.id,
        expectedCancel: c.expectedCancel,
        actualCancel: res.shouldCancelGeneration,
        actualKind: res.kind,
      });
      if (res.shouldCancelGeneration && !c.expectedCancel) falseCancels++;
      if (!res.shouldCancelGeneration && c.expectedCancel) missedBargeIns++;
    }
  }

  const total = cases.length || 1;
  return {
    total: cases.length,
    passed,
    falseCancelRate: falseCancels / total,
    missedBargeInRate: missedBargeIns / total,
    failures,
  };
}

export function evaluateProsodyChunking(chunks: string[], maxChunkChars = 180): {
  withinLengthBudget: boolean;
  hasLeakedMarkup: boolean;
  maxObservedLength: number;
} {
  let maxLen = 0;
  let leaked = false;
  for (const chunk of chunks) {
    maxLen = Math.max(maxLen, chunk.length);
    if (/[`*_#{}]|\\frac|\\sqrt|\bhttps?:\/\//.test(chunk)) {
      leaked = true;
    }
  }
  return {
    withinLengthBudget: maxLen <= maxChunkChars,
    hasLeakedMarkup: leaked,
    maxObservedLength: maxLen,
  };
}
