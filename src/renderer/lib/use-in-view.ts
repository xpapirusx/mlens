import { useEffect, useRef, useState } from "react";

/**
 * Lazily starts network work for heavy surfaces (logs stream, metrics history,
 * Pod file listing) only once the surface is actually on screen. Cluster
 * workspaces and dock tabs stay mounted while hidden; without this they keep
 * connecting/fetching in the background.
 *
 * `once: true` latches after the first intersection so switching tabs does not
 * tear down a running stream.
 */
export function useInView<T extends Element>(options: {
  once?: boolean;
  rootMargin?: string;
} = {}) {
  const { once = true, rootMargin = "120px" } = options;
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    if (once && inView) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setInView(true);
        if (once) observer.disconnect();
      },
      { rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, once, rootMargin]);

  return { ref, inView };
}
