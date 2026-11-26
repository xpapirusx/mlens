import {
  cloneElement,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/cn";

interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  delay?: number;
  className?: string;
  wrapperClassName?: string;
  /** Render the anchor but never show the floating content (e.g. active tab). */
  disabled?: boolean;
}

export function Tooltip({ content, children, side = "bottom", delay = 260, className, wrapperClassName, disabled = false }: TooltipProps) {
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const tooltipId = useId();
  const [position, setPosition] = useState<{ x: number; y: number; transform: string } | null>(null);

  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const place = useCallback(() => {
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect) return;
    let x: number;
    let y: number;
    let transform: string;
    switch (side) {
      case "left":
        x = rect.left - 6;
        y = rect.top + rect.height / 2;
        transform = "translate(-100%, -50%)";
        break;
      case "right":
        x = rect.right + 6;
        y = rect.top + rect.height / 2;
        transform = "translate(0, -50%)";
        break;
      case "top":
        x = Math.min(Math.max(8, rect.left + rect.width / 2), window.innerWidth - 8);
        y = rect.top - 6;
        transform = "translate(-50%, -100%)";
        break;
      default:
        x = Math.min(Math.max(8, rect.left + rect.width / 2), window.innerWidth - 8);
        y = rect.bottom + 6;
        transform = "translateX(-50%)";
    }
    setPosition({ x, y, transform });
  }, [side]);

  const show = useCallback(
    (immediate = false) => {
      if (disabled) return;
      clear();
      if (immediate) {
        place();
        return;
      }
      timer.current = window.setTimeout(place, delay);
    },
    [clear, delay, disabled, place],
  );

  const hide = useCallback(() => {
    clear();
    setPosition(null);
  }, [clear]);

  useEffect(() => () => clear(), [clear]);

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
  const trigger =
    canClone && describedBy
      ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
          "aria-describedby": describedBy,
        })
      : children;

  return (
    <>
      <span
        ref={anchor}
        className={cn("inline-flex min-w-0", wrapperClassName)}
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
            id={tooltipId}
            role="tooltip"
            aria-hidden={false}
            className={cn(
              "pointer-events-none fixed z-[120] max-w-xs break-words rounded-md border border-theme-border bg-theme-surface px-2 py-1 text-[calc(11px*var(--font-scale))] leading-snug text-theme-text-secondary shadow-theme-md [overflow-wrap:anywhere]",
              className,
            )}
            style={{
              left: position.x,
              top: position.y,
              transform: position.transform,
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
