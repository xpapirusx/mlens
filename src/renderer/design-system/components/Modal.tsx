import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "../../lib/cn";
import { useModalLayer } from "../../lib/overlay";
import { Button } from "./Button";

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
  // Focus enters the dialog, Tab stays inside it, Escape closes only this
  // layer, and focus returns to the control that opened it.
  useModalLayer(open, panelRef, onClose);

  if (!open) return null;

  return createPortal(
    <div className="motion-overlay fixed inset-0 z-[95] flex items-start justify-center overflow-y-auto bg-black/40 p-8 backdrop-blur-[1px]">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={cn(
          "dialog motion-dialog relative my-12 flex max-h-[calc(100vh-6rem)] w-full flex-col overflow-hidden outline-none",
          className,
        )}
        style={{ maxWidth: width }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start gap-3 border-b border-theme-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-[calc(15px*var(--font-scale))] font-semibold text-theme-text-primary">{title}</h2>
            {subtitle ? <p id={subtitleId} className="mt-0.5 text-xs text-theme-text-tertiary">{subtitle}</p> : null}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close dialog">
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
