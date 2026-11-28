import type { PodFileEntry } from "@shared/types";

/**
 * POSIX shell listing used by the Pod file browser.
 *
 * `$1` is the (absolute) directory, passed positionally so a file name can
 * never be interpreted as shell syntax. Every entry is emitted as one
 * tab-separated line:
 *
 *   type  isDirectory  base64(name)  size|mtime|mode  base64(symlink target)
 *
 * Names and link targets are base64-encoded because a filename may contain
 * tabs or newlines; the remaining fields are safe. `stat -c` covers GNU
 * coreutils and BusyBox (the two implementations found in containers); a
 * failed stat only loses size/mtime, not the entry.
 */
export const POD_LIST_SCRIPT = `
if ! command -v base64 >/dev/null 2>&1; then
  echo "base64 is not available in this container; the file browser needs shell utilities." >&2
  exit 23
fi
dir=$1
cd "$dir" 2>/dev/null || { echo "Cannot open $dir" >&2; exit 21; }
for f in .* *; do
  case "$f" in
    .|..) continue ;;
  esac
  if [ ! -e "$f" ] && [ ! -L "$f" ]; then continue; fi
  if [ -L "$f" ]; then t=l
  elif [ -d "$f" ]; then t=d
  elif [ -f "$f" ]; then t=f
  else t=o
  fi
  if [ -d "$f" ]; then d=1; else d=0; fi
  meta=$(stat -c '%s|%Y|%a' "./$f" 2>/dev/null || true)
  if [ -z "$meta" ]; then meta=$(stat -f '%z|%m|%Lp' "./$f" 2>/dev/null || true); fi
  if [ -z "$meta" ]; then meta='||'; fi
  link=''
  if [ "$t" = l ]; then link=$(readlink "./$f" 2>/dev/null || true); fi
  printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$t" "$d" "$(printf '%s' "$f" | base64 | tr -d '\\n')" "$meta" "$(printf '%s' "$link" | base64 | tr -d '\\n')"
done
`;

/** Single-file download: raw stdout is the file content (binary-safe with tty=false). */
export const POD_CAT_SCRIPT = 'exec cat "$1"';

/** Bounded read for the Monaco preview: limit (bytes) then path. */
export const POD_HEAD_SCRIPT = 'exec head -c "$1" "$2"';

/** Directory download: a tar stream on stdout, gzipped by the main process. */
export const POD_TAR_SCRIPT = 'exec tar -chf - -C "$1" "./$2"';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function decodeBase64(value: string): string {
  return Buffer.from(value, "base64").toString("utf8");
}

/** Parse the tab-separated output of `POD_LIST_SCRIPT`. */
export function parsePodFileListing(stdout: string): PodFileEntry[] {
  const entries: PodFileEntry[] = [];
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const [typeRaw, dirRaw, nameEncoded, metaRaw = "", linkEncoded = ""] = line.split("\t");
    if (!typeRaw || !nameEncoded) continue;
    const name = decodeBase64(nameEncoded);
    if (!name) continue;

    const [sizeRaw, mtimeRaw, modeRaw] = metaRaw.split("|");
    const size = Number(sizeRaw);
    const mtime = Number(mtimeRaw);
    const type: PodFileEntry["type"] =
      typeRaw === "d" ? "dir" : typeRaw === "l" ? "symlink" : typeRaw === "f" ? "file" : "other";

    entries.push({
      name,
      type,
      isDirectory: type === "dir" || dirRaw === "1",
      size: sizeRaw && Number.isFinite(size) ? size : undefined,
      modifiedAt:
        mtimeRaw && Number.isFinite(mtime) && mtime > 0 ? new Date(mtime * 1000).toISOString() : undefined,
      mode: modeRaw ? (modeRaw.startsWith("0") ? modeRaw : `0${modeRaw}`) : undefined,
      linkTarget: linkEncoded ? decodeBase64(linkEncoded) : undefined,
    });
  }
  return entries.sort(
    (left, right) =>
      Number(right.isDirectory) - Number(left.isDirectory) || collator.compare(left.name, right.name),
  );
}
