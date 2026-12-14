import type { ReactNode } from "react";
import { Check, Circle, Info, TriangleExclamationPoint, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { toneClass, toneDotClass, type Tone } from "../../lib/status";

export function StatusBadge({
  tone,
  children,
  className,
  title,
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  // A quick fade only when the label itself changes (watch updates), not on
  // every unrelated re-render. Non-text children keep the plain node.
  const text =
    typeof children === "string" || typeof children === "number" ? String(children) : null;
  return (
    <span className={cn("badge", toneClass(tone), className)} title={title}>
      {text !== null ? (
        <span key={text} className="status-fade">
          {children}
        </span>
      ) : (
        children
      )}
    </span>
  );
}

/* Status-pill anatomy: the badge gains a leading solid status circle carrying
   a high-contrast glyph — light tint behind, deep tone in the text, saturated
   fill in the circle. Neutral tones keep the plain badge (a neutral status is
   text-only). */
const PILL_GLYPHS: Partial<Record<Tone, typeof Check>> = {
  success: Check,
  warning: TriangleExclamationPoint,
  error: X,
  info: Info,
  orange: TriangleExclamationPoint,
  violet: Circle,
};

export function StatusPill({
  tone,
  size = "md",
  children,
  className,
  title,
}: {
  tone: Tone;
  size?: "md" | "sm";
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  const Glyph = PILL_GLYPHS[tone];
  const text =
    typeof children === "string" || typeof children === "number" ? String(children) : null;
  return (
    <span
      className={cn(size === "sm" ? "badge-sm" : "badge", toneClass(tone), className)}
      title={title}
    >
      {Glyph ? (
        <span
          aria-hidden="true"
          className={cn(
            "status-pill-dot flex shrink-0 items-center justify-center rounded-full",
            size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5",
            toneDotClass(tone),
          )}
        >
          <Glyph
            className={size === "sm" ? "h-2 w-2" : "h-2.5 w-2.5"}
            style={{ strokeWidth: 3 }}
            aria-hidden="true"
          />
        </span>
      ) : null}
      {text !== null ? (
        <span key={text} className="status-fade">
          {children}
        </span>
      ) : (
        children
      )}
    </span>
  );
}

export function KindBadge({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("badge", "status-unknown", className)}>{children}</span>;
}

export function CountBadge({ children, active }: { children: ReactNode; active?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-6 items-center justify-center rounded px-1 font-mono text-[length:var(--type-meta)] leading-4 tabular-nums",
        active ? "bg-skyhook-500/30 text-accent-text" : "bg-theme-elevated text-theme-text-tertiary",
      )}
    >
      {children}
    </span>
  );
}
