/**
 * Board-side lesson controls: subject, grade level, and help style live in a
 * small popover off the board's subject pill (user spec — the explicit knobs
 * from the old setup form, available to students who want them without
 * forcing a form on everyone). Changes PATCH the live session and shape the
 * tutor's very next turn (prompt context reads the session fresh per turn).
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpenIcon } from "../../components/Icons";
import {
  GRADE_LEVELS,
  HELP_LEVELS,
  LANGUAGE_LABELS,
  SESSION_MODES,
  SUBJECTS,
  type GradeLevel,
  type HelpLevel,
  type LessonLanguage,
  type SessionMode,
  type Subject,
  type LessonControlState,
  type TutorPersona,
  type TutorVoice,
  type LessonReflection,
  type TeachingStyle,
  type ExplanationLevel,
  type ExplanationTwist,
  TEACHING_STYLES,
  STYLE_LABELS,
  EXPLANATION_LEVELS,
  EXPLANATION_TWISTS,
  LEVEL_LABELS,
  TWIST_LABELS,
} from "@local-live-tutor/shared";

export const SUBJECT_LABELS: Record<Subject, string> = {
  math: "Math",
  science: "Science",
  english: "English",
  history: "History",
  geography: "Geography",
  computer_science: "Computer science",
  languages: "Languages",
  other: "Auto / other",
};

export const GRADE_LABELS: Record<GradeLevel, string> = {
  elementary: "Elementary",
  middle_school: "Middle school",
  high_school: "High school",
  college: "College",
};

export const HELP_LABELS: Record<HelpLevel, string> = {
  socratic: "Ask me questions",
  hints: "Give me hints",
  step_by_step: "Walk me step by step",
  direct: "Explain directly",
};

export type LessonControlsPatch = {
  subject?: Subject;
  gradeLevel?: GradeLevel;
  helpLevel?: HelpLevel;
  /** Phase 6: the lesson mode (learn/practice/test/revision/teach_back/...). */
  mode?: SessionMode;
  /** Phase 10: learner teaching settings. */
  teachingStyle?: TeachingStyle;
  explanationLevel?: ExplanationLevel;
  explanationTwist?: ExplanationTwist;
  /** Style/voice/language knobs (per-session memory, roadmap): on the welcome
   *  board these are stashed as prefs and sent with the session create; in a
   *  live lesson they PATCH the session row. */
  persona?: TutorPersona;
  voice?: TutorVoice;
  language?: LessonLanguage;
};

export const PERSONA_LABELS: Record<TutorPersona, string> = {
  friendly: "Friendly",
  calm: "Calm",
  sweet: "Sweet",
  sarcastic: "Sarcastic",
  genz: "Gen-Z",
  strict: "Strict",
};

export const MODE_LABELS: Record<SessionMode, string> = {
  learn: "Learn",
  homework: "Homework help",
  practice: "Practice",
  review: "Review mistakes",
  test: "Test (no hints)",
  revision: "Revision",
  teach_back: "Teach it back",
  explore: "Explore",
};

export const VOICE_LABELS: Record<TutorVoice, string> = {
  auto: "Auto",
  female: "Female",
  male: "Male",
};

const selectCls =
  "rounded-md border border-white/15 bg-[#2b2924] px-2 py-1.5 text-xs text-[#f0ead9] outline-none focus:border-amber-300/60";

export function LessonControlPopover({
  subject,
  gradeLevel,
  helpLevel,
  onChange,
  disabled = false,
  persona,
  voice,
  language,
  mode,
  approach,
  reflection,
  teachingStyle,
  explanationLevel,
  explanationTwist,
  levelInForce,
  styleSuggestion,
  onStyleSuggestion,
  pendingCheck,
  prerequisiteFocus,
  connection,
  control,
  onControl,
  updateSettings,
}: {
  subject: Subject;
  gradeLevel?: GradeLevel;
  helpLevel: HelpLevel;
  onChange: (patch: LessonControlsPatch) => void;
  disabled?: boolean;
  /** Current lesson mode (Phase 6). */
  mode?: SessionMode;
  /** Phase 9: the explanation approach the engine chose last turn. */
  approach?: string;
  /** Phase 9: what the tutor concluded about its own last teaching move. */
  reflection?: LessonReflection;
  /** Phase 10: the learner's teaching style (approach family). */
  teachingStyle?: TeachingStyle;
  /** Phase 10: the selected explanation depth, and the twist on it. */
  explanationLevel?: ExplanationLevel;
  explanationTwist?: ExplanationTwist;
  /** Phase 10: what is actually in force when the learner selected nothing. */
  levelInForce?: { effective: ExplanationLevel; inferred: boolean; reason: string };
  /** Phase 10: a style worth offering, computed by the server. */
  styleSuggestion?: TeachingStyle;
  /** Phase 10: accept or reject that suggestion. */
  onStyleSuggestion?: (action: "accept" | "dismiss") => void;
  /** Phase 11: the understanding check waiting for an answer. */
  pendingCheck?: { level: string; ask: string };
  /** Phase 12: the earlier concept being taught first. */
  prerequisiteFocus?: string;
  /** Phase 17: a seeded cross-subject connection for this concept. */
  connection?: { from: string; to: string; subject: string; why: string };
  /** Phase 15: pause / detour / return, and the curiosity trail. */
  control?: LessonControlState;
  onControl?: (action: "pause" | "resume" | "explore" | "return", topic?: string) => void;
  /** Current tutor persona (per-session memory, roadmap). */
  persona: TutorPersona;
  /** Current tutor voice preference (per-session memory, roadmap). */
  voice: TutorVoice;
  /** Current lesson language (multilingual roadmap). */
  language?: LessonLanguage;
  /** Persists persona/voice/language onto THIS lesson. */
  updateSettings: (patch: {
    persona?: TutorPersona;
    voice?: TutorVoice;
    language?: LessonLanguage;
  }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [detour, setDetour] = useState("");
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on outside click or Escape — standard popover behavior.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      // The panel is portalled to <body>, so it is not inside rootRef.
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // The pill is measured on open (see onClick) and the panel opens to its
  // LEFT via position: fixed (user fix: the absolute dropdown dropped below
  // the pill and was clipped by the board edge / overlapped by the answer
  // bar). Fixed coords ignore every ancestor's overflow, so the panel is
  // always fully visible, neatly beside the pill over the board.

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`Lesson settings${persona !== "friendly" ? ` — ${PERSONA_LABELS[persona]}` : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        title="Subject, grade level, and help style"
        onClick={() => {
          const rect = rootRef.current?.getBoundingClientRect();
          if (rect) {
            const PANEL_W = 248;
            const margin = 8;
            setPos({
              // Left of the pill, vertically aligned with its top (clamped
              // so it never leaves the viewport).
              left: Math.max(margin, rect.left - PANEL_W - margin),
              top: Math.min(
                Math.max(margin, rect.top - margin),
                Math.max(
                  margin,
                  window.innerHeight - Math.min(window.innerHeight * 0.92, 860) - margin,
                ),
              ),
            });
          }
          setOpen((v) => !v);
        }}
        className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/30 px-3 py-1.5 text-xs text-[#f0ead9] backdrop-blur-sm transition-colors hover:bg-black/45 disabled:opacity-50 [touch-action:manipulation]"
      >
        <BookOpenIcon size={14} />
        <span>{SUBJECT_LABELS[subject]}</span>
        {/* Non-default style is surfaced so the student can see at a glance
            how THIS lesson is taught (per-session memory, roadmap). */}
        {persona !== "friendly" && (
          <span aria-hidden className="text-[10px] font-semibold opacity-90">
            · {PERSONA_LABELS[persona]}
          </span>
        )}
        <span aria-hidden className="text-[10px] opacity-70">
          {open ? "▾" : "▸"}
        </span>
      </button>

      {open &&
        pos &&
        // Portalled to <body>: an ancestor with a backdrop filter made the
        // fixed panel position against that ancestor's box and render
        // off-screen, so the panel is escaped out of the header entirely.
        createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Lesson settings"
          aria-modal="true"
          style={{ position: "fixed", top: pos.top, left: pos.left, width: 248 }}
          className="z-50 max-h-[min(92vh,860px)] overflow-y-auto rounded-xl border border-white/15 bg-[#2b2924] p-3 pb-4 shadow-xl"
        >
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#cfc6b8]">
              Lesson settings
            </p>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Subject
                <select
                  aria-label="Subject"
                  value={subject}
                  onChange={(e) => onChange({ subject: e.target.value as Subject })}
                  className={selectCls}
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {SUBJECT_LABELS[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Grade level
                <select
                  aria-label="Grade level"
                  value={gradeLevel ?? "middle_school"}
                  onChange={(e) => onChange({ gradeLevel: e.target.value as GradeLevel })}
                  className={selectCls}
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {GRADE_LABELS[g]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Help style
                <select
                  aria-label="Help style"
                  value={helpLevel}
                  onChange={(e) => onChange({ helpLevel: e.target.value as HelpLevel })}
                  className={selectCls}
                >
                  {HELP_LEVELS.map((h) => (
                    <option key={h} value={h}>
                      {HELP_LABELS[h]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Mode
                <select
                  aria-label="Lesson mode"
                  value={mode ?? "learn"}
                  onChange={(e) => onChange({ mode: e.target.value as SessionMode })}
                  className={selectCls}
                >
                  {SESSION_MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Teaching approach
                <select
                  aria-label="Teaching approach"
                  value={teachingStyle ?? "balanced"}
                  onChange={(e) =>
                    onChange({ teachingStyle: e.target.value as TeachingStyle })
                  }
                  className={selectCls}
                >
                  {TEACHING_STYLES.map((style) => (
                    <option key={style} value={style}>
                      {STYLE_LABELS[style]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Explain at
                <select
                  aria-label="Explanation level"
                  value={explanationLevel ?? ""}
                  onChange={(e) =>
                    onChange({
                      explanationLevel:
                        e.target.value === "" ? undefined : (e.target.value as ExplanationLevel),
                    })
                  }
                  className={selectCls}
                >
                  <option value="">Automatic</option>
                  {EXPLANATION_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {LEVEL_LABELS[level]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Example style
                <select
                  aria-label="Explanation style"
                  value={explanationTwist ?? "none"}
                  onChange={(e) =>
                    onChange({ explanationTwist: e.target.value as ExplanationTwist })
                  }
                  className={selectCls}
                >
                  {EXPLANATION_TWISTS.map((twist) => (
                    <option key={twist} value={twist}>
                      {TWIST_LABELS[twist]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-2 text-[10px] leading-snug text-[#cfc6b8]/80">
              Applies from your very next message — the tutor adapts immediately.
              {levelInForce
                ? ` Currently explaining at: ${LEVEL_LABELS[levelInForce.effective].toLowerCase()}${
                    levelInForce.inferred ? " (chosen for you)" : ""
                  }.`
                : ""}
            </p>
            {styleSuggestion && onStyleSuggestion ? (
              <div className="mt-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2">
                <p className="text-[10px] leading-snug text-[#f0ead9]">
                  Two explanations have not landed. Try {STYLE_LABELS[styleSuggestion]}?
                  It changes how you are taught, never what you learn.
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onStyleSuggestion("accept")}
                    className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-[#f0ead9]"
                  >
                    Use it
                  </button>
                  <button
                    type="button"
                    onClick={() => onStyleSuggestion("dismiss")}
                    className="rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-[#cfc6b8]"
                  >
                    No thanks
                  </button>
                </div>
              </div>
            ) : null}
            <div className="mt-2 rounded-lg border border-white/10 bg-black/25 p-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#cfc6b8]">
                How the last move went
              </p>
              <p className="mt-1 text-[10px] leading-snug text-[#f0ead9]">
                {approach ? `Approach: ${approach.replace(/_/g, " ")}.` : "No explanation yet."}
              </p>
              <p className="mt-0.5 text-[10px] leading-snug text-[#f0ead9]">
                {reflection?.summary ?? "Nothing to judge yet."}
              </p>
              {prerequisiteFocus ? (
                <p className="mt-1 text-[10px] leading-snug text-[#cfc6b8]">
                  Working on the prerequisite first: {prerequisiteFocus}.
                </p>
              ) : null}
              {connection ? (
                <p className="mt-1 text-[10px] leading-snug text-[#8fd6b4]">
                  Also in {connection.subject}: {connection.to}. {connection.why}
                </p>
              ) : null}
              {pendingCheck ? (
                <p className="mt-1 text-[10px] leading-snug text-[#F5B731]">
                  Next check ({pendingCheck.level.replace(/_/g, " ")}): {pendingCheck.ask}.
                </p>
              ) : null}
              {control && onControl ? (
                <div className="mt-2 border-t border-white/10 pt-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#cfc6b8]">
                    Lesson control
                  </p>
                  {control.status === "running" ? (
                    <div className="mt-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => onControl("pause")}
                        className="w-full rounded-md border border-white/20 px-2 py-1 text-[11px] font-semibold text-[#f0ead9] hover:bg-white/10"
                      >
                        Pause lesson
                      </button>
                      <div className="flex gap-1">
                        <input
                          value={detour}
                          onChange={(event) => setDetour(event.target.value)}
                          placeholder="Ask something off-plan"
                          aria-label="Detour topic"
                          className="min-w-0 flex-1 rounded-md border border-white/15 bg-black/30 px-2 py-1 text-[11px] text-[#f0ead9]"
                        />
                        <button
                          type="button"
                          disabled={detour.trim().length < 2}
                          onClick={() => {
                            onControl("explore", detour.trim());
                            setDetour("");
                          }}
                          className="rounded-md border border-[#F5B731]/50 px-2 py-1 text-[11px] font-semibold text-[#FFE066] disabled:opacity-40"
                        >
                          Detour
                        </button>
                      </div>
                    </div>
                  ) : control.status === "paused" ? (
                    <button
                      type="button"
                      onClick={() => onControl("resume")}
                      className="mt-1 w-full rounded-md border border-emerald-300/40 bg-emerald-400/15 px-2 py-1 text-[11px] font-semibold text-emerald-100"
                    >
                      Resume lesson
                    </button>
                  ) : (
                    <div className="mt-1 space-y-1">
                      <p className="text-[10px] leading-snug text-[#F5B731]">
                        Off the plan: {control.topic}.
                      </p>
                      <button
                        type="button"
                        onClick={() => onControl("return")}
                        className="w-full rounded-md border border-white/20 px-2 py-1 text-[11px] font-semibold text-[#f0ead9] hover:bg-white/10"
                      >
                        Back to the plan
                      </button>
                    </div>
                  )}
                  {control.trail.length > 0 ? (
                    <p className="mt-1 text-[10px] leading-snug text-[#cfc6b8]/80">
                      Explored: {control.trail.slice(-3).map((entry) => entry.concept).join(", ")}.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {reflection && reflection.tried.length > 0 ? (
                <p className="mt-1 text-[10px] leading-snug text-[#cfc6b8]/80">
                  Already tried on this concept:{" "}
                  {reflection.tried.map((a) => a.replace(/_/g, " ")).join(", ")}. They will not be reused.
                </p>
              ) : null}
            </div>
            <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-[#cfc6b8]">
              Tutor style, voice &amp; language
            </p>
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Style
                <select
                  aria-label="Style"
                  value={persona}
                  onChange={(e) => void updateSettings({ persona: e.target.value as TutorPersona })}
                  className={selectCls}
                >
                  {(Object.keys(PERSONA_LABELS) as TutorPersona[]).map((p) => (
                    <option key={p} value={p}>
                      {PERSONA_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Voice
                <select
                  aria-label="Voice"
                  value={voice}
                  onChange={(e) => void updateSettings({ voice: e.target.value as TutorVoice })}
                  className={selectCls}
                >
                  {(Object.keys(VOICE_LABELS) as TutorVoice[]).map((v) => (
                    <option key={v} value={v}>
                      {VOICE_LABELS[v]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#f0ead9]">
                Lesson language
                <select
                  aria-label="Lesson language"
                  value={language ?? "auto"}
                  onChange={(e) => void updateSettings({ language: e.target.value as LessonLanguage })}
                  className={selectCls}
                >
                  {(Object.keys(LANGUAGE_LABELS) as LessonLanguage[]).map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABELS[l]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-2 text-[10px] leading-snug text-[#cfc6b8]/80">
              Style, voice &amp; language are remembered with THIS lesson —
              reopen it anytime and the tutor picks up exactly where you left
              off.
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}