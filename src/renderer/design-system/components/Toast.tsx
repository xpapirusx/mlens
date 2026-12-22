import { create } from "zustand";
import { CircleCheck, CircleExclamationPoint, Copy, Info, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { copyText } from "../../lib/clipboard";
import { tr } from "../../lib/i18n";

export type ToastTone = "success" | "error" | "info" | "warning";

/** One inline action in a toast (Undo, Retry, Open). Kept minimal on purpose:
 * the callback owns freshness checks, the store only holds it for the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  action?: ToastAction;
}

interface ToastStore {
  toasts: Toast[];
  leaving: number[];
  push: (toast: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let counter = 0;

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  leaving: [],
  push: (toast) => {
    const id = ++counter;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { ...toast, id }] }));
    // Errors stay until dismissed: server messages are often long and need to
    // be read or copied, not chased for nine seconds.
    if (toast.tone === "error") return;
    // An actionable toast keeps its button reachable a little longer.
    window.setTimeout(() => useToastStore.getState().dismiss(id), toast.action ? 8000 : 4500);
  },
  dismiss: (id) => {
    set((state) =>
      state.leaving.includes(id) ? state : { leaving: [...state.leaving, id] },
    );
    window.setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((entry) => entry.id !== id),
        leaving: state.leaving.filter((entry) => entry !== id),
      }));
    }, 200);
  },
}));

export const toast = {
  success: (title: string, message?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "success", title, message, action }),
  error: (title: string, message?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "error", title, message, action }),
  info: (title: string, message?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "info", title, message, action }),
  warning: (title: string, message?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "warning", title, message, action }),
};

const ICONS = {
  success: CircleCheck,
  error: CircleExclamationPoint,
  info: Info,
  warning: CircleExclamationPoint,
};

const TONE_CLASSES: Record<ToastTone, string> = {
  success: "border-status-success-border text-status-success",
  error: "border-status-error-border text-status-error",
  info: "border-status-info-border text-status-info",
  warning: "border-status-warning-border text-status-warning",
};

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts);
  const leaving = useToastStore((state) => state.leaving);
  const dismiss = useToastStore((state) => state.dismiss);

  return (
    <div className="pointer-events-none fixed bottom-8 right-4 z-[var(--z-toast)] flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((entry) => {
        const Icon = ICONS[entry.tone];
        return (
          <div
            key={entry.id}
            className={cn(
              "flex items-start gap-2.5 rounded-lg border bg-theme-surface px-3 py-2.5 shadow-theme-lg",
              leaving.includes(entry.id)
                ? "motion-toast-out pointer-events-none"
                : "motion-toast pointer-events-auto",
              TONE_CLASSES[entry.tone],
            )}
            role={entry.tone === "error" ? "alert" : "status"}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[length:var(--type-ui)] font-medium text-theme-text-primary">{entry.title}</div>
              {entry.message ? (
                <div className="mt-0.5 whitespace-pre-wrap break-words text-[length:var(--type-chrome)] leading-relaxed text-theme-text-secondary">
                  {entry.message}
                </div>
              ) : null}
            </div>
            {entry.action ? (
              <button
                type="button"
                className="shrink-0 rounded-md border border-theme-border bg-theme-elevated px-1.5 py-0.5 text-[length:var(--type-meta)] font-medium text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                onClick={() => {
                  const action = entry.action;
                  dismiss(entry.id);
                  action?.onClick();
                }}
              >
                {entry.action.label}
              </button>
            ) : null}
            {entry.tone === "error" && entry.message ? (
              <button
                type="button"
                className="rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
                title={tr("Copy error")}
                aria-label={tr("Copy error")}
                onClick={() => {
                  copyText(`${entry.title}\n${entry.message ?? ""}`, "Error copied");
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              className="rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
              onClick={() => dismiss(entry.id)}
              aria-label={tr("Dismiss notification")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
