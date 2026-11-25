import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "../../lib/cn";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex h-full min-h-48 flex-col items-center justify-center px-8 py-12 text-center", className)}>
      {icon ? (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-theme-border bg-theme-surface text-theme-text-tertiary [&>svg]:h-5 [&>svg]:w-5">
          {icon}
        </div>
      ) : null}
      <div className="text-sm font-medium text-theme-text-primary">{title}</div>
      {description ? <div className="mt-1 max-w-md text-xs leading-relaxed text-theme-text-tertiary">{description}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function InlineError({ title, message, action }: { title: string; message?: string; action?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${title}${message ? `\n${message}` : ""}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard permission can be denied; the message stays selectable.
    }
  };
  return (
    <div className="rounded-lg border border-status-error-border bg-status-error-bg px-3 py-2 text-sm" role="alert">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium text-status-error">{title}</div>
        {message ? (
          <button
            type="button"
            className="shrink-0 rounded p-0.5 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-skyhook-500/60"
            title="Copy error"
            aria-label="Copy error"
            onClick={() => void copy()}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-status-success" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        ) : null}
      </div>
      {message ? <div className="mt-1 whitespace-pre-wrap text-xs text-theme-text-secondary">{message}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
