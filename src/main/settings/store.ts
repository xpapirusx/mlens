import electron from "electron";

const { app } = electron;
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_KUBE_GZIP_KINDS, type AppSettings, type ClusterId } from "@shared/types";
import { mergeSettings, normalizeSettings, sanitizeSettings } from "./sanitize";

const DEFAULT_KUBECONFIG = path.join(os.homedir(), ".kube", "config");

function envKubeconfigPaths(): string[] {
  const raw = process.env.KUBECONFIG;
  if (!raw) return [];
  return raw
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function defaultSettings(): AppSettings {
  const candidates = [DEFAULT_KUBECONFIG, ...envKubeconfigPaths()];
  const kubeconfigPaths = [...new Set(candidates)].filter((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });

  return {
    language: "en",
    theme: "dark",
    colorTheme: "radar",
    customTheme: "",
    accentColor: "",
    kubeconfigPaths,
    kubeconfigSyncPaths: [],
    kubeconfigSyncManaged: [],
    customPath: "",
    favorites: [],
    recentClusters: [],
    clusterTabOrder: [],
    catalogSort: "status",
    catalogCountsMode: "active",
    clusterOverviewStyle: "cards",
    layoutStyle: "classic",
    hotbarPosition: "left",
    hotbarVisible: true,
    hotbarHeight: 56,
    sidebarPosition: "left",
    clusterTabsPosition: "top",
    clusterColors: {},
    clusterVersions: {},
    clusterColorRules: [{ pattern: "*dev*", color: "#15803d" }],    proxyMode: "none",
    proxyUrl: "",
    proxyUsername: "",
    proxyPassword: "",
    allowUntrustedCAs: false,
    clusterProxies: {},
    tableBorders: true,
    mapTab: false,
    filesTab: true,
    guidedCreate: false,
    smoothMouseWheel: false,
    showPerformanceMetrics: false,
    cornerStyle: "soft",
    portForwardOpenBrowser: true,
    refreshIntervalSeconds: 60,
    reduceApiLoad: false,
    liveWatch: true,
    kubeGzip: true,
    kubeGzipKinds: { ...DEFAULT_KUBE_GZIP_KINDS },
    terminalFontSize: 13,
    terminalFontFamily: "DM Mono",
    terminalThemeOverride: "",
    logThemeOverride: "",
    yamlThemeOverride: "",
    logFontSize: 12,
    confirmBeforeDelete: true,
    showSystemNamespaces: true,
    recentNamespaces: {},
    lastNamespaces: {},
    sidebarWidth: 224,
    dockHeight: 340,
    dockFontSize: 13,
    dockLauncherPosition: "left",
    yamlInDock: true,
    yamlOutlineOpen: false,
    logsInDock: true,
    tableRowHeight: 36,
    tableToolbarFontSize: 14,
    tableSearchWidth: 300,
    tableNamespaceWidth: 0,
    tableTextSize: 14,
    tableFilterButtons: false,
    tableMiddleEllipsis: false,
    fontScale: 1,
    reduceMotion: false,
    largeTargets: false,
    underlineLinks: false,
    highContrast: false,
    shortcutOverrides: {},
    uiFontFamily: "DM Sans",
    editorFontFamily: "DM Mono",
    editorFontSize: 12,
    editorLineNumbers: true,
    editorMinimap: false,
    editorTabSize: 2,
    terminalCopyOnSelect: false,
    timeZone: "local",
    collapseCatalogGroups: true,
    colorfulCatalogIcons: false,
    favoriteKinds: [],
    hiddenClusters: [],
    hotbarOrder: [],
    hotbarSlots: [],
    hotbarPages: [[]],
    hotbarPageIndex: 0,
    hotbarNames: {},
    hotbarFolders: [],
    hotbarWidth: 75,
    hotbarIconSize: 40,
    hotbarSlotsPerPage: 10,
    hotbarShowEmptySlots: true,
    annotationPresets: {
      iReallyWantDeleteThis: "true",
      "cluster.x-k8s.io/delete-machine": "true",
    },
    labelPresets: {},
    customColumns: [],
    sidebarGroupOrder: [],
    sidebarExpandedGroups: {},
    sidebarCollapsed: false,
    hiddenCatalogItems: [],
    pinnedCatalogGroups: [],
    catalogMoves: {},
    catalogKindOrder: {},
    catalogColumnWidths: {},
    tableColumnWidths: {},
    tableColumnOrder: {},
    tableSorts: {},
    detailActionsCollapsed: {},
    detailResourceNav: false,
    detailStatusHidden: false,
    detailNamespacePlacement: "top",
    detailSectionPrefs: {},
    overviewSectionPrefs: {},
    overviewSectionCatalog: {},
    detailTabPrefs: {},
    helmPath: "",
    helmServerSide: false,
  };
}

export class SettingsStore {
  private readonly file: string;
  private state: AppSettings;
  private listeners = new Set<(settings: AppSettings) => void>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor() {
    this.file = path.join(app.getPath("userData"), "settings.json");
    this.state = this.load();
    this.mergeEnvKubeconfigs();
  }

  /**
   * `KUBECONFIG` is not just a first-run default: when the environment points
   * at extra files, merge the existing ones into the saved source list so the
   * catalog picks them up on every start.
   */
  private mergeEnvKubeconfigs(): void {
    const candidates = envKubeconfigPaths()
      .map((entry) => path.resolve(entry.replace(/^~(?=$|\/|\\)/, process.env.HOME ?? "~")))
      .filter((entry) => {
        try {
          return fs.statSync(entry).isFile();
        } catch {
          return false;
        }
      });
    const missing = candidates.filter((entry) => !this.state.kubeconfigPaths.includes(entry));
    if (missing.length === 0) return;
    this.state = { ...this.state, kubeconfigPaths: [...this.state.kubeconfigPaths, ...missing] };
    this.persist();
  }

  private load(): AppSettings {
    const defaults = defaultSettings();
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<AppSettings>;
      return normalizeSettings({ ...defaults, ...sanitizeSettings(raw, defaults.hotbarSlotsPerPage) });
    } catch {
      return defaults;
    }
  }

  /**
   * A9: coalesce writes. Every update used to pretty-print and write the whole
   * file synchronously on the main thread — and some paths (font scale, other
   * settings inputs) call `update` per input event. The in-memory state stays
   * synchronous; the disk write is debounced and `flush()`ed on quit.
   */
  private persist(): void {
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.writeNow();
    }, 250);
  }

  /** Synchronous write of any pending change — call before the app quits. */
  flush(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.dirty) return;
    this.writeNow();
  }

  private writeNow(): void {
    this.dirty = false;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    } catch (error) {
      console.error("[settings] failed to persist", error);
    }
  }

  get(): AppSettings {
    // Return a copy so callers can't mutate the store by accident.
    return { ...this.state, favorites: [...this.state.favorites], recentClusters: [...this.state.recentClusters] };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const next = mergeSettings(this.state, patch);
    this.state = next;
    this.persist();
    const value = this.get();
    for (const listener of this.listeners) listener(value);
    return value;
  }

  /**
   * Reset every preference to the defaults. Only the imported kubeconfig
   * sources survive: wiping them would empty the catalog, while favorites,
   * recent/removed clusters and saved presets are ordinary settings.
   */
  reset(): AppSettings {
    this.state = {
      ...defaultSettings(),
      kubeconfigPaths: [...this.state.kubeconfigPaths],
    };
    this.persist();
    const value = this.get();
    for (const listener of this.listeners) listener(value);
    return value;
  }

  onChange(listener: (settings: AppSettings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  addRecentCluster(id: ClusterId): void {
    const recent = this.state.recentClusters.filter((entry) => entry.id !== id);
    recent.unshift({ id, openedAt: Date.now() });
    this.update({ recentClusters: recent.slice(0, 12) });
  }
}
