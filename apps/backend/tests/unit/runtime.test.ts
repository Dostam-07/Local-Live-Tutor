import { describe, expect, it } from "vitest";
import { SessionConversationRuntime } from "../../src/services/runtime/conversationRuntime.js";
import { encodePcm16ToWav } from "../../src/services/runtime/asr.js";
import { MockProvider } from "../../src/services/llm/mock.js";

describe("Phase 1 backend conversation runtime", () => {
  it("processes PCM16 VAD frames and semantic endpointing into a committed turn", async () => {
    const rt = new SessionConversationRuntime("sess-1");
    const events: string[] = [];
    rt.subscribe((e) => events.push(e.type));

    rt.dispatch({ type: "mic.start" });

    // Generate 5 frames of 440Hz speech-like tone
    const speechFrame = new Int16Array(512);
    for (let i = 0; i < speechFrame.length; i++) {
      speechFrame[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 16000) * 6000);
    }
    for (let f = 0; f < 5; f++) {
      await rt.ingestPcm16(speechFrame);
    }
    rt.ingestTranscript("The answer is four.", true, "client", 160);

    // Feed silence frames to trigger speechEnd -> endpointing
    const silenceFrame = new Int16Array(512).fill(0);
    for (let f = 0; f < 8; f++) {
      await rt.ingestPcm16(silenceFrame);
    }

    expect(events).toContain("vad.state");
    expect(events).toContain("asr.final");
  });

  it("aborts an in-flight MockProvider stream when generation is cancelled", async () => {
    const rt = new SessionConversationRuntime("sess-2");
    const controller = rt.registerGeneration("t1", "g1");
    const provider = new MockProvider();

    let chunks = 0;
    let aborted = false;
    try {
      for await (const _delta of provider.streamChat({
        messages: [{ role: "user", content: "Teach me photosynthesis" }],
        signal: controller.signal,
      })) {
        chunks++;
        if (chunks === 2) {
          rt.abortActiveGeneration("barge_in");
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        aborted = true;
      }
    }
    expect(aborted).toBe(true);
    expect(rt.getSnapshot().generationId).toBeNull();
  });

  it("emits proactive tutor.backchannel during sustained student speech and forwards audio frames", async () => {
    const rt = new SessionConversationRuntime("sess-bc", {
      backchannelEnabled: true,
      backchannelMinIntervalMs: 32,
      backchannelCooldownMs: 0,
    });
    const events: string[] = [];
    let audioFrames = 0;
    rt.subscribe((e) => events.push(e.type));
    rt.subscribeAudioFrames(() => {
      audioFrames += 1;
    });
    rt.dispatch({ type: "mic.start" });

    const speechFrame = new Int16Array(512);
    for (let i = 0; i < speechFrame.length; i++) {
      speechFrame[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / 16000) * 7000);
    }
    for (let f = 0; f < 6; f++) {
      await rt.ingestPcm16(speechFrame, 1000 + f * 32);
    }

    expect(audioFrames).toBe(6);
    expect(events).toContain("tutor.backchannel");
  });

  it("encodes Int16 PCM to a valid RIFF/WAVE buffer", () => {
    const samples = new Int16Array([0, 1000, -1000, 0]);
    const wav = encodePcm16ToWav(samples, 16000);
    expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(wav.subarray(8, 12).toString("ascii")).toBe("WAVE");
    expect(wav.byteLength).toBe(44 + samples.byteLength);
  });
});
