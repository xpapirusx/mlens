import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../../lib/cn";

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
  compact,
  variant = "segmented",
}: {
  tabs: Array<{ id: T; label: ReactNode; icon?: ReactNode; badge?: ReactNode; disabled?: boolean; title?: string }>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
  compact?: boolean;
  variant?: "segmented" | "underline";
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const underline = variant === "underline";
  const enabled = tabs.map((tab, index) => (tab.disabled ? -1 : index)).filter((index) => index >= 0);

  // A tab strip with many entries (Pods gain Metrics/YAML/Files) scrolls
  // horizontally; keep the active tab in view when it is picked from the
  // overflow or selected by keyboard.
  useEffect(() => {
    const index = tabs.findIndex((tab) => tab.id === value);
    buttons.current[index]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // `tabs` is rebuilt by callers every render; scrolling must follow `value`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  /** APG tab pattern: arrows/Home/End move focus and activate the tab. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") {
      return;
    }
    if (enabled.length === 0) return;
    const current = tabs.findIndex((tab) => tab.id === value);
    const at = enabled.indexOf(current);
    let next = at;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = enabled.length - 1;
    else if (event.key === "ArrowRight") next = (at + 1 + enabled.length) % enabled.length;
    else next = (at - 1 + enabled.length) % enabled.length;
    const index = enabled[next];
    if (index === undefined) return;
    event.preventDefault();
    onChange(tabs[index].id);
    buttons.current[index]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-orientation="horizontal"
      onKeyDown={onKeyDown}
      className={cn(
        "flex min-w-0 items-center overflow-x-auto overflow-y-hidden",
        underline ? "gap-1" : "gap-0.5",
        className,
      )}
    >
      {tabs.map((tab, index) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            title={tab.title}
            disabled={tab.disabled}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap font-medium transition-colors focus-ring",
              underline
                ? "border-b-2 border-transparent px-2 py-1.5 text-[calc(13px*var(--font-scale))]"
                : compact
                  ? "px-2 py-1.5 text-[calc(11px*var(--font-scale))]"
                  : "px-2.5 py-2 text-[calc(13px*var(--font-scale))]",
              underline
                ? active
                  ? "border-skyhook-500 text-theme-text-primary"
                  : "text-theme-text-secondary hover:text-theme-text-primary"
                : active
                  ? "bg-skyhook-500/15 text-theme-text-primary shadow-theme-sm ring-1 ring-skyhook-500/35"
                  : "text-theme-text-secondary hover:bg-theme-hover/100 hover:text-theme-text-primary",
              tab.disabled && "cursor-default opacity-40",
            )}
          >
            {tab.icon ? <span className="flex h-3.5 w-3.5 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5">{tab.icon}</span> : null}
            {tab.label}
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}
