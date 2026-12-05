/**
 * NVIDIA NIM provider (`https://integrate.api.nvidia.com/v1`).
 * Uses OpenAI-compatible SSE streaming chat completions and model catalog
 * discovery. Reads `NVIDIA_API_KEY` strictly on the backend.
 */
import type { ModelInfo, ProviderHealth } from "@local-live-tutor/shared";
import { Errors } from "../../errors.js";
import type { ChatRequest, ChatResponse, LLMProvider } from "./types.js";

const DEFAULT_NVIDIA_MODELS = [
  "meta/llama-3.3-70b-instruct",
  "nvidia/llama-3.1-nemotron-70b-instruct",
  "qwen/qwen2.5-72b-instruct",
];

function combineSignals(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
}

export class NvidiaProvider implements LLMProvider {
  readonly id = "nvidia";

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    readonly model: string,
  ) {}

  private authHeaders(): Record<string, string> {
    if (!this.apiKey) {
      throw Errors.unavailable("NVIDIA_API_KEY is not configured on the server.");
    }
    return {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const res = await this.fetchCompletion(request, false);
    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      content: data.choices?.[0]?.message?.content ?? "",
      provider: this.id,
      model: data.model ?? this.model,
    };
  }

  async *streamChat(request: ChatRequest): AsyncIterable<string> {
    const res = await this.fetchCompletion(request, true);
    if (!res.body) {
      throw Errors.internal("NVIDIA NIM streaming response had no body.");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sep = buffer.indexOf("\n");
      while (sep !== -1) {
        const line = buffer.slice(0, sep).trim();
        buffer = buffer.slice(sep + 1);
        if (line.startsWith("data:")) {
          const raw = line.slice(5).trim();
          if (raw === "[DONE]") return;
          try {
            const parsed = JSON.parse(raw) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) yield delta;
          } catch {
            // Skip malformed SSE keepalive frames
          }
        }
        sep = buffer.indexOf("\n");
      }
    }
  }

  private async fetchCompletion(request: ChatRequest, stream: boolean): Promise<Response> {
    const endpoint = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const bodyBase = {
      model: this.model,
      messages: request.messages,
      temperature: request.temperature ?? 0.6,
      max_tokens: request.maxTokens ?? 1024,
      stream,
    };

    const doFetch = async (withJsonFormat: boolean) => {
      const payload = withJsonFormat
        ? { ...bodyBase, response_format: { type: "json_object" } }
        : bodyBase;
      return fetch(endpoint, {
        method: "POST",
        headers: this.authHeaders(),
        body: JSON.stringify(payload),
        signal: combineSignals(request.signal, 45_000),
      });
    };

    let res = await doFetch(Boolean(request.forceJson));
    if (!res.ok && request.forceJson && (res.status === 400 || res.status === 422)) {
      res = await doFetch(false);
    }
    if (res.status === 429) {
      throw Errors.rateLimited();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw Errors.internal(`NVIDIA NIM returned HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return res;
  }

  async listModels(): Promise<ModelInfo[]> {
    if (!this.apiKey) {
      return DEFAULT_NVIDIA_MODELS.map((name) => ({ name, supportsStreaming: true }));
    }
    try {
      const res = await fetch(`${this.baseUrl.replace(/\/+$/, "")}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      const list = (json.data ?? [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id))
        .slice(0, 40)
        .map((name) => ({ name, supportsStreaming: true }));
      return list.length > 0
        ? list
        : DEFAULT_NVIDIA_MODELS.map((name) => ({ name, supportsStreaming: true }));
    } catch {
      return DEFAULT_NVIDIA_MODELS.map((name) => ({ name, supportsStreaming: true }));
    }
  }

  async healthCheck(): Promise<ProviderHealth> {
    if (!this.apiKey) {
      return {
        provider: "nvidia",
        available: false,
        detail: "NVIDIA_API_KEY is not configured on the server.",
      };
    }
    return {
      provider: "nvidia",
      available: true,
      models: [{ name: this.model, supportsStreaming: true }],
    };
  }
}
