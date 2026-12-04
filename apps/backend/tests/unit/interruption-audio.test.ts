import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SessionConversationRuntime } from "../../src/services/runtime/conversationRuntime.js";
import { MockProvider } from "../../src/services/llm/mock.js";

function loadWavPcm16(filePath: string): Int16Array {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 4).toString("ascii")).toBe("RIFF");
  expect(buf.subarray(8, 12).toString("ascii")).toBe("WAVE");
  const pcmBytes = buf.subarray(44);
  return new Int16Array(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength / 2);
}

describe("Phase 5 real recorded-audio interruption tests", () => {
  const audioDir = path.resolve(process.cwd(), "tests/fixtures/audio");

  it("cancels an active generation immediately when recorded barge-in speech WAV frames arrive", async () => {
    const rt = new SessionConversationRuntime("audio-barge-1");
    const controller = rt.registerGeneration("turn-1", "gen-1");
    const provider = new MockProvider();

    const bargeInSamples = loadWavPcm16(path.join(audioDir, "speech-barge-in.wav"));
    const events: string[] = [];
    rt.subscribe((ev) => events.push(ev.type));

    let aborted = false;
    const streamTask = (async () => {
      try {
        for await (const _delta of provider.streamChat({
          messages: [{ role: "user", content: "Explain photosynthesis in detail" }],
          signal: controller.signal,
        })) {
          await new Promise((r) => setTimeout(r, 2));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          aborted = true;
        }
      }
    })();

    // Feed real 512-sample frames from the recorded WAV file
    for (let offset = 0; offset + 512 <= bargeInSamples.length; offset += 512) {
      await rt.ingestPcm16(bargeInSamples.subarray(offset, offset + 512));
    }
    rt.ingestTranscript("Wait no, explain respiration instead", true, "client", 640);
    await streamTask;

    expect(aborted).toBe(true);
    expect(events).toContain("interruption.classified");
    expect(events).toContain("generation.cancelled");
    expect(rt.getSnapshot().interruptionCount).toBeGreaterThanOrEqual(1);
  });

  it("preserves active generation when recorded listener backchannel arrives", async () => {
    const rt = new SessionConversationRuntime("audio-bc-1");
    const controller = rt.registerGeneration("turn-2", "gen-2");

    const bcSamples = loadWavPcm16(path.join(audioDir, "speech-backchannel.wav"));
    // Feed brief audio burst (<450ms acoustic threshold) + backchannel text
    for (let offset = 0; offset + 512 <= 2048; offset += 512) {
      await rt.ingestPcm16(bcSamples.subarray(offset, offset + 512));
    }
    const classification = rt.ingestTranscript("mm-hmm", true, "client", 220);

    expect(classification?.kind).toBe("backchannel");
    expect(classification?.shouldCancelGeneration).toBe(false);
    expect(controller.signal.aborted).toBe(false);
  });

  it("does not trigger VAD or interruption on recorded silence WAV", async () => {
    const rt = new SessionConversationRuntime("audio-sil-1");
    const controller = rt.registerGeneration("turn-3", "gen-3");
    const silence = loadWavPcm16(path.join(audioDir, "silence-500ms.wav"));

    for (let offset = 0; offset + 512 <= silence.length; offset += 512) {
      await rt.ingestPcm16(silence.subarray(offset, offset + 512));
    }
    expect(controller.signal.aborted).toBe(false);
  });
});
