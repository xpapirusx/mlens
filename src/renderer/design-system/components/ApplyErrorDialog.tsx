import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, CircleExclamationPoint, Copy, X } from "lucide-react";
import { Button } from "./Button";
import { useModalLayer } from "../../lib/overlay";
import { copyText } from "../../lib/clipboard";
import { tr } from "../../lib/i18n";

export interface ApplyErrorDetails {
  title: string;
  message: string;
  hint?: string;
}

const DEFAULT_HINT =
  "The server rejected the manifest. Your YAML is unchanged — fix it and apply again, or copy the error.";

/**
 * YAML apply failures get a real surface instead of a toast: server validation
 * output can span dozens of lines (one line per bad field, multi-document
 * failures) and is usually pasted into an issue or a terminal. The dialog keeps
 * the full text selectable and scrollable, copies it in one click, and closing
 * it leaves the editor buffer exactly as it was.
 */
export function ApplyErrorDialog({
  error,
  onClose,
}: {
  error: ApplyErrorDetails | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // The error dialog can stack above a resource Modal; the layer stack keeps
  // Escape and focus on the top surface only.
  useModalLayer(Boolean(error), panelRef, onClose);

  useEffect(() => {
    if (!error) {
      setCopied(false);
      return;
    }
    setCopied(false);
  }, [error]);

  if (!error) return null;

  const copy = async () => {
    try {
      copyText(error.message, "Error copied");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be denied; the text stays selectable by hand.
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[var(--z-error)] flex items-start justify-center overflow-y-auto bg-black/45 p-8">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={error.title}
        tabIndex={-1}
        className="dialog relative flex max-h-[calc(100vh-4.25rem)] w-full max-w-3xl flex-col overflow-clip outline-none"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-theme-border px-5 py-4">
          <CircleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[length:var(--type-title)] font-semibold text-theme-text-primary">
              {error.title}
            </h2>
            <p className="mt-0.5 text-[length:var(--type-chrome)] text-theme-text-tertiary">{error.hint ?? DEFAULT_HINT}</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={tr("Close error dialog")}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <pre className="max-h-[52vh] select-text overflow-auto whitespace-pre-wrap break-words rounded-lg border border-theme-border bg-theme-elevated p-3 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary">
            {error.message}
          </pre>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-theme-border bg-theme-base/60 px-5 py-3">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" onClick={() => void copy()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy error"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
