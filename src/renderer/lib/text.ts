/** Tooltips never grow wider/taller than half the screen because of one value. */
export const TOOLTIP_TEXT_LIMIT = 400;

/**
 * Clamp a single value shown in a hover card. CR status messages and condition
 * details routinely run to thousands of characters; the full text stays in the
 * Details pane.
 */
export function clipTooltipText(text: string, limit = TOOLTIP_TEXT_LIMIT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trimEnd()}…`;
}
