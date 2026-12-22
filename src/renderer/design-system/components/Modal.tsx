import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "../../lib/cn";
import { useModalLayer } from "../../lib/overlay";
import { useAnimatedPresence } from "../../lib/use-presence";
import { Button } from "./Button";
import { tr } from "../../lib/i18n";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
  /** Override the scroll body wrapper (e.g. a two-pane settings layout). */
  bodyClassName?: string;
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 560, className, bodyClassName }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const { mounted, closing } = useAnimatedPresence(open, 160);
  // Focus enters the dialog, Tab stays inside it, Escape closes only this
  // layer, and focus returns to the control that opened it.
  useModalLayer(open, panelRef, onClose);

  if (!open && !mounted) return null;

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-[var(--z-modal)] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/40 p-8",
        closing ? "motion-overlay-out pointer-events-none" : "motion-overlay",
      )}
      aria-hidden={closing || undefined}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={cn(
          // `overflow-clip` rather than `overflow-hidden`: the rounded clip
          // keeps the corners without creating a scroll/containing layer that
          // Chromium can leave blank when a native popup (the colour chooser)
          // opens over the dialog.
          "dialog relative flex max-h-[calc(100vh-4.25rem)] w-full flex-col overflow-clip outline-none",
          closing ? "motion-dialog-out" : "motion-dialog",
          className,
        )}
        style={{ maxWidth: width }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-theme-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-[length:var(--type-title)] font-semibold text-theme-text-primary">{title}</h2>
            {subtitle ? <p id={subtitleId} className="mt-0.5 text-[length:var(--type-chrome)] text-theme-text-tertiary">{subtitle}</p> : null}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={tr("Close dialog")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-4", bodyClassName)}>{children}</div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-theme-border bg-theme-base/60 px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
