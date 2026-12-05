import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateEndpointingCorpus,
  type EndpointingCorpusEntry,
} from "../../src/services/eval/endpointingEval.js";
import {
  evaluateBackchannels,
  evaluateProsodyChunking,
} from "../../src/services/eval/speechEval.js";
import {
  extractWavPcm16,
  inspectStreamingTtsStatus,
} from "../../src/services/tts/streamingAudioTts.js";
import { encodePcm16ToWav } from "../../src/services/runtime/asr.js";

describe("Phase 5 evaluation suite", () => {
  it("evaluates semantic endpointing against the human-annotated corpus", () => {
    const corpusPath = path.resolve(process.cwd(), "tests/fixtures/endpointing-corpus.json");
    const entries = JSON.parse(fs.readFileSync(corpusPath, "utf8")) as EndpointingCorpusEntry[];
    const report = evaluateEndpointingCorpus(entries);

    expect(report.total).toBeGreaterThanOrEqual(14);
    expect(report.accuracy).toBe(1);
    expect(report.falseEndOfTurnRate).toBe(0);
    expect(report.missedCommitRate).toBe(0);
  });

  it("evaluates backchannel preservation vs true barge-in cancellation", () => {
    const report = evaluateBackchannels([
      { id: "bc-1", text: "mm-hmm", expectedCancel: false, expectedKind: "backchannel" },
      { id: "bc-2", text: "got it", expectedCancel: false, expectedKind: "backchannel" },
      { id: "bc-3", text: "okay", expectedCancel: false, expectedKind: "backchannel" },
      { id: "bi-1", text: "wait stop, I meant 6", expectedCancel: true, expectedKind: "correction" },
      { id: "bi-2", text: "why does the sign flip?", expectedCancel: true, expectedKind: "clarification" },
      { id: "bi-3", text: "let's switch to fractions", expectedCancel: true, expectedKind: "topic_switch" },
    ]);
    expect(report.falseCancelRate).toBe(0);
    expect(report.missedBargeInRate).toBe(0);
    expect(report.passed).toBe(6);
  });

  it("verifies prosody chunk bounds and zero leaked markup", () => {
    const check = evaluateProsodyChunking([
      "First, look at the equation two x plus four equals ten.",
      "Let's subtract four from both sides to get two x equals six.",
    ]);
    expect(check.withinLengthBudget).toBe(true);
    expect(check.hasLeakedMarkup).toBe(false);
  });

  it("reports streaming TTS availability honestly and extracts PCM16 from WAV", () => {
    const status = inspectStreamingTtsStatus();
    expect(typeof status.available).toBe("boolean");
    const wav = encodePcm16ToWav(new Int16Array([100, -100, 250, -250]), 22050);
    const extracted = extractWavPcm16(wav);
    expect(extracted.sampleRate).toBe(22050);
    expect(extracted.pcm.byteLength).toBe(8);
  });

  it("records and summarizes real human A/B study ratings via /api/eval/ab-study", async () => {
    process.env.LLM_PROVIDER = "mock";
    process.env.DATABASE_URL =
      fs.mkdtempSync(path.join(os.tmpdir(), "llt-ab-")) + "/ab.sqlite";
    const { createApp } = await import("../../src/app.js");
    const app = await createApp();
    try {
      const r1 = await app.inject({
        method: "POST",
        url: "/api/eval/ab-study",
        payload: {
          participantId: "p-01",
          condition: "A_baseline",
          naturalness: 3,
          responsiveness: 3,
          interruptionHandling: 2,
          blackboardUsefulness: 4,
          speechQuality: 3,
          timing: 3,
          preferredCondition: "B_live_runtime",
        },
      });
      expect(r1.statusCode).toBe(201);

      const r2 = await app.inject({
        method: "POST",
        url: "/api/eval/ab-study",
        payload: {
          participantId: "p-01",
          condition: "B_live_runtime",
          naturalness: 5,
          responsiveness: 5,
          interruptionHandling: 5,
          blackboardUsefulness: 5,
          speechQuality: 4,
          timing: 5,
          preferredCondition: "B_live_runtime",
        },
      });
      expect(r2.statusCode).toBe(201);

      const summary = await app.inject({ method: "GET", url: "/api/eval/ab-study/summary" });
      expect(summary.statusCode).toBe(200);
      const body = JSON.parse(summary.body);
      expect(body.uniqueParticipants).toBe(1);
      expect(body.conditions.B_live_runtime.means.naturalness).toBe(5);
      expect(body.conditions.A_baseline.means.naturalness).toBe(3);
      expect(body.preference.preferBRate).toBe(1);
    } finally {
      await app.close();
    }
  });
});
