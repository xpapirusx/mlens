/**
 * Shared domain types between the Electron main process and the renderer.
 * No Electron or Node imports are allowed in this file.
 */

export type ClusterId = string;
/** Interface language for settings, tooltips and app chrome. */
export type AppLanguage = "en" | "ru";
/** Request categories that can independently use gzip compression. */
export const KUBE_GZIP_REQUEST_KINDS = [
  "discovery",
  "lists",
  "details",
  "metrics",
  "mutations",
] as const;
export type KubeGzipRequestKind = (typeof KUBE_GZIP_REQUEST_KINDS)[number];
export const DEFAULT_KUBE_GZIP_KINDS: Record<KubeGzipRequestKind, boolean> = {
  discovery: true,
  lists: true,
  details: true,
  metrics: true,
  mutations: true,
};
export type ThemeMode = "light" | "dark" | "system";
/** Global corner style: square, the default soft scale, or extra rounding. */
export type CornerStyle = "square" | "soft" | "round";
/** Terminal palette: follow the shell theme, or force dark/light. */
export type ColorTheme =
  | "radar"
  | "dracula"
  | "freelens"
  | "proton"
  | "synthwave"
  | "islands"
  | "github"
  | "night-owl"
  | "material"
  | "one-dark-pro"
  | "one-dark"
  | "catppuccin"
  | "jellybeans"
  | "adwaita"
  | "copilot"
  | "min"
  | "aura"
  | "slack"
  | "bluloco"
  | "github-light"
  | "om"
  | "vim"
  | "white"
  | "ayu"
  | "ayu-mirage"
  | "graphite"
  | "solarized"
  | "high-contrast"
  | "t-theme"
  | "t-theme-black"
  | "tg-theme"
  | "tg-theme-black"
  | "m-theme"
  | "m-theme-black";

/** CSS token name (without the leading `--`) → color value. */
export type ThemeColorMap = Record<string, string>;

export interface CustomThemeVariant {
  /** Shell tokens, e.g. `bg-surface`, `text-primary`, `color-brand`. */
  colors: ThemeColorMap;
  /** xterm palette keys: background, foreground, black … brightWhite. */
  terminalColors?: ThemeColorMap;
}

export interface CustomTheme {
  apiVersion: "mlens.app/v1";
  kind: "Theme";
  metadata: {
    name: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec: {
    displayName: string;
    description?: string;
    author?: string;
    dark?: CustomThemeVariant;
    light?: CustomThemeVariant;
  };
}

export interface ThemeFileError {
  file: string;
  error: string;
}

export interface ThemeList {
  themes: CustomTheme[];
  errors: ThemeFileError[];
}

export interface ThemeImportResult {
  status: "imported" | "canceled" | "invalid" | "conflict";
  theme?: CustomTheme;
  /** For a conflict: which theme/file the import would replace. */
  displayName?: string;
  importId?: string;
  error?: string;
}

export interface ThemeExportResult {
  status: "exported" | "canceled" | "invalid";
  path?: string;
  error?: string;
}

export interface KubeconfigSource {
  path: string;
  exists: boolean;
  contextCount: number;
  error?: string;
  isDefault: boolean;
}

export interface ClusterSummary {
  /** Stable id: `<kubeconfig path>::<context name>` */
  id: ClusterId;
  name: string;
  context: string;
  kubeconfigPath: string;
  server: string;
  user: string;
  defaultNamespace: string;
  isCurrentContext: boolean;
  error?: string;
}

export interface ClusterConnectionInfo {
  id: ClusterId;
  name: string;
  context: string;
  server: string;
  version: string;
  gitVersion?: string;
  namespaces: string[];
  defaultNamespace: string;
  user?: string;
  connectedAt: number;
}

/**
 * IPC envelope for `kube:cluster-connect`. Errors are returned instead of
 * thrown so Electron does not print a scary "Error occurred in handler" stack
 * for an unreachable API server (the renderer shows the message in the
 * connecting screen and keeps running).
 */
export type ClusterConnectResult =
  | { ok: true; info: ClusterConnectionInfo }
  | { ok: false; error: string };

export interface PrinterColumn {
  name: string;
  type: string;
  jsonPath?: string;
  description?: string;
  priority?: number;
  format?: string;
}

export interface ApiResourceInfo {
  /** Empty string for the core group. */
  group: string;
  version: string;
  apiVersion: string;
  kind: string;
  plural: string;
  singular: string;
  namespaced: boolean;
  verbs: string[];
  shortNames: string[];
  categories: string[];
  isCrd: boolean;
  crdName?: string;
  printerColumns: PrinterColumn[];
  iconKey: string;
  /**
   * Resource group used by the sidebar catalog. One of the built-in
   * categories or `custom` for discovered CRDs.
   */
  catalogGroup: string;
}

/**
 * API discovery result. `warnings` carries the requests that failed while the
 * rest of the catalog was still usable (an unreachable aggregated API group,
 * a forbidden CRD list, …), so the sidebar can say the catalog is partial
 * instead of silently showing fewer kinds.
 */
export interface ResourceDiscoveryResult {
  resources: ApiResourceInfo[];
  warnings: string[];
}

/**
 * Live progress of one discovery run (base phase first, then full/CRD phase).
 * `done`/`total` count the discovery requests of the named phase; the renderer
 * maps the two phases onto a 0–100% indicator.
 */
export interface DiscoveryProgress {
  clusterId: ClusterId;
  phase: DiscoveryPhase;
  done: number;
  total: number;
}

/**
 * Discovery streams in two phases: `base` (core + built-in/aggregated API
 * groups, no CRD group lists) so the standard catalog appears immediately, then
 * `full` with every CRD-served group. The phase is a caller hint, not state.
 */
export type DiscoveryPhase = "base" | "full";

export interface KubeMetadata {
  name: string;
  namespace?: string;
  uid?: string;
  resourceVersion?: string;
  generation?: number;
  creationTimestamp?: string;
  deletionTimestamp?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  ownerReferences?: Array<{
    apiVersion: string;
    kind: string;
    name: string;
    uid: string;
    controller?: boolean;
  }>;
  managedFields?: unknown[];
  finalizers?: string[];
}

export interface KubeObject {
  apiVersion: string;
  kind: string;
  metadata: KubeMetadata;
  status?: Record<string, unknown>;
  spec?: Record<string, unknown>;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ResourceKey {
  clusterId: ClusterId;
  apiVersion: string;
  kind: string;
  namespace?: string;
  name: string;
}

export interface ListResourcesRequest {
  clusterId: ClusterId;
  apiVersion: string;
  kind: string;
  namespace?: string;
  labelSelector?: string;
  fieldSelector?: string;
  limit?: number;
  continueToken?: string;
}

export interface ListResourcesResult {
  items: KubeObject[];
  resourceVersion?: string;
  continueToken?: string;
  remainingItemCount?: number;
}

export interface WatchResourcesRequest {
  subscriptionId: string;
  clusterId: ClusterId;
  apiVersion: string;
  kind: string;
  namespace?: string;
  labelSelector?: string;
  fieldSelector?: string;
  resourceVersion?: string;
}

export type WatchEventType = "ADDED" | "MODIFIED" | "DELETED" | "BOOKMARK" | "ERROR";

export interface WatchEventPayload {
  subscriptionId: string;
  type: WatchEventType;
  object?: KubeObject;
  error?: string;
}

/**
 * A3: watch events arrive in bursts (a rolling deploy emits hundreds of
 * MODIFIEDs per second). Main coalesces them and delivers one batch per flush,
 * so the renderer re-renders once per batch instead of once per event.
 */
export interface WatchEventBatch {
  events: WatchEventPayload[];
}

export interface ResourceCountRequest {
  clusterId: ClusterId;
  resources: Array<{ apiVersion: string; kind: string; namespace?: string }>;
}

export interface ResourceCountResult {
  key: string;
  count: number;
  /** True when the count is a lower bound (the API cut the list short). */
  atLeast?: boolean;
  error?: string;
}

export interface NodePodCountsRequest {
  clusterId: ClusterId;
}

/** Scheduled Pod count per node name; computed in main, never a Pod list. */
export type NodePodCounts = Record<string, number>;

export interface LogRequest {
  streamId: string;
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  container: string;
  previous?: boolean;
  follow?: boolean;
  tailLines?: number;
  /** Only return lines newer than this many seconds (Kubernetes `sinceSeconds`). */
  sinceSeconds?: number;
  timestamps?: boolean;
}

export interface LogChunkPayload {
  streamId: string;
  chunk: string;
}

export interface LogEndPayload {
  streamId: string;
  error?: string;
}

export interface ExecRequest {
  sessionId: string;
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  container: string;
  command: string[];
  tty: boolean;
  cols: number;
  rows: number;
  /** Attach streams the existing process instead of starting a shell. */
  mode?: "exec" | "attach";
}

/** A Pod filesystem request; every path is absolute inside the container. */
export interface PodFilesRequest {
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  container: string;
  path: string;
}

/** One entry returned by the Pod file browser (`ls` over `pods/exec`). */
export interface PodFileEntry {
  name: string;
  /** `symlink` keeps the link visible; `isDirectory` follows it. */
  type: "file" | "dir" | "symlink" | "other";
  /** True for directories and symlinks that resolve to a directory. */
  isDirectory: boolean;
  size?: number;
  modifiedAt?: string;
  /** Octal permission bits, e.g. `0644`. */
  mode?: string;
  linkTarget?: string;
}

export interface PodFilesListResult {
  /** The normalized absolute directory that was listed. */
  path: string;
  entries: PodFileEntry[];
}

export interface PodFilesDownloadRequest extends PodFilesRequest {
  /** Correlates the download with `podFiles.cancel`. */
  requestId: string;
  /** A folder is exported as a gzip-compressed tar archive. */
  isDirectory: boolean;
}

/** Read-only text preview for the Monaco file viewer (P2a). */
export interface PodFilesReadResult {
  path: string;
  /** UTF-8 text; absent for a binary file. */
  text?: string;
  /** A NUL byte in the first 8 KiB marks the file as binary. */
  binary: boolean;
  /** The file is larger than the preview cap; `text` holds the first part. */
  truncated: boolean;
  /** Bytes returned (or the cap when truncated). */
  bytes: number;
}

export interface PodFilesDownloadResult {
  canceled: boolean;
  /** Local file written on success. */
  path?: string;
  bytes?: number;
  /** The saved item was revealed in the OS file manager. */
  revealed?: boolean;
}

export interface LocalTerminalRequest {
  sessionId: string;
  cwd?: string;
  shell?: string;
  cols: number;
  rows: number;
  env?: Record<string, string>;
  /** When set, the shell receives a per-cluster KUBECONFIG. */
  clusterId?: ClusterId;
  /** Optional namespace override baked into that kubeconfig context. */
  namespace?: string;
}

export interface TerminalDataPayload {
  sessionId: string;
  data: string;
}

export interface TerminalExitPayload {
  sessionId: string;
  exitCode: number | null;
  error?: string;
}

export interface PodContainerPort {
  name?: string;
  containerPort: number;
  protocol?: string;
}

export interface DebugPodRequest {
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  image?: string;
  /** Optional app container whose namespaces/processes the debugger joins. */
  targetContainer?: string;
}

export interface DebugPodResult {
  container: string;
}

export interface PodContainerInfo {
  name: string;
  image: string;
  ready: boolean;
  restartCount: number;
  state: string;
  startedAt?: string;
  /** Declared container ports, used by the port-forward picker. */
  ports: PodContainerPort[];
  /** Init container: runs before the app containers and is usually terminated. */
  init?: boolean;
  /** Ephemeral debug container added at runtime via `kubectl debug`. */
  ephemeral?: boolean;
}

export interface PodSummary {
  namespace: string;
  name: string;
  phase: string;
  nodeName?: string;
  podIP?: string;
  containers: PodContainerInfo[];
}

export interface ApplyYamlRequest {
  clusterId: ClusterId;
  yaml: string;
  dryRun?: boolean;
  /** Create-only mode (the "Create from YAML" dock): reject existing names. */
  createOnly?: boolean;
}

export interface ApplyYamlResult {
  kind: string;
  name: string;
  namespace?: string;
  action: "created" | "updated";
}

export interface PatchResourceRequest extends ResourceKey {
  patch: Record<string, unknown>;
}

export interface DeleteResourceRequest extends ResourceKey {
  propagationPolicy?: "Foreground" | "Background" | "Orphan";
  /**
   * `delete`: normal DELETE; `force_delete`: grace period 0 (Pods);
   * `force_finalize`: clear metadata.finalizers on a terminating object.
   */
  deleteMode?: "delete" | "force_delete" | "force_finalize";
  /** Legacy alias for `deleteMode: "force_delete"`. */
  force?: boolean;
}

export interface ScaleRequest {
  clusterId: ClusterId;
  apiVersion: string;
  kind: string;
  namespace: string;
  name: string;
  replicas: number;
}

export interface RestartRequest {
  clusterId: ClusterId;
  apiVersion: string;
  kind: string;
  namespace: string;
  name: string;
}

export interface EvictPodRequest {
  clusterId: ClusterId;
  namespace: string;
  name: string;
  gracePeriodSeconds?: number;
}

export interface ClusterHealth {
  id: ClusterId;
  status: "connected" | "connecting" | "disconnected" | "error";
  error?: string;
  checkedAt?: number;
  latencyMs?: number;
}

// ── Metrics history (main-process ring buffer over metrics.k8s.io) ────────────
// mLens samples the metrics API every 30s while a Metrics tab is in use and
// keeps the last 120 samples (one hour) per container/node in memory. This is
// live collection, not Prometheus history: there is nothing recorded while the
// buffer is idle, and nothing survives an app restart.

export interface MetricsDataPoint {
  /** Sample time, ms since epoch. */
  timestamp: number;
  /** CPU usage in millicores. */
  cpu: number;
  /** Memory usage in bytes. */
  memory: number;
}

export interface MetricsSeries {
  /** Container name; the node name for a Node sample. */
  name: string;
  dataPoints: MetricsDataPoint[];
}

export interface MetricsHistoryRequest {
  clusterId: ClusterId;
  kind: "Pod" | "Node";
  /** Required for Pods. */
  namespace?: string;
  name: string;
}

export interface MetricsHistory {
  kind: "Pod" | "Node";
  name: string;
  namespace?: string;
  /** One entry per container (Pods) or one for the node. */
  series: MetricsSeries[];
  /** Sampling interval in seconds (30). */
  intervalSeconds: number;
  /** Ring capacity in samples (`120` = one hour at 30s). */
  capacity: number;
  /** True when metrics.k8s.io is not served by the cluster. */
  unavailable?: boolean;
  /** Collection failure; samples already buffered stay usable. */
  collectionError?: string;
}

/** Catalog cluster list ordering; remembered across sessions. */
export type CatalogSort = "status" | "name" | "recent" | "source";
/** Which resource counts the sidebar fetches: open page, none, or every kind. */
export type CatalogCountsMode = "active" | "none" | "all";
/** Cluster overview presentation: cards or a compact list. */
export type OverviewStyle = "cards" | "compact";

/** Classic tabs live in one strip (above or below the table); modern keeps them in the panes. */
export type LayoutStyle = "classic" | "classic-down" | "modern";

/** Where the cluster hotbar rail sits in the shell. */
export type HotbarPosition = "left" | "right" | "bottom";

/** Side of the cluster frame occupied by the resource catalog sidebar. */
export type SidebarPosition = "left" | "right";

/** Whether the open-cluster tab strip sits above or below the cluster frame. */
export type ClusterTabsPosition = "top" | "bottom";

/** Regex → colour rule for cluster avatars/tiles (checked top to bottom). */
export interface ClusterColorRule {
  pattern: string;
  /** `#rrggbb`. */
  color: string;
}

/** Outbound proxy selection for the Kubernetes API (and its WebSockets). */
export type ProxyMode = "none" | "manual" | "system";

export interface ProxySettings {
  mode: ProxyMode;
  /** Manual proxy URL; may include user:password. Empty with `manual` means no proxy. */
  url: string;
  username: string;
  password: string;
  allowUntrustedCAs: boolean;
}

/** Per-cluster override; omitted fields inherit the global proxy settings. */
export type ClusterProxySettings = Partial<ProxySettings>;

export interface PickFoldersResult {
  canceled: boolean;
  paths: string[];
}

export interface HelmCliInfo {
  available: boolean;
  /** Executable that was found (setting or `helm` on PATH). */
  path?: string;
  version?: string;
  error?: string;
}

export interface HelmUpgradeRequest {
  clusterId: ClusterId;
  namespace: string;
  name: string;
  /** Local `.tgz`/`.tar.gz` chart archive. */
  chartPath: string;
  /** Values YAML to pass as `--values`; empty uses the release's stored values. */
  values: string;
  /** Pass `--server-side` (defaults to the setting when omitted). */
  serverSide?: boolean;
}

export interface HelmUpgradeResult {
  ok: boolean;
  /** Helm stdout/stderr, useful for the dialog. */
  output: string;
}

/** One aggregated cluster sample (sum of node usage). */
export interface ClusterUsagePoint {
  timestamp: number;
  /** Millicores. */
  cpu: number;
  /** Bytes. */
  memory: number;
}

export interface ClusterUsageHistory {
  points: ClusterUsagePoint[];
  intervalSeconds: number;
  capacity: number;
  unavailable?: boolean;
  collectionError?: string;
}

export interface ClusterUsageRequest {
  clusterId: ClusterId;
}

/**
 * Aggregate resource usage for the status bar. CPU is summed across Electron
 * processes and may exceed 100% on multi-core machines; memory is bytes.
 */
export interface AppMetrics {
  cpuPercent: number;
  memoryBytes: number;
}

/** Per-API-server request budget counters, shown by the performance panel. */
export interface RequestGovernorStats {
  server: string;
  inFlight: number;
  queued: number;
  started: number;
  completed: number;
  failed: number;
  throttled: number;
  lastMs: number;
  avgMs: number;
  maxMs: number;
  retryAfterMs: number;
}

export interface AppPerfStats {
  governors: RequestGovernorStats[];
}

/** Result of checking the configured local shell binary. */
export interface ShellPathStatus {
  path: string;
  /** Absolute binary found on the process PATH; absent when missing. */
  resolved?: string;
  exists: boolean;
  executable: boolean;
}

export interface HotbarFolder {
  id: string;
  name: string;
  clusters: ClusterId[];
}

/**
 * A user-defined table column bound to one kind, reading a label or annotation.
 * Shared by every cluster: the kind identity is `apiVersion` + `kind`.
 */
export interface CustomColumn {
  id: string;
  apiVersion: string;
  kind: string;
  source: "label" | "annotation";
  key: string;
  /** Optional header label; the key is used when empty. */
  name?: string;
}

export interface DetailSectionPrefs {
  /** Full section order for this kind; omitted sections keep their natural place. */
  order?: string[];
  hidden?: string[];
  /** Per-section default; a missing entry keeps the section's own default. */
  open?: Record<string, "open" | "closed">;
}

/** One Overview section discovered while a resource of that kind was open. */
export interface OverviewSectionInfo {
  id: string;
  label: string;
}

export interface AppSettings {
  /** UI language; Kubernetes resource names and fields are never translated. */
  language: AppLanguage;
  theme: ThemeMode;
  colorTheme: ColorTheme;
  /** User theme from the themes folder; empty means use colorTheme. */
  customTheme: string;
  /** Accent override for both modes; empty means the theme's own accent. */
  accentColor: string;
  kubeconfigPaths: string[];
  /** Folders/files scanned for kubeconfigs and watched for changes. */
  kubeconfigSyncPaths: string[];
  /** Kubeconfig files added by the sync scanner (removed when they disappear). */
  kubeconfigSyncManaged: string[];
  /** Explicit PATH entries for exec plugins/terminals; takes precedence. */
  customPath: string;
  favorites: ClusterId[];
  recentClusters: Array<{ id: ClusterId; openedAt: number }>;
  /** User drag order of the open cluster tabs (newest unknown ids go last). */
  clusterTabOrder: ClusterId[];
  /** Last sort chosen in the cluster catalog. */
  catalogSort: CatalogSort;
  /** Sidebar resource counts: the open page (default), none, or all kinds. */
  catalogCountsMode: CatalogCountsMode;
  /** Cluster overview layout: cards (default) or a compact list. */
  clusterOverviewStyle: OverviewStyle;
  /** Resource-tab placement: classic top strip (default) or modern pane tabs. */
  layoutStyle: LayoutStyle;
  /** Cluster hotbar rail: left (default), right or a horizontal bottom bar. */
  hotbarPosition: HotbarPosition;
  /** Show the hotbar at all; the tab strip keeps a show/hide button. */
  hotbarVisible: boolean;
  /** Height of the horizontal bottom hotbar in px; ignored by side rails. */
  hotbarHeight: number;
  /** Resource catalog sidebar side inside a cluster: left (default) or right. */
  sidebarPosition: SidebarPosition;
  /** Open-cluster tab strip above (default) or below the cluster frame. */
  clusterTabsPosition: ClusterTabsPosition;
  /** Manual colour per cluster (hotbar context menu); wins over regex rules. */
  clusterColors: Record<ClusterId, string>;
  /**
   * Last Kubernetes version reported by each cluster. Kept after disconnect so
   * the catalog still shows the version until the cluster is opened again.
   */
  clusterVersions: Record<ClusterId, string>;
  /** Custom hotbar tile name per cluster; empty means derive from the name. */
  hotbarNames: Record<ClusterId, string>;
  /** Clusters grouped into one hotbar folder tile. */
  hotbarFolders: HotbarFolder[];
  /** First matching regex rule paints a cluster; no match → seeded colour. */
  clusterColorRules: ClusterColorRule[];
  /** Default outbound proxy for every cluster (manual/system). */
  proxyMode: ProxyMode;
  /** `http://`, `https://` or `socks5://` URL; credentials may be included. */
  proxyUrl: string;
  proxyUsername: string;
  proxyPassword: string;
  /** Accept self-signed API server certificates for every cluster. */
  allowUntrustedCAs: boolean;
  /** Per-cluster overrides; an omitted field inherits the global proxy settings. */
  clusterProxies: Record<ClusterId, ClusterProxySettings>;
  /** Show horizontal row separators and the header divider in resource tables. */
  tableBorders: boolean;
  /** Show the Map graph tab in resource details. Off by default. */
  mapTab: boolean;
  /** Show the Pod Files tab; only rendered while the Pod is Running. On by default. */
  filesTab: boolean;
  /**
   * Open the guided create form for common kinds. Off by default: Create goes
   * straight to the YAML dock. The form still preselects the current kind.
   */
  guidedCreate: boolean;
  /** Animate mouse-wheel scrolling; trackpads keep native scrolling. */
  smoothMouseWheel: boolean;
  /** Show aggregate CPU/RAM usage in the status bar; off by default. */
  showPerformanceMetrics: boolean;
  /** Global corner style for rectangular controls, cards, tables and docks. */
  cornerStyle: CornerStyle;
  /**
   * Open the system browser at `http://127.0.0.1:<localPort>` as soon as a
   * port forward starts. Defaults to on; the dialog exposes the toggle.
   */
  portForwardOpenBrowser: boolean;
  refreshIntervalSeconds: number;
  /**
   * Keep watches live but poll details, counts, warnings and fallback lists
   * much less often. Opt-in: the table footer and Settings → Data expose it.
   */
  reduceApiLoad: boolean;
  /**
   * Keep Kubernetes watch streams open for resource tables. Off: poll at
   * `refreshIntervalSeconds` instead (the table footer exposes the toggle).
   */
  liveWatch: boolean;
  /**
   * Ask the Kubernetes API server for gzip-compressed REST responses
   * (`Accept-Encoding: gzip`). On by default; off sends plain requests and
   * transfers JSON uncompressed.
   */
  kubeGzip: boolean;
  /** Request categories compressed while `kubeGzip` is on (all true by default). */
  kubeGzipKinds: Record<KubeGzipRequestKind, boolean>;
  terminalFontSize: number;
  terminalFontFamily: string;
  /** Named theme override for the terminal palette; empty = app theme. */
  terminalThemeOverride: ColorTheme | "";
  /** Named theme override for logs; empty = app theme. */
  logThemeOverride: ColorTheme | "";
  /** Named theme override for YAML/Monaco; empty = app theme. */
  yamlThemeOverride: ColorTheme | "";
  /** Pod log text size in px before the global font scale is applied. */
  logFontSize: number;
  defaultShell?: string;
  confirmBeforeDelete: boolean;
  showSystemNamespaces: boolean;
  /** Cluster id → the last namespaces chosen in the tables (newest first, max 5). */
  recentNamespaces: Record<ClusterId, string[]>;
  /** Cluster id → the namespace scope used last time, restored on the next connect. */
  lastNamespaces: Record<ClusterId, string[]>;
  sidebarWidth: number;
  dockHeight: number;
  /** Font size for the terminal dock's tab strip and toolbar. */
  dockFontSize: number;
  /**
   * Terminal launcher placement in the dock header: `left` (always before the
   * tabs, default), `tabs-end` (right after the last tab) or `right` (always
   * before the dock window controls).
   */
  dockLauncherPosition: "left" | "tabs-end" | "right";
  /** Open resource YAML for editing in the bottom dock instead of the right panel. */
  yamlInDock: boolean;
  /** Show the YAML outline panel when an editor opens. Off by default. */
  yamlOutlineOpen: boolean;
  /** Open Pod logs in the bottom dock instead of the right panel. */
  logsInDock: boolean;
  tableRowHeight: number;
  /** Font size for the resource table toolbar (namespace, search, kind, Live/poll). */
  tableToolbarFontSize: number;
  /** Width of the table search box in px; global across clusters. */
  tableSearchWidth: number;
  /**
   * Width of the namespace scope picker in px; global across clusters.
   * 0 keeps the content-sized button (auto).
   */
  tableNamespaceWidth: number;
  /** Row and column-header font size in resource tables (global font scale still applies). */
  tableTextSize: number;
  /** `apiVersion|kind` → the details action strip is collapsed. */
  detailActionsCollapsed: Record<string, boolean>;
  /** Show previous/next open-resource arrows in the resource header. Off by default. */
  detailResourceNav: boolean;
  /** Hide the status badge next to the kind in the resource header. Off by default. */
  detailStatusHidden: boolean;
  /** Where the namespace badge sits in the resource header: next to the kind (top) or the name (bottom). */
  detailNamespacePlacement: "top" | "bottom";
  /** `apiVersion|kind` (or `*`) → Details section order, hidden sections and default state. */
  detailSectionPrefs: Record<string, DetailSectionPrefs>;
  /** `apiVersion|kind` (or `*`) → Overview section order, hidden sections and default state. */
  overviewSectionPrefs: Record<string, DetailSectionPrefs>;
  /** `apiVersion|kind` → sections seen in the Overview, for the settings editor. */
  overviewSectionCatalog: Record<string, OverviewSectionInfo[]>;
  /** `apiVersion|kind` (or `*`) → Details tabs hidden by the user. */
  detailTabPrefs: Record<string, string[]>;
  /** Show the `Filter by …` shortcut buttons in the resource table toolbar. */
  tableFilterButtons: boolean;
  /**
   * Keep both ends of long cells when a resource-table column narrows
   * (`prod-…a1b2`). Off by default: text truncates on the right.
   */
  tableMiddleEllipsis: boolean;
  /** Multiplier applied to every font (UI, terminal, YAML editor); layout geometry stays fixed. */
  fontScale: number;
  /**
   * App-level accessibility, independent of the OS: force reduced motion even
   * when the system allows animations. Mirrors `prefers-reduced-motion`.
   */
  reduceMotion: boolean;
  /**
   * Larger chrome targets (icon buttons, menu rows, dock tabs). Data rows keep
   * the table density so virtualization and row heights do not change.
   */
  largeTargets: boolean;
  /** Always underline clickable resource/text links, not only on hover. */
  underlineLinks: boolean;
  /** Boost borders and tertiary text contrast app-wide. */
  highContrast: boolean;
  /** Per-command keyboard overrides (`palette` → `Mod+Shift+K`); empty = disabled. */
  shortcutOverrides: Record<string, string>;
  /** UI font family: "DM Sans", "Ubuntu" or "System UI". */
  uiFontFamily: string;
  /** YAML/Monaco editor. */
  editorFontFamily: string;
  editorFontSize: number;
  editorLineNumbers: boolean;
  editorMinimap: boolean;
  editorTabSize: number;
  /** Terminal behaviour. */
  terminalCopyOnSelect: boolean;
  /** Display timestamps in UTC instead of the local timezone. */
  timeZone: "local" | "utc";
  collapseCatalogGroups: boolean;
  /** Tint catalog kind icons with their resource identity colours. */
  colorfulCatalogIcons: boolean;
  favoriteKinds: string[];
  hiddenClusters: ClusterId[];
  hotbarOrder: ClusterId[];
  /** Ten hotbar positions; null is an empty slot. Mirrors the active page. */
  hotbarSlots: Array<ClusterId | null>;
  /** Freelens-style hotbar pages: each page holds up to ten slots. */
  hotbarPages: Array<Array<ClusterId | null>>;
  /** Index of the hotbar page currently shown on the rail. */
  hotbarPageIndex: number;
  /** Width of the hotbar rail in px; also adjustable by dragging its edge. */
  hotbarWidth: number;
  /** Cluster tile size on the hotbar rail in px. */
  hotbarIconSize: number;
  /** How many cluster slots one hotbar page holds (default 10). */
  hotbarSlotsPerPage: number;
  /** Draw empty hotbar slots as dashed placeholders; off = only on hover. */
  hotbarShowEmptySlots: boolean;
  /**
   * Saved annotations offered by the bulk "Annotate" action in the resource
   * browser. One `key=value` entry each; the list is editable in the UI.
   */
  annotationPresets: Record<string, string>;
  /** Same idea for the bulk "Labels" action. */
  labelPresets: Record<string, string>;
  /** User-defined label/annotation columns, per kind and shared by clusters. */
  customColumns: CustomColumn[];
  /** Remembered across clusters: a newly opened cluster inherits this map. */
  sidebarExpandedGroups: Record<string, boolean>;
  /** Collapse the left catalog/sidebar to a slim rail (⌘B). */
  sidebarCollapsed: boolean;
  /** `group:<id>` / `kind:<apiVersion>|<kind>` entries hidden from the catalog. */
  hiddenCatalogItems: string[];
  /** Top-level catalog group ids pinned above the rest. */
  pinnedCatalogGroups: string[];
  /** `group:<childId>` or `kind:<apiVersion>|<kind>` → target group id. */
  catalogMoves: Record<string, string>;
  /** Kind order inside a group: group id → ordered `kind:<apiVersion>|<kind>` keys. */
  catalogKindOrder: Record<string, string[]>;
  sidebarGroupOrder: string[];
  /** Catalog cluster-table column widths, keyed by column id. */
  catalogColumnWidths: Record<string, number>;
  tableColumnWidths: Record<string, number>;
  tableColumnOrder: Record<string, string[]>;
  /** Last explicit sort per `<apiVersion>|<kind>`; absent = newest first. */
  tableSorts: Record<string, TableSort>;
  /** Optional Helm CLI used by chart upgrade/reinstall; empty = `helm` on PATH. */
  helmPath: string;
  /** Pass Helm's `--server-side` apply flag to chart upgrades. */
  helmServerSide: boolean;
}

export interface TableSort {
  key: string;
  direction: "asc" | "desc";
}

export interface AddKubeconfigResult {
  canceled: boolean;
  paths: string[];
  /** Selected files that were rejected (invalid YAML, no contexts, missing). */
  failures?: Array<{ path: string; error: string }>;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
}

/** Main-menu actions forwarded to the renderer. */
export type AppMenuCommand =
  | "open-settings"
  | "open-command-palette"
  | "open-changelog"
  | "open-notices"
  | "toggle-sidebar"
  | "open-catalog";

export interface PortForwardRequest {
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  /** When set, the forward retargets a new pod of this Service after a restart. */
  service?: string;
  remotePort: number;
  localPort?: number;
}

export interface PortForwardInfo {
  id: string;
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  remotePort: number;
  localPort: number;
  startedAt: number;
  /** Service-backed forwards resolve a fresh pod on each new connection. */
  service?: string;
}

export interface NamespaceInfo {
  name: string;
  status: string;
  age?: string;
}

export interface ExecSessionConfig {
  clusterId: ClusterId;
  namespace: string;
  pod: string;
  container: string;
  command?: string;
}

// ── RBAC reverse lookup (effective permissions for a subject) ────────────────
// Mirrors the wire shape of Radar's /api/rbac/subject endpoint.

export interface RbacSubjectRequest {
  clusterId: ClusterId;
  /** Only ServiceAccount subjects are supported today. */
  kind: "ServiceAccount";
  namespace: string;
  name: string;
}

export interface RbacPolicyRule {
  verbs?: string[];
  apiGroups?: string[];
  resources?: string[];
  resourceNames?: string[];
  nonResourceURLs?: string[];
}

export interface RbacRoleRef {
  kind: string;
  namespace?: string;
  name: string;
}

export interface RbacBindingRef {
  kind: string;
  namespace?: string;
  name: string;
  roleRef: RbacRoleRef;
}

export interface RbacBindingRules {
  binding: RbacBindingRef;
  role: RbacRoleRef;
  rules: RbacPolicyRule[];
  /** Set when a RoleBinding points at a ClusterRole: rules apply only here. */
  scopeNamespace?: string;
  /** Implicit group that brought the binding in; absent for direct grants. */
  inheritedFromGroup?: string;
}

export interface RbacInheritedGroup {
  groupName: string;
  bindings: RbacBindingRules[];
}

export interface RbacSubjectResponse {
  subject: { kind: string; namespace?: string; name: string };
  direct: RbacBindingRules[];
  inheritedFromGroups: RbacInheritedGroup[];
  /** Deduplicated rules across every binding, capped at 500. */
  flat: RbacPolicyRule[];
  truncated: boolean;
}

export interface RbacRoleRequest {
  clusterId: ClusterId;
  kind: "Role" | "ClusterRole";
  /** Required for Role; ignored for ClusterRole. */
  namespace?: string;
  name: string;
}

export interface RbacSubjectEntry {
  kind: string;
  namespace?: string;
  name: string;
}

export interface RbacRoleResponse {
  role: { kind: string; namespace?: string; name: string };
  /** Empty when the referenced role does not exist (orphan binding). */
  rules: RbacPolicyRule[];
  bindings: Array<{ binding: RbacBindingRef; subjects: RbacSubjectEntry[] }>;
  /** True when the role itself could not be found in the cluster. */
  roleMissing?: boolean;
}

/** SelfSubjectRulesReview for the current kubeconfig user. */
export interface SelfSubjectRulesRequest {
  clusterId: ClusterId;
  /** Empty/omitted asks for cluster-wide rules. */
  namespace?: string;
}

export interface SelfSubjectRulesResponse {
  namespace?: string;
  resourceRules: RbacPolicyRule[];
  nonResourceRules: RbacPolicyRule[];
  incomplete: boolean;
  evaluationError?: string;
}

/** SelfSubjectAccessReview for the current kubeconfig user. */
export interface SelfSubjectAccessRequest {
  clusterId: ClusterId;
  verb: string;
  resource: string;
  /** API group; empty string for core. */
  group?: string;
  namespace?: string;
}

export interface SelfSubjectAccessResponse {
  allowed: boolean;
  denied?: boolean;
  reason?: string;
  evaluationError?: string;
}

// ── Policy reports (what the cluster's policy engine says about one resource) ─

export interface PolicyResourceRequest {
  clusterId: ClusterId;
  /** Singular kind of the subject, e.g. "Deployment" or "Pod". */
  kind: string;
  namespace?: string;
  name: string;
}

export interface PolicyResourceFinding {
  policy: string;
  rule?: string;
  /** pass | fail | warn | error | skip (engines may add their own). */
  result: string;
  severity?: string;
  category?: string;
  message?: string;
  engine?: string;
}

export interface PolicyResourceCounts {
  pass: number;
  fail: number;
  warn: number;
  error: number;
  skip: number;
}

export interface PolicyResourceResponse {
  /** False whenever the answer is "we could not check" — never read an empty
   *  findings array as clean without consulting this first. */
  evaluated: boolean;
  status: string;
  reasonCode?: string;
  /** Report families this identity may not read; counts exclude them. */
  deniedGroups?: string[];
  liveUpdates: boolean;
  counts: PolicyResourceCounts;
  findings: PolicyResourceFinding[];
}

// ── Helm (release secrets parsed without a Helm binary) ──────────────────────
// Helm v3 stores every release as a Secret labelled `owner=helm` whose `release`
// key is base64(gzip(release JSON)). Reading that is enough for a list and a
// detail view; no `helm` binary and no network to a chart repo is involved.

export interface HelmReleasesRequest {
  clusterId: ClusterId;
  /** Optional namespace scope; undefined lists every namespace. */
  namespace?: string;
}

export interface HelmReleaseSummary {
  name: string;
  namespace: string;
  /** Revision number; higher is newer. */
  revision: number;
  /** deployed | failed | pending-* | superseded | uninstalled | unknown */
  status: string;
  /** `chart-name-1.2.3` */
  chart: string;
  chartName: string;
  chartVersion: string;
  appVersion?: string;
  deployedAt?: string;
  description?: string;
  /** The Secret this row came from (older revisions live in `name.vN`). */
  secretName: string;
}

export interface HelmReleaseRequest {
  clusterId: ClusterId;
  namespace: string;
  /** Release name (not the secret name). */
  name: string;
  /** View a specific revision instead of the current one. */
  revision?: number;
}

export interface HelmReleaseDetail extends HelmReleaseSummary {
  /** Deployed values as YAML. */
  values: string;
  /** Rendered manifests as YAML text. */
  manifest: string;
  /** True when values/manifest were cut to keep the payload bounded. */
  truncated?: boolean;
  /** Release notes stored with this revision (`info.notes`). */
  notes?: string;
  /** Lifecycle hooks recorded in the release object (read-only). */
  hooks?: HelmHookInfo[];
  /** Every revision of this release found in the cluster (newest first). */
  revisions: HelmRevisionInfo[];
  /** Objects the manifest creates — clickable in the drawer. */
  resources: HelmManifestRef[];
  /** The revision currently displayed (differs from `revision` when viewing history). */
  viewedRevision: number;
}

export interface HelmRevisionInfo {
  revision: number;
  status: string;
  deployedAt?: string;
  description?: string;
  chart: string;
}

/** A Helm hook stored in the release record (no execution, read-only). */
export interface HelmHookInfo {
  name: string;
  kind: string;
  events?: string[];
  /** Helm stores `last_run` as an object, not a timestamp string. */
  lastRun?: {
    startedAt?: string;
    completedAt?: string;
    phase?: string;
  };
  weight?: number;
  deletePolicies?: string[];
}

/** One object referenced by a release manifest. */
export interface HelmManifestRef {
  apiVersion: string;
  kind: string;
  namespace?: string;
  name: string;
}

export interface HelmRollbackRequest {
  clusterId: ClusterId;
  namespace: string;
  name: string;
  /** Revision to roll back to; a new revision is created on top of it. */
  revision: number;
}
