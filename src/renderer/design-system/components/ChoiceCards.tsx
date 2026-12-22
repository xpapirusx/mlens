import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { translate, useLanguage } from "../../lib/i18n";

export interface ChoiceCardOption<T extends string> {
  value: T;
  title: string;
  description?: string;
  icon?: ReactNode;
}

/**
 * Card-style choice group: every option is a small card (title, optional
 * description) and the selected card carries the accent tint plus a check.
 * Used where a plain <select> hides what each mode does — layout styles,
 * count modes, table density, panel positions.
 */
export function ChoiceCards<T extends string>({
  value,
  options,
  onChange,
  columns = 3,
  ariaLabel,
  className,
}: {
  value: T | undefined;
  options: Array<ChoiceCardOption<T>>;
  onChange: (value: T) => void;
  columns?: number;
  ariaLabel?: string;
  className?: string;
}) {
  const language = useLanguage();
  const shownAriaLabel = ariaLabel ? translate(language, ariaLabel) : undefined;
  return (
    <div
      role="radiogroup"
      aria-label={shownAriaLabel}
      className={cn("grid gap-2", className)}
      // auto-fit keeps the cards readable when the settings body is narrow:
      // they wrap onto a new row instead of squeezing their descriptions.
      style={{
        gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${columns >= 3 ? "10rem" : "12rem"}), 1fr))`,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "focus-ring flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors",
              selected
                ? "border-skyhook-500/60 bg-skyhook-500/10"
                : "border-theme-border bg-theme-surface hover:bg-overlay-hover",
            )}
          >
            <span
              className={cn(
                "flex w-full items-center gap-1.5 text-[length:var(--type-body)] font-medium",
                selected ? "text-accent-text" : "text-theme-text-primary",
              )}
            >
              {option.icon}
              <span className="min-w-0 truncate">{translate(language, option.title)}</span>
              {selected ? <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" /> : null}
            </span>
            {option.description ? (
              <span className="text-[length:var(--type-meta)] leading-snug text-theme-text-tertiary">
                {translate(language, option.description)}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
