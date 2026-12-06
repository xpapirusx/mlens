import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Temp directories mLens owns. Both are created per operation and removed in a
 * `finally`, but a crash or a force-quit leaves them behind; the quit sweep
 * removes this process's directories and stale leftovers from earlier runs.
 *
 * Kubeconfig sources are **not** temp files: a pasted kubeconfig is written to
 * `<userData>/kubeconfigs/imported-*.yaml` and stays part of the catalog. The
 * sweep only scans `os.tmpdir()`, never userData or `~/.kube`.
 */
const TEMP_PREFIXES = ["mlens-helm-", "mlens-pod-files-"] as const;

const active = new Set<string>();

export function createMlensTempDir(prefix: (typeof TEMP_PREFIXES)[number]): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  active.add(directory);
  return directory;
}

export function releaseMlensTempDir(directory: string): void {
  active.delete(directory);
  fs.rmSync(directory, { recursive: true, force: true });
}

/**
 * Removes directories this process still holds plus `mlens-*` leftovers from
 * crashed runs. A one-hour age guard keeps a concurrently running debug or
 * e2e instance (different user-data-dir) from losing a download in progress.
 */
export function cleanupMlensTempDirs(staleAfterMs = 60 * 60_000): void {
  for (const directory of active) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  active.clear();

  let entries: string[];
  try {
    entries = fs.readdirSync(os.tmpdir());
  } catch {
    return;
  }
  for (const name of entries) {
    if (!TEMP_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
    const directory = path.join(os.tmpdir(), name);
    try {
      const stat = fs.statSync(directory);
      if (!stat.isDirectory()) continue;
      if (Date.now() - stat.mtimeMs < staleAfterMs) continue;
      fs.rmSync(directory, { recursive: true, force: true });
    } catch {
      // Best effort: a directory another process holds is left alone.
    }
  }
}
