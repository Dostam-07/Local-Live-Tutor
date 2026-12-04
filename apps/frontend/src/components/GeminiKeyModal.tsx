import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useSettingsStore } from "../stores/settingsStore";
import { useUiPromptStore } from "../stores/uiPromptStore";
import { CloseIcon, KeyIcon } from "./Icons";
import { Button } from "./ui";

export function GeminiKeyModal() {
  const modal = useUiPromptStore((s) => s.geminiKeyModal);
  const close = useUiPromptStore((s) => s.closeGeminiKeyModal);
  const loadSettings = useSettingsStore((s) => s.load);
  const updateSettings = useSettingsStore((s) => s.update);

  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!modal.open) {
      setApiKey("");
      setError(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal.open, close]);

  if (!modal.open) return null;

  const title =
    modal.reason === "expired"
      ? "Gemini API key expired or rejected"
      : modal.reason === "missing"
        ? "Gemini API key needed"
        : "Update Gemini API key";

  const description =
    modal.message ||
    (modal.reason === "expired"
      ? "Google Gemini Live rejected or expired your current key. Paste a new Gemini API key below to resume live voice and chalkboard sessions."
      : "Gemini Live uses your Google AI Studio Gemini API key (stored server-side only) for real-time native voice conversation and chalkboard tool control.");

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed) return;
    setSaving(true);
    setError(null);
    try {
      await api.saveProviderKeys({ geminiApiKey: trimmed });
      await updateSettings({ dialogueMode: "gemini_live" });
      await loadSettings();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save Gemini API key.");
    } finally {
      setSaving(false);
    }
  };

  const switchLocal = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateSettings({ dialogueMode: "local_cascade" });
      await loadSettings();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not switch mode.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gemini-key-modal-title"
        className="w-full max-w-md rounded-2xl border border-paper-grid bg-surface p-6 text-ink shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F5B731]/40 bg-[#F5B731]/15 text-[#F5B731]">
              <KeyIcon size={18} />
            </span>
            <h2 id="gemini-key-modal-title" className="font-serif text-lg font-semibold text-ink">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close Gemini key dialog"
            onClick={close}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-paper-grid text-ink-soft hover:bg-white/10 hover:text-ink"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{description}</p>

        <form onSubmit={(e) => void handleSave(e)} className="mt-4 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink">
              Gemini API key (stored server-side only)
            </span>
            <input
              type="password"
              autoFocus
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste AIza... Gemini API key"
              className="min-h-[42px] w-full rounded-xl border border-paper-grid bg-shell px-3.5 py-2 text-sm text-ink placeholder:text-ink-soft/60 outline-none focus:border-[#F5B731]"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => void switchLocal()}
            >
              Use Local Cascade instead
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={saving || apiKey.trim().length === 0}
            >
              {saving ? "Saving..." : "Save key & continue"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
