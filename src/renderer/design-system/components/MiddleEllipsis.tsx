import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";

/**
 * Truncate in the middle while keeping both ends: `very-long-name…a1b2c3`.
 * The suffix matters for generated names, UIDs, image digests and paths, while
 * the prefix identifies the resource. The full value stays in `title` (or the
 * surrounding Tooltip when `title` is null).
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
  const [display, setDisplay] = useState(text);

  useLayoutEffect(() => {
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
      if (!text) {
        setDisplay("");
        return;
      }
      if (context.measureText(text).width <= width) {
        setDisplay(text);
        return;
      }
      const ellipsis = "…";
      for (let keep = text.length - 1; keep >= 1; keep -= 1) {
        // Bias toward the start for names while retaining a meaningful tail
        // (hash, revision, path suffix).
        const prefixLength = Math.ceil(keep * 0.55);
        const suffixLength = keep - prefixLength;
        const candidate =
          text.slice(0, prefixLength) + ellipsis + (suffixLength > 0 ? text.slice(-suffixLength) : "");
        if (context.measureText(candidate).width <= width) {
          setDisplay(candidate);
          return;
        }
      }
      setDisplay(ellipsis);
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
  }, [text]);

  return (
    <span
      ref={ref}
      className={cn("block w-full min-w-0 overflow-hidden whitespace-nowrap", className)}
      title={title === null ? undefined : (title ?? text)}
    >
      {display}
    </span>
  );
}
