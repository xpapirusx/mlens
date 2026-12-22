import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "../../lib/clipboard";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

/**
 * Lightweight read-only code surface for short YAML/JSON/text snippets. Unlike
 * the Monaco editor it has no model, worker or language service, so Helm
 * values/manifests and metadata blobs open instantly. Long lines scroll
 * horizontally; the line-number gutter stays pinned while they do.
 */
export function CodeViewer({
  value,
  maxHeight = 320,
  className,
  copyable = true,
  label = "Code",
}: {
  value: string;
  maxHeight?: number | string;
  className?: string;
  copyable?: boolean;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lineCount = useMemo(() => value.replace(/\n$/, "").split("\n").length, [value]);
  const gutter = useMemo(
    () => Array.from({ length: lineCount }, (_, index) => index + 1).join("\n"),
    [lineCount],
  );

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border border-theme-border bg-theme-base",
        className,
      )}
      aria-label={label}
    >
      {copyable ? (
        <button
          type="button"
          className="absolute right-1.5 top-1.5 z-10 rounded border border-theme-border bg-theme-base/90 p-1 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
          title={tr("Copy")}
          aria-label={`Copy ${label}`}
          onClick={() => {
            copyText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="h-3 w-3 text-status-success" /> : <Copy className="h-3 w-3" />}
        </button>
      ) : null}
      <div className="overflow-auto" style={{ maxHeight }}>
        <div className="flex min-w-full">
          <pre
            aria-hidden="true"
            className="sticky left-0 z-[1] m-0 shrink-0 select-none border-r border-theme-border-subtle bg-theme-base px-2 py-2 text-right font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-disabled"
          >
            {gutter}
          </pre>
          <pre className="m-0 min-w-0 flex-1 px-2 py-2 pr-8 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-secondary">
            {value}
          </pre>
        </div>
      </div>
    </div>
  );
}
