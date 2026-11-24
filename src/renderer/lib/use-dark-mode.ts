import { useEffect, useState } from "react";

/**
 * Resolved dark mode of the app shell. AppShell toggles `.dark` on `<html>`
 * from the settings and the OS preference, so observing that class is the
 * single source of truth for surfaces that need a forced light/dark palette.
 */
export function useDocumentDarkMode(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return dark;
}
