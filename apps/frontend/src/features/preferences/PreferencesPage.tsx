import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { TutorPreference } from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { Banner, Button, Spinner } from "../../components/ui";

const CATEGORY_LABELS: Record<TutorPreference["category"], string> = {
  explanation: "Explanation Style",
  problem_solving: "Problem Solving & Hints",
  pacing: "Pace & Depth",
  examples: "Examples & Analogies",
  interaction: "Interaction & Tone",
  voice: "Voice & Persona",
  other: "Other Preferences",
};

export default function PreferencesPage() {
  const [preferences, setPreferences] = useState<TutorPreference[]>([]);
  const [patterns, setPatterns] = useState<
    Array<{ kind: string; count: number; suggested: { text: string; category: string } | null }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New preference input
  const [newText, setNewText] = useState("");
  const [newCategory, setNewCategory] = useState<TutorPreference["category"]>("explanation");
  const [adding, setAdding] = useState(false);

  // Editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [prefRes, patRes] = await Promise.all([
        api.listPreferences(),
        api.listPatterns().catch(() => ({ patterns: [] })),
      ]);
      setPreferences(prefRes.preferences);
      setPatterns(patRes.patterns);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load tutor preferences.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newText.trim()) return;
    setAdding(true);
    setError(null);
    try {
      await api.addPreference(newText.trim(), newCategory);
      setNewText("");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add preference.");
    } finally {
      setAdding(false);
    }
  };

  const handleUpdate = async (id: string) => {
    if (!editText.trim()) return;
    try {
      await api.updatePreference(id, editText.trim());
      setEditingId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update preference.");
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await api.removePreference(id);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove preference.");
    }
  };

  const handleReset = async () => {
    if (!window.confirm("Reset all tutor preferences back to default style?")) return;
    try {
      await api.resetPreferences();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset preferences.");
    }
  };

  const handleConfirmPattern = async (kind: string) => {
    try {
      await api.confirmPattern(kind);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm pattern.");
    }
  };

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center text-sm text-[#cfc6b8]">
        <Spinner /> <span className="ml-2">Loading teacher personalization profile…</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-tight text-[#f4f7f2] sm:text-3xl">
            Tutor Preferences
          </h1>
          <p className="mt-1 text-sm text-[#cfc6b8]">
            How your AI teacher adapts explanation depth, hints, and guidance to your learning style.
          </p>
        </div>

        {preferences.length > 0 && (
          <Button variant="danger" onClick={() => void handleReset()}>
            Reset to default style
          </Button>
        )}
      </div>

      {error && <Banner tone="error">{error}</Banner>}

      {/* Confirmed Patterns awaiting acceptance */}
      {patterns.length > 0 && (
        <div className="rounded-2xl border border-amber-300/40 bg-amber-400/10 p-5 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            <span className="text-xl">💡</span>
            <h2 className="text-base font-bold text-amber-200">
              Your teacher noticed repeating patterns:
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#cfc6b8]">
            Based on your recent requests during lessons, your teacher suggests saving these
            preferences.
          </p>

          <div className="mt-3 space-y-2">
            {patterns.map((pat) => (
              <div
                key={pat.kind}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/20 bg-black/25 p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#f4f7f2]">
                    {pat.suggested?.text ?? `Frequent ${pat.kind} pattern`}
                  </p>
                  <p className="text-xs text-amber-300/80">
                    Observed {pat.count} times in lessons
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleConfirmPattern(pat.kind)}
                  className="rounded-full bg-amber-300 px-4 py-1.5 text-xs font-bold text-[#201a14] shadow hover:bg-amber-200"
                >
                  Adopt Preference
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Preferences List */}
      <div className="space-y-4">
        <h2 className="font-serif text-lg font-bold text-[#f4f7f2]">Active Learned Preferences</h2>

        {preferences.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#2b2924]/60 p-8 text-center backdrop-blur-sm">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/5 text-3xl">
              🧑‍🏫
            </div>
            <h3 className="mt-4 text-lg font-bold text-[#f0ead9]">
              Teacher is using standard Socratic style
            </h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#cfc6b8]">
              Your teacher is currently using default tutoring style. As you learn and give feedback
              or ask for hints, your teacher will adapt to your needs and list your personalized
              preferences here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {preferences.map((pref) => {
              const isEditing = editingId === pref.id;
              return (
                <div
                  key={pref.id}
                  className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/5 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex-1 pr-4">
                    <span className="rounded bg-amber-400/10 px-2 py-0.5 text-[10px] font-bold text-amber-200 uppercase">
                      {CATEGORY_LABELS[pref.category] ?? pref.category}
                    </span>

                    {isEditing ? (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="text"
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="flex-1 rounded-lg border border-white/20 bg-black/40 px-3 py-1.5 text-sm text-[#f4f7f2] outline-none focus:border-amber-300"
                        />
                        <button
                          type="button"
                          onClick={() => void handleUpdate(pref.id)}
                          className="rounded-lg bg-amber-300 px-3 py-1.5 text-xs font-bold text-[#201a14]"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#cfc6b8]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm font-medium text-[#f0ead9]">{pref.text}</p>
                    )}

                    <p className="mt-1 text-[10px] text-[#cfc6b8]/60">
                      Source: {pref.source} · Updated:{" "}
                      {new Date(pref.updatedAt).toLocaleDateString()}
                    </p>
                  </div>

                  {!isEditing && (
                    <div className="mt-3 flex items-center gap-2 sm:mt-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(pref.id);
                          setEditText(pref.text);
                        }}
                        className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-[#f0ead9] hover:bg-white/10"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemove(pref.id)}
                        className="rounded-full border border-red-400/20 bg-red-500/10 px-3 py-1 text-xs text-red-300 hover:bg-red-500/20"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Custom Preference Form */}
      <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
        <h2 className="font-serif text-lg font-bold text-[#f4f7f2]">
          Tell your teacher how you learn best
        </h2>
        <p className="mt-1 text-xs text-[#cfc6b8]">
          Add a custom rule (e.g. "Always give hints before revealing formulas", "Explain using visual diagrams").
        </p>

        <form onSubmit={(e) => void handleAdd(e)} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="pref-text" className="block text-xs font-semibold text-[#cfc6b8] mb-1">
                Preference instruction:
              </label>
              <input
                id="pref-text"
                type="text"
                placeholder="e.g. Break math problems down step-by-step"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2 text-sm text-[#f4f7f2] placeholder:text-[#cfc6b8]/50 outline-none focus:border-amber-300"
              />
            </div>
            <div>
              <label htmlFor="pref-cat" className="block text-xs font-semibold text-[#cfc6b8] mb-1">
                Category:
              </label>
              <select
                id="pref-cat"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as TutorPreference["category"])}
                className="w-full rounded-xl border border-white/15 bg-[#201a14] px-3.5 py-2 text-sm text-[#f4f7f2] outline-none focus:border-amber-300"
              >
                <option value="explanation">Explanation Style</option>
                <option value="problem_solving">Problem Solving &amp; Hints</option>
                <option value="pacing">Pace &amp; Depth</option>
                <option value="examples">Examples &amp; Analogies</option>
                <option value="interaction">Interaction &amp; Tone</option>
                <option value="voice">Voice &amp; Persona</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={adding || !newText.trim()}
            className="rounded-full bg-amber-300 px-5 py-2 text-xs font-bold text-[#201a14] shadow transition-transform hover:scale-105 disabled:opacity-50"
          >
            {adding ? "Saving…" : "Add Preference"}
          </button>
        </form>
      </div>
    </div>
  );
}
