import { useEffect, useRef, useState } from "react";

/**
 * A tiny stack of the layers currently drawn above the workspace (modals,
 * menus, popovers, the command palette). Global keyboard handlers consult it so
 * Escape closes only the top layer and ⌘N/⌘W/… never reach the workspace while
 * a dialog is open. The stack is ordered by registration time, which is also
 * the visual order: a layer that opens later sits on top.
 */
const layers: string[] = [];
let sequence = 0;

export function hasOverlay(): boolean {
  return layers.length > 0;
}

export function isTopOverlay(id: string | null): boolean {
  return Boolean(id) && layers[layers.length - 1] === id;
}

/** Registers this component as an overlay while `active` is true. */
export function useOverlayLayer(active: boolean): string {
  const [id] = useState(() => {
    sequence += 1;
    return `overlay-${sequence}`;
  });

  useEffect(() => {
    if (!active) return;
    layers.push(id);
    return () => {
      const index = layers.lastIndexOf(id);
      if (index >= 0) layers.splice(index, 1);
    };
  }, [active, id]);

  return id;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[role="menuitem"]:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/** Visible, enabled focus targets inside a container. */
export function focusableWithin(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      element.getClientRects().length > 0 &&
      element.getAttribute("aria-hidden") !== "true" &&
      !element.closest('[aria-hidden="true"]'),
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return (
    element.tagName === "INPUT" ||
    element.tagName === "TEXTAREA" ||
    element.tagName === "SELECT" ||
    element.isContentEditable
  );
}

function restoreFocus(element: HTMLElement | null): void {
  if (element?.isConnected) element.focus();
}

/**
 * Modal keyboard contract: focus moves into the dialog, Tab cycles inside it,
 * Escape closes only this layer, and focus returns to the element that opened
 * it. Call this together with a `tabIndex={-1}` on the dialog container.
 */
export function useModalLayer(
  active: boolean,
  container: { current: HTMLElement | null },
  onEscape: () => void,
): string {
  const id = useOverlayLayer(active);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasActive = useRef(false);

  // Capture during the render that opens the layer: an `autoFocus` child has
  // not run yet, so `document.activeElement` is still the trigger.
  if (active && !wasActive.current) {
    const current = document.activeElement;
    restoreRef.current =
      current instanceof HTMLElement && current !== document.body && current !== document.documentElement
        ? current
        : null;
  }
  wasActive.current = active;

  useEffect(() => {
    if (!active) return;
    const root = container.current;
    // React's autoFocus/autoFocus-like focus in a child wins; otherwise put the
    // focus on the dialog itself so screen readers announce the new layer.
    if (root && !root.contains(document.activeElement)) root.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (!isTopOverlay(id)) return;
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      if (!isTopOverlay(id)) return;
      const items = focusableWithin(root);
      if (!root) return;
      if (items.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const activeElement = document.activeElement;
      if (!root.contains(activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (activeElement === first || activeElement === root)) {
        event.preventDefault();
        last.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const restore = restoreRef.current;
      restoreRef.current = null;
      restoreFocus(restore);
    };
  }, [active, id, container]);

  return id;
}

/**
 * Menu keyboard contract: focus the first item, Arrow/Home/End walk the items,
 * type-ahead jumps by first letter, Escape closes only this layer, Tab closes
 * the menu and returns focus to the trigger.
 */
export function useMenuLayer(
  active: boolean,
  panel: { current: HTMLElement | null },
  onClose: () => void,
): string {
  const id = useOverlayLayer(active);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasActive = useRef(false);

  // Capture the trigger before an autoFocus search field inside the panel
  // takes focus (the namespace scope menu has one).
  if (active && !wasActive.current) {
    const current = document.activeElement;
    restoreRef.current =
      current instanceof HTMLElement && current !== document.body && current !== document.documentElement
        ? current
        : null;
  }
  wasActive.current = active;

  useEffect(() => {
    if (!active) return;
    const root = panel.current;
    const initial = focusableWithin(root);
    if (initial.length > 0) initial[0].focus();
    else root?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (!isTopOverlay(id)) return;
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (!root) return;
      if (!isTopOverlay(id)) return;
      if (event.key === "Tab") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      // Search fields inside menus (namespace scope, filters) keep their own
      // arrow/typing behaviour; only Escape belongs to the menu.
      if (isTypingTarget(event.target)) return;
      const items = focusableWithin(root);
      if (items.length === 0) return;
      const current = document.activeElement instanceof HTMLElement ? items.indexOf(document.activeElement) : -1;
      const moveTo = (index: number) => {
        event.preventDefault();
        items[(index + items.length) % items.length].focus();
      };
      if (event.key === "ArrowDown") moveTo(current < 0 ? 0 : current + 1);
      else if (event.key === "ArrowUp") moveTo(current < 0 ? items.length - 1 : current - 1);
      else if (event.key === "Home") moveTo(0);
      else if (event.key === "End") moveTo(items.length - 1);
      else if (
        event.key.length === 1 &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        const letter = event.key.toLowerCase();
        const start = current < 0 ? 0 : current + 1;
        const ordered = [...items.slice(start), ...items.slice(0, start)];
        const match = ordered.find((item) => (item.textContent ?? "").trim().toLowerCase().startsWith(letter));
        if (match) {
          event.preventDefault();
          match.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const restore = restoreRef.current;
      restoreRef.current = null;
      restoreFocus(restore);
    };
  }, [active, id, panel]);

  return id;
}
