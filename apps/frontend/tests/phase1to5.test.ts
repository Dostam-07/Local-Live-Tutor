import { describe, expect, it } from "vitest";
import { LocalVad, float32ToPcm16 } from "../src/lib/localVad";
import { decodeBase64Pcm16 } from "../src/lib/streamingAudioPlayer";
import { ClientLatencyTracker } from "../src/lib/latencyMetrics";
import { useWhiteboardStore } from "../src/stores/whiteboardStore";

describe("Frontend Phase 0-5 modules", () => {
  it("LocalVad distinguishes speech-energy frames from silence", () => {
    const vad = new LocalVad({ minSpeechFrames: 2, minSilenceFrames: 2 });
    const silence = new Float32Array(512).fill(0);
    expect(vad.processFrame(silence).isSpeech).toBe(false);

    const speech = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      speech[i] = Math.sin((2 * Math.PI * 300 * i) / 16000) * 0.25;
    }
    vad.processFrame(speech);
    const second = vad.processFrame(speech);
    expect(second.isSpeech).toBe(true);

    const pcm = float32ToPcm16(speech);
    expect(pcm.length).toBe(512);
  });

  it("decodeBase64Pcm16 decodes PCM16 little-endian audio cleanly", () => {
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80]);
    const b64 = Buffer.from(bytes).toString("base64");
    const samples = decodeBase64Pcm16(b64);
    expect(samples.length).toBe(3);
    expect(samples[0]).toBe(0);
    expect(samples[1]).toBeGreaterThan(0.99);
    expect(samples[2]).toBe(-1);
  });

  it("whiteboardStore tracks versioned acks and revisions", () => {
    useWhiteboardStore.getState().reset();
    useWhiteboardStore.getState().applyAck({
      ok: true,
      txId: "tx1",
      sessionId: "s1",
      baseRevision: 0,
      newRevision: 1,
      appliedCount: 1,
      objectIds: ["obj_1"],
      snapshot: {
        sessionId: "s1",
        revision: 1,
        objects: [
          {
            objectId: "obj_1",
            type: "write",
            actor: "tutor",
            text: "2x = 6",
            createdRevision: 1,
            updatedRevision: 1,
          },
        ],
        updatedAt: new Date().toISOString(),
      },
    });
    const state = useWhiteboardStore.getState();
    expect(state.revision).toBe(1);
    expect(state.snapshot?.objects[0]?.objectId).toBe("obj_1");
  });

  it("ClientLatencyTracker captures real timing stages", () => {
    const tracker = new ClientLatencyTracker("t1", "s1");
    tracker.markFirstDelta();
    tracker.markFirstAudio();
    tracker.markDone();
    tracker.markBoardApplied();
    const snap = tracker.snapshot();
    expect(snap.submitToFirstDeltaMs).not.toBeNull();
    expect(snap.submitToFirstAudioMs).not.toBeNull();
    expect(snap.submitToDoneMs).not.toBeNull();
    expect(snap.doneToBoardAppliedMs).not.toBeNull();
  });
});
