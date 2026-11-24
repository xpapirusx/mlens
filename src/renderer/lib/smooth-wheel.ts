import { useEffect } from "react";

interface SmoothScrollState {
  targetTop: number;
  targetLeft: number;
  frame: number;
  /** Position our last animation frame wrote; a mismatch means an external scroll. */
  writtenTop: number;
  writtenLeft: number;
}

const states = new WeakMap<HTMLElement, SmoothScrollState>();

function maxScroll(value: number, viewport: number): number {
  return Math.max(0, value - viewport);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isScrollContainer(style: CSSStyleDeclaration, axis: "x" | "y"): boolean {
  const overflow = axis === "y" ? style.overflowY : style.overflowX;
  return overflow === "auto" || overflow === "scroll" || overflow === "overlay";
}

/**
 * Nearest ancestor that can actually consume this wheel delta. Boundaries are
 * checked so a list at its end still lets the surrounding panel scroll.
 */
function findScrollTarget(start: Element | null, dx: number, dy: number): HTMLElement | null {
  let element: HTMLElement | null = start instanceof HTMLElement ? start : start?.parentElement ?? null;
  const vertical = Math.abs(dy) >= Math.abs(dx);
  while (element && element !== document.body && element !== document.documentElement) {
    const style = window.getComputedStyle(element);
    if (vertical && dy !== 0 && isScrollContainer(style, "y") && style.scrollBehavior !== "smooth") {
      const max = maxScroll(element.scrollHeight, element.clientHeight);
      if ((dy > 0 && element.scrollTop < max - 0.5) || (dy < 0 && element.scrollTop > 0.5)) return element;
    }
    if (!vertical && dx !== 0 && isScrollContainer(style, "x") && style.scrollBehavior !== "smooth") {
      const max = maxScroll(element.scrollWidth, element.clientWidth);
      if ((dx > 0 && element.scrollLeft < max - 0.5) || (dx < 0 && element.scrollLeft > 0.5)) return element;
    }
    element = element.parentElement;
  }
  return null;
}

/** Nearest scrollable ancestor, even when it is already at the requested edge. */
function findScrollContainer(start: Element | null): HTMLElement | null {
  let element: HTMLElement | null = start instanceof HTMLElement ? start : start?.parentElement ?? null;
  while (element && element !== document.body && element !== document.documentElement) {
    const style = window.getComputedStyle(element);
    if (
      (isScrollContainer(style, "y") && element.scrollHeight > element.clientHeight + 1) ||
      (isScrollContainer(style, "x") && element.scrollWidth > element.clientWidth + 1)
    ) {
      return element;
    }
    element = element.parentElement;
  }
  return null;
}

function normalizeWheel(event: WheelEvent, target: HTMLElement): { dx: number; dy: number } {
  // Chrome reports mouse wheels as ~100px pixel deltas; Firefox uses lines.
  const unit =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? target.clientHeight
        : 1;
  let dx = event.deltaX * unit;
  let dy = event.deltaY * unit;
  // Shift+wheel is horizontal scrolling on most desktop setups.
  if (event.shiftKey && dx === 0) {
    dx = dy;
    dy = 0;
  }
  return { dx, dy };
}

function isMouseWheel(event: WheelEvent): boolean {
  if (event.ctrlKey) return false; // pinch zoom / browser zoom
  // A trackpad on macOS sends many small pixel deltas; a classic wheel sends
  // ~40–120px (or line/page deltas). Leave the trackpad entirely native.
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true;
  return Math.max(Math.abs(event.deltaX), Math.abs(event.deltaY)) >= 36;
}

function animate(element: HTMLElement, state: SmoothScrollState, active: Set<HTMLElement>): void {
  const step = () => {
    if (!element.isConnected) {
      state.frame = 0;
      active.delete(element);
      return;
    }
    const top = element.scrollTop;
    const left = element.scrollLeft;
    // Something else moved the scroller (native residual event, scrollbar drag,
    // virtualizer correction). Rebase instead of pulling it back to a stale
    // target — that was the visible 1–2 notch rollback at the end of a gesture.
    if (Math.abs(top - state.writtenTop) > 1.5 || Math.abs(left - state.writtenLeft) > 1.5) {
      state.targetTop = top;
      state.targetLeft = left;
      state.writtenTop = top;
      state.writtenLeft = left;
      state.frame = 0;
      active.delete(element);
      return;
    }
    const dy = state.targetTop - top;
    const dx = state.targetLeft - left;
    if (Math.abs(dy) < 0.5 && Math.abs(dx) < 0.5) {
      element.scrollTop = state.targetTop;
      element.scrollLeft = state.targetLeft;
      state.writtenTop = element.scrollTop;
      state.writtenLeft = element.scrollLeft;
      state.frame = 0;
      active.delete(element);
      return;
    }
    // Ease one wheel click over a few frames instead of jumping the full delta.
    if (Math.abs(dy) >= 0.5) element.scrollTop = top + dy * 0.16;
    if (Math.abs(dx) >= 0.5) element.scrollLeft = left + dx * 0.16;
    state.writtenTop = element.scrollTop;
    state.writtenLeft = element.scrollLeft;
    state.frame = window.requestAnimationFrame(step);
  };
  state.frame = window.requestAnimationFrame(step);
}

/**
 * Mouse-wheel smoothing. Trackpads keep the browser's native inertia; this only
 * takes over clear wheel clicks and is off by default (`settings.smoothMouseWheel`).
 * Monaco and the terminal keep their own scrolling.
 */
export function useSmoothWheelScroll(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const active = new Set<HTMLElement>();
    let gestureUntil = 0;

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return; // pinch zoom / browser zoom
      const now = performance.now();
      const wheelLike = isMouseWheel(event) || now < gestureUntil;
      if (!wheelLike) return;
      // A wheel notch can arrive as one 100px event followed by small residual
      // events. Keep consuming the whole gesture so native scroll never advances
      // the scroller behind the animation (which caused the 1–2 notch rollback).
      if (isMouseWheel(event)) gestureUntil = now + 200;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".monaco-editor, .xterm, [data-no-smooth-wheel]")) return;

      const shiftHorizontal = event.shiftKey && event.deltaX === 0;
      const element = findScrollTarget(
        target,
        shiftHorizontal ? event.deltaY : event.deltaX,
        shiftHorizontal ? 0 : event.deltaY,
      );
      if (!element) {
        // At a hard edge the wheel would hit the browser's rubber-band/native
        // scroll and settle back a notch. Consume it when the pointer is over a
        // real scroll container; there is nothing left to scroll.
        if (findScrollContainer(target)) event.preventDefault();
        return;
      }
      const { dx, dy } = normalizeWheel(event, element);
      if (dx === 0 && dy === 0) return;

      event.preventDefault();
      let state = states.get(element);
      const starting = !state || state.frame === 0;
      if (!state) {
        state = {
          targetTop: element.scrollTop,
          targetLeft: element.scrollLeft,
          frame: 0,
          writtenTop: element.scrollTop,
          writtenLeft: element.scrollLeft,
        };
        states.set(element, state);
      }
      if (starting) {
        // No animation running: start from the real position (the user may have
        // scrolled with the scrollbar or keyboard since the last wheel click).
        state.targetTop = element.scrollTop;
        state.targetLeft = element.scrollLeft;
        state.writtenTop = element.scrollTop;
        state.writtenLeft = element.scrollLeft;
      }
      state.targetTop = clamp(
        state.targetTop + dy,
        0,
        maxScroll(element.scrollHeight, element.clientHeight),
      );
      state.targetLeft = clamp(
        state.targetLeft + dx,
        0,
        maxScroll(element.scrollWidth, element.clientWidth),
      );
      if (starting) {
        active.add(element);
        animate(element, state, active);
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("wheel", onWheel, true);
      gestureUntil = 0;
      for (const element of active) {
        const state = states.get(element);
        if (state?.frame) window.cancelAnimationFrame(state.frame);
        if (state) state.frame = 0;
      }
      active.clear();
    };
  }, [enabled]);
}
