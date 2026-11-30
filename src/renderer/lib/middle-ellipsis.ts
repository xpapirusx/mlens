/**
 * One line never fits more than this many characters at any supported font
 * size. The cap is what keeps a 150 KB Fleet status message from turning the
 * truncation pass into an O(n²) allocation storm while the table scrolls.
 */
export const MAX_ELLIPSIS_MEASURE_CHARS = 2_048;

/** Cheap first paint: never insert a huge text node before the layout pass. */
export function previewMiddleEllipsis(text: string): string {
  return text.length > 512 ? `${text.slice(0, 512)}…` : text;
}

/**
 * Longest middle ellipsis (`prefix…suffix`) that fits `width`. `measure` is the
 * canvas measurement of a candidate. Width grows monotonically with the kept
 * character count, so this binary-searches instead of walking every length.
 * Only the first `MAX_ELLIPSIS_MEASURE_CHARS` characters are ever considered.
 */
export function fitMiddleEllipsis(
  text: string,
  width: number,
  measure: (candidate: string) => number,
  ellipsis = "…",
): string {
  if (!text) return "";
  const measurable = Math.min(text.length, MAX_ELLIPSIS_MEASURE_CHARS);
  if (measurable === text.length && measure(text) <= width) return text;
  let low = 1;
  let high = measurable;
  let best = "";
  while (low <= high) {
    const keep = (low + high) >> 1;
    const prefixLength = Math.ceil(keep * 0.55);
    const suffixLength = keep - prefixLength;
    const candidate =
      text.slice(0, prefixLength) + ellipsis + (suffixLength > 0 ? text.slice(-suffixLength) : "");
    if (measure(candidate) <= width) {
      best = candidate;
      low = keep + 1;
    } else {
      high = keep - 1;
    }
  }
  return best || ellipsis;
}
