/**
 * Interruption Classifier (Phase 1).
 * Distinguishes harmless listener backchannels ("mm-hmm", "okay", "right")
 * from true barge-in interruptions (correction, clarification, topic switch,
 * explicit stop) so backchannels do not cancel tutor speech or generation.
 */
import type { InputSource, InterruptionKind } from "./turnState.js";

export type InterruptionClassification = {
  kind: InterruptionKind;
  shouldCancelGeneration: boolean;
  shouldStopSpeech: boolean;
  preserveInterruptedContext: boolean;
  confidence: number;
  reason: string;
};

const BACKCHANNEL_SET = new Set([
  "mm",
  "mmm",
  "mm-hmm",
  "mmhmm",
  "mhm",
  "uh-huh",
  "uhhuh",
  "yeah",
  "yep",
  "yes",
  "ok",
  "okay",
  "right",
  "sure",
  "got it",
  "i see",
  "uh huh",
  "makes sense",
  "cool",
  "nice",
  "aha",
  "oh",
]);

const EXPLICIT_STOP_RE =
  /\b(?:stop|shut up|be quiet|quiet|pause|hold it|cancel|never mind|nevermind)\b/i;

const CORRECTION_RE =
  /\b(?:no|nope|wait|hold on|actually|wrong|not that|i meant|instead|change|fix)\b/i;

const CLARIFICATION_RE =
  /(?:\?|\b(?:what|why|how|which|where|who|huh|sorry|repeat|pardon|confused|don'?t understand|what do you mean)\b)/i;

const TOPIC_SWITCH_RE =
  /\b(?:switch to|new topic|different question|forget that|move on|let'?s do|teach me|help me with)\b/i;

export function classifyInterruption(input: {
  text: string;
  isTutorActive: boolean;
  inputSource: InputSource;
  speechDurationMs?: number;
}): InterruptionClassification {
  const clean = input.text.trim();
  const normalized = clean
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!input.isTutorActive) {
    return {
      kind: "barge_in",
      shouldCancelGeneration: false,
      shouldStopSpeech: false,
      preserveInterruptedContext: false,
      confidence: 1,
      reason: "tutor_idle",
    };
  }

  // Typed submissions always represent deliberate student intent.
  if (input.inputSource === "text") {
    const kind: InterruptionKind = TOPIC_SWITCH_RE.test(clean)
      ? "topic_switch"
      : CORRECTION_RE.test(clean)
        ? "correction"
        : CLARIFICATION_RE.test(clean)
          ? "clarification"
          : "barge_in";
    return {
      kind,
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: kind !== "topic_switch",
      confidence: 0.98,
      reason: "explicit_text_submission",
    };
  }

  if (EXPLICIT_STOP_RE.test(normalized)) {
    return {
      kind: "explicit_stop",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: true,
      confidence: 0.96,
      reason: "explicit_stop_phrase",
    };
  }

  const words = normalized ? normalized.split(" ") : [];
  if (words.length > 0 && words.length <= 3 && BACKCHANNEL_SET.has(normalized)) {
    return {
      kind: "backchannel",
      shouldCancelGeneration: false,
      shouldStopSpeech: false,
      preserveInterruptedContext: true,
      confidence: 0.9,
      reason: "backchannel_acknowledgement",
    };
  }

  if (TOPIC_SWITCH_RE.test(clean)) {
    return {
      kind: "topic_switch",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: false,
      confidence: 0.9,
      reason: "topic_switch_cue",
    };
  }

  if (CORRECTION_RE.test(normalized)) {
    return {
      kind: "correction",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: true,
      confidence: 0.88,
      reason: "correction_cue",
    };
  }

  if (CLARIFICATION_RE.test(clean)) {
    return {
      kind: "clarification",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: true,
      confidence: 0.88,
      reason: "clarification_cue",
    };
  }

  // Acoustic barge-in even before ASR text arrives (sustained voice > 450ms)
  if (!normalized && (input.speechDurationMs ?? 0) >= 450) {
    return {
      kind: "barge_in",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: true,
      confidence: 0.78,
      reason: "sustained_barge_in_audio",
    };
  }

  // Substantive spoken utterance while tutor is active
  if (words.length >= 2 || (input.speechDurationMs ?? 0) >= 450) {
    return {
      kind: "barge_in",
      shouldCancelGeneration: true,
      shouldStopSpeech: true,
      preserveInterruptedContext: true,
      confidence: 0.85,
      reason: "substantive_speech_overlap",
    };
  }

  return {
    kind: "backchannel",
    shouldCancelGeneration: false,
    shouldStopSpeech: false,
    preserveInterruptedContext: true,
    confidence: 0.6,
    reason: "brief_unclassified_utterance",
  };
}
