import {
  createContext,
  useContext,
  useEffect,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "../../lib/cn";
import { translate, useLanguage } from "../../lib/i18n";

/**
 * Shared Settings/dialog form primitives.
 *
 * Field is the GNOME-style row used by Settings: label + hint on the left,
 * control on the right. Card is the rounded divided surface that groups rows.
 * Controls share one height/radius/focus treatment so a settings page cannot
 * drift into per-row sizes.
 */

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "divide-y divide-theme-border overflow-hidden rounded-xl border border-theme-border bg-theme-surface",
        className,
      )}
    >
      {children}
    </div>
  );
}

const FieldLabelContext = createContext<string | null>(null);

export function Field({
  label,
  hint,
  children,
  className,
  layout = "row",
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  /**
   * `row` (default) is the GNOME-style label-left/control-right line.
   * `stack` puts the control under the label at full width — needed by
   * multi-card choices (layout style, counts, density) that cannot live in a
   * narrow right-hand column.
   */
  layout?: "row" | "stack";
}) {
  const language = useLanguage();
  const shownLabel = translate(language, label);
  const shownHint = typeof hint === "string" ? translate(language, hint) : hint;
  if (layout === "stack") {
    return (
      <FieldLabelContext.Provider value={shownLabel}>
        <div className={cn("px-4 py-3", className)}>
          <div className="text-[length:var(--type-chrome)] font-medium text-theme-text-primary">
            {shownLabel}
          </div>
          {shownHint ? (
            <div className="mt-0.5 max-w-2xl text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {shownHint}
            </div>
          ) : null}
          <div className="mt-2.5">{children}</div>
        </div>
      </FieldLabelContext.Provider>
    );
  }
  return (
    <FieldLabelContext.Provider value={shownLabel}>
      <label className={cn("flex items-start justify-between gap-6 px-4 py-3", className)}>
        <div className="min-w-0">
          <div className="text-[length:var(--type-chrome)] font-medium text-theme-text-primary">
            {shownLabel}
          </div>
          {shownHint ? (
            <div className="mt-0.5 max-w-md text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {shownHint}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center">{children}</div>
      </label>
    </FieldLabelContext.Provider>
  );
}

const CONTROL_CLASS =
  "h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-[length:var(--type-chrome)] text-theme-text-primary transition-colors hover:border-theme-border-light focus:outline-none focus-ring disabled:cursor-default disabled:opacity-50";

export function Select({
  className,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(CONTROL_CLASS, "pr-1", className)} />;
}

export function TextInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn(CONTROL_CLASS, className)} />;
}

export function TextArea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        CONTROL_CLASS,
        "h-24 w-[min(30rem,52vw)] resize-y py-1.5 font-mono text-[length:var(--type-meta)] leading-relaxed",
        className,
      )}
    />
  );
}

export function NumberInput({
  value,
  min,
  max,
  step,
  onCommit,
  className,
  "aria-label": ariaLabel,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
  className?: string;
  "aria-label"?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number(draft);
    const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : value;
    onCommit(next);
    setDraft(String(next));
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-label={ariaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className={cn(CONTROL_CLASS, "w-20 font-mono", className)}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}) {
  const fieldLabel = useContext(FieldLabelContext);
  const accessibleLabel = label ?? fieldLabel ?? undefined;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={accessibleLabel}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-10 rounded-full transition-colors focus-ring",
        checked ? "bg-skyhook-500" : "bg-theme-active",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-5 w-5 rounded-full bg-[var(--text-primary)] shadow-sm transition-all",
          checked ? "left-[18px]" : "left-0.5",
        )}
      />
    </button>
  );
}
