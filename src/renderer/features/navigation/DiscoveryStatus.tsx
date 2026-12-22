import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  CircleExclamationPoint,
  Copy,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "../../lib/cn";
import { copyText } from "../../lib/clipboard";
import { isTopOverlay, useOverlayLayer } from "../../lib/overlay";
import { useAnimatedPresence } from "../../lib/use-presence";
import { Button } from "../../design-system/components/Button";
import { Tooltip } from "../../design-system/components/Tooltip";
import { tr } from "../../lib/i18n";

const TEXT_SIZES = [
  "text-[length:var(--type-meta)]",
  "text-[length:var(--type-chrome)]",
  "text-[length:var(--type-ui)]",
  "text-[length:var(--type-body)]",
] as const;

/**
 * Compact discovery state in the cluster header, next to the Kubernetes
 * version. Running discovery is a spinning icon plus its live percentage;
 * partial/failed discovery is an exclamation icon whose hover/click popover
 * lists the failing requests and offers smaller/larger text, copy and retry.
 */
export function DiscoveryStatus({
  discovering,
  percent,
  error,
  warnings,
  onRetry,
}: {
  discovering: boolean;
  percent?: number;
  error?: string | null;
  warnings: string[];
  onRetry: () => void;
}) {
  if (discovering) {
    const label =
      percent !== undefined
        ? `Discovering API resources… ${percent}%`
        : "Discovering API resources…";
    return (
      <Tooltip side="bottom" content={label}>
        <span
          role="status"
          aria-live="polite"
          aria-label={label}
          className="inline-flex shrink-0 items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary"
        >
          <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin text-accent-text" />
          {percent !== undefined ? (
            <span className="font-mono tabular-nums text-[length:var(--type-meta)]">{percent}%</span>
          ) : null}
        </span>
      </Tooltip>
    );
  }

  if (!error && warnings.length === 0) return null;

  return <DiscoveryAlert error={error} warnings={warnings} onRetry={onRetry} />;
}

function DiscoveryAlert({
  error,
  warnings,
  onRetry,
}: {
  error?: string | null;
  warnings: string[];
  onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [fontLevel, setFontLevel] = useState(1);
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const copyTimer = useRef<number | undefined>(undefined);
  const openRef = useRef(open);
  const pinnedRef = useRef(pinned);
  openRef.current = open;
  pinnedRef.current = pinned;
  const panelId = useId();
  const { mounted, closing } = useAnimatedPresence(open, 100);
  const layerId = useOverlayLayer(open);

  const failing = Boolean(error);
  const title = failing ? "API discovery failed" : "API discovery is partial";
  const summary = failing
    ? "Some API kinds may be missing."
    : `${warnings.length} API discovery request${warnings.length === 1 ? "" : "s"} failed; some kinds may be missing.`;
  const detailText = failing
    ? `API discovery failed\n${error ?? ""}`
    : `API discovery is partial\n${summary}\n${warnings.join("\n")}`;

  const clearTimers = useCallback(() => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
    openTimer.current = undefined;
    closeTimer.current = undefined;
  }, []);

  const close = useCallback(
    (restoreFocus = false) => {
      clearTimers();
      setOpen(false);
      setPinned(false);
      if (restoreFocus) {
        window.requestAnimationFrame(() => anchorRef.current?.focus());
      }
    },
    [clearTimers],
  );

  useEffect(
    () => () => {
      window.clearTimeout(openTimer.current);
      window.clearTimeout(closeTimer.current);
      window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const scheduleOpen = () => {
    if (openRef.current) {
      window.clearTimeout(closeTimer.current);
      return;
    }
    clearTimers();
    openTimer.current = window.setTimeout(() => {
      if (!openRef.current) setOpen(true);
    }, 140);
  };

  const scheduleClose = () => {
    window.clearTimeout(openTimer.current);
    if (pinnedRef.current) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => {
      if (!pinnedRef.current) {
        setOpen(false);
      }
    }, 180);
  };

  const place = useCallback(() => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const width = panelRef.current?.offsetWidth ?? 340;
    const height = panelRef.current?.offsetHeight ?? 220;
    const left = Math.min(Math.max(8, anchor.left), Math.max(8, window.innerWidth - width - 8));
    let top = anchor.bottom + 6;
    if (top + height > window.innerHeight - 8) {
      const above = anchor.top - height - 6;
      top = above >= 8 ? above : Math.max(8, window.innerHeight - height - 8);
    }
    setPosition((current) =>
      current && current.left === left && current.top === top ? current : { left, top },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open && !mounted) return;
    place();
  }, [open, mounted, fontLevel, error, warnings, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    };
    const onResize = () => close();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (!isTopOverlay(layerId)) return;
      event.preventDefault();
      event.stopPropagation();
      const focusInPanel = panelRef.current?.contains(document.activeElement) ?? false;
      close(focusInPanel);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, layerId, close]);

  const copy = () => {
    copyText(detailText, "Discovery details copied");
    setCopied(true);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const focusFirstInPanel = () => {
    const first = panelRef.current?.querySelector<HTMLElement>("button:not([disabled])");
    if (first) {
      first.focus();
      return true;
    }
    return false;
  };

  const onAnchorKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown" || (event.key === "Tab" && !event.shiftKey)) {
      if (focusFirstInPanel()) event.preventDefault();
    } else if (event.key === "Tab" && event.shiftKey) {
      close();
    }
  };

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusables = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [],
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      anchorRef.current?.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      anchorRef.current?.focus();
    }
  };

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        aria-label={`${title} — ${summary} Click for details`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={cn(
          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors duration-[var(--duration-hover)] ease-linear focus-ring",
          failing
            ? "text-status-error hover:bg-status-error-bg"
            : "text-status-warning hover:bg-status-warning-bg",
        )}
        onMouseEnter={scheduleOpen}
        onMouseLeave={scheduleClose}
        onClick={() => {
          if (open && pinned) {
            close();
            return;
          }
          clearTimers();
          setOpen(true);
          setPinned(true);
        }}
        onFocus={(event) => {
          if ((event.target as HTMLElement).matches?.(":focus-visible")) {
            clearTimers();
            setOpen(true);
            setPinned(true);
          }
        }}
        onKeyDown={onAnchorKeyDown}
      >
        <CircleExclamationPoint className="h-3 w-3" aria-hidden="true" />
      </button>
      {open || mounted
        ? createPortal(
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label={`${title} details`}
              tabIndex={-1}
              aria-hidden={closing || undefined}
              className={cn(
                "menu-surface fixed z-[var(--z-dropdown)] w-[340px] max-w-[calc(100vw-16px)] overflow-hidden outline-none",
                closing ? "motion-menu-out pointer-events-none" : "motion-menu",
              )}
              style={{ left: position?.left ?? -9999, top: position?.top ?? -9999 }}
              onMouseEnter={() => {
                window.clearTimeout(closeTimer.current);
                window.clearTimeout(openTimer.current);
              }}
              onMouseLeave={scheduleClose}
              onKeyDown={onPanelKeyDown}
            >
              <div className="flex items-start gap-2 px-3 pb-2 pt-2.5">
                <CircleExclamationPoint
                  className={cn(
                    "mt-0.5 h-4 w-4 shrink-0",
                    failing ? "text-status-error" : "text-status-warning",
                  )}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "text-[length:var(--type-ui)] font-semibold",
                      failing ? "text-status-error" : "text-status-warning",
                    )}
                  >
                    {title}
                  </div>
                  <div className="mt-0.5 text-[length:var(--type-chrome)] leading-snug text-theme-text-secondary">
                    {summary}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0"
                  aria-label={tr("Close discovery details")}
                  onClick={() => close(true)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="px-3 pb-2">
                <div
                  className={cn(
                    "max-h-44 select-text overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-theme-border bg-theme-elevated p-2 font-mono leading-relaxed text-theme-text-primary",
                    TEXT_SIZES[fontLevel],
                  )}
                >
                  {failing ? (
                    error
                  ) : (
                    <ul className="space-y-1">
                      {warnings.map((warning, index) => (
                        <li key={`${index}-${warning}`} className="break-words">
                          {warning}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 border-t border-theme-border bg-theme-base/60 px-3 py-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label={tr("Decrease text size")}
                  title={tr("Smaller text")}
                  disabled={fontLevel === 0}
                  onClick={() => setFontLevel((level) => Math.max(0, level - 1))}
                >
                  <Minus className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  aria-label={tr("Increase text size")}
                  title={tr("Larger text")}
                  disabled={fontLevel === TEXT_SIZES.length - 1}
                  onClick={() => setFontLevel((level) => Math.min(TEXT_SIZES.length - 1, level + 1))}
                >
                  <Plus className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-6"
                  icon={
                    copied ? (
                      <Check className="h-3 w-3 text-status-success" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )
                  }
                  onClick={copy}
                >
                  {copied ? "Copied" : "Copy"}
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="ml-auto h-6"
                  icon={<RefreshCw className="h-3 w-3" />}
                  onClick={() => {
                    close();
                    onRetry();
                  }}
                >
                  {tr("Retry")}
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
