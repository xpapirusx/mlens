import inspector from "node:inspector";

/**
 * Large list payloads (for example a CRD with 1200+ objects and tens of MB of
 * JSON) are decoded in main and handed to the renderer in one IPC response.
 * After the response is sent, V8 can keep the freed heap pages and RSS for a
 * long time because nothing allocates enough to trigger another major GC — a
 * closed cluster then appears not to release its memory.
 *
 * A plain `global.gc()` only frees objects inside V8; the devtools protocol's
 * `HeapProfiler.collectGarbage` also asks V8 to release empty pages back to the
 * OS, which is what lowers the process RSS. The collector runs after unusually
 * large list responses and after a cluster teardown, throttled to one pending
 * tick.
 */
const RSS_THRESHOLD_BYTES = 350 * 1024 * 1024;
const FORCE_DELAY_MS = 50;
const LIST_DELAY_MS = 300;

let session: inspector.Session | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let forcePending = false;

function collectMainGarbage(): void {
  try {
    if (!session) {
      session = new inspector.Session();
      session.connect();
    }
    session.post("HeapProfiler.collectGarbage", () => undefined);
  } catch {
    // GC is a best-effort cleanup, never a reason to fail a request.
  }
}

/** Collect main-process garbage after a teardown or an unusually large response. */
export function scheduleMemoryRelease(force = false): void {
  forcePending ||= force;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const forced = forcePending;
    forcePending = false;
    if (!forced && process.memoryUsage().rss < RSS_THRESHOLD_BYTES) return;
    collectMainGarbage();
  }, force ? FORCE_DELAY_MS : LIST_DELAY_MS);
}
