/**
 * Writing assistance mode: review, explain, leave the revision to the student.
 *
 * There is deliberately no "rewrite this" control. The panel produces findings
 * with an explanation, a quoted excerpt, a guiding question and a revision
 * move, then gets out of the way. A second draft can be compared against the
 * first so the student can see their own work improve.
 *
 * The analysis runs from the shared, deterministic analyser, so it is instant,
 * works offline, and cannot hand back prose the student could paste in.
 */
import { useMemo, useState } from "react";
import {
  analyzeWriting,
  compareRevisions,
  measureWriting,
  type RevisionComparison,
  type WritingAnalysis,
  type WritingFocus,
  type WritingFinding,
} from "@local-live-tutor/shared";

import {
  ArrowRightIcon,
  CloseIcon,
  MessageSquareIcon,
  PenToolIcon,
  SparklesIcon,
  CheckCircleIcon,
} from "../../components/Icons";

const FOCUS_OPTIONS: Array<{ id: WritingFocus; label: string; hint: string }> = [
  { id: "all", label: "Everything", hint: "The highest-value issues, whatever they are" },
  { id: "clarity", label: "Clarity", hint: "Sentences a reader can follow on one breath" },
  { id: "structure", label: "Structure", hint: "Paragraphs, order and signposts" },
  { id: "grammar", label: "Mechanics", hint: "Proofreading, last" },
  { id: "evidence", label: "Evidence", hint: "What each claim rests on" },
];

const SEVERITY_TONE: Record<WritingFinding["severity"], string> = {
  priority: "border-accent-red/30 bg-accent-red/10 text-accent-red",
  suggestion: "border-highlight/30 bg-highlight/10 text-highlight",
  strength: "border-accent-green/30 bg-accent-green/10 text-accent-green",
};

const SEVERITY_LABEL: Record<WritingFinding["severity"], string> = {
  priority: "Worth fixing first",
  suggestion: "A small upgrade",
  strength: "Working well",
};

export interface WritingCoachPanelProps {
  /** Sends a coaching question to the tutor; the tutor answers in writing mode. */
  onAskTutor?: (message: string) => void;
  onClose?: () => void;
  className?: string;
}

function MetricRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-paper-grid/60 py-1.5 last:border-b-0">
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function FindingCard({
  finding,
  onAsk,
}: {
  finding: WritingFinding;
  onAsk?: (message: string) => void;
}) {
  return (
    <article className="rounded-xl border border-paper-grid bg-board-deep/50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="text-sm font-semibold text-ink">{finding.title}</h4>
        <span
          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
            SEVERITY_TONE[finding.severity]
          }`}
        >
          {SEVERITY_LABEL[finding.severity]}
        </span>
      </div>

      {finding.excerpt ? (
        <blockquote className="mt-3 border-l-2 border-brand-primary/50 pl-3 text-xs italic leading-relaxed text-ink-soft">
          {finding.excerpt}
        </blockquote>
      ) : null}

      <p className="mt-3 text-sm leading-relaxed text-ink">{finding.explanation}</p>

      <div className="mt-3 rounded-lg bg-white/5 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-primary">
          Ask yourself
        </p>
        <p className="mt-1 text-sm text-ink">{finding.question}</p>
      </div>

      <div className="mt-2 rounded-lg bg-white/5 p-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent-green">
          Your move
        </p>
        <p className="mt-1 text-sm text-ink">{finding.practice}</p>
      </div>

      {onAsk ? (
        <button
          type="button"
          onClick={() =>
            onAsk(
              `Give me feedback on my writing. ${finding.question} Explain what to look for in my own draft, and don't rewrite it for me.`,
            )
          }
          className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-lg border border-paper-grid px-3 text-xs font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
        >
          <MessageSquareIcon size={14} />
          Ask the tutor to explain this
        </button>
      ) : null}
    </article>
  );
}

function ComparisonView({ comparison }: { comparison: RevisionComparison }) {
  const rows: Array<{ label: string; values: string[]; tone: string }> = [
    { label: "Improved", values: comparison.improved, tone: "text-accent-green" },
    { label: "No change", values: comparison.unchanged, tone: "text-ink-soft" },
    { label: "Needs another look", values: comparison.regressed, tone: "text-highlight" },
  ];
  return (
    <div className="rounded-xl border border-paper-grid bg-board-deep/50 p-4">
      <h4 className="text-sm font-semibold text-ink">What your revision changed</h4>
      <p className="mt-2 text-sm leading-relaxed text-ink">{comparison.verdict}</p>
      <dl className="mt-3 space-y-2">
        {rows
          .filter((row) => row.values.length > 0)
          .map((row) => (
            <div key={row.label}>
              <dt className={`text-xs font-semibold uppercase tracking-wide ${row.tone}`}>
                {row.label}
              </dt>
              <dd>
                <ul className="mt-1 space-y-0.5">
                  {row.values.map((value) => (
                    <li key={value} className="text-xs text-ink-soft">
                      {value}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}

export function WritingCoachPanel({ onAskTutor, onClose, className = "" }: WritingCoachPanelProps) {
  const [draft, setDraft] = useState("");
  const [focus, setFocus] = useState<WritingFocus>("all");
  const [analysis, setAnalysis] = useState<WritingAnalysis | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [revision, setRevision] = useState("");
  const [comparison, setComparison] = useState<RevisionComparison | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  const metrics = useMemo(() => measureWriting(draft), [draft]);

  const review = () => {
    // Deterministic and local: no network, no model, no rewritten text.
    const result = analyzeWriting(draft, { focus });
    setAnalysis(result);
    setChecked({});
    setComparison(null);
    setComparisonError(null);
  };

  const runComparison = () => {
    if (revision.trim().length === 0) {
      setComparisonError("Paste your revised version first, so there is something to compare.");
      return;
    }
    setComparisonError(null);
    setComparison(compareRevisions(draft, revision));
  };

  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-paper-grid bg-surface ${className}`}
      aria-labelledby="writing-coach-heading"
    >
      <header className="flex items-start justify-between gap-3 border-b border-paper-grid px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PenToolIcon size={18} className="text-brand-primary" />
            <h2 id="writing-coach-heading" className="text-base font-semibold text-ink">
              Writing coach
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            I explain what is weakening your draft and what to try. The words stay yours: no
            rewrites, ever.
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close writing coach"
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-white/10 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
          >
            <CloseIcon size={20} />
          </button>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
          <div>
            <label htmlFor="writing-draft" className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              Your draft
            </label>
            <textarea
              id="writing-draft"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Paste the paragraph, essay or story you are working on. Even three sentences is enough to start."
              rows={9}
              className="mt-1.5 w-full resize-y rounded-xl border border-paper-grid bg-board-deep/70 p-3 text-sm leading-relaxed text-ink placeholder:text-ink-soft/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            />
            <p className="mt-1 text-xs text-ink-soft">
              {metrics.words} words · {metrics.sentences} sentences · {metrics.paragraphs}{" "}
              paragraph{metrics.paragraphs === 1 ? "" : "s"}
            </p>

            <fieldset className="mt-3">
              <legend className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Focus the review
              </legend>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {FOCUS_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setFocus(option.id)}
                    aria-pressed={focus === option.id}
                    title={option.hint}
                    className={`min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none ${
                      focus === option.id
                        ? "border-brand-primary/50 bg-brand-primary/15 text-brand-primary"
                        : "border-paper-grid text-ink-soft hover:bg-white/5 hover:text-ink"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <button
              type="button"
              onClick={review}
              disabled={metrics.words === 0}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 text-sm font-semibold text-paper transition-colors hover:bg-brand-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
            >
              <SparklesIcon size={16} />
              Review my writing
            </button>
          </div>

          <aside className="rounded-xl border border-paper-grid bg-board-deep/50 p-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
              What is here
            </h3>
            <dl className="mt-1">
              <MetricRow label="Words" value={metrics.words} />
              <MetricRow label="Sentences" value={metrics.sentences} />
              <MetricRow
                label="Avg. sentence"
                value={metrics.sentences ? `${metrics.averageSentenceWords} words` : "0"}
              />
              <MetricRow label="Longest" value={`${metrics.longestSentenceWords} words`} />
              <MetricRow label="Passive signals" value={metrics.passiveHits} />
              <MetricRow label="Adverbs" value={metrics.adverbHits} />
              <MetricRow label="Hedges" value={metrics.hedgeHits} />
              <MetricRow label="Signposts" value={metrics.transitions.length} />
            </dl>
          </aside>
        </div>

        <div aria-live="polite" className="mt-5 space-y-4">
          {analysis?.notice ? (
            <p className="rounded-xl border border-paper-grid bg-white/5 px-3 py-2 text-sm text-ink-soft">
              {analysis.notice}
            </p>
          ) : null}

          {analysis && !analysis.notice ? (
            <>
              {analysis.strengths.length > 0 ? (
                <section className="rounded-xl border border-accent-green/20 bg-accent-green/5 p-4">
                  <h3 className="text-sm font-semibold text-accent-green">What is working</h3>
                  <ul className="mt-2 space-y-1.5">
                    {analysis.strengths.map((strength) => (
                      <li key={strength} className="flex items-start gap-2 text-sm text-ink">
                        <CheckCircleIcon size={15} className="mt-0.5 flex-shrink-0 text-accent-green" />
                        <span>{strength}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="rounded-xl border border-brand-primary/25 bg-brand-primary/5 p-4">
                <h3 className="text-sm font-semibold text-brand-primary">
                  Your next moves, in order
                </h3>
                <ol className="mt-2 space-y-2">
                  {analysis.nextSteps.map((step, index) => (
                    <li key={step} className="flex items-start gap-2 text-sm text-ink">
                      <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-brand-primary/20 text-xs font-bold text-brand-primary">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </section>

              {analysis.findings.length > 0 ? (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-ink">
                    What the reader experiences ({analysis.findings.length})
                  </h3>
                  {analysis.findings.map((finding) => (
                    <FindingCard key={finding.id} finding={finding} onAsk={onAskTutor} />
                  ))}
                </section>
              ) : (
                <p className="rounded-xl border border-paper-grid bg-white/5 px-3 py-2 text-sm text-ink-soft">
                  Nothing stood out for that focus. Try a different lens, or write a little more.
                </p>
              )}

              <section className="rounded-xl border border-paper-grid bg-board-deep/50 p-4">
                <h3 className="text-sm font-semibold text-ink">Check before you resubmit</h3>
                <ul className="mt-2 space-y-1">
                  {analysis.checklist.map((item) => (
                    <li key={item.id}>
                      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-ink">
                        <input
                          type="checkbox"
                          checked={checked[item.id] ?? item.done}
                          onChange={(event) =>
                            setChecked((current) => ({
                              ...current,
                              [item.id]: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded border-paper-grid bg-board-deep accent-brand-primary"
                        />
                        <span className={checked[item.id] ?? item.done ? "text-ink-soft" : ""}>
                          {item.label}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>

              <details className="rounded-xl border border-paper-grid bg-board-deep/50 p-4">
                <summary className="cursor-pointer text-sm font-semibold text-ink">
                  Questions a reader would ask
                </summary>
                <ul className="mt-2 space-y-1.5">
                  {analysis.revisionQuestions.map((question) => (
                    <li key={question} className="flex items-start gap-2 text-sm text-ink-soft">
                      <ArrowRightIcon size={13} className="mt-1 flex-shrink-0 text-brand-primary" />
                      <span>{question}</span>
                    </li>
                  ))}
                </ul>
              </details>

              <section className="rounded-xl border border-paper-grid bg-board-deep/50 p-4">
                <h3 className="text-sm font-semibold text-ink">Compare your revision</h3>
                <p className="mt-1 text-xs text-ink-soft">
                  Revise the draft yourself, paste the new version here, and see what actually
                  changed. No text is written for you.
                </p>
                <label
                  htmlFor="writing-revision"
                  className="mt-3 block text-xs font-semibold uppercase tracking-wide text-ink-soft"
                >
                  Your revised version
                </label>
                <textarea
                  id="writing-revision"
                  value={revision}
                  onChange={(event) => setRevision(event.target.value)}
                  rows={5}
                  className="mt-1.5 w-full resize-y rounded-xl border border-paper-grid bg-board-deep/70 p-3 text-sm leading-relaxed text-ink placeholder:text-ink-soft/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  placeholder="Paste the same piece after your own revision."
                />
                {comparisonError ? (
                  <p role="alert" className="mt-2 text-xs text-accent-red">
                    {comparisonError}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={runComparison}
                  className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border border-paper-grid px-4 text-sm font-semibold text-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none"
                >
                  Compare the two versions
                </button>
                {comparison ? (
                  <div className="mt-3">
                    <ComparisonView comparison={comparison} />
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
