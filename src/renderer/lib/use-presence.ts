import { useEffect, useState } from "react";

/**
 * Keep an overlay mounted for its exit animation. `closing` is derived from
 * the logical open flag, so the first close frame already carries the exit
 * class; `mounted` is when the portal may render at all. Reduced-motion users
 * dispose immediately at logical close.
 */
export function useAnimatedPresence(open: boolean, exitMs: number) {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, reduced ? 0 : exitMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs]);

  return { mounted, closing: mounted && !open };
}
