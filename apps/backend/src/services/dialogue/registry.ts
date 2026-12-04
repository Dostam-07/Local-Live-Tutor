/**
 * Dialogue Adapter Registry (Phase 2).
 * Resolves either `local_cascade` or `gemini_live` behind one DialogueAdapter
 * contract so the UI, blackboard, and turn runtime never depend on the provider.
 */
import type { DialogueProviderId } from "@local-live-tutor/shared";
import type { DialogueAdapter } from "./types.js";
import { LocalCascadeAdapter } from "./localCascadeAdapter.js";
import { GeminiLiveAdapter } from "./geminiLiveAdapter.js";

export class DialogueAdapterRegistry {
  constructor(
    private readonly localCascade: LocalCascadeAdapter,
    private readonly geminiLive: GeminiLiveAdapter,
    private readonly getConfiguredMode: () => DialogueProviderId,
  ) {}

  resolve(override?: DialogueProviderId): DialogueAdapter {
    const mode = override ?? this.getConfiguredMode();
    return mode === "gemini_live" ? this.geminiLive : this.localCascade;
  }

  async healthAll(): Promise<
    Record<DialogueProviderId, { available: boolean; model?: string; detail?: string }>
  > {
    const [localCascade, geminiLive] = await Promise.all([
      this.localCascade.healthCheck(),
      this.geminiLive.healthCheck(),
    ]);
    return {
      local_cascade: localCascade,
      gemini_live: geminiLive,
    };
  }
}
