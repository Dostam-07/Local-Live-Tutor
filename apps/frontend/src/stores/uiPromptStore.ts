import { create } from "zustand";
import { ApiError } from "../lib/api";

export type VoiceInteractionMode = "unset" | "hands_free" | "push_to_talk";

const VOICE_MODE_STORAGE_KEY = "llt_voice_interaction_mode";

function readInitialVoiceMode(): VoiceInteractionMode {
  if (typeof window === "undefined") return "unset";
  try {
    const raw = window.localStorage.getItem(VOICE_MODE_STORAGE_KEY);
    if (raw === "hands_free" || raw === "push_to_talk") return raw;
  } catch {
    // ignore storage errors
  }
  return "unset";
}

export type GeminiKeyModalReason = "missing" | "expired" | "manual";

type UiPromptState = {
  voiceInteractionMode: VoiceInteractionMode;
  geminiNoticeDismissed: boolean;
  geminiKeyModal: {
    open: boolean;
    reason: GeminiKeyModalReason;
    message?: string;
  };
  setVoiceInteractionMode: (mode: Exclude<VoiceInteractionMode, "unset">) => void;
  dismissGeminiNotice: () => void;
  openGeminiKeyModal: (reason: GeminiKeyModalReason, message?: string) => void;
  closeGeminiKeyModal: () => void;
};

export const useUiPromptStore = create<UiPromptState>((set) => ({
  voiceInteractionMode: readInitialVoiceMode(),
  geminiNoticeDismissed: false,
  geminiKeyModal: { open: false, reason: "missing" },
  setVoiceInteractionMode: (mode) => {
    try {
      window.localStorage.setItem(VOICE_MODE_STORAGE_KEY, mode);
      window.sessionStorage.setItem(
        "llt_hands_free_voice",
        mode === "hands_free" ? "1" : "0",
      );
    } catch {
      // ignore storage errors
    }
    set({ voiceInteractionMode: mode });
  },
  dismissGeminiNotice: () => set({ geminiNoticeDismissed: true }),
  openGeminiKeyModal: (reason, message) =>
    set({ geminiKeyModal: { open: true, reason, message } }),
  closeGeminiKeyModal: () =>
    set((s) => ({ geminiKeyModal: { ...s.geminiKeyModal, open: false } })),
}));

export function isGeminiKeyError(err: unknown): boolean {
  if (err instanceof ApiError && err.code === "auth_required") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /api[_ ]?key.*(invalid|expired|missing|not valid|not found)|API_KEY_INVALID|API_KEY_EXPIRED|GEMINI_API_KEY|permission[_ ]?denied|unauthenticated/i.test(
    msg,
  );
}
