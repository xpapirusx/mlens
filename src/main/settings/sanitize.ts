import {
  KUBE_GZIP_REQUEST_KINDS,
  type AppSettings,
  type ClusterColorRule,
  type ClusterId,
  type ClusterProxySettings,
  type CustomColumn,
  type KubeGzipRequestKind,
} from "@shared/types";
import { DETAIL_SECTION_IDS, HIDEABLE_DETAIL_TABS } from "@shared/detail-views";

/**
 * Pure settings validation and normalisation, kept out of the Electron store so
 * it can be unit tested. The store adds defaults and does the file I/O; every
 * rule about which saved value is acceptable lives here.
 */

const MONO_FONT_FAMILIES = [
  "DM Mono",
  "Ubuntu Mono",
  "Noto Sans Mono",
  "DejaVu Sans Mono",
  "Liberation Mono",
  "FreeMono",
  "JetBrains Mono",
  "Fira Code",
  "Source Code Pro",
  "Menlo",
  "Monaco",
  "SFMono-Regular",
];

const UI_FONT_FAMILIES = [
  "DM Sans",
  "Ubuntu",
  "Noto Sans",
  "Noto Serif",
  "DejaVu Sans",
  "Liberation Sans",
  "FreeSans",
  "Atkinson Hyperlegible",
  "Tinos",
  "System UI",
  "DM Mono",
  "Ubuntu Mono",
  "Noto Sans Mono",
  "DejaVu Sans Mono",
  "Liberation Mono",
  "FreeMono",
  "JetBrains Mono",
  "Fira Code",
  "Source Code Pro",
  "Menlo",
  "Monaco",
  "SFMono-Regular",
];

const COLOR_THEMES = [
  "radar",
  "dracula",
  "freelens",
  "proton",
  "synthwave",
  "islands",
  "github",
  "night-owl",
  "material",
  "one-dark-pro",
  "one-dark",
  "catppuccin",
  "jellybeans",
  "ayu",
  "ayu-mirage",
  "graphite",
  "solarized",
  "high-contrast",
  "adwaita",
  "copilot",
  "min",
  "aura",
  "slack",
  "bluloco",
  "github-light",
  "om",
  "vim",
  "white",
  "t-theme",
  "t-theme-black",
  "tg-theme",
  "tg-theme-black",
  "m-theme",
  "m-theme-black",
];

/** One sensible starter rule; shown until the user edits Cluster colors. */
export const DEFAULT_CLUSTER_COLOR_RULES: ClusterColorRule[] = [
  { pattern: "*dev*", color: "#15803d" },
];

export const MAX_HOTBAR_PAGES = 12;
export const MIN_HOTBAR_SLOTS = 4;
export const MAX_HOTBAR_SLOTS = 20;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

const PROXY_MODES = new Set(["none", "manual", "system"]);

function cleanString(value: unknown, max = 1000, trim = true): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = trim ? value.trim() : value;
  if (!text) return undefined;
  return text.slice(0, max);
}

function sanitizeClusterProxy(value: unknown): ClusterProxySettings {
  if (!value || typeof value !== "object") return {};
  const input = value as Record<string, unknown>;
  const out: ClusterProxySettings = {};
  if (typeof input.mode === "string" && PROXY_MODES.has(input.mode)) {
    out.mode = input.mode as ClusterProxySettings["mode"];
  }
  const url = cleanString(input.url, 1000);
  if (url) out.url = url;
  const username = cleanString(input.username, 200);
  if (username) out.username = username;
  if (typeof input.password === "string" && input.password) out.password = input.password.slice(0, 500);
  if (typeof input.allowUntrustedCAs === "boolean") out.allowUntrustedCAs = input.allowUntrustedCAs;
  return out;
}

export function sanitizeSettings(
  input: Partial<AppSettings>,
  fallbackSlotsPerPage = 10,
): Partial<AppSettings> {
  const out: Partial<AppSettings> = { ...input };
  if (out.language !== "en" && out.language !== "ru") delete out.language;
  if (out.theme && !["light", "dark", "system"].includes(out.theme)) delete out.theme;
  if (out.colorTheme && !COLOR_THEMES.includes(out.colorTheme)) {
    delete out.colorTheme;
  }
  if (typeof out.customTheme === "string") {
    out.customTheme = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(out.customTheme) && out.customTheme.length <= 63
      ? out.customTheme
      : "";
  }
  if (typeof out.accentColor === "string") {
    out.accentColor = /^#[0-9a-f]{6}$/i.test(out.accentColor) ? out.accentColor : "";
  }
  if (out.kubeconfigPaths) {
    out.kubeconfigPaths = [...new Set(out.kubeconfigPaths.filter((entry) => typeof entry === "string"))];
  }
  if (out.kubeconfigSyncPaths) {
    out.kubeconfigSyncPaths = [
      ...new Set(
        out.kubeconfigSyncPaths
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => entry.trim())
          .filter(Boolean),
      ),
    ];
  }
  if (out.kubeconfigSyncManaged) {
    out.kubeconfigSyncManaged = [
      ...new Set(out.kubeconfigSyncManaged.filter((entry): entry is string => typeof entry === "string")),
    ];
  }
  if (out.proxyMode && !PROXY_MODES.has(out.proxyMode)) {
    delete out.proxyMode;
  }
  if (out.proxyUrl !== undefined) {
    const url = cleanString(out.proxyUrl, 1000);
    out.proxyUrl = url ?? "";
  }
  if (out.proxyUsername !== undefined) {
    out.proxyUsername = cleanString(out.proxyUsername, 200) ?? "";
  }
  if (out.proxyPassword !== undefined) {
    out.proxyPassword = typeof out.proxyPassword === "string" ? out.proxyPassword.slice(0, 500) : "";
  }
  if (typeof out.allowUntrustedCAs !== "boolean") delete out.allowUntrustedCAs;
  if (out.clusterProxies) {
    const input = out.clusterProxies as Record<string, unknown>;
    out.clusterProxies = Object.fromEntries(
      Object.entries(input)
        .filter(([id]) => typeof id === "string" && id.length > 0)
        .map(([id, value]) => [id, sanitizeClusterProxy(value)]),
    );
  }
  if (out.helmPath !== undefined) {
    out.helmPath = cleanString(out.helmPath, 1000) ?? "";
  }
  if (typeof out.helmServerSide !== "boolean") delete out.helmServerSide;
  if (out.favorites) out.favorites = [...new Set(out.favorites)] as ClusterId[];
  if (Array.isArray(out.clusterTabOrder)) {
    out.clusterTabOrder = [...new Set(out.clusterTabOrder.filter((entry) => typeof entry === "string"))] as ClusterId[];
  } else if (out.clusterTabOrder !== undefined) {
    delete out.clusterTabOrder;
  }
  if (out.recentClusters) {
    out.recentClusters = out.recentClusters
      .filter((entry) => entry && typeof entry.id === "string" && typeof entry.openedAt === "number")
      .slice(0, 20);
  }
  if (out.recentNamespaces) {
    out.recentNamespaces = Object.fromEntries(
      Object.entries(out.recentNamespaces)
        .filter(([, value]) => Array.isArray(value))
        .map(([clusterId, value]) => [
          clusterId,
          [
            ...new Set(
              (value as unknown[]).filter((entry): entry is string => typeof entry === "string" && entry.length > 0),
            ),
          ].slice(0, 5),
        ]),
    );
  }
  if (out.lastNamespaces) {
    out.lastNamespaces = Object.fromEntries(
      Object.entries(out.lastNamespaces)
        .filter(([, value]) => Array.isArray(value))
        .map(([clusterId, value]) => [
          clusterId,
          [
            ...new Set(
              (value as unknown[]).filter((entry): entry is string => typeof entry === "string" && entry.length > 0),
            ),
          ].slice(0, 50),
        ]),
    );
  }
  if (out.catalogSort && !["status", "name", "recent", "source"].includes(out.catalogSort)) {
    delete out.catalogSort;
  }
  if (out.clusterColors) {
    out.clusterColors = Object.fromEntries(
      Object.entries(out.clusterColors).filter(
        ([id, color]) =>
          typeof id === "string" &&
          id.length > 0 &&
          typeof color === "string" &&
          /^#[0-9a-f]{6}$/i.test(color),
      ),
    ) as Record<ClusterId, string>;
  }
  if (out.hotbarNames && typeof out.hotbarNames === "object" && !Array.isArray(out.hotbarNames)) {
    out.hotbarNames = Object.fromEntries(
      Object.entries(out.hotbarNames)
        .filter(([id, name]) => typeof id === "string" && id.length > 0 && typeof name === "string")
        .map(([id, name]) => [id, name.trim().slice(0, 32)])
        .filter(([, name]) => name.length > 0),
    ) as Record<ClusterId, string>;
  } else if (out.hotbarNames !== undefined) {
    delete out.hotbarNames;
  }
  if (Array.isArray(out.hotbarFolders)) {
    const rawFolders = out.hotbarFolders as unknown[];
    out.hotbarFolders = rawFolders
      .filter(
        (folder): folder is { id: string; name?: unknown; clusters?: unknown } =>
          Boolean(folder) &&
          typeof folder === "object" &&
          typeof (folder as { id?: unknown }).id === "string" &&
          Boolean((folder as { id?: string }).id),
      )
      .map((folder) => ({
        id: folder.id,
        name: (typeof folder.name === "string" ? folder.name.trim().slice(0, 32) : "") || "Folder",
        clusters: [
          ...new Set(
            (Array.isArray(folder.clusters) ? folder.clusters : []).filter(
              (entry): entry is string => typeof entry === "string" && entry.length > 0,
            ),
          ),
        ],
      }))
      .filter((folder) => folder.clusters.length > 0)
      .slice(0, 50);
  } else if (out.hotbarFolders !== undefined) {
    delete out.hotbarFolders;
  }
  if (out.clusterColorRules) {
    out.clusterColorRules = out.clusterColorRules
      .filter(
        (rule) =>
          rule &&
          typeof rule.pattern === "string" &&
          rule.pattern.trim().length > 0 &&
          rule.pattern.length <= 200 &&
          typeof rule.color === "string" &&
          /^#[0-9a-f]{6}$/i.test(rule.color),
      )
      .slice(0, 100)
      .map((rule) => ({ pattern: rule.pattern, color: rule.color }));
  }
  if (typeof out.portForwardOpenBrowser !== "boolean") delete out.portForwardOpenBrowser;
  if (typeof out.tableBorders !== "boolean") delete out.tableBorders;
  if (
    out.dockLauncherPosition !== "left" &&
    out.dockLauncherPosition !== "tabs-end" &&
    out.dockLauncherPosition !== "right"
  ) {
    delete out.dockLauncherPosition;
  }
  if (typeof out.tableMiddleEllipsis !== "boolean") delete out.tableMiddleEllipsis;
  if (typeof out.mapTab !== "boolean") delete out.mapTab;
  if (typeof out.filesTab !== "boolean") delete out.filesTab;
  if (typeof out.guidedCreate !== "boolean") delete out.guidedCreate;
  if (typeof out.smoothMouseWheel !== "boolean") delete out.smoothMouseWheel;
  if (typeof out.showPerformanceMetrics !== "boolean") delete out.showPerformanceMetrics;
  if (out.catalogCountsMode !== "active" && out.catalogCountsMode !== "none" && out.catalogCountsMode !== "all") {
    delete out.catalogCountsMode;
  }
  if (typeof out.customPath !== "string") delete out.customPath;
  if (out.clusterOverviewStyle !== "cards" && out.clusterOverviewStyle !== "compact") {
    delete out.clusterOverviewStyle;
  }
  if (out.layoutStyle !== "classic" && out.layoutStyle !== "classic-down" && out.layoutStyle !== "modern") {
    delete out.layoutStyle;
  }
  if (out.shortcutOverrides && typeof out.shortcutOverrides === "object") {
    const clean: Record<string, string> = {};
    for (const [id, spec] of Object.entries(out.shortcutOverrides)) {
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(id) || typeof spec !== "string") continue;
      if (spec.length > 40) continue;
      clean[id] = spec;
    }
    out.shortcutOverrides = clean;
  } else {
    delete out.shortcutOverrides;
  }
  if (out.hotbarPosition !== "left" && out.hotbarPosition !== "right" && out.hotbarPosition !== "bottom") {
    delete out.hotbarPosition;
  }
  if (typeof out.hotbarVisible !== "boolean") delete out.hotbarVisible;
  if (typeof out.hotbarHeight === "number") {
    out.hotbarHeight = clamp(Math.round(out.hotbarHeight), 40, 200);
  }
  if (out.sidebarPosition !== "left" && out.sidebarPosition !== "right") {
    delete out.sidebarPosition;
  }
  if (out.clusterTabsPosition !== "top" && out.clusterTabsPosition !== "bottom") {
    delete out.clusterTabsPosition;
  }
  if (out.cornerStyle !== "square" && out.cornerStyle !== "soft" && out.cornerStyle !== "round") {
    delete out.cornerStyle;
  }
  if (typeof out.sidebarCollapsed !== "boolean") delete out.sidebarCollapsed;
  if (out.hiddenCatalogItems) {
    out.hiddenCatalogItems = [...new Set(out.hiddenCatalogItems.filter((entry) => typeof entry === "string"))];
  }
  if (out.pinnedCatalogGroups) {
    out.pinnedCatalogGroups = [...new Set(out.pinnedCatalogGroups.filter((entry) => typeof entry === "string"))];
  }
  if (out.catalogMoves) {
    out.catalogMoves = Object.fromEntries(
      Object.entries(out.catalogMoves).filter(
        ([key, value]) => typeof key === "string" && key.length > 0 && typeof value === "string" && value.length > 0,
      ),
    );
  }
  if (out.catalogKindOrder) {
    out.catalogKindOrder = Object.fromEntries(
      Object.entries(out.catalogKindOrder)
        .filter(([key, value]) => typeof key === "string" && key.length > 0 && Array.isArray(value))
        .map(([key, value]) => [
          key,
          [...new Set((value as unknown[]).filter((entry): entry is string => typeof entry === "string"))],
        ]),
    );
  }
  if (out.detailActionsCollapsed) {
    out.detailActionsCollapsed = Object.fromEntries(
      Object.entries(out.detailActionsCollapsed).filter(
        ([key, value]) => typeof key === "string" && key.length > 0 && typeof value === "boolean",
      ),
    );
  }
  if (typeof out.detailResourceNav !== "boolean") delete out.detailResourceNav;
  if (typeof out.detailStatusHidden !== "boolean") delete out.detailStatusHidden;
  if (out.detailNamespacePlacement !== "top" && out.detailNamespacePlacement !== "bottom") {
    delete out.detailNamespacePlacement;
  }
  if (out.detailSectionPrefs) {
    const sectionIds = new Set<string>(DETAIL_SECTION_IDS);
    out.detailSectionPrefs = Object.fromEntries(
      Object.entries(out.detailSectionPrefs)
        .filter(([kind, value]) => kind.length > 0 && value !== null && typeof value === "object")
        .map(([kind, value]) => {
          const prefs = value as Record<string, unknown>;
          const order = Array.isArray(prefs.order)
            ? [...new Set(prefs.order.filter((entry): entry is string => typeof entry === "string" && sectionIds.has(entry)))]
            : undefined;
          const hidden = Array.isArray(prefs.hidden)
            ? [...new Set(prefs.hidden.filter((entry): entry is string => typeof entry === "string" && sectionIds.has(entry)))]
            : undefined;
          const open =
            prefs.open !== null && typeof prefs.open === "object"
              ? Object.fromEntries(
                  Object.entries(prefs.open).filter(
                    ([id, state]) => sectionIds.has(id) && (state === "open" || state === "closed"),
                  ),
                )
              : undefined;
          return [
            kind,
            {
              ...(order ? { order } : {}),
              ...(hidden ? { hidden } : {}),
              ...(open ? { open } : {}),
            },
          ];
        })
        .filter(([, prefs]) => Object.keys(prefs as object).length > 0),
    );
  }
  if (out.detailTabPrefs) {
    const tabIds = new Set<string>(HIDEABLE_DETAIL_TABS);
    out.detailTabPrefs = Object.fromEntries(
      Object.entries(out.detailTabPrefs)
        .filter(([kind, value]) => kind.length > 0 && Array.isArray(value))
        .map(([kind, value]) => [
          kind,
          [
            ...new Set(
              (value as unknown[]).filter(
                (entry): entry is string => typeof entry === "string" && tabIds.has(entry),
              ),
            ),
          ],
        ])
        .filter(([, tabs]) => (tabs as string[]).length > 0),
    );
  }
  if (out.overviewSectionPrefs) {
    out.overviewSectionPrefs = Object.fromEntries(
      Object.entries(out.overviewSectionPrefs)
        .filter(([kind, value]) => kind.length > 0 && value !== null && typeof value === "object")
        .map(([kind, value]) => {
          const prefs = value as Record<string, unknown>;
          const strings = (input: unknown) =>
            Array.isArray(input)
              ? [...new Set(input.filter((entry): entry is string => typeof entry === "string" && entry.length > 0))].slice(0, 100)
              : undefined;
          const order = strings(prefs.order);
          const hidden = strings(prefs.hidden);
          const open =
            prefs.open !== null && typeof prefs.open === "object"
              ? Object.fromEntries(
                  Object.entries(prefs.open).filter(
                    ([id, state]) =>
                      id.length > 0 && (state === "open" || state === "closed"),
                  ),
                )
              : undefined;
          return [
            kind,
            {
              ...(order ? { order } : {}),
              ...(hidden ? { hidden } : {}),
              ...(open ? { open } : {}),
            },
          ];
        })
        .filter(([, prefs]) => Object.keys(prefs as object).length > 0),
    );
  }
  if (out.overviewSectionCatalog) {
    out.overviewSectionCatalog = Object.fromEntries(
      Object.entries(out.overviewSectionCatalog)
        .filter(([kind, value]) => kind.length > 0 && Array.isArray(value))
        .map(([kind, value]) => {
          const seen = new Set<string>();
          const items = (value as unknown[])
            .filter(
              (entry): entry is { id: string; label?: unknown } =>
                entry !== null &&
                typeof entry === "object" &&
                typeof (entry as { id?: unknown }).id === "string" &&
                ((entry as { id: string }).id.length > 0),
            )
            .map((entry) => ({
              id: entry.id.slice(0, 80),
              label: typeof entry.label === "string" && entry.label ? entry.label.slice(0, 80) : entry.id,
            }))
            .filter((entry) => {
              if (seen.has(entry.id)) return false;
              seen.add(entry.id);
              return true;
            })
            .slice(0, 100);
          return [kind, items];
        })
        .filter(([, items]) => (items as unknown[]).length > 0),
    );
  }
  if (typeof out.refreshIntervalSeconds === "number") {
    out.refreshIntervalSeconds = clamp(Math.round(out.refreshIntervalSeconds), 0, 300);
  }
  if (typeof out.reduceApiLoad !== "boolean") delete out.reduceApiLoad;
  if (typeof out.liveWatch !== "boolean") delete out.liveWatch;
  if (typeof out.kubeGzip !== "boolean") delete out.kubeGzip;
  if (out.kubeGzipKinds && typeof out.kubeGzipKinds === "object" && !Array.isArray(out.kubeGzipKinds)) {
    const source = out.kubeGzipKinds as Record<string, unknown>;
    const kinds: Partial<Record<KubeGzipRequestKind, boolean>> = {};
    for (const kind of KUBE_GZIP_REQUEST_KINDS) {
      if (typeof source[kind] === "boolean") kinds[kind] = source[kind];
    }
    out.kubeGzipKinds = kinds as Record<KubeGzipRequestKind, boolean>;
  } else {
    delete out.kubeGzipKinds;
  }
  if (typeof out.terminalFontSize === "number") {
    out.terminalFontSize = clamp(Math.round(out.terminalFontSize), 9, 22);
  }
  if (typeof out.logFontSize === "number") {
    out.logFontSize = clamp(Math.round(out.logFontSize), 11, 18);
  }
  if (typeof out.sidebarWidth === "number") {
    out.sidebarWidth = clamp(Math.round(out.sidebarWidth), 170, 420);
  }
  if (typeof out.dockHeight === "number") {
    out.dockHeight = clamp(Math.round(out.dockHeight), 160, 900);
  }
  if (typeof out.dockFontSize === "number") {
    out.dockFontSize = clamp(Math.round(out.dockFontSize), 10, 16);
  }
  if (typeof out.yamlInDock !== "boolean") delete out.yamlInDock;
  if (typeof out.yamlOutlineOpen !== "boolean") delete out.yamlOutlineOpen;
  if (typeof out.logsInDock !== "boolean") delete out.logsInDock;
  if (typeof out.colorfulCatalogIcons !== "boolean") delete out.colorfulCatalogIcons;
  if (typeof out.tableRowHeight === "number") {
    out.tableRowHeight = [24, 28, 30, 32, 36, 40, 44, 48, 52].includes(Math.round(out.tableRowHeight))
      ? Math.round(out.tableRowHeight)
      : 36;
  }
  if (typeof out.tableToolbarFontSize === "number") {
    out.tableToolbarFontSize = clamp(Math.round(out.tableToolbarFontSize), 10, 22);
  }
  if (typeof out.tableSearchWidth === "number") {
    out.tableSearchWidth = clamp(Math.round(out.tableSearchWidth), 160, 640);
  }
  if (typeof out.tableNamespaceWidth === "number") {
    // 0 means the picker keeps its content width.
    out.tableNamespaceWidth =
      out.tableNamespaceWidth <= 0 ? 0 : clamp(Math.round(out.tableNamespaceWidth), 120, 420);
  }
  if (typeof out.tableTextSize === "number") {
    out.tableTextSize = clamp(Math.round(out.tableTextSize), 10, 22);
  }
  if (typeof out.tableFilterButtons !== "boolean") delete out.tableFilterButtons;
  if (typeof out.hotbarWidth === "number") {
    out.hotbarWidth = clamp(Math.round(out.hotbarWidth), 30, 160);
  }
  if (typeof out.hotbarIconSize === "number") {
    out.hotbarIconSize = clamp(Math.round(out.hotbarIconSize), 24, 64);
  }
  if (typeof out.hotbarSlotsPerPage === "number") {
    out.hotbarSlotsPerPage = clamp(Math.round(out.hotbarSlotsPerPage), MIN_HOTBAR_SLOTS, MAX_HOTBAR_SLOTS);
  }
  if (typeof out.hotbarShowEmptySlots !== "boolean") delete out.hotbarShowEmptySlots;
  const pageSlots =
    typeof out.hotbarSlotsPerPage === "number"
      ? out.hotbarSlotsPerPage
      : clamp(Math.round(fallbackSlotsPerPage), MIN_HOTBAR_SLOTS, MAX_HOTBAR_SLOTS);
  if (typeof out.fontScale === "number") {
    out.fontScale = clamp(Math.round(out.fontScale * 100) / 100, 0.5, 2);
  }
  // Accessibility flags are plain booleans; anything else falls back to off.
  for (const key of ["reduceMotion", "largeTargets", "underlineLinks", "highContrast"] as const) {
    if (typeof out[key] !== "boolean") delete out[key];
  }
  if (out.uiFontFamily && !UI_FONT_FAMILIES.includes(out.uiFontFamily)) {
    delete out.uiFontFamily;
  }
  if (out.editorFontFamily && !MONO_FONT_FAMILIES.includes(out.editorFontFamily)) {
    delete out.editorFontFamily;
  }
  if (out.terminalFontFamily && !MONO_FONT_FAMILIES.includes(out.terminalFontFamily)) {
    delete out.terminalFontFamily;
  }
  for (const key of ["terminalThemeOverride", "logThemeOverride", "yamlThemeOverride"] as const) {
    const value = out[key];
    if (typeof value !== "string" || (value !== "" && !COLOR_THEMES.includes(value))) {
      delete out[key];
    }
  }
  if (typeof out.editorFontSize === "number") {
    out.editorFontSize = clamp(Math.round(out.editorFontSize), 8, 24);
  }
  if (typeof out.editorTabSize === "number") {
    out.editorTabSize = clamp(Math.round(out.editorTabSize), 1, 8);
  }
  if (typeof out.editorLineNumbers !== "boolean") delete out.editorLineNumbers;
  if (typeof out.editorMinimap !== "boolean") delete out.editorMinimap;
  if (typeof out.terminalCopyOnSelect !== "boolean") delete out.terminalCopyOnSelect;
  if (out.timeZone && !["local", "utc"].includes(out.timeZone)) delete out.timeZone;
  if (out.favoriteKinds) {
    out.favoriteKinds = [...new Set(out.favoriteKinds.filter((entry) => typeof entry === "string"))];
  }
  if (out.hiddenClusters) {
    out.hiddenClusters = [...new Set(out.hiddenClusters.filter((entry) => typeof entry === "string"))] as ClusterId[];
  }
  if (out.clusterVersions !== undefined) {
    if (!out.clusterVersions || typeof out.clusterVersions !== "object" || Array.isArray(out.clusterVersions)) {
      delete out.clusterVersions;
    } else {
      const clean: Record<string, string> = {};
      for (const [key, value] of Object.entries(out.clusterVersions)) {
        if (typeof value === "string" && value.length > 0 && value.length <= 64) clean[key] = value;
      }
      out.clusterVersions = clean;
    }
  }
  if (out.hotbarOrder) {
    out.hotbarOrder = [...new Set(out.hotbarOrder.filter((entry) => typeof entry === "string"))] as ClusterId[];
  }
  if (out.hotbarSlots) {
    out.hotbarSlots = out.hotbarSlots
      .slice(0, pageSlots)
      .map((entry) => (typeof entry === "string" ? entry : null));
  }
  if (out.hotbarPages) {
    out.hotbarPages = (Array.isArray(out.hotbarPages) ? out.hotbarPages : [])
      .slice(0, MAX_HOTBAR_PAGES)
      .filter((page) => Array.isArray(page))
      .map((page) => page.slice(0, pageSlots).map((entry) => (typeof entry === "string" ? entry : null)));
    if (out.hotbarPages.length === 0) out.hotbarPages = [[]];
  }
  // `update()` sanitizes a partial patch. When the patch only rewrites pages
  // (page add/remove, reorder, auto-placement of a new favourite), the folder
  // list is not part of it — treating that as "no folders" used to blank every
  // `folder:<id>` slot, so folders silently disappeared from the hotbar. Only
  // validate folder slots when the same patch actually changes `hotbarFolders`.
  if (out.hotbarFolders !== undefined) {
    const folderSlots = new Set((out.hotbarFolders ?? []).map((folder) => `folder:${folder.id}`));
    const cleanSlot = (entry: string | null): string | null =>
      entry?.startsWith("folder:") && !folderSlots.has(entry) ? null : entry;
    if (out.hotbarSlots) out.hotbarSlots = out.hotbarSlots.map(cleanSlot);
    if (out.hotbarPages) out.hotbarPages = out.hotbarPages.map((page) => page.map(cleanSlot));
  }
  if (typeof out.hotbarPageIndex === "number" && Number.isFinite(out.hotbarPageIndex)) {
    out.hotbarPageIndex = Math.max(0, Math.round(out.hotbarPageIndex));
  } else if (out.hotbarPageIndex !== undefined) {
    delete out.hotbarPageIndex;
  }
  for (const field of ["annotationPresets", "labelPresets"] as const) {
    if (out[field]) {
      out[field] = Object.fromEntries(
        Object.entries(out[field]).filter(
          ([key, value]) => typeof key === "string" && key.length > 0 && typeof value === "string",
        ),
      );
    }
  }
  if (Array.isArray(out.customColumns)) {
    const seen = new Set<string>();
    out.customColumns = (out.customColumns as Array<Partial<CustomColumn>>)
      .filter(
        (entry): entry is CustomColumn =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof entry.id === "string" &&
          entry.id.length > 0 &&
          typeof entry.apiVersion === "string" &&
          entry.apiVersion.trim().length > 0 &&
          typeof entry.kind === "string" &&
          entry.kind.trim().length > 0 &&
          (entry.source === "label" || entry.source === "annotation") &&
          typeof entry.key === "string" &&
          entry.key.trim().length > 0,
      )
      .map((entry) => ({
        id: entry.id,
        apiVersion: entry.apiVersion.trim().slice(0, 120),
        kind: entry.kind.trim().slice(0, 120),
        source: entry.source,
        key: entry.key.trim().slice(0, 253),
        ...(typeof entry.name === "string" && entry.name.trim()
          ? { name: entry.name.trim().slice(0, 60) }
          : {}),
      }))
      .filter((entry) => {
        const key = `${entry.apiVersion}|${entry.kind}|${entry.source}|${entry.key}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 100);
  } else if (out.customColumns !== undefined) {
    delete out.customColumns;
  }
  if (out.sidebarGroupOrder) {
    out.sidebarGroupOrder = out.sidebarGroupOrder.filter((entry) => typeof entry === "string");
  }
  if (out.sidebarExpandedGroups) {
    out.sidebarExpandedGroups = Object.fromEntries(
      Object.entries(out.sidebarExpandedGroups).filter(
        ([key, value]) => typeof key === "string" && key.length > 0 && typeof value === "boolean",
      ),
    );
  }
  if (out.catalogColumnWidths) {
    out.catalogColumnWidths = Object.fromEntries(
      Object.entries(out.catalogColumnWidths)
        .filter(([, value]) => typeof value === "number" && Number.isFinite(value))
        .map(([key, value]) => [key, clamp(Math.round(value), 60, 600)]),
    );
  }
  if (out.tableColumnWidths) {
    out.tableColumnWidths = Object.fromEntries(
      Object.entries(out.tableColumnWidths)
        .filter(([, value]) => typeof value === "number" && Number.isFinite(value))
        .map(([key, value]) => [key, clamp(Math.round(value), 60, 1200)]),
    );
  }
  if (out.tableColumnOrder) {
    out.tableColumnOrder = Object.fromEntries(
      Object.entries(out.tableColumnOrder).filter(([, value]) => Array.isArray(value)),
    );
  }
  if (out.tableSorts) {
    out.tableSorts = Object.fromEntries(
      Object.entries(out.tableSorts).filter(
        ([, value]) =>
          value &&
          typeof value === "object" &&
          typeof value.key === "string" &&
          value.key.length > 0 &&
          (value.direction === "asc" || value.direction === "desc"),
      ),
    );
  }
  return out;
}

/**
 * Post-load normalisation, after defaults were merged with the saved values:
 * seed the starter colour rule, migrate the old single hotbar array into page
 * one, make sure one page exists, and clamp the page index to it.
 */
export function normalizeSettings(state: AppSettings): AppSettings {
  const out: AppSettings = { ...state };
  if (out.clusterColorRules.length === 0) {
    out.clusterColorRules = [...DEFAULT_CLUSTER_COLOR_RULES];
  }
  // Migration: settings written before hotbar pages existed carry a single
  // `hotbarSlots` array — it becomes page one.
  if (!out.hotbarPages.some((page) => page.some(Boolean)) && out.hotbarSlots.length > 0) {
    out.hotbarPages = [out.hotbarSlots.slice(0, out.hotbarSlotsPerPage)];
  }
  if (out.hotbarPages.length === 0) out.hotbarPages = [[]];
  out.hotbarPageIndex = Math.min(Math.max(0, out.hotbarPageIndex), out.hotbarPages.length - 1);
  out.kubeGzipKinds = Object.fromEntries(
    KUBE_GZIP_REQUEST_KINDS.map((kind) => [kind, out.kubeGzipKinds?.[kind] ?? true]),
  ) as Record<KubeGzipRequestKind, boolean>;
  return out;
}

/**
 * Apply a settings patch: sanitise it, merge over the current state, clamp the
 * hotbar page index, and mirror the visible page into the legacy
 * `hotbarSlots` array.
 */
export function mergeSettings(state: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const sanitized = sanitizeSettings(patch, state.hotbarSlotsPerPage);
  const next: AppSettings = { ...state, ...sanitized };
  if (sanitized.kubeGzipKinds) {
    next.kubeGzipKinds = { ...state.kubeGzipKinds, ...sanitized.kubeGzipKinds };
  }
  if (next.hotbarPages.length > 0) {
    next.hotbarPageIndex = Math.min(Math.max(0, next.hotbarPageIndex), next.hotbarPages.length - 1);
    next.hotbarSlots = [...next.hotbarPages[next.hotbarPageIndex]];
  }
  return next;
}
