import { describe, expect, it } from "vitest";
import {
  classifyInterruption,
  createInitialTurnSnapshot,
  evaluateEndpointing,
  transitionTurnState,
} from "../src/index.js";

describe("Phase 1 turn state machine", () => {
  it("transitions cleanly through listening -> endpointing -> thinking -> speaking -> idle", () => {
    let snap = createInitialTurnSnapshot("s1", 100);
    expect(snap.state).toBe("idle");

    snap = transitionTurnState(snap, { type: "mic.start", timestamp: 110 }).snapshot;
    expect(snap.state).toBe("listening");

    snap = transitionTurnState(snap, { type: "asr.partial", text: "two plus", timestamp: 120 }).snapshot;
    expect(snap.partialTranscript).toBe("two plus");

    snap = transitionTurnState(snap, { type: "vad.speech_end", timestamp: 130 }).snapshot;
    expect(snap.state).toBe("endpointing");

    const committed = transitionTurnState(snap, {
      type: "endpoint.commit",
      turnId: "t1",
      text: "two plus two",
      timestamp: 200,
    });
    expect(committed.snapshot.state).toBe("thinking");
    expect(committed.actions).toEqual([
      { type: "commit_turn", turnId: "t1", text: "two plus two", inputSource: "voice" },
    ]);

    snap = transitionTurnState(committed.snapshot, {
      type: "generation.start",
      turnId: "t1",
      generationId: "g1",
      timestamp: 210,
    }).snapshot;
    snap = transitionTurnState(snap, { type: "tts.start", generationId: "g1", timestamp: 250 }).snapshot;
    expect(snap.state).toBe("speaking");

    snap = transitionTurnState(snap, { type: "tts.end", generationId: "g1", timestamp: 500 }).snapshot;
    expect(snap.state).toBe("idle");
  });

  it("cancels active generation when typed input is submitted mid-turn", () => {
    let snap = createInitialTurnSnapshot("s1", 100);
    snap = transitionTurnState(snap, {
      type: "generation.start",
      turnId: "t1",
      generationId: "g1",
      timestamp: 110,
    }).snapshot;
    snap = transitionTurnState(snap, { type: "tts.start", generationId: "g1", timestamp: 120 }).snapshot;

    const next = transitionTurnState(snap, {
      type: "text.submit",
      turnId: "t2",
      text: "wait explain that again",
      timestamp: 150,
    });
    expect(next.snapshot.state).toBe("thinking");
    expect(next.snapshot.inputSource).toBe("text");
    expect(next.actions.map((a) => a.type)).toEqual([
      "cancel_generation",
      "stop_tts",
      "commit_turn",
    ]);
  });
});

describe("Phase 1 semantic endpointing", () => {
  it("holds off committing incomplete math or filler pauses", () => {
    const math = evaluateEndpointing({
      transcript: "two x plus",
      silenceMs: 950,
      isSpeaking: false,
    });
    expect(math.shouldCommit).toBe(false);
    expect(math.reason).toBe("incomplete_math");

    const filler = evaluateEndpointing({
      transcript: "I think the answer is um",
      silenceMs: 1100,
      isSpeaking: false,
    });
    expect(filler.shouldCommit).toBe(false);
    expect(filler.reason).toBe("filler_pause");
  });

  it("commits terminal punctuation and max silence cap", () => {
    const done = evaluateEndpointing({
      transcript: "It is four.",
      silenceMs: 1100,
      isSpeaking: false,
    });
    expect(done.shouldCommit).toBe(true);
    expect(done.reason).toBe("terminal_punctuation");

    const capped = evaluateEndpointing({
      transcript: "two x plus",
      silenceMs: 2250,
      isSpeaking: false,
    });
    expect(capped.shouldCommit).toBe(true);
    expect(capped.reason).toBe("max_silence_cap");
  });
});

describe("Phase 1 interruption classification", () => {
  it("does not cancel generation on listener backchannels", () => {
    const res = classifyInterruption({
      text: "mm-hmm",
      isTutorActive: true,
      inputSource: "voice",
    });
    expect(res.kind).toBe("backchannel");
    expect(res.shouldCancelGeneration).toBe(false);
    expect(res.shouldStopSpeech).toBe(false);
  });

  it("cancels immediately on correction, clarification, or typed input", () => {
    const corr = classifyInterruption({
      text: "wait no I meant four",
      isTutorActive: true,
      inputSource: "voice",
    });
    expect(corr.kind).toBe("correction");
    expect(corr.shouldCancelGeneration).toBe(true);

    const clar = classifyInterruption({
      text: "why does that work?",
      isTutorActive: true,
      inputSource: "voice",
    });
    expect(clar.kind).toBe("clarification");
    expect(clar.shouldCancelGeneration).toBe(true);

    const typed = classifyInterruption({
      text: "ok",
      isTutorActive: true,
      inputSource: "text",
    });
    expect(typed.shouldCancelGeneration).toBe(true);
  });
});
