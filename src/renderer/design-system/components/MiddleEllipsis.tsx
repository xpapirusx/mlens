import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { fitMiddleEllipsis, previewMiddleEllipsis } from "../../lib/middle-ellipsis";

/**
 * `true` keeps the middle-ellipsis behaviour; `false` truncates on the right
 * with a single ellipsis. The resource table overrides this from the
 * `tableMiddleEllipsis` setting (off = right-side ellipsis by default).
 */
export const MiddleEllipsisContext = createContext(true);

/**
 * Truncate in the middle while keeping both ends: `very-long-name…a1b2c3`.
 * The suffix matters for generated names, UIDs, image digests and paths, while
 * the prefix identifies the resource. The full value stays in `title` (or the
 * surrounding Tooltip when `title` is null).
 *
 * The fitting pass is binary-searched and capped in `lib/middle-ellipsis.ts`:
 * walking a 150 KB Fleet condition message one character at a time allocated
 * gigabytes while the resource table scrolled.
 */
export function MiddleEllipsis({
  text,
  className,
  title,
}: {
  text: string;
  className?: string;
  /** `null` disables the native title (when a design-system Tooltip wraps it). */
  title?: string | null;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const middle = useContext(MiddleEllipsisContext);
  const [display, setDisplay] = useState(() => previewMiddleEllipsis(text));

  useLayoutEffect(() => {
    if (!middle) return;
    const element = ref.current;
    if (!element) return;
    let frame = 0;
    let disposed = false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) return;

    const update = () => {
      if (disposed) return;
      const width = element.clientWidth;
      if (width <= 0) return;
      const style = getComputedStyle(element);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      setDisplay(fitMiddleEllipsis(text, width, (candidate) => context.measureText(candidate).width));
    };

    const schedule = () => {
      if (disposed) return;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    };

    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    void document.fonts?.ready.then(schedule);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [text, middle]);

  return (
    <span
      ref={ref}
      data-full-text={text}
      className={cn(
        "block w-full min-w-0 overflow-hidden whitespace-nowrap",
        !middle && "truncate",
        className,
      )}
      title={title === null ? undefined : (title ?? text)}
    >
      {middle ? display : text}
    </span>
  );
}
