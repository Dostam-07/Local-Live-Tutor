/**
 * Provider-Agnostic Dialogue Adapter Interface (Phase 2).
 * Both LocalCascadeAdapter and GeminiLiveAdapter implement this contract and
 * emit identical DialogueSessionEvent streams.
 */
import type {
  DialogueProviderId,
  DialogueSessionEvent,
  InputSource,
} from "@local-live-tutor/shared";

export type DialogueTurnInput = {
  sessionId: string;
  turnId: string;
  generationId: string;
  content: string;
  inputSource: InputSource;
  forceDirectAnswer?: boolean;
  returnedAfterAbsence?: boolean;
  signal?: AbortSignal;
};

export interface DialogueAdapter {
  readonly id: DialogueProviderId;
  startSession(
    sessionId: string,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void>;
  sendTurn(
    input: DialogueTurnInput,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
  ): Promise<void>;
  cancelTurn(turnId: string, reason: string): Promise<void>;
  closeSession(sessionId: string): Promise<void>;
  sendRealtimeAudio?(sessionId: string, pcm16: Int16Array): boolean;
  healthCheck(): Promise<{ available: boolean; model?: string; detail?: string }>;
}
