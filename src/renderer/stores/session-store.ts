import { create } from "zustand";
import type { ApiResourceInfo, ClusterConnectionInfo, ClusterId, DiscoveryProgress, ResourceKey } from "@shared/types";
import { defaultKubernetesResources } from "@shared/default-resources";
import type { ResourceSearchField } from "../lib/resource-search";
import { api, call, errorText } from "../lib/api";
import { clearClusterYamlDrafts, discardYamlDraft, dockYamlDraftKey, paneYamlDraftKey } from "../lib/yaml-drafts";
import { clearPodFileMemory } from "../lib/pod-file-memory";
import { clearStatusTooltipCache } from "../lib/status-tooltip";
import { clearResourceAccessCache } from "../lib/use-resource-access";
import { toast } from "../design-system/components/Toast";

export type DetailTab =
  | "overview"
  | "details"
  | "yaml"
  | "events"
  | "related"
  | "map"
  | "logs"
  | "files"
  | "metrics";

/** Where a new editor pane is created relative to its source pane. */
export type SplitDirection = "right" | "down";

export interface KindState {
  search: string;
  /** What the search box matches: general fields (default), label keys or annotation keys. */
  searchField: ResourceSearchField;
  regex: boolean;
  sort: { key: string; direction: "asc" | "desc" } | null;
  filters: Record<string, string[]>;
  hiddenColumns: string[];
  columnWidths: Record<string, number>;
  /** Column keys frozen to the left edge of the table. */
  pinnedColumns: string[];
  /** Show only resources with a warning/error status. */
  problemsOnly: boolean;
}

export type TerminalTarget =
  | { type: "local"; cwd?: string; clusterId?: ClusterId; namespace?: string }
  | {
      type: "pod";
      clusterId: ClusterId;
      namespace: string;
      pod: string;
      container: string;
      shell?: string;
      /** `attach` connects to the running process; otherwise a shell is exec'd. */
      mode?: "exec" | "attach";
      /** Node debug shell: mLens created this pod, so closing the tab deletes it. */
      managedPod?: boolean;
    };

export interface TerminalTab {
  id: string;
  kind: "terminal";
  title: string;
  target: TerminalTarget;
}

/** Bottom-dock tab holding the multi-document or single-resource YAML editor. */
export interface YamlTab {
  id: string;
  kind: "yaml";
  title: string;
  /** Resource being edited; absent for the create-from-YAML surface. */
  target?: ResourceKey;
  /** Open the single-resource editor directly in edit mode. */
  startEditing?: boolean;
  /** Bumped by the header pencil to re-enter edit mode without a remount. */
  editRequest?: number;
  /** Initial buffer for the create-from-YAML surface (guided create → YAML). */
  initialYaml?: string;
  /** Bumped when a new initial buffer must replace the current draft. */
  seed?: number;
}

export interface LogsDockTab {
  id: string;
  kind: "logs";
  title: string;
  target: ResourceKey;
  /** Container requested from the Logs action menu. */
  container?: string;
}

export type DockTab = TerminalTab | YamlTab | LogsDockTab;

export interface EditorPaneState {
  id: string;
  /** Absolute cell in the 2×2 layout grid: 0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right. */
  slot: number;
  tabs: ResourceKey[];
  active: ResourceKey | null;
  /** Inner details tab (Overview / Details / YAML / …) kept per pane. */
  tab: DetailTab;
  /** Container requested from the Logs action when logs open in the pane. */
  logsContainer?: string;
  /** Back history for this pane. */
  history: ResourceKey[];
}

export interface EditorState {
  panes: EditorPaneState[];
  activePaneId: string;
  /** Editor-area width in px (dragged on the left edge). */
  width: number;
  /** Editor area collapsed to the tray / pill; its tabs stay open. */
  minimized: boolean;
  /** Fraction of the width given to the left column when split in two. */
  columnSplit: number;
  /** Fraction of the height given to the top row when split in two. */
  rowSplit: number;
}

export type ConnectStage = "api" | "done";

export interface ClusterSession {
  clusterId: ClusterId;
  status: "idle" | "connecting" | "connected" | "error";
  info: ClusterConnectionInfo | null;
  error?: string;
  /** Real progress of initialize(): which step runs and how far we are. */
  connectStage?: ConnectStage;
  connectPercent?: number;
  namespaces: string[];
  resources: ApiResourceInfo[];
  /**
   * `resources` is the built-in Kubernetes 1.32 seed until the first base
   * discovery response replaces it with the cluster's real inventory.
   */
  catalogSeeded?: boolean;
  /** API discovery is still running in the background after the UI opened. */
  discovering?: boolean;
  discoveryError?: string;
  /** API groups/requests that failed while the rest of the catalog was usable. */
  discoveryWarnings?: string[];
  /** Live 0–100% progress of the running discovery (base, then full phase). */
  discoveryPercent?: number;
  selectedNamespaces: string[];
  selectedKind: { apiVersion: string; kind: string } | null;
  kindStates: Record<string, KindState>;
  expandedGroups: Record<string, boolean>;
  sidebarWidth: number;
  /** VS Code-like editor area: split panes with resource tabs. */
  editor: EditorState;
  dock: {
    open: boolean;
    height: number;
    tabs: DockTab[];
    activeTabId: string | null;
  };
}

interface SessionStore {
  sessions: Record<ClusterId, ClusterSession>;
  ensureSession: (id: ClusterId, selectedNamespaces?: string[]) => ClusterSession;
  initialize: (id: ClusterId) => Promise<void>;
  /** Re-run a failed connect without unmounting the cluster tab. */
  retryConnect: (id: ClusterId) => Promise<void>;
  /** Re-run API discovery without reconnecting; shows partial results and warnings. */
  refreshDiscovery: (id: ClusterId, force?: boolean) => Promise<void>;
  /** Adopt one streamed discovery progress update from main. */
  applyDiscoveryProgress: (progress: DiscoveryProgress) => void;
  /** Cancel an in-flight connect and drop its session (Back / Cancel). */
  cancelConnect: (id: ClusterId) => void;
  dispose: (id: ClusterId) => void;
  setSelectedNamespaces: (id: ClusterId, namespaces: string[]) => void;
  refreshNamespaces: (id: ClusterId) => Promise<void>;
  selectKind: (id: ClusterId, kind: { apiVersion: string; kind: string }) => void;
  kindState: (id: ClusterId, apiVersion: string, kind: string) => KindState;
  updateKindState: (
    id: ClusterId,
    apiVersion: string,
    kind: string,
    patch: Partial<KindState> | ((state: KindState) => KindState),
  ) => void;
  toggleGroup: (id: ClusterId, group: string, currentExpanded?: boolean) => void;
  setSidebarWidth: (id: ClusterId, width: number) => void;
  /** Opens/activates a resource in the active editor pane. */
  openDetails: (id: ClusterId, ref: ResourceKey) => void;
  /** Opens/activates a resource in a specific pane (Related/Details navigation). */
  openInPane: (id: ClusterId, paneId: string, ref: ResourceKey) => void;
  /** Splits the active pane and opens the resource in the new one. */
  openDetailsInNewPane: (id: ClusterId, ref: ResourceKey, direction: SplitDirection) => void;
  setDetailsTab: (id: ClusterId, tab: DetailTab) => void;
  setPaneTab: (id: ClusterId, paneId: string, tab: DetailTab) => void;
  setPaneLogsContainer: (id: ClusterId, paneId: string, container?: string) => void;
  /** Closes the active tab of the active pane (kept as the Escape/⌘W action). */
  closeDetails: (id: ClusterId) => void;
  minimizeDetails: (id: ClusterId) => void;
  /** Minimize/restore the editor area without closing any tab. */
  toggleDetails: (id: ClusterId) => void;
  restoreDetails: (id: ClusterId) => void;
  activateResource: (id: ClusterId, ref: ResourceKey) => void;
  closeResourceTab: (id: ClusterId, ref: ResourceKey) => void;
  closePaneTab: (id: ClusterId, paneId: string, ref: ResourceKey) => void;
  closeOtherPaneTabs: (id: ClusterId, paneId: string, ref: ResourceKey) => void;
  closePaneTabsToRight: (id: ClusterId, paneId: string, ref: ResourceKey) => void;
  detailsBack: (id: ClusterId) => void;
  paneBack: (id: ClusterId, paneId: string) => void;
  setActivePane: (id: ClusterId, paneId: string) => void;
  moveTab: (id: ClusterId, sourcePaneId: string, targetPaneId: string, ref: ResourceKey) => void;
  reorderTab: (id: ClusterId, paneId: string, ref: ResourceKey, toIndex: number) => void;
  setEditorWidth: (id: ClusterId, width: number) => void;
  setEditorSplit: (id: ClusterId, patch: { columnSplit?: number; rowSplit?: number }) => void;
  openTerminal: (id: ClusterId, target: TerminalTarget) => void;
  /** Opens (or focuses) the dock's multi-document YAML editor tab. */
  openYamlTab: (
    id: ClusterId,
    target?: ResourceKey,
    startEditing?: boolean,
    initialYaml?: string,
  ) => void;
  openLogsTab: (id: ClusterId, target: ResourceKey, container?: string) => void;
  closeTerminal: (id: ClusterId, tabId: string) => void;
  /** Drag one dock tab (terminal/YAML/logs) before another. */
  reorderDockTab: (id: ClusterId, sourceId: string, targetId: string) => void;
  selectTerminal: (id: ClusterId, tabId: string) => void;
  setDock: (id: ClusterId, patch: Partial<ClusterSession["dock"]>) => void;
}

export const emptyKindState = (): KindState => ({
  search: "",
  searchField: "general",
  regex: false,
  sort: null,
  filters: {},
  hiddenColumns: [],
  columnWidths: {},
  pinnedColumns: [],
  problemsOnly: false,
});

function createSession(id: ClusterId, selectedNamespaces: string[] = [], sidebarWidth = 236, dockHeight = 340): ClusterSession {
  const pane = newEditorPane(0);
  return {
    clusterId: id,
    status: "idle",
    info: null,
    namespaces: [],
    resources: defaultKubernetesResources(),
    catalogSeeded: true,
    selectedNamespaces,
    selectedKind: null,
    kindStates: {},
    expandedGroups: {},
    sidebarWidth,
    editor: {
      panes: [pane],
      activePaneId: pane.id,
      width: 560,
      minimized: false,
      columnSplit: 0.5,
      rowSplit: 0.5,
    },
    dock: { open: false, height: dockHeight, tabs: [], activeTabId: null },
  };
}

export const kindKey = (apiVersion: string, kind: string): string => `${apiVersion}|${kind}`;

export function sameRef(a: ResourceKey, b: ResourceKey): boolean {
  return (
    a.apiVersion === b.apiVersion &&
    a.kind === b.kind &&
    a.namespace === b.namespace &&
    a.name === b.name
  );
}

let paneSequence = 0;

/** A fresh, empty editor pane occupying one cell of the 2×2 grid. */
export function newEditorPane(slot: number): EditorPaneState {
  paneSequence += 1;
  return {
    id: `pane-${Date.now().toString(36)}-${paneSequence}`,
    slot,
    tabs: [],
    active: null,
    tab: "overview",
    history: [],
  };
}

/** Columns/rows are derived from each pane's absolute slot (2×2 max). */
export function editorLayout(panes: EditorPaneState[]): { columns: 1 | 2; rows: 1 | 2 } {
  return {
    columns: panes.some((pane) => pane.slot % 2 === 1) ? 2 : 1,
    rows: panes.some((pane) => pane.slot >= 2) ? 2 : 1,
  };
}

export function activePaneOf(session: ClusterSession | undefined): EditorPaneState | undefined {
  if (!session) return undefined;
  return (
    session.editor.panes.find((pane) => pane.id === session.editor.activePaneId) ??
    session.editor.panes[0]
  );
}

export function hasEditorTab(session: ClusterSession | undefined): boolean {
  return !!session && session.editor.panes.some((pane) => pane.active !== null);
}

/** Re-pack panes into the smallest sensible 2×2 layout after a pane closes. */
function compactPanes(panes: EditorPaneState[]): EditorPaneState[] {
  const sorted = [...panes].sort((left, right) => left.slot - right.slot);
  if (sorted.length === 2) {
    // Keep the axis from the previous layout: same column → stacked, else side by side.
    const stacked = sorted.every((pane) => pane.slot % 2 === 0);
    const slots = stacked ? [0, 2] : [0, 1];
    return sorted.map((pane, index) => ({ ...pane, slot: slots[index] }));
  }
  return sorted.map((pane, index) => ({ ...pane, slot: Math.min(index, 3) }));
}

/** Opens (or re-activates) a resource inside one pane, preserving per-pane history. */
function withOpenedRef(pane: EditorPaneState, ref: ResourceKey, resources: ApiResourceInfo[]): EditorPaneState {
  const same = pane.active !== null && sameRef(pane.active, ref);
  const history =
    !same && pane.active ? [pane.active, ...pane.history].slice(0, 25) : pane.history;
  const target = resources.find(
    (entry) => entry.apiVersion === ref.apiVersion && entry.kind === ref.kind,
  );
  // Custom resources open on Details (Freelens field order) instead of a
  // generic Overview; users can switch to Overview/YAML at any time.
  const defaultTab: DetailTab = target?.isCrd ? "details" : "overview";
  const tab = same
    ? pane.tab
    : ref.kind !== "Pod" && (pane.tab === "logs" || pane.tab === "files")
      ? "overview"
      : defaultTab;
  const exists = pane.tabs.some((entry) => sameRef(entry, ref));
  return {
    ...pane,
    tabs: exists ? pane.tabs : [...pane.tabs, ref],
    active: ref,
    tab,
    history,
  };
}

/** Clicking an already-open tab keeps that pane's inner tab. */
function withActivatedRef(pane: EditorPaneState, ref: ResourceKey): EditorPaneState {
  const exists = pane.tabs.some((entry) => sameRef(entry, ref));
  return {
    ...pane,
    tabs: exists ? pane.tabs : [...pane.tabs, ref],
    active: ref,
    tab: ref.kind !== "Pod" && pane.tab === "logs" ? "overview" : pane.tab,
  };
}

type EditorPatch = Partial<EditorState>;

function applyEditor(
  state: { sessions: Record<ClusterId, ClusterSession> },
  id: ClusterId,
  session: ClusterSession,
  patch: EditorPatch,
) {
  return {
    sessions: {
      ...state.sessions,
      [id]: { ...session, editor: { ...session.editor, ...patch } },
    },
  };
}

function closeTab(
  state: { sessions: Record<ClusterId, ClusterSession> },
  id: ClusterId,
  session: ClusterSession,
  paneId: string,
  ref: ResourceKey,
) {
  const panes = session.editor.panes
    .map((pane) => {
      if (pane.id !== paneId) return pane;
      const index = pane.tabs.findIndex((tab) => sameRef(tab, ref));
      if (index < 0) return pane;
      const tabs = pane.tabs.filter((tab) => !sameRef(tab, ref));
      const isActive = pane.active !== null && sameRef(pane.active, ref);
      const fallback = isActive ? (tabs[Math.max(0, index - 1)] ?? tabs[0] ?? null) : pane.active;
      return { ...pane, tabs, active: fallback };
    })
    .filter((pane) => pane.tabs.length > 0);
  const compacted = panes.length > 0 ? compactPanes(panes) : [newEditorPane(0)];
  const activeExists = compacted.some((pane) => pane.id === session.editor.activePaneId);
  if (!compacted.some((pane) => pane.tabs.some((tab) => sameRef(tab, ref)))) {
    discardYamlDraft(paneYamlDraftKey(id, ref));
  }
  return applyEditor(state, id, session, {
    panes: compacted,
    activePaneId: activeExists ? session.editor.activePaneId : compacted[0].id,
  });
}

function backPane(
  state: { sessions: Record<ClusterId, ClusterSession> },
  id: ClusterId,
  session: ClusterSession,
  paneId: string,
) {
  const pane = session.editor.panes.find((entry) => entry.id === paneId);
  if (!pane || pane.history.length === 0) return state;
  const [previous, ...rest] = pane.history;
  return applyEditor(state, id, session, {
    panes: session.editor.panes.map((entry) =>
      entry.id === paneId
        ? {
            ...entry,
            active: previous,
            history: rest,
            tab: previous.kind !== "Pod" && entry.tab === "logs" ? "overview" : entry.tab,
            tabs: entry.tabs.some((tab) => sameRef(tab, previous))
              ? entry.tabs
              : [...entry.tabs, previous],
          }
        : entry,
    ),
    activePaneId: paneId,
  });
}

/**
 * Every connect attempt gets a run token. Cancel/retry bump it, and a late
 * reply from an aborted API request is then ignored instead of flipping the
 * session back to `error` (or popping a toast) after the user already left.
 */
const connectRuns = new Map<ClusterId, number>();

function nextConnectRun(id: ClusterId): number {
  const run = (connectRuns.get(id) ?? 0) + 1;
  connectRuns.set(id, run);
  return run;
}

function isCurrentRun(id: ClusterId, run: number): boolean {
  return connectRuns.get(id) === run;
}

/**
 * Discovery has its own run token: a retry must supersede an older in-flight
 * discovery, and a reply that arrives after a disconnect/reconnect must not be
 * written into the new session.
 */
const discoveryRuns = new Map<ClusterId, number>();

function nextDiscoveryRun(id: ClusterId): number {
  const run = (discoveryRuns.get(id) ?? 0) + 1;
  discoveryRuns.set(id, run);
  return run;
}

function isCurrentDiscoveryRun(id: ClusterId, run: number): boolean {
  return discoveryRuns.get(id) === run;
}

/** Map a phase's done/total onto the single 0–100% header indicator. */
function discoveryPercentFor(progress: DiscoveryProgress): number {
  const total = Math.max(1, progress.total);
  const fraction = Math.max(0, Math.min(1, progress.done / total));
  const percent = progress.phase === "base" ? fraction * 50 : 50 + fraction * 50;
  return Math.max(0, Math.min(100, Math.round(percent)));
}

/**
 * Drop every renderer-side cache that belongs to one cluster. Called when the
 * tab is closed (dispose/cancel), so the session, its resource-access promises,
 * Pod-file history and YAML drafts can be collected instead of staying reachable
 * from module-level maps for the rest of the app's life.
 */
function clearClusterCaches(id: ClusterId): void {
  clearClusterYamlDrafts(id);
  clearPodFileMemory(id);
  clearStatusTooltipCache(id);
  clearResourceAccessCache(id);
  nextConnectRun(id);
  connectRuns.delete(id);
  nextDiscoveryRun(id);
  discoveryRuns.delete(id);
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  sessions: {},

  ensureSession: (id, selectedNamespaces) => {
    const existing = get().sessions[id];
    if (existing) return existing;
    const session = createSession(id, selectedNamespaces ?? []);
    set((state) => ({ sessions: { ...state.sessions, [id]: session } }));
    return session;
  },

  initialize: async (id) => {
    const current = get().ensureSession(id);
    if (current.status === "connected" || current.status === "connecting") return;

    const run = nextConnectRun(id);
    const progress = (connectStage: ConnectStage, connectPercent: number) => {
      if (!isCurrentRun(id, run)) return;
      set((state) => ({
        sessions: {
          ...state.sessions,
          [id]: {
            ...state.sessions[id],
            status: "connecting",
            error: undefined,
            connectStage,
            connectPercent,
          },
        },
      }));
    };

    progress("api", 5);
    try {
      // Main returns after /version + namespaces. Full API discovery is the
      // expensive part on large clusters and now runs after the workspace is
      // visible, so connecting feels instant like Freelens.
      const info = await call(api.clusters.connect(id));
      if (!isCurrentRun(id, run)) return;

      set((state) => ({
        sessions: {
          ...state.sessions,
          [id]: {
            ...state.sessions[id],
            status: "connected",
            info,
            connectStage: "done",
            connectPercent: 100,
            namespaces: info.namespaces,
            resources:
              state.sessions[id].resources.length > 0
                ? state.sessions[id].resources
                : defaultKubernetesResources(),
            catalogSeeded: state.sessions[id].catalogSeeded ?? true,
            discovering: true,
            discoveryError: undefined,
            discoveryWarnings: [],
            selectedNamespaces: state.sessions[id].selectedNamespaces,
            selectedKind: state.sessions[id].selectedKind ?? { apiVersion: "", kind: "__overview__" },
          },
        },
      }));

      // The namespace list is not part of connect (it can take seconds on a
      // large cluster): fetch it after the workspace opens and fill the
      // selector. A denied list leaves the saved selection untouched.
      void get().refreshNamespaces(id).catch(() => undefined);

      // Discovery is not part of the connect await: the workspace is visible
      // while it runs, and a partial/failed inventory is retryable from the
      // sidebar without reconnecting.
      void get().refreshDiscovery(id, false);
    } catch (error) {
      // Cancelled or superseded attempts stay silent; the screen already moved
      // on to the catalog or a new connection attempt.
      if (!isCurrentRun(id, run) || !get().sessions[id]) return;
      set((state) => ({
        sessions: {
          ...state.sessions,
          [id]: { ...state.sessions[id], status: "error", error: errorText(error) },
        },
      }));
    }
  },

  retryConnect: async (id) => {
    // Invalidate the failed run and abort any request still in main, then start
    // again without removing the session (so the cluster tab does not flicker
    // or disappear for a frame).
    nextConnectRun(id);
    nextDiscoveryRun(id);
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            status: "idle",
            error: undefined,
            connectStage: "api",
            connectPercent: 0,
            discoveryError: undefined,
            discoveryPercent: undefined,
            discoveryWarnings: [],
          },
        },
      };
    });
    await api.clusters.disconnect(id).catch(() => undefined);
    await get().initialize(id);
  },

  applyDiscoveryProgress: (progress) => {
    const percent = discoveryPercentFor(progress);
    set((state) => {
      const current = state.sessions[progress.clusterId];
      if (!current) return state;
      // Progress from a background lookup (e.g. resolving an unknown kind)
      // must not tick the header when no discovery indicator is running.
      if (!current.discovering && current.status !== "connecting") return state;
      if (current.discoveryPercent === percent) return state;
      return {
        sessions: {
          ...state.sessions,
          [progress.clusterId]: { ...current, discoveryPercent: percent },
        },
      };
    });
  },

  refreshDiscovery: async (id, force = true) => {
    const session = get().sessions[id];
    if (!session || session.status !== "connected") return;
    const run = nextDiscoveryRun(id);
    set((state) => {
      const current = state.sessions[id];
      if (!current || current.status !== "connected") return state;
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...current,
            discovering: true,
            discoveryError: undefined,
            discoveryPercent: force ? 0 : (current.discoveryPercent ?? 0),
          },
        },
      };
    });
    try {
      // Phase 1: core + built-in groups. The standard catalog paints while the
      // CRD-served groups are still being enumerated.
      const base = await call(api.resources.discover(id, force, "base"));
      if (!isCurrentDiscoveryRun(id, run)) return;
      set((state) => {
        const current = state.sessions[id];
        if (!current || current.status !== "connected") return state;
        // On the first base response replace the 1.32 seed with the cluster's
        // real built-in inventory. Later refreshes merge instead: an open CRD
        // table must not disappear from the sidebar (or lose its `get` index)
        // while phase 2 runs.
        const byKey = new Map<string, ApiResourceInfo>();
        if (!current.catalogSeeded) {
          for (const resource of current.resources) {
            byKey.set(`${resource.apiVersion}|${resource.kind}`, resource);
          }
        }
        for (const resource of base.resources) {
          byKey.set(`${resource.apiVersion}|${resource.kind}`, resource);
        }
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...current,
              resources: [...byKey.values()],
              catalogSeeded: false,
              discovering: true,
              discoveryError: undefined,
              discoveryPercent: Math.max(current.discoveryPercent ?? 0, 50),
              discoveryWarnings: base.warnings,
            },
          },
        };
      });

      // Phase 2: the CRD-served groups. `force: false` reuses the base we just
      // read; a forced base refresh already invalidated the main-side full
      // cache, so this still fetches every CRD group.
      const result = await call(api.resources.discover(id, false, "full"));
      if (!isCurrentDiscoveryRun(id, run)) return;
      set((state) => {
        const current = state.sessions[id];
        if (!current || current.status !== "connected") return state;
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...current,
              resources: result.resources,
              catalogSeeded: false,
              discovering: false,
              discoveryError: undefined,
              discoveryPercent: undefined,
              discoveryWarnings: result.warnings,
            },
          },
        };
      });
    } catch (error) {
      if (!isCurrentDiscoveryRun(id, run)) return;
      set((state) => {
        const current = state.sessions[id];
        if (!current || current.status !== "connected") return state;
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...current,
              discovering: false,
              discoveryError: errorText(error),
              discoveryPercent: undefined,
              discoveryWarnings: [],
            },
          },
        };
      });
    }
  },

  cancelConnect: (id) => {
    clearClusterCaches(id);
    set((state) => {
      if (!state.sessions[id]) return state;
      const next = { ...state.sessions };
      delete next[id];
      return { sessions: next };
    });
    // Abort the in-flight main-process request; the late reply is ignored.
    void api.clusters.disconnect(id).catch(() => undefined);
  },

  dispose: (id) => {
    clearClusterCaches(id);
    set((state) => {
      const next = { ...state.sessions };
      delete next[id];
      return { sessions: next };
    });
  },

  setSelectedNamespaces: (id, namespaces) => {
    set((state) => ({
      sessions: { ...state.sessions, [id]: { ...state.sessions[id], selectedNamespaces: namespaces } },
    }));
  },

  refreshNamespaces: async (id) => {
    const namespaces = await call(api.clusters.namespaces(id));
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const names = namespaces.map((entry) => entry.name);
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            namespaces: names,
            info: session.info ? { ...session.info, namespaces: names } : session.info,
            selectedNamespaces: session.selectedNamespaces.filter((entry) => names.includes(entry)),
          },
        },
      };
    });
  },

  selectKind: (id, kind) => {
    set((state) => ({
      sessions: {
        ...state.sessions,
        [id]: { ...state.sessions[id], selectedKind: kind },
      },
    }));
  },

  kindState: (id, apiVersion, kind) => {
    const session = get().sessions[id];
    return session?.kindStates[kindKey(apiVersion, kind)] ?? emptyKindState();
  },

  updateKindState: (id, apiVersion, kind, patch) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const key = kindKey(apiVersion, kind);
      const previous = session.kindStates[key] ?? emptyKindState();
      const next = typeof patch === "function" ? patch(previous) : { ...previous, ...patch };
      return {
        sessions: {
          ...state.sessions,
          [id]: { ...session, kindStates: { ...session.kindStates, [key]: next } },
        },
      };
    });
  },

  toggleGroup: (id, group, currentExpanded) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      // Match the renderer default: only the Custom Resources parent starts
      // collapsed.
      const expanded = currentExpanded ?? session.expandedGroups[group] ?? true;
      return {
        sessions: {
          ...state.sessions,
          [id]: { ...session, expandedGroups: { ...session.expandedGroups, [group]: !expanded } },
        },
      };
    });
  },

  setSidebarWidth: (id, width) => {
    set((state) => ({
      sessions: { ...state.sessions, [id]: { ...state.sessions[id], sidebarWidth: width } },
    }));
  },

  openDetails: (id, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const pane = activePaneOf(session);
      if (!pane) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) =>
          entry.id === pane.id ? withOpenedRef(entry, ref, session.resources) : entry,
        ),
        activePaneId: pane.id,
        minimized: false,
      });
    });
  },

  openInPane: (id, paneId, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const pane = session.editor.panes.find((entry) => entry.id === paneId) ?? activePaneOf(session);
      if (!pane) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) =>
          entry.id === pane.id ? withOpenedRef(entry, ref, session.resources) : entry,
        ),
        activePaneId: pane.id,
        minimized: false,
      });
    });
  },

  openDetailsInNewPane: (id, ref, direction) => {
    set((state) => {
      const session = state.sessions[id];
      const source = session && activePaneOf(session);
      if (!session || !source) return state;
      const targetSlot =
        direction === "right"
          ? source.slot % 2 === 0
            ? source.slot + 1
            : -1
          : source.slot < 2
            ? source.slot + 2
            : -1;
      if (targetSlot < 0 || targetSlot > 3) return state;
      if (session.editor.panes.some((pane) => pane.slot === targetSlot)) return state;
      const pane = withOpenedRef(newEditorPane(targetSlot), ref, session.resources);
      return applyEditor(state, id, session, {
        panes: [...session.editor.panes, pane],
        activePaneId: pane.id,
        minimized: false,
      });
    });
  },

  setDetailsTab: (id, tab) => {
    set((state) => {
      const session = state.sessions[id];
      const pane = session && activePaneOf(session);
      if (!session || !pane) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) => (entry.id === pane.id ? { ...entry, tab } : entry)),
      });
    });
  },

  setPaneTab: (id, paneId, tab) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) => (entry.id === paneId ? { ...entry, tab } : entry)),
      });
    });
  },

  setPaneLogsContainer: (id, paneId, container) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) =>
          entry.id === paneId ? { ...entry, logsContainer: container } : entry,
        ),
      });
    });
  },

  closeDetails: (id) => {
    set((state) => {
      const session = state.sessions[id];
      const pane = session && activePaneOf(session);
      if (!session || !pane?.active) return state;
      return closeTab(state, id, session, pane.id, pane.active);
    });
  },

  activateResource: (id, ref) => {
    set((state) => {
      const session = state.sessions[id];
      const pane = session && activePaneOf(session);
      if (!session || !pane) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) =>
          entry.id === pane.id ? withActivatedRef(entry, ref) : entry,
        ),
        activePaneId: pane.id,
        minimized: false,
      });
    });
  },

  minimizeDetails: (id) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session || !hasEditorTab(session)) return state;
      return applyEditor(state, id, session, { minimized: true });
    });
  },

  toggleDetails: (id) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      if (!session.editor.minimized && !hasEditorTab(session)) return state;
      return applyEditor(state, id, session, { minimized: !session.editor.minimized });
    });
  },

  restoreDetails: (id) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return applyEditor(state, id, session, { minimized: false });
    });
  },

  closeResourceTab: (id, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const active = activePaneOf(session);
      const pane =
        (active?.tabs.some((tab) => sameRef(tab, ref)) ? active : null) ??
        session.editor.panes.find((entry) => entry.tabs.some((tab) => sameRef(tab, ref)));
      if (!pane) return state;
      return closeTab(state, id, session, pane.id, ref);
    });
  },

  closePaneTab: (id, paneId, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return closeTab(state, id, session, paneId, ref);
    });
  },

  closeOtherPaneTabs: (id, paneId, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const panes = session.editor.panes.map((entry) =>
        entry.id === paneId ? { ...entry, tabs: [ref], active: ref } : entry,
      );
      const pane = session.editor.panes.find((entry) => entry.id === paneId);
      for (const tab of pane?.tabs ?? []) {
        if (sameRef(tab, ref)) continue;
        if (!panes.some((entry) => entry.tabs.some((candidate) => sameRef(candidate, tab)))) {
          discardYamlDraft(paneYamlDraftKey(id, tab));
        }
      }
      return applyEditor(state, id, session, { panes });
    });
  },

  closePaneTabsToRight: (id, paneId, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const panes = session.editor.panes.map((entry) => {
        if (entry.id !== paneId) return entry;
        const index = entry.tabs.findIndex((tab) => sameRef(tab, ref));
        if (index < 0) return entry;
        const tabs = entry.tabs.slice(0, index + 1);
        const active = entry.active && tabs.some((tab) => sameRef(tab, entry.active!)) ? entry.active : ref;
        return { ...entry, tabs, active };
      });
      const source = session.editor.panes.find((entry) => entry.id === paneId);
      const keptIndex = source ? source.tabs.findIndex((tab) => sameRef(tab, ref)) : -1;
      for (const tab of keptIndex >= 0 ? source!.tabs.slice(keptIndex + 1) : []) {
        if (!panes.some((entry) => entry.tabs.some((candidate) => sameRef(candidate, tab)))) {
          discardYamlDraft(paneYamlDraftKey(id, tab));
        }
      }
      return applyEditor(state, id, session, { panes });
    });
  },

  detailsBack: (id) => {
    set((state) => {
      const session = state.sessions[id];
      const pane = session && activePaneOf(session);
      if (!session || !pane) return state;
      return backPane(state, id, session, pane.id);
    });
  },

  paneBack: (id, paneId) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return backPane(state, id, session, paneId);
    });
  },

  setActivePane: (id, paneId) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session || session.editor.activePaneId === paneId) return state;
      return applyEditor(state, id, session, { activePaneId: paneId });
    });
  },

  moveTab: (id, sourcePaneId, targetPaneId, ref) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session || sourcePaneId === targetPaneId) return state;
      const source = session.editor.panes.find((pane) => pane.id === sourcePaneId);
      const target = session.editor.panes.find((pane) => pane.id === targetPaneId);
      if (!source || !target || !source.tabs.some((tab) => sameRef(tab, ref))) return state;
      const panes = session.editor.panes
        .map((pane) => {
          if (pane.id === sourcePaneId) {
            const tabs = pane.tabs.filter((tab) => !sameRef(tab, ref));
            return {
              ...pane,
              tabs,
              active: pane.active && sameRef(pane.active, ref) ? (tabs[0] ?? null) : pane.active,
            };
          }
          if (pane.id === targetPaneId) {
            const exists = pane.tabs.some((tab) => sameRef(tab, ref));
            return { ...pane, tabs: exists ? pane.tabs : [...pane.tabs, ref], active: ref };
          }
          return pane;
        })
        .filter((pane) => pane.tabs.length > 0);
      const compacted = compactPanes(panes);
      const activeExists = compacted.some((pane) => pane.id === session.editor.activePaneId);
      return applyEditor(state, id, session, {
        panes: compacted,
        activePaneId: activeExists ? session.editor.activePaneId : targetPaneId,
        minimized: false,
      });
    });
  },

  reorderTab: (id, paneId, ref, toIndex) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return applyEditor(state, id, session, {
        panes: session.editor.panes.map((entry) => {
          if (entry.id !== paneId) return entry;
          const from = entry.tabs.findIndex((tab) => sameRef(tab, ref));
          if (from < 0) return entry;
          const tabs = [...entry.tabs];
          const [moved] = tabs.splice(from, 1);
          tabs.splice(Math.max(0, Math.min(tabs.length, toIndex)), 0, moved);
          return { ...entry, tabs };
        }),
      });
    });
  },

  setEditorWidth: (id, width) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return applyEditor(state, id, session, { width: Math.min(Math.max(360, Math.round(width)), 1400) });
    });
  },

  setEditorSplit: (id, patch) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const clamp = (value: number | undefined, fallback: number) =>
        value === undefined ? fallback : Math.min(0.8, Math.max(0.2, value));
      return applyEditor(state, id, session, {
        columnSplit: clamp(patch.columnSplit, session.editor.columnSplit),
        rowSplit: clamp(patch.rowSplit, session.editor.rowSplit),
      });
    });
  },

  openTerminal: (id, requestedTarget) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const target: TerminalTarget =
        requestedTarget.type === "local"
          ? {
              ...requestedTarget,
              clusterId: requestedTarget.clusterId ?? id,
              namespace:
                requestedTarget.namespace ??
                (session.selectedNamespaces.length === 1 ? session.selectedNamespaces[0] : undefined),
            }
          : requestedTarget;
      const existing = session.dock.tabs.find((tab) => {
        if (tab.kind !== "terminal") return false;
        if (tab.target.type !== target.type) return false;
        if (tab.target.type === "pod" && target.type === "pod") {
          return (
            tab.target.clusterId === target.clusterId &&
            tab.target.namespace === target.namespace &&
            tab.target.pod === target.pod &&
            tab.target.container === target.container &&
            (tab.target.mode ?? "exec") === (target.mode ?? "exec")
          );
        }
        return false;
      });
      if (existing) {
        return {
          sessions: {
            ...state.sessions,
            [id]: { ...session, dock: { ...session.dock, open: true, activeTabId: existing.id } },
          },
        };
      }
      const index = session.dock.tabs.length + 1;
      const title =
        target.type === "pod"
          ? `${target.mode === "attach" ? "Attach" : "Exec"} · ${target.pod}${target.container ? ` / ${target.container}` : ""}`
          : `Terminal ${index}`;
      const tab: TerminalTab = {
        id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "terminal",
        title,
        target,
      };
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            dock: {
              ...session.dock,
              open: true,
              tabs: [...session.dock.tabs, tab],
              activeTabId: tab.id,
            },
          },
        },
      };
    });
  },

  openYamlTab: (id, target, startEditing, initialYaml) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const existing = session.dock.tabs.find(
        (tab) =>
          tab.kind === "yaml" &&
          (target ? Boolean(tab.target && sameRef(tab.target, target)) : !tab.target),
      );
      if (existing) {
        // Re-activate the tab and ask the editor to enter edit mode. Never
        // re-create it: that unmounts Monaco and silently drops the buffer.
        const editRequest =
          target && startEditing && existing.kind === "yaml"
            ? (existing.editRequest ?? 0) + 1
            : undefined;
        const seed =
          !target && initialYaml !== undefined && existing.kind === "yaml"
            ? (existing.seed ?? 0) + 1
            : undefined;
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...session,
              dock: {
                ...session.dock,
                open: true,
                tabs: session.dock.tabs.map((entry) =>
                  entry.id === existing.id
                    ? {
                        ...entry,
                        ...(editRequest !== undefined
                          ? { startEditing: true, editRequest }
                          : {}),
                        ...(seed !== undefined ? { initialYaml, seed } : {}),
                      }
                    : entry,
                ),
                activeTabId: existing.id,
              },
            },
          },
        };
      }
      const tab: YamlTab = {
        id: `yaml-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "yaml",
        title: target ? `${target.name} · YAML` : "Create from YAML",
        target,
        startEditing: Boolean(target && startEditing),
        editRequest: target && startEditing ? 1 : 0,
        ...(!target && initialYaml !== undefined ? { initialYaml, seed: 1 } : {}),
      };
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            dock: {
              ...session.dock,
              open: true,
              tabs: [...session.dock.tabs, tab],
              activeTabId: tab.id,
            },
          },
        },
      };
    });
  },

  openLogsTab: (id, target, container) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const existing = session.dock.tabs.find(
        (tab) => tab.kind === "logs" && sameRef(tab.target, target),
      );
      if (existing) {
        return {
          sessions: {
            ...state.sessions,
            [id]: {
              ...session,
              dock: {
                ...session.dock,
                open: true,
                tabs: session.dock.tabs.map((tab) =>
                  tab.id === existing.id && tab.kind === "logs"
                    ? { ...tab, container: container ?? tab.container }
                    : tab,
                ),
                activeTabId: existing.id,
              },
            },
          },
        };
      }
      const tab: LogsDockTab = {
        id: `logs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: "logs",
        title: `${target.name} · Logs`,
        target,
        container,
      };
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            dock: {
              ...session.dock,
              open: true,
              tabs: [...session.dock.tabs, tab],
              activeTabId: tab.id,
            },
          },
        },
      };
    });
  },

  closeTerminal: (id, tabId) => {
    const closed = get().sessions[id]?.dock.tabs.find((tab) => tab.id === tabId);
    // The X already asked before discarding an unsaved YAML document.
    if (closed?.kind === "yaml") discardYamlDraft(dockYamlDraftKey(id, tabId));
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const tabs = session.dock.tabs.filter((tab) => tab.id !== tabId);
      const activeTabId =
        session.dock.activeTabId === tabId
          ? (tabs[tabs.length - 1]?.id ?? null)
          : session.dock.activeTabId;
      return {
        sessions: {
          ...state.sessions,
          [id]: {
            ...session,
            dock: { ...session.dock, tabs, activeTabId, open: tabs.length > 0 ? session.dock.open : false },
          },
        },
      };
    });
    // A node debug shell owns the pod it created: closing the console deletes
    // it, so repeated debugging does not leave privileged pods behind.
    if (closed?.kind === "terminal" && closed.target.type === "pod" && closed.target.managedPod) {
      const target = closed.target;
      void call(
        api.resources.delete({
          clusterId: id,
          apiVersion: "v1",
          kind: "Pod",
          namespace: target.namespace,
          name: target.pod,
          propagationPolicy: "Background",
        }),
      )
        .then(() => toast.success("Debug pod deleted", `${target.namespace}/${target.pod}`))
        .catch((error) => toast.error("Cannot delete debug pod", errorText(error)));
    }
  },

  reorderDockTab: (id, sourceId, targetId) => {
    if (sourceId === targetId) return;
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      const current = session.dock.tabs;
      const from = current.findIndex((tab) => tab.id === sourceId);
      const to = current.findIndex((tab) => tab.id === targetId);
      if (from < 0 || to < 0 || from === to) return state;
      const source = current[from];
      const next = current.filter((tab) => tab.id !== sourceId);
      const targetIndex = next.findIndex((tab) => tab.id === targetId);
      // Moving right inserts after the target; moving left inserts before it.
      next.splice(targetIndex + (from < to ? 1 : 0), 0, source);
      return {
        sessions: {
          ...state.sessions,
          [id]: { ...session, dock: { ...session.dock, tabs: next } },
        },
      };
    });
  },

  selectTerminal: (id, tabId) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return {
        sessions: {
          ...state.sessions,
          [id]: { ...session, dock: { ...session.dock, activeTabId: tabId } },
        },
      };
    });
  },

  setDock: (id, patch) => {
    set((state) => {
      const session = state.sessions[id];
      if (!session) return state;
      return {
        sessions: { ...state.sessions, [id]: { ...session, dock: { ...session.dock, ...patch } } },
      };
    });
  },
}));

/** Build the key used by the details drawer for a given API resource kind. */
export function childKey(apiVersion: string, kind: string, namespace: string | undefined, name: string): string {
  return `${apiVersion}|${kind}|${namespace ?? ""}|${name}`;
}

/**
 * A14: stable signature of the session fields cluster chrome renders (status +
 * connection info). Tabs, hotbar and catalog subscribe to this string instead
 * of the sessions map, so keystroke-level session writes (search, filters,
 * dock, drawer tabs) stop re-rendering the whole shell. The map itself is
 * read fresh through `getState()` whenever the signature changes.
 */
export function sessionChromeKey(sessions: Record<ClusterId, ClusterSession>): string {
  return Object.entries(sessions)
    .map(
      ([id, session]) =>
        `${id}=${session.status}/${session.info?.context ?? ""}/${session.info?.name ?? ""}/${session.info?.version ?? ""}`,
    )
    .join("\n");
}

/** Sessions map for cluster chrome — re-renders only on status/info changes. */
export function useChromeSessions(): Record<ClusterId, ClusterSession> {
  useSessionStore((state) => sessionChromeKey(state.sessions));
  return useSessionStore.getState().sessions;
}
