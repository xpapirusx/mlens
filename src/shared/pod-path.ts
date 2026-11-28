/**
 * Path helpers shared by the Pod file browser UI and the main process.
 *
 * Kubernetes container paths are always POSIX, even when the desktop runs on
 * Windows, so these deliberately avoid `node:path`.
 */

/**
 * Collapse `.`/`..` and duplicate slashes, keep a leading `/`, and never
 * resolve above the container root. Trailing spaces are legal in a file name,
 * so the path is not trimmed.
 */
export function normalizePodPath(input: string): string {
  const raw = input ?? "";
  const absolute = raw.startsWith("/") ? raw : `/${raw}`;
  const parts: string[] = [];
  for (const part of absolute.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return parts.length ? `/${parts.join("/")}` : "/";
}

/** Join a directory and one entry name into an absolute container path. */
export function podChildPath(directory: string, name: string): string {
  const base = normalizePodPath(directory);
  return base === "/" ? `/${name}` : `${base}/${name}`;
}
