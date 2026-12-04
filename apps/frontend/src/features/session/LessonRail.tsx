/**
 * Floating action rail for the full-stage lesson layout.
 *
 * Mobile: a horizontal, scrollable strip under the top bar.
 * Desktop: a vertical glass dock on the right, leaving the board full-bleed.
 * Every control keeps a 44px target, a focus ring and a text label.
 */
import type { ReactNode } from "react";

export function RailButton({
  label,
  icon,
  onClick,
  active = false,
  disabled = false,
  primary = false,
  tone,
  testId,
  className = "",
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  primary?: boolean;
  tone?: "danger";
  testId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={primary || active ? active : undefined}
      disabled={disabled}
      onClick={onClick}
      data-primary={primary ? "true" : undefined}
      data-tone={tone}
      data-testid={testId}
      className={`rail-btn ${className}`}
    >
      <span aria-hidden="true" className="flex items-center justify-center">
        {icon}
      </span>
      <span className="rail-label" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

export function RailDivider() {
  return <span className="rail-divider" aria-hidden="true" />;
}
