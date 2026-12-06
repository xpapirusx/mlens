/**
 * Stable ids for the Details pane sections and the tabs a user may hide per
 * kind. Shared by main (settings validation) and the renderer.
 */
export const DETAIL_SECTION_IDS = [
  "metadata",
  "labels",
  "annotations",
  "owner-chain",
  "specification",
  "status",
] as const;

export type DetailSectionId = (typeof DETAIL_SECTION_IDS)[number];

export const DEFAULT_DETAIL_SECTION_ORDER: DetailSectionId[] = [...DETAIL_SECTION_IDS];

export const HIDEABLE_DETAIL_TABS = [
  "events",
  "related",
  "map",
  "logs",
  "metrics",
  "yaml",
  "files",
] as const;

export type HideableDetailTab = (typeof HIDEABLE_DETAIL_TABS)[number];

/** Settings key for a kind; `*` is the fallback for kinds without their own entry. */
export const DETAIL_VIEW_FALLBACK_KEY = "*";
