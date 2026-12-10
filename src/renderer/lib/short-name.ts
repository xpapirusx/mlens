/**
 * Freelens' short cluster name, shared by the hotbar, catalog and sidebar so a
 * cluster always shows the same badge everywhere.
 *
 * Dashes are the preferred separator (`msk-aaa-dev-iaas` → `MAD`). Names
 * without a dash fall back to the older heuristic: whitespace, then `-`/`_`,
 * then `@`, and finally the first two characters of a single word
 * (`production` → `PR`).
 */
export function clusterShortName(name: string | undefined | null): string {
  const value = name?.trim() ?? "";
  if (!value) return "??";

  const groups = (pattern: RegExp) => value.split(pattern).filter(Boolean);
  let parts = groups(/-/);
  if (parts.length <= 1) {
    const byWhitespace = groups(/\s+/);
    if (byWhitespace.length > 1) {
      parts = byWhitespace;
    } else {
      const bySeparator = groups(/[-_]+/);
      parts = bySeparator.length > 1 ? bySeparator : groups(/@+/);
    }
  }

  const [first = "", secondGroup, thirdGroup] = parts;
  const firstChars = [...first];
  const second = secondGroup ? [...secondGroup] : firstChars.slice(1);
  const third = thirdGroup ? [...thirdGroup] : [];
  return [firstChars[0], second[0], third[0]].filter(Boolean).join("").toUpperCase();
}

/**
 * Initials that actually fit a cluster avatar of the given pixel size. The
 * full short name is up to three letters; a 24px tile only has room for two,
 * and a 16px tile for one. Used by the catalog and sidebar avatars so the
 * glyph never spills out of its tile (the hotbar computes its own count from
 * the draggable tile size).
 */
export function clusterInitials(name: string | undefined | null, size: number): string {
  const short = clusterShortName(name);
  // The catalog (24px) and sidebar header (32px) show the full three-letter
  // short name; a 20px tile only has room for two and a 16px tile for one.
  const limit = size >= 24 ? 3 : size >= 20 ? 2 : 1;
  return [...short].slice(0, limit).join("");
}
