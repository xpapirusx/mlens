import { useEffect, useState } from "react";

/**
 * `navigator.onLine` as reactive state. Electron (Chromium) fires `online` and
 * `offline` on the window when the OS network interface changes or the machine
 * wakes up, which is the signal every poller uses to stop hammering a dead
 * network and to refetch once it is back.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

/**
 * Guard for a polling tick. A hidden window and a machine with no network need
 * no requests: a list/detail poll while offline only produces a timeout per
 * tick and, with an exec credential plugin, a spawned process per attempt.
 */
export function pollAllowed(): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  if (typeof document !== "undefined" && document.hidden) return false;
  return true;
}
