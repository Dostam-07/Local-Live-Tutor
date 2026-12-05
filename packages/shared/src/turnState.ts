/**
 * Turn State Machine & Runtime Events (Phase 1).
 * Pure, deterministic state transitions governing continuous voice + typed
 * tutoring turns, cancellation, and interruption classification.
 */

export const TURN_STATES = [
  "idle",
  "listening",
  "endpointing",
  "thinking",
  "speaking",
  "interrupted",
  "cancelling",
  "error",
] as const;
export type TurnState = (typeof TURN_STATES)[number];

export type InputSource = "voice" | "text" | "system";

export const INTERRUPTION_KINDS = [
  "backchannel",
  "correction",
  "clarification",
  "topic_switch",
  "barge_in",
  "explicit_stop",
] as const;
export type InterruptionKind = (typeof INTERRUPTION_KINDS)[number];

export type TurnSnapshot = {
  sessionId: string;
  activeTurnId: string | null;
  generationId: string | null;
  state: TurnState;
  previousState: TurnState;
  inputSource: InputSource | null;
  partialTranscript: string;
  finalTranscript: string;
  lastInterruptionKind: InterruptionKind | null;
  interruptionCount: number;
  updatedAt: number;
  errorMessage?: string;
};

export type TurnRuntimeEvent =
  | { type: "mic.start"; timestamp?: number }
  | { type: "mic.stop"; timestamp?: number }
  | { type: "vad.speech_start"; timestamp?: number }
  | { type: "vad.speech_end"; timestamp?: number }
  | { type: "asr.partial"; text: string; timestamp?: number }
  | { type: "asr.final"; text: string; timestamp?: number }
  | { type: "endpoint.wait"; timestamp?: number }
  | { type: "endpoint.commit"; turnId: string; text: string; inputSource?: InputSource; timestamp?: number }
  | { type: "text.submit"; turnId: string; text: string; timestamp?: number }
  | { type: "generation.start"; turnId: string; generationId: string; timestamp?: number }
  | { type: "generation.first_token"; generationId: string; timestamp?: number }
  | { type: "tts.start"; generationId: string; timestamp?: number }
  | { type: "tts.end"; generationId: string; timestamp?: number }
  | {
      type: "interruption.detected";
      kind: InterruptionKind;
      shouldCancel: boolean;
      transcript?: string;
      timestamp?: number;
    }
  | { type: "generation.cancelled"; generationId?: string; timestamp?: number }
  | { type: "turn.error"; message: string; recoverable?: boolean; timestamp?: number }
  | { type: "turn.reset"; timestamp?: number };

export type TurnAction =
  | { type: "commit_turn"; turnId: string; text: string; inputSource: InputSource }
  | { type: "cancel_generation"; generationId: string | null; reason: InterruptionKind }
  | { type: "stop_tts"; reason: InterruptionKind }
  | { type: "record_backchannel"; text: string };

export function createInitialTurnSnapshot(sessionId: string, now = Date.now()): TurnSnapshot {
  return {
    sessionId,
    activeTurnId: null,
    generationId: null,
    state: "idle",
    previousState: "idle",
    inputSource: null,
    partialTranscript: "",
    finalTranscript: "",
    lastInterruptionKind: null,
    interruptionCount: 0,
    updatedAt: now,
  };
}

export function isTutorTurnActive(state: TurnState): boolean {
  return state === "thinking" || state === "speaking";
}

export function transitionTurnState(
  current: TurnSnapshot,
  event: TurnRuntimeEvent,
): { snapshot: TurnSnapshot; actions: TurnAction[] } {
  const ts = event.timestamp ?? Date.now();
  const actions: TurnAction[] = [];

  const nextWith = (patch: Partial<TurnSnapshot>): TurnSnapshot => ({
    ...current,
    ...patch,
    previousState:
      patch.state && patch.state !== current.state ? current.state : current.previousState,
    updatedAt: ts,
  });

  switch (event.type) {
    case "mic.start": {
      if (isTutorTurnActive(current.state)) {
        return { snapshot: nextWith({}), actions };
      }
      return {
        snapshot: nextWith({ state: "listening", errorMessage: undefined }),
        actions,
      };
    }

    case "mic.stop": {
      if (current.state === "listening" || current.state === "endpointing" || current.state === "interrupted") {
        return {
          snapshot: nextWith({
            state: "idle",
            partialTranscript: "",
          }),
          actions,
        };
      }
      return { snapshot: nextWith({}), actions };
    }

    case "vad.speech_start": {
      if (current.state === "idle" || current.state === "endpointing" || current.state === "interrupted" || current.state === "error") {
        return {
          snapshot: nextWith({ state: "listening", errorMessage: undefined }),
          actions,
        };
      }
      return { snapshot: nextWith({}), actions };
    }

    case "vad.speech_end": {
      if (current.state === "listening") {
        return { snapshot: nextWith({ state: "endpointing" }), actions };
      }
      return { snapshot: nextWith({}), actions };
    }

    case "asr.partial": {
      const nextState: TurnState =
        current.state === "idle" || current.state === "endpointing"
          ? "listening"
          : current.state;
      return {
        snapshot: nextWith({
          state: nextState,
          partialTranscript: event.text,
          inputSource: "voice",
        }),
        actions,
      };
    }

    case "asr.final": {
      const combined = [current.finalTranscript, event.text].filter(Boolean).join(" ").trim();
      return {
        snapshot: nextWith({
          finalTranscript: combined,
          partialTranscript: "",
          inputSource: "voice",
        }),
        actions,
      };
    }

    case "endpoint.wait": {
      if (current.state === "listening") {
        return { snapshot: nextWith({ state: "endpointing" }), actions };
      }
      return { snapshot: nextWith({}), actions };
    }

    case "endpoint.commit": {
      const clean = event.text.trim();
      if (!clean) {
        return { snapshot: nextWith({ state: "listening", partialTranscript: "", finalTranscript: "" }), actions };
      }
      const source = event.inputSource ?? "voice";
      if (isTutorTurnActive(current.state)) {
        actions.push({ type: "cancel_generation", generationId: current.generationId, reason: "barge_in" });
        actions.push({ type: "stop_tts", reason: "barge_in" });
      }
      actions.push({ type: "commit_turn", turnId: event.turnId, text: clean, inputSource: source });
      return {
        snapshot: nextWith({
          activeTurnId: event.turnId,
          state: "thinking",
          inputSource: source,
          partialTranscript: "",
          finalTranscript: clean,
          errorMessage: undefined,
        }),
        actions,
      };
    }

    case "text.submit": {
      const clean = event.text.trim();
      if (!clean) return { snapshot: current, actions };
      // Typed conversation remains available throughout: submitting text while
      // the tutor is active cleanly cancels the active turn before starting.
      if (isTutorTurnActive(current.state)) {
        actions.push({ type: "cancel_generation", generationId: current.generationId, reason: "barge_in" });
        actions.push({ type: "stop_tts", reason: "barge_in" });
      }
      actions.push({ type: "commit_turn", turnId: event.turnId, text: clean, inputSource: "text" });
      return {
        snapshot: nextWith({
          activeTurnId: event.turnId,
          state: "thinking",
          inputSource: "text",
          partialTranscript: "",
          finalTranscript: clean,
          errorMessage: undefined,
        }),
        actions,
      };
    }

    case "generation.start": {
      return {
        snapshot: nextWith({
          activeTurnId: event.turnId,
          generationId: event.generationId,
          state: "thinking",
        }),
        actions,
      };
    }

    case "generation.first_token": {
      if (current.generationId && current.generationId !== event.generationId) {
        return { snapshot: current, actions };
      }
      return { snapshot: nextWith({}), actions };
    }

    case "tts.start": {
      if (current.generationId && current.generationId !== event.generationId) {
        return { snapshot: current, actions };
      }
      return {
        snapshot: nextWith({ state: "speaking" }),
        actions,
      };
    }

    case "tts.end": {
      if (current.generationId && current.generationId !== event.generationId) {
        return { snapshot: current, actions };
      }
      if (current.state === "speaking" || current.state === "thinking") {
        return {
          snapshot: nextWith({
            state: "idle",
            generationId: null,
          }),
          actions,
        };
      }
      return { snapshot: nextWith({ generationId: null }), actions };
    }

    case "interruption.detected": {
      if (!event.shouldCancel) {
        actions.push({ type: "record_backchannel", text: event.transcript ?? "" });
        return {
          snapshot: nextWith({ lastInterruptionKind: event.kind }),
          actions,
        };
      }
      actions.push({ type: "cancel_generation", generationId: current.generationId, reason: event.kind });
      actions.push({ type: "stop_tts", reason: event.kind });
      return {
        snapshot: nextWith({
          state: "cancelling",
          lastInterruptionKind: event.kind,
          interruptionCount: current.interruptionCount + 1,
        }),
        actions,
      };
    }

    case "generation.cancelled": {
      if (event.generationId && current.generationId && current.generationId !== event.generationId) {
        return { snapshot: current, actions };
      }
      return {
        snapshot: nextWith({
          state: current.state === "cancelling" ? "interrupted" : "idle",
          generationId: null,
        }),
        actions,
      };
    }

    case "turn.error": {
      return {
        snapshot: nextWith({
          state: "error",
          generationId: null,
          errorMessage: event.message,
        }),
        actions,
      };
    }

    case "turn.reset": {
      return {
        snapshot: createInitialTurnSnapshot(current.sessionId, ts),
        actions,
      };
    }
  }
}
