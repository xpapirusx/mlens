import fs from "node:fs";
import path from "node:path";
import { KubeConfig } from "@kubernetes/client-node";
import type { SettingsStore } from "../settings/store";

/**
 * Kubeconfig discovery for folders/files. The scanner only adds files that
 * parse as a kubeconfig with at least one context; files that disappear are
 * removed again, while paths the user added by hand are never touched.
 */

const MAX_DEPTH = 4;
const MAX_FILES = 500;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const WATCH_DEBOUNCE_MS = 600;
const POLL_INTERVAL_MS = 30_000;

const SKIP_DIRECTORIES = new Set(["node_modules", ".git", ".cache", "dist", "out"]);

/**
 * Parse result per file, keyed by path and validated by mtime and size: a
 * 30-second rescan re-parses only files that changed since the last pass.
 */
const parseCache = new Map<string, { mtimeMs: number; size: number; ok: boolean }>();
const PARSE_CACHE_LIMIT = 5_000;

export function isKubeconfigFile(file: string): boolean {
  try {
    const stat = fs.statSync(file);
    if (stat.size > MAX_FILE_BYTES) return false;
    const cached = parseCache.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.ok;
    const kc = new KubeConfig();
    let ok = false;
    try {
      kc.loadFromFile(file);
      ok = kc.getContexts().length > 0;
    } catch {
      ok = false;
    }
    if (parseCache.size >= PARSE_CACHE_LIMIT) parseCache.clear();
    parseCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, ok });
    return ok;
  } catch {
    return false;
  }
}

/** Files that cannot be kubeconfigs by name: binaries, media, code, archives. */
const NON_KUBECONFIG_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".pdf", ".zip", ".gz", ".tgz", ".tar",
  ".mp4", ".mov", ".mp3", ".exe", ".dll", ".dylib", ".so", ".o", ".a", ".wasm", ".woff", ".woff2",
  ".ttf", ".map", ".lock", ".md", ".txt", ".js", ".jsx", ".ts", ".tsx", ".css", ".html", ".log",
]);

function walk(directory: string, depth: number, found: string[]): void {
  if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (found.length >= MAX_FILES) return;
    if (entry.name.startsWith(".") || SKIP_DIRECTORIES.has(entry.name)) continue;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(target, depth + 1, found);
      continue;
    }
    if (!entry.isFile() || NON_KUBECONFIG_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    if (isKubeconfigFile(target)) found.push(target);
  }
}

/** Every usable kubeconfig under the configured roots, deduplicated. */
export function collectKubeconfigFiles(roots: string[]): string[] {
  const found = new Set<string>();
  for (const root of roots) {
    if (found.size >= MAX_FILES) break;
    const resolved = path.resolve(root.replace(/^~(?=$|\/|\\)/, process.env.HOME ?? "~"));
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      continue;
    }
    if (stat.isFile()) {
      if (isKubeconfigFile(resolved)) found.add(resolved);
    } else if (stat.isDirectory()) {
      const files: string[] = [];
      walk(resolved, 0, files);
      for (const file of files) found.add(file);
    }
  }
  return [...found].sort();
}

/**
 * Merge a scan into the catalog without dropping user-added paths:
 * - managed paths that vanished are removed;
 * - newly found paths are appended;
 * - everything else stays untouched.
 */
export function mergeSyncedKubeconfigs(
  current: string[],
  managed: string[],
  found: string[],
): { paths: string[]; managed: string[]; changed: boolean } {
  const foundSet = new Set(found);
  const withoutStale = current.filter((entry) => !managed.includes(entry) || foundSet.has(entry));
  const next = [...withoutStale];
  for (const file of found) {
    if (!next.includes(file)) next.push(file);
  }
  const nextManaged = [...found];
  const changed =
    next.length !== current.length ||
    next.some((entry, index) => entry !== current[index]) ||
    nextManaged.length !== managed.length ||
    nextManaged.some((entry, index) => entry !== managed[index]);
  return { paths: next, managed: nextManaged, changed };
}

export class KubeconfigSync {
  private watchers: fs.FSWatcher[] = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void) | null = null;
  private rootsKey = "";

  constructor(private readonly settings: SettingsStore) {}

  start(): void {
    // The first scan runs after the window is shown (see main/index.ts), so
    // the initial walk never delays the first paint.
    this.refresh();
    this.rewatch();
    this.pollTimer = setInterval(() => this.refresh(), POLL_INTERVAL_MS);
    this.unsubscribe = this.settings.onChange((next) => {
      const key = next.kubeconfigSyncPaths.join("\n");
      if (key === this.rootsKey) return;
      this.rootsKey = key;
      this.rewatch();
      this.scheduleRefresh();
    });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // already closed
      }
    }
    this.watchers = [];
  }

  /** Rescan now; safe to call repeatedly (the interval does). */
  refresh(): void {
    const settings = this.settings.get();
    const roots = settings.kubeconfigSyncPaths ?? [];
    this.rootsKey = roots.join("\n");
    if (roots.length === 0 && (settings.kubeconfigSyncManaged?.length ?? 0) === 0) return;
    const found = collectKubeconfigFiles(roots);
    const merged = mergeSyncedKubeconfigs(
      settings.kubeconfigPaths,
      settings.kubeconfigSyncManaged ?? [],
      found,
    );
    if (merged.changed) {
      this.settings.update({
        kubeconfigPaths: merged.paths,
        kubeconfigSyncManaged: merged.managed,
      });
    }
  }

  private scheduleRefresh(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.refresh();
    }, WATCH_DEBOUNCE_MS);
  }

  private rewatch(): void {
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // already closed
      }
    }
    this.watchers = [];
    const settings = this.settings.get();
    for (const root of settings.kubeconfigSyncPaths ?? []) {
      const resolved = path.resolve(root.replace(/^~(?=$|\/|\\)/, process.env.HOME ?? "~"));
      const target = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
      try {
        const watcher = fs.watch(target, { recursive: true }, () => this.scheduleRefresh());
        watcher.on("error", () => undefined);
        this.watchers.push(watcher);
      } catch {
        // Recursive watching is not available on every platform; the poller covers it.
      }
    }
  }
}
