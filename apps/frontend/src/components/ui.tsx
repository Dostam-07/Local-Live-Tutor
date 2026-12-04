/** Shared UI kit — cohesive studio dark surfaces with WCAG AA contrast. */
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-[#F5B731] text-[#161412] hover:bg-[#F7C552]",
  secondary: "border border-paper-grid bg-[#2B2620] text-ink hover:bg-[#352F27]",
  danger: "bg-[#DC2626] text-white hover:bg-[#B91C1C]",
  ghost: "text-ink-soft hover:bg-[#2B2620] hover:text-ink",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors [touch-action:manipulation] disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_VARIANTS[variant]} ${className}`}
    />
  );
}

export function Panel({
  title,
  actions,
  children,
  className = "",
  bodyClassName = "",
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-paper-grid bg-surface shadow-panel ${className}`}
    >
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-paper-grid px-5 py-3.5">
          {title ? (
            <h2 className="text-sm font-semibold tracking-wide text-ink">{title}</h2>
          ) : (
            <span />
          )}
          {actions}
        </header>
      )}
      <div className={`min-h-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  );
}

export function StatusPill({
  tone = "neutral",
  children,
  title,
}: {
  tone?: "neutral" | "ok" | "warn" | "error";
  children: ReactNode;
  title?: string;
}) {
  const tones = {
    neutral: "border border-paper-grid bg-[#2B2620] text-ink-soft",
    ok: "border border-emerald-700/60 bg-emerald-950/80 text-emerald-200",
    warn: "border border-amber-700/60 bg-amber-950/80 text-amber-200",
    error: "border border-red-700/60 bg-red-950/80 text-red-200",
  } as const;
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span
      role="status"
      aria-label={label ?? "Loading"}
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-paper-grid border-t-[#F5B731]"
    />
  );
}

export function Banner({
  tone = "warn",
  children,
}: {
  tone?: "info" | "warn" | "error";
  children: ReactNode;
}) {
  const tones = {
    info: "border-sky-700/60 bg-sky-950/60 text-sky-100",
    warn: "border-amber-700/60 bg-amber-950/60 text-amber-100",
    error: "border-red-700/60 bg-red-950/60 text-red-100",
  } as const;
  return (
    <div role="alert" className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${tones[tone]}`}>
      {children}
    </div>
  );
}

export function TextField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium text-ink-soft">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  "min-h-[44px] w-full rounded-xl border border-paper-grid bg-[#161412] px-3.5 py-2 text-sm text-ink placeholder:text-[#8E867B] outline-none transition-colors focus:border-[#F5B731]";

export function EmptyState({
  title,
  hint,
  ...props
}: HTMLAttributes<HTMLDivElement> & { title: string; hint?: string }) {
  return (
    <div
      {...props}
      className="flex h-full flex-col items-center justify-center gap-1.5 p-8 text-center"
    >
      <p className="text-sm font-semibold text-ink">{title}</p>
      {hint ? <p className="max-w-xs text-xs leading-relaxed text-ink-soft">{hint}</p> : null}
    </div>
  );
}
