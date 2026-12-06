import { cn } from "../../lib/cn";

export type Certainty = "exact" | "atLeast" | "atMost" | "unknown";

const GLYPHS: Record<Certainty, string> = {
  exact: "=",
  atLeast: "≥",
  atMost: "≤",
  unknown: "?",
};

const LABELS: Record<Certainty, string> = {
  exact: "Exact value",
  atLeast: "At least this value",
  atMost: "At most this value",
  unknown: "Value unavailable",
};

/**
 * Radar-style certainty marker for quantities. A sampled or partial number is
 * not the same as a missing one; showing `?`/`≥`/`≤` next to it stops an
 * unavailable value from reading as an exact zero.
 */
export function CertaintyGlyph({
  certainty,
  title,
  className,
}: {
  certainty: Certainty;
  title?: string;
  className?: string;
}) {
  const label = title ?? LABELS[certainty];
  return (
    <span
      className={cn(
        "inline-flex h-4 w-3 shrink-0 items-center justify-center font-mono text-[length:var(--type-meta)] leading-none text-theme-text-disabled",
        className,
      )}
      title={label}
      aria-label={label}
    >
      {GLYPHS[certainty]}
    </span>
  );
}
