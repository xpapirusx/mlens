import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import type {
  AppSettings,
  ClusterHealth,
  ClusterId,
  ClusterSummary,
  CustomTheme,
  KubeconfigSource,
  ResourceKey,
  ThemeExportResult,
  ThemeFileError,
  ThemeImportResult,
} from "@shared/types";
import { api, call, errorText } from "../lib/api";
import { toast } from "../design-system/components/Toast";
import { useSessionStore } from "./session-store";

/** Which catalog surface is on screen; Welcome is the home view (Freelens). */
export type CatalogView = "welcome" | "all" | "favorites" | "recent" | "removed" | { source: string };

interface CatalogStore {
  settings: AppSettings | null;
  settingsOpen: boolean;
  /** User themes read from the themes folder, plus invalid files. */
  themes: CustomTheme[];
  themeErrors: ThemeFileError[];
  loadThemes: () => Promise<void>;
  setThemes: (themes: CustomTheme[], errors: ThemeFileError[]) => void;
  importTheme: () => Promise<ThemeImportResult>;
  confirmThemeImport: (importId: string, replace: boolean) => Promise<ThemeImportResult>;
  exportTheme: (name: string) => Promise<ThemeExportResult>;
  removeTheme: (name: string) => Promise<boolean>;
  sources: KubeconfigSource[];
  allClusters: ClusterSummary[];
  clusters: ClusterSummary[];
  health: Record<ClusterId, ClusterHealth>;
  activeClusterId: ClusterId | null;
  loadingCatalog: boolean;
  catalogError: string | null;
  connecting: Record<ClusterId, boolean>;
  /**
   * Resource pinned with "Select for comparison" (VS Code-style). Global on
   * purpose: the other side usually lives in a different cluster, so the pair
   * must survive cluster switches.
   */
  compareSelection: ResourceKey | null;
  setCompareSelection: (selection: ResourceKey | null) => void;
  /** Secondary cluster shown beside the active one (screen split). */
  splitClusterId: ClusterId | null;
  /** Split direction: side by side (`right`) or stacked (`down`). */
  splitDirection: "right" | "down";
  /** Fraction of the main area given to the primary workspace (0.2–0.8). */
  splitRatio: number;
  setSplitCluster: (id: ClusterId | null) => void;
  setSplitDirection: (direction: "right" | "down") => void;
  setSplitRatio: (ratio: number) => void;
  loadSettings: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  resetSettings: () => Promise<boolean>;
  loadCatalog: () => Promise<void>;
  setHiddenClusters: (ids: ClusterId[]) => Promise<void>;
  connect: (id: ClusterId) => Promise<boolean>;
  disconnect: (id: ClusterId) => Promise<void>;
  removeKubeconfig: (path: string) => Promise<void>;
  importViaDialog: () => Promise<string[]>;
  toggleFavorite: (id: ClusterId) => Promise<void>;
  setActiveCluster: (id: ClusterId | null) => void;
  catalogView: CatalogView;
  setCatalogView: (view: CatalogView) => void;
  /** Leave the cluster workspace for the catalog (default) or Welcome. */
  openCatalog: (view?: CatalogView) => void;
  openSettings: (open: boolean) => void;
  checkHealth: (id: ClusterId) => Promise<void>;
  noteOpened: (id: ClusterId) => Promise<void>;
}

export const useCatalogStore = create<CatalogStore>((set, get) => ({
  settings: null,
  settingsOpen: false,
  themes: [],
  themeErrors: [],
  sources: [],
  allClusters: [],
  clusters: [],
  health: {},
  activeClusterId: null,
  catalogView: "welcome",
  loadingCatalog: false,
  catalogError: null,
  connecting: {},

  compareSelection: null,
  setCompareSelection: (selection) => set({ compareSelection: selection }),
  splitClusterId: null,
  splitDirection: "right" as const,
  splitRatio: 0.5,
  setSplitCluster: (id) =>
    set((state) => ({
      splitClusterId: id && id === state.activeClusterId ? null : id,
    })),
  setSplitDirection: (direction) => set({ splitDirection: direction }),
  setSplitRatio: (ratio) => set({ splitRatio: Math.min(0.8, Math.max(0.2, ratio)) }),

  loadSettings: async () => {
    try {
      const settings = await call(api.settings.get());
      set({ settings });
    } catch (error) {
      toast.error("Cannot load settings", errorText(error));
    }
  },

  loadThemes: async () => {
    try {
      const result = await call(api.themes.list());
      set({ themes: result.themes, themeErrors: result.errors });
    } catch (error) {
      toast.error("Cannot load themes", errorText(error));
    }
  },

  setThemes: (themes, errors) => set({ themes, themeErrors: errors }),

  importTheme: async () => {
    try {
      const result = await call(api.themes.import());
      if (result.status === "imported") await get().loadThemes();
      return result;
    } catch (error) {
      return { status: "invalid", error: errorText(error) };
    }
  },

  confirmThemeImport: async (importId, replace) => {
    try {
      const result = await call(api.themes.confirmImport({ importId, replace }));
      if (result.status === "imported") await get().loadThemes();
      return result;
    } catch (error) {
      return { status: "invalid", error: errorText(error) };
    }
  },

  exportTheme: async (name) => {
    try {
      return await call(api.themes.export(name));
    } catch (error) {
      return { status: "invalid", error: errorText(error) };
    }
  },

  removeTheme: async (name) => {
    try {
      const result = await call(api.themes.remove(name));
      if (result.removed) {
        await get().loadThemes();
        if (get().settings?.customTheme === name) await get().updateSettings({ customTheme: "" });
      }
      return result.removed;
    } catch (error) {
      toast.error("Cannot remove theme", errorText(error));
      return false;
    }
  },

  updateSettings: async (patch) => {
    try {
      const settings = await call(api.settings.update(patch));
      const hidden = new Set(settings.hiddenClusters);
      set((state) => ({
        settings,
        clusters: state.allClusters.filter((cluster) => !hidden.has(cluster.id)),
      }));
    } catch (error) {
      toast.error("Cannot save settings", errorText(error));
    }
  },

  resetSettings: async () => {
    try {
      const settings = await call(api.settings.reset());
      const hidden = new Set(settings.hiddenClusters);
      set((state) => ({
        settings,
        clusters: state.allClusters.filter((cluster) => !hidden.has(cluster.id)),
      }));
      return true;
    } catch (error) {
      toast.error("Cannot reset settings", errorText(error));
      return false;
    }
  },

  setHiddenClusters: async (ids) => {
    const previous = new Set(get().settings?.hiddenClusters ?? []);
    const newlyHidden = ids.filter((id) => !previous.has(id));
    for (const id of newlyHidden) {
      if (useSessionStore.getState().sessions[id]) {
        await get().disconnect(id);
        useSessionStore.getState().dispose(id);
      }
    }
    if (get().activeClusterId && ids.includes(get().activeClusterId!)) {
      set({ activeClusterId: null, catalogView: "all" });
    }
    await get().updateSettings({ hiddenClusters: ids });
  },

  loadCatalog: async () => {
    set({ loadingCatalog: true, catalogError: null });
    try {
      const result = await call(api.clusters.listKubeconfigs());
      const settings = get().settings ?? (await call(api.settings.get()));
      const hidden = new Set(settings.hiddenClusters);
      set({
        sources: result.sources,
        allClusters: result.clusters,
        clusters: result.clusters.filter((cluster) => !hidden.has(cluster.id)),
        settings,
        loadingCatalog: false,
      });
    } catch (error) {
      set({ loadingCatalog: false, catalogError: errorText(error) });
    }
  },

  connect: async (id) => {
    set((state) => ({ connecting: { ...state.connecting, [id]: true } }));
    try {
      const info = await call(api.clusters.connect(id));
      set((state) => ({
        activeClusterId: id,
        connecting: { ...state.connecting, [id]: false },
        health: { ...state.health, [id]: { id, status: "connected", checkedAt: Date.now(), latencyMs: 0 } },
      }));
      // Remember the reported Kubernetes version: the catalog keeps showing it
      // after the cluster is disconnected (session info disappears on close).
      const version = info?.version;
      if (typeof version === "string" && version && get().settings?.clusterVersions?.[id] !== version) {
        await get().updateSettings({
          clusterVersions: { ...(get().settings?.clusterVersions ?? {}), [id]: version },
        });
      }
      await get().noteOpened(id);
      // Discovery is part of opening a cluster session; surface failures in the session UI.
      return Boolean(info);
    } catch (error) {
      set((state) => ({
        connecting: { ...state.connecting, [id]: false },
        health: { ...state.health, [id]: { id, status: "error", error: errorText(error), checkedAt: Date.now() } },
      }));
      toast.error("Cannot connect to cluster", errorText(error));
      return false;
    }
  },

  disconnect: async (id) => {
    try {
      await call(api.clusters.disconnect(id));
      set((state) => ({
        activeClusterId: state.activeClusterId === id ? null : state.activeClusterId,
        splitClusterId: state.splitClusterId === id ? null : state.splitClusterId,
        // A compare/selected row from the closed tab must not keep its object
        // reachable (or reappear when another cluster becomes active).
        compareSelection: state.compareSelection?.clusterId === id ? null : state.compareSelection,
        health: { ...state.health, [id]: { id, status: "disconnected", checkedAt: Date.now() } },
      }));
    } catch (error) {
      toast.error("Cannot disconnect", errorText(error));
    }
  },

  removeKubeconfig: async (path) => {
    try {
      await call(api.clusters.removeKubeconfig(path));
      const activeId = get().activeClusterId;
      if (activeId?.startsWith(`${path}::`)) {
        useSessionStore.getState().dispose(activeId);
        set({ activeClusterId: null, catalogView: "all" });
      }
      const splitId = get().splitClusterId;
      if (splitId?.startsWith(`${path}::`)) set({ splitClusterId: null });
      await get().loadCatalog();
    } catch (error) {
      toast.error("Cannot remove kubeconfig", errorText(error));
    }
  },

  importViaDialog: async () => {
    try {
      const result = await call(api.clusters.addKubeconfigDialog());
      if (result.canceled) return [];
      await get().loadCatalog();
      if (result.paths.length) toast.success("Kubeconfig imported", result.paths.join("\n"));
      if (result.failures?.length) {
        toast.error(
          `${result.failures.length} file${result.failures.length === 1 ? "" : "s"} skipped`,
          result.failures.map((failure) => `${failure.path}: ${failure.error}`).join("\n"),
        );
      }
      return result.paths;
    } catch (error) {
      toast.error("Cannot import kubeconfig", errorText(error));
      return [];
    }
  },

  toggleFavorite: async (id) => {
    const settings = get().settings;
    if (!settings) return;
    const favorites = settings.favorites.includes(id)
      ? settings.favorites.filter((entry) => entry !== id)
      : [...settings.favorites, id];
    await get().updateSettings({ favorites });
  },

  setActiveCluster: (id) => set({ activeClusterId: id }),
  setCatalogView: (view) => set({ catalogView: view }),
  // Explicit navigation, so a new cluster tab opens the cluster list while the
  // Home button opens Welcome — like Freelens' separate catalog and home pages.
  openCatalog: (view = "all") => set({ activeClusterId: null, catalogView: view }),

  openSettings: (open) => set({ settingsOpen: open }),

  checkHealth: async (id) => {
    try {
      const health = await call(api.clusters.health(id));
      set((state) => ({ health: { ...state.health, [id]: health } }));
    } catch (error) {
      set((state) => ({
        health: { ...state.health, [id]: { id, status: "error", error: errorText(error), checkedAt: Date.now() } },
      }));
    }
  },

  noteOpened: async (id) => {
    const settings = get().settings;
    if (!settings) return;
    const recentClusters = [
      { id, openedAt: Date.now() },
      ...settings.recentClusters.filter((entry) => entry.id !== id),
    ].slice(0, 12);
    set({ settings: { ...settings, recentClusters } });
    await call(api.settings.update({ recentClusters })).catch(() => undefined);
  },
}));

/**
 * Subscribe to a few settings fields instead of the whole object. Every
 * `updateSettings` replaces `settings`, so a component reading it directly
 * re-renders on an unrelated toggle (a column width, a saved sort, a recent
 * namespace). `useShallow` compares the selected fields, so only a change of a
 * field this component actually reads re-renders it.
 */
export function useSettingsSlice<T>(select: (settings: AppSettings | undefined) => T): T {
  return useCatalogStore(useShallow((state) => select(state.settings ?? undefined)));
}
