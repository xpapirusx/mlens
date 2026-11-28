import type { AppSettings } from "@shared/types";

/** Base text size of a table row; catalog and sidebar use the same base. */
export const CONTENT_TEXT_BASE = 14;

type FontSettings = Partial<Pick<AppSettings, "fontScale" | "tableTextSize" | "tableToolbarFontSize">>;

/**
 * Effective scale of a table row: the global font multiplier times the
 * "Table text size" choice. The catalog page, the resource catalog sidebar and
 * the resource-browser toolbar use the same scale, so their 14px base lines up
 * with a table row at every font scale.
 */
export function contentFontScale(settings?: FontSettings | null): number {
  const scale = settings?.fontScale ?? 1;
  const table = settings?.tableTextSize ?? CONTENT_TEXT_BASE;
  return scale * (table / CONTENT_TEXT_BASE);
}

/**
 * Toolbar scale: the content scale adjusted by "Table toolbar font size".
 * 14 keeps the toolbar identical to the table; other values grow or shrink it
 * relative to the table, which is what the setting has always meant.
 */
export function toolbarFontScale(settings?: FontSettings | null): number {
  const toolbar = settings?.tableToolbarFontSize ?? CONTENT_TEXT_BASE;
  return contentFontScale(settings) * (toolbar / CONTENT_TEXT_BASE);
}
