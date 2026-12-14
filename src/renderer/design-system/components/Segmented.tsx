import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  title?: string;
}

/**
 * Segmented button group: one inset track, equal buttons, the active one
 * raised onto the surface. A single sliding thumb moves under the active
 * button (measured from the real DOM so uneven labels still line up), which
 * makes switching feel like one control instead of two repainting buttons.
 * For two-to-four mutually exclusive display choices where a dropdown would
 * add a click.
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
  const trackRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const activeIndex = options.findIndex((option) => option.value === value);
      const button = buttonsRef.current[activeIndex];
      const track = trackRef.current;
      if (!button || !track) return;
      const next = {
        left: button.getBoundingClientRect().left - track.getBoundingClientRect().left - track.clientLeft,
        width: button.offsetWidth,
      };
      setThumb((current) =>
        current && current.left === next.left && current.width === next.width ? current : next,
      );
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (trackRef.current) observer?.observe(trackRef.current);
    return () => observer?.disconnect();
  }, [options, value, size]);

  return (
    <div
      ref={trackRef}
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex items-center rounded-md border border-theme-border bg-theme-base p-0.5",
        className,
      )}
    >
      {thumb ? (
        <span
          aria-hidden="true"
          className={cn(
            "segmented-thumb pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded bg-theme-surface shadow-theme-sm",
          )}
          style={{ transform: `translateX(${thumb.left}px)`, width: thumb.width }}
        />
      ) : null}
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(element) => {
              buttonsRef.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative z-10 rounded px-2 font-medium transition-colors focus-ring",
              size === "sm"
                ? "py-0.5 text-[length:var(--type-meta)]"
                : "py-1 text-[length:var(--type-chrome)]",
              active
                ? "text-theme-text-primary"
                : "text-theme-text-tertiary hover:text-theme-text-secondary",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
