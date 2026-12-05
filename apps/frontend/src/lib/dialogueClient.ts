/**
 * Provider-Agnostic Frontend Dialogue Client (Phase 2 & Phase 4).
 * Consumes `DialogueSessionEvent` SSE frames from `/api/sessions/:id/dialogue/stream`
 * so the blackboard store and UI react identically to local cascade and Gemini Live.
 */
import type {
  DialogueProviderId,
  DialogueSessionEvent,
  DialogueTurnCompletion,
  InputSource,
} from "@local-live-tutor/shared";
import { ApiError } from "./api";

export async function streamDialogueTurn(
  sessionId: string,
  body: {
    content: string;
    inputSource?: InputSource;
    providerId?: DialogueProviderId;
    forceDirectAnswer?: boolean;
    returnedAfterAbsence?: boolean;
  },
  onEvent: (event: DialogueSessionEvent) => void | Promise<void>,
  signal?: AbortSignal,
): Promise<DialogueTurnCompletion | null> {
  const response = await fetch(`/api/sessions/${sessionId}/dialogue/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => null)) as
      | { error?: { code: string; message: string; details?: unknown } }
      | null;
    throw new ApiError(
      data?.error?.code ?? "internal_error",
      data?.error?.message ?? `Dialogue stream failed (${response.status})`,
      response.status,
      data?.error?.details,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completion: DialogueTurnCompletion | null = null;

  const dispatchBlock = async (block: string) => {
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) return;
    const event = JSON.parse(data) as DialogueSessionEvent;
    await onEvent(event);
    if (event.type === "turn.completed") {
      completion = event.completion;
    } else if (event.type === "turn.error") {
      throw new ApiError(event.code, event.message, 502);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf("\n\n");
    while (sep !== -1) {
      const block = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      await dispatchBlock(block);
      sep = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    await dispatchBlock(buffer.trim());
  }
  return completion;
}
