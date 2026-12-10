import { toneDotClass, type Tone } from "../../lib/status";
import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

export interface SegmentBarSegment {
  /** Segment name, shown in the tooltip and the accessibility label. */
  label: string;
  value: number;
  /** Fill tone; the count inside the segment uses --status-on-fill. */
  tone: Tone;
}

/**
 * A stacked status bar: one rounded track, one segment per status with its
 * count inside, hover explains the segment. Segments are strictly
 * proportional to their value (`flex-basis: 0`, grow = value), so 1 : 3 splits
 * the line 25% / 75%. A segment too narrow for its number hides the label —
 * the tooltip and the accessible name still carry every count.
 */
export function SegmentBar({
  segments,
  className,
  ariaLabel,
  format = (value: number) => String(value),
}: {
  segments: SegmentBarSegment[];
  className?: string;
  ariaLabel?: string;
  /** Renders the value inside a segment (counts by default, bytes/cores when
   * the segment is a resource quantity). */
  format?: (value: number) => string;
}) {
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0);
  const visible = segments.filter((segment) => segment.value > 0);
  // One segment carries no information the surrounding card does not already
  // show, and a full-width single bar reads as decoration; only render a
  // meaningful split.
  if (total <= 0 || visible.length < 2) return null;
  return (
    <div
      role="img"
      aria-label={ariaLabel ?? visible.map((segment) => `${segment.label}: ${format(segment.value)}`).join(", ")}
      className={cn("flex h-4 w-full overflow-hidden rounded-full bg-theme-elevated", className)}
    >
      {visible.map((segment) => {
        // Below ~12% the number no longer fits its own slice; keep the slice
        // and drop the label rather than pad the slice and skew the ratio.
        const showLabel = segment.value / total >= 0.12;
        return (
          <Tooltip
            key={segment.label}
            content={`${segment.label}: ${format(segment.value)}`}
            side="bottom"
            // The tooltip's own wrapper is the flex child, so the proportion
            // has to live here; the inner fill just takes the whole slice.
            wrapperClassName="block h-full"
            wrapperStyle={{ flexGrow: segment.value, flexShrink: 1, flexBasis: 0 }}
          >
            <div
              className={cn(
                "flex h-full w-full items-center justify-center overflow-hidden px-1 font-mono text-[length:var(--type-meta)] leading-none status-pill-dot",
                toneDotClass(segment.tone),
              )}
            >
              {showLabel ? format(segment.value) : null}
            </div>
          </Tooltip>
        );
      })}
    </div>
  );
}
