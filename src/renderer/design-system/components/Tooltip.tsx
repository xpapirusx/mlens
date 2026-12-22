import {
  cloneElement,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/cn";
import { translate, useLanguage } from "../../lib/i18n";
import { clipTooltipText } from "../../lib/text";

export type TooltipSide = "top" | "bottom" | "left" | "right";

interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  /** First choice; the tooltip flips/clamps when the viewport has no room. */
  side?: TooltipSide;
  /** Ordered fallbacks after `side`. Defaults to the opposite side. */
  preferred?: TooltipSide[];
  delay?: number;
  className?: string;
  wrapperClassName?: string;
  /** Inline styles for the anchor wrapper (flex sizing for bars/segments). */
  wrapperStyle?: CSSProperties;
  /** Render the anchor but never show the floating content (e.g. active tab). */
  disabled?: boolean;
  /** Called when the floating panel appears/disappears (lazy content loading). */
  onOpenChange?: (open: boolean) => void;
}

interface Position {
  left: number;
  top: number;
  side: TooltipSide;
}

const MARGIN = 8;
const GAP = 6;
const ESTIMATED_WIDTH = 200;
const ESTIMATED_HEIGHT = 36;

// Moving straight from one tooltip to the next should not pay the full delay
// again: after a tooltip closes, a new one opens warm (60ms) for a short
// window, otherwise the normal delay applies. Shared across every Tooltip.
const WARM_WINDOW_MS = 400;
const WARM_DELAY_MS = 60;
let lastTooltipHiddenAt = 0;

const OPPOSITE: Record<TooltipSide, TooltipSide> = {
  top: "bottom",
  bottom: "top",
  left: "right",
  right: "left",
};

function placeOnSide(
  anchor: DOMRect,
  width: number,
  height: number,
  side: TooltipSide,
): { left: number; top: number; fits: boolean } {
  let left: number;
  let top: number;
  switch (side) {
    case "top":
      left = anchor.left + anchor.width / 2 - width / 2;
      top = anchor.top - height - GAP;
      break;
    case "left":
      left = anchor.left - width - GAP;
      top = anchor.top + anchor.height / 2 - height / 2;
      break;
    case "right":
      left = anchor.right + GAP;
      top = anchor.top + anchor.height / 2 - height / 2;
      break;
    default:
      left = anchor.left + anchor.width / 2 - width / 2;
      top = anchor.bottom + GAP;
  }
  const clampedLeft = Math.min(Math.max(MARGIN, left), window.innerWidth - width - MARGIN);
  const clampedTop = Math.min(Math.max(MARGIN, top), window.innerHeight - height - MARGIN);
  return {
    left: clampedLeft,
    top: clampedTop,
    fits:
      left >= MARGIN &&
      left + width <= window.innerWidth - MARGIN &&
      top >= MARGIN &&
      top + height <= window.innerHeight - MARGIN,
  };
}

export function Tooltip({
  content,
  children,
  side = "bottom",
  preferred,
  delay = 260,
  className,
  wrapperClassName,
  wrapperStyle,
  disabled = false,
  onOpenChange,
}: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const tooltipId = useId();
  const [position, setPosition] = useState<Position | null>(null);
  const language = useLanguage();
  const openChangeRef = useRef(onOpenChange);
  openChangeRef.current = onOpenChange;
  const isOpen = position !== null;

  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const place = useCallback(() => {
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect) return;
    const width = panel.current?.offsetWidth || ESTIMATED_WIDTH;
    const height = panel.current?.offsetHeight || ESTIMATED_HEIGHT;
    const order = [...new Set([side, ...(preferred ?? []), OPPOSITE[side]])];
    let chosen: { left: number; top: number; side: TooltipSide } | null = null;
    for (const candidate of order) {
      const placed = placeOnSide(rect, width, height, candidate);
      if (placed.fits) {
        chosen = { ...placed, side: candidate };
        break;
      }
    }
    if (!chosen) {
      const fallback = placeOnSide(rect, width, height, side);
      chosen = { ...fallback, side };
    }
    setPosition((current) =>
      current &&
      current.left === chosen!.left &&
      current.top === chosen!.top &&
      current.side === chosen!.side
        ? current
        : chosen!,
    );
  }, [preferred, side]);

  const show = useCallback(
    (immediate = false) => {
      if (disabled) return;
      clear();
      if (immediate) {
        place();
        return;
      }
      const warm = performance.now() - lastTooltipHiddenAt < WARM_WINDOW_MS;
      timer.current = window.setTimeout(place, warm ? Math.min(WARM_DELAY_MS, delay) : delay);
    },
    [clear, delay, disabled, place],
  );

  const hide = useCallback(() => {
    clear();
    lastTooltipHiddenAt = performance.now();
    setPosition(null);
  }, [clear]);

  useEffect(() => () => clear(), [clear]);

  // Notify once per open/close transition; consumers use this to fetch content
  // lazily instead of loading every row's details with the table.
  useEffect(() => {
    openChangeRef.current?.(isOpen);
  }, [isOpen]);

  // The first pass uses estimates; remeasure once the panel is in the DOM and
  // flip/clamp to the real size. The panel is a manual popover: showing it puts
  // the tooltip in the top layer, so it paints above dialogs, the dock and
  // fullscreen surfaces without a z-index race. A browser without the Popover
  // API simply renders the portal as before.
  useLayoutEffect(() => {
    if (!position) return;
    const element = panel.current;
    if (element) {
      try {
        if (!element.matches(":popover-open")) element.showPopover();
      } catch {
        // Popover API unavailable or the node is not connected yet.
      }
    }
    place();
    // `content` can change the panel height while open.
  }, [position, content, place]);

  useEffect(() => {
    if (!position) return;
    window.addEventListener("resize", hide);
    return () => window.removeEventListener("resize", hide);
  }, [position, hide]);

  // Link the visible tooltip to its trigger for screen readers. The existing
  // aria-describedby (if any) is preserved; the id is only added while the
  // tooltip is actually rendered, so no dangling references remain.
  const existingDescription = isValidElement(children)
    ? (children as ReactElement<{ "aria-describedby"?: string }>).props["aria-describedby"]
    : undefined;
  const describedBy = [existingDescription, position ? tooltipId : undefined]
    .filter(Boolean)
    .join(" ");
  const canClone = isValidElement(children) && children.type !== Fragment;
  const trigger = canClone
    ? describedBy
      ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
          "aria-describedby": describedBy,
        })
      : children
    : <span aria-describedby={describedBy || undefined}>{children}</span>;

  return (
    <>
      <span
        ref={anchor}
        className={cn("inline-flex min-w-0", wrapperClassName)}
        style={wrapperStyle}
        onMouseEnter={() => show()}
        onMouseLeave={hide}
        onMouseDown={hide}
        // Keyboard users get the same explanation: focus shows it immediately,
        // blur/Escape hides it. Pointer clicks keep the tooltip closed (the
        // focus ring still appears; `:focus-visible` distinguishes the input).
        onFocus={(event) => {
          if ((event.target as HTMLElement).matches?.(":focus-visible")) show(true);
        }}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === "Escape" && position) {
            event.stopPropagation();
            hide();
          }
        }}
      >
        {trigger}
      </span>
      {position &&
        createPortal(
          <div
            ref={panel}
            id={tooltipId}
            role="tooltip"
            aria-hidden={false}
            popover="manual"
            className={cn(
              "motion-tooltip pointer-events-none fixed z-[var(--z-tooltip)] max-w-xs overflow-visible break-words rounded-md border border-theme-border bg-theme-surface px-2 py-1 text-[length:var(--type-chrome)] leading-snug text-theme-text-secondary shadow-theme-md [overflow-wrap:anywhere]",
              className,
            )}
            // A popover is centred by the UA (inset 0 + margin auto); clear both
            // before applying the measured coordinates.
            style={{ inset: "auto", margin: 0, left: position.left, top: position.top }}
          >
            {typeof content === "string"
              ? clipTooltipText(translate(language, content))
              : content}
          </div>,
          document.body,
        )}
    </>
  );
}
