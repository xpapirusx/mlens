import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { tr } from "../../lib/i18n";

/**
 * Edge grip for a toolbar control. Widths are written straight to the DOM
 * during the drag and committed once on pointerup, so resizing the search box
 * or namespace picker never writes settings (or re-renders the table) at
 * pointer frequency. The values themselves live in settings and therefore
 * apply to every cluster.
 */
export function ToolbarResizer({
  targetRef,
  min,
  max,
  onCommit,
  onReset,
  side = "left",
  label = "Resize",
}: {
  targetRef: RefObject<HTMLElement | null>;
  min: number;
  max: number;
  onCommit: (width: number) => void;
  /** Double-click action; omit to keep the current width. */
  onReset?: () => void;
  /**
   * The toolbar group is right-aligned, so width changes move the control's
   * **left** edge; the grip has to live there for the pointer to follow the
   * edge. Dragging the left grip right narrows, left widens.
   */
  side?: "left" | "right";
  label?: string;
}) {
  const begin = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = targetRef.current;
    if (!target) return;
    const startX = event.clientX;
    const startWidth = target.getBoundingClientRect().width;
    let width = startWidth;
    let moved = false;
    const onMove = (move: PointerEvent) => {
      const delta = side === "left" ? startX - move.clientX : move.clientX - startX;
      width = Math.min(max, Math.max(min, Math.round(startWidth + delta)));
      moved = true;
      target.style.width = `${width}px`;
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      if (moved) onCommit(width);
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={tr("Drag to resize · double-click to reset")}
      className={
        side === "left"
          ? "absolute -left-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize transition-colors hover:bg-skyhook-500/30"
          : "absolute -right-[3px] top-0 z-10 h-full w-[6px] cursor-col-resize transition-colors hover:bg-skyhook-500/30"
      }
      onPointerDown={begin}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onReset?.();
      }}
    />
  );
}
