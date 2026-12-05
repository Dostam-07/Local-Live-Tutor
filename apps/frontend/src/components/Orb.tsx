/**
 * Orb - Action button with WCAG 2.1 AA compliance
 * - 44x44px minimum touch target
 * - High-contrast dark studio surface + crisp SVG icon
 * - Focus visible with 3px outline
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface OrbProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  active?: boolean;
  disabled?: boolean;
}

export function Orb({
  label,
  icon,
  active = false,
  disabled = false,
  onClick,
  className = "",
  ...props
}: OrbProps) {
  return (
    <div className="orb">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={`
          orb-button
          ${active ? "active" : ""}
          ${disabled ? "cursor-not-allowed opacity-45" : ""}
          flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border shadow-sm
          transition-all duration-150 ease-out [touch-action:manipulation]
          ${
            active
              ? "border-[#F5B731] bg-[#F5B731] text-[#161412]"
              : "border-[#4A4238] bg-[#2B2620] text-[#F5F2EB] hover:border-[#F5B731]/60 hover:bg-[#352F27]"
          }
          ${className}
        `}
        {...props}
      >
        <span aria-hidden="true" className="flex items-center justify-center">
          {icon}
        </span>
      </button>
      <span className="orb-label" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}
