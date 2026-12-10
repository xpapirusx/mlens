import { cn } from "../../lib/cn";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  title?: string;
}

/**
 * Segmented button group: one inset track, equal buttons, the active one
 * raised onto the surface. For two-to-four mutually exclusive display
 * choices (time range, grouping) where a dropdown would add a click.
 */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  size = "sm",
}: {
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center rounded-md border border-theme-border bg-theme-base p-0.5",
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded px-2 font-medium transition-colors focus-ring",
              size === "sm"
                ? "py-0.5 text-[length:var(--type-meta)]"
                : "py-1 text-[length:var(--type-chrome)]",
              active
                ? "bg-theme-surface text-theme-text-primary shadow-theme-sm"
                : "text-theme-text-tertiary hover:bg-overlay-hover hover:text-theme-text-secondary",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
