import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { Regex, Search, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";
import { tr } from "../../lib/i18n";

interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "size"> {
  value: string;
  onChange: (value: string) => void;
  regex?: boolean;
  onRegexChange?: (regex: boolean) => void;
  regexError?: boolean;
  shortcut?: string;
  trailing?: ReactNode;
  size?: "sm" | "md";
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, onChange, regex, onRegexChange, regexError, shortcut = "/", trailing, className, size = "md", ...props },
  ref,
) {
  return (
    <div className={cn("relative w-full", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-theme-text-tertiary" />
      <input
        {...props}
        ref={ref}
        type="text"
        value={value}
        aria-label={(props["aria-label"] as string | undefined) ?? tr("Search")}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        className={cn(
          "w-full rounded-md border bg-theme-elevated pl-8 text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus-ring",
          size === "md"
            ? cn("h-8 text-[length:var(--type-body)]", trailing ? "pr-28" : "pr-16")
            : cn("h-7 text-[length:var(--type-chrome)]", trailing ? "pr-24" : "pr-14"),
          regexError ? "border-status-error ring-1 ring-status-error-border" : "border-theme-border",
        )}
      />
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {trailing}
        {onRegexChange ? (
          <Tooltip
            side="bottom"
            content={
              <div className="space-y-0.5">
                <div className="font-medium text-theme-text-primary">{tr("Regex search")}</div>
                <div>
                  {regex
                    ? tr("Regular expressions are on. Click to match plain text.")
                    : tr("Treat the search text as a regular expression. Invalid patterns are highlighted.")}
                </div>
              </div>
            }
          >
            <button
              type="button"
              title={regex ? tr("Regex search enabled") : tr("Enable regex search")}
              aria-label={regex ? tr("Disable regex search") : tr("Enable regex search")}
              aria-pressed={Boolean(regex)}
              onClick={() => onRegexChange(!regex)}
              className={cn(
                "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                regex
                  ? "bg-skyhook-500/20 text-accent-text"
                  : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
              )}
            >
              <Regex className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        ) : null}
        {value ? (
          <button
            type="button"
            title={tr("Clear")}
            aria-label={tr("Clear search")}
            onClick={() => onChange("")}
            className="flex h-5 w-5 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : shortcut ? (
          <span className="kbd" aria-hidden="true">{shortcut}</span>
        ) : null}
      </div>
    </div>
  );
});
