/**
 * Unified Dialogue Provider Events & Adapter Contracts (Phase 2 & Phase 4).
 * Both the local cascade adapter and Gemini Live adapter emit the exact same
 * DialogueSessionEvent union so the blackboard and UI stay provider-agnostic.
 */
import type { BoardPlan, BoardTransactionAck } from "./board.js";
import type { InputSource, TurnLatencyMetrics } from "./index.js";
import type { Message, Session, StudyStats, WhiteboardOperation } from "./types.js";

export const DIALOGUE_PROVIDER_IDS = ["local_cascade", "gemini_live"] as const;
export type DialogueProviderId = (typeof DIALOGUE_PROVIDER_IDS)[number];

export type DialogueAudioChunk = {
  turnId: string;
  generationId: string;
  chunkIndex: number;
  /** Base64-encoded PCM16 little-endian audio */
  pcm16Base64: string;
  sampleRate: number;
  isFinal: boolean;
};

export type DialogueTurnCompletion = {
  turnId: string;
  generationId: string;
  providerId: DialogueProviderId;
  model: string;
  studentMessage?: Message;
  tutorMessage: Message;
  whiteboardOps: WhiteboardOperation[];
  boardAck?: BoardTransactionAck;
  fellBackToText: boolean;
  xpAwarded?: number;
  session?: Session;
  stats?: StudyStats;
  newBadges?: string[];
  latency?: TurnLatencyMetrics;
};

export type DialogueSessionEvent =
  | {
      type: "session.started";
      sessionId: string;
      providerId: DialogueProviderId;
      model: string;
      timestamp: number;
    }
  | {
      type: "turn.started";
      sessionId: string;
      turnId: string;
      generationId: string;
      inputSource: InputSource;
      timestamp: number;
    }
  | {
      type: "tutor.delta";
      turnId: string;
      generationId: string;
      text: string;
      timestamp: number;
    }
  | {
      type: "tutor.sentence";
      turnId: string;
      generationId: string;
      text: string;
      sentenceIndex: number;
      timestamp: number;
    }
  | {
      type: "board.plan";
      turnId: string;
      plan: BoardPlan;
      timestamp: number;
    }
  | {
      type: "board.ack";
      turnId: string;
      planId: string;
      ack: Extract<BoardTransactionAck, { ok: true }>;
      operations?: WhiteboardOperation[];
      timestamp: number;
    }
  | {
      type: "board.failed";
      turnId: string;
      planId: string;
      ack: Extract<BoardTransactionAck, { ok: false }>;
      timestamp: number;
    }
  | {
      type: "tutor.backchannel";
      turnId?: string;
      text: string;
      audioBase64?: string;
      sampleRate?: number;
      timestamp: number;
    }
  | {
      type: "audio.chunk";
      chunk: DialogueAudioChunk;
      timestamp: number;
    }
  | {
      type: "turn.completed";
      completion: DialogueTurnCompletion;
      timestamp: number;
    }
  | {
      type: "turn.cancelled";
      turnId: string;
      generationId: string;
      reason: string;
      timestamp: number;
    }
  | {
      type: "turn.error";
      turnId: string;
      code: string;
      message: string;
      recoverable: boolean;
      timestamp: number;
    };
