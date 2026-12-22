import type {
  AddKubeconfigResult,
  AppInfo,
  AppMenuCommand,
  AppMetrics,
  AppPerfStats,
  AppSettings,
  ApplyYamlRequest,
  ApplyYamlResult,
  ClusterConnectionInfo,
  ClusterHealth,
  ClusterId,
  ClusterSummary,
  ClusterUsageHistory,
  ClusterUsageRequest,
  DebugPodRequest,
  DebugPodResult,
  DeleteResourceRequest,
  DiscoveryPhase,
  DiscoveryProgress,
  EvictPodRequest,
  ExecRequest,
  HelmCliInfo,
  HelmReleaseDetail,
  HelmReleaseRequest,
  HelmReleaseSummary,
  HelmReleasesRequest,
  HelmRollbackRequest,
  HelmUpgradeRequest,
  HelmUpgradeResult,
  MetricsHistory,
  MetricsHistoryRequest,
  PatchResourceRequest,
  KubeObject,
  KubeconfigSource,
  ListResourcesRequest,
  ListResourcesResult,
  LocalTerminalRequest,
  LogChunkPayload,
  LogEndPayload,
  LogRequest,
  NamespaceInfo,
  PickFoldersResult,
  PodContainerInfo,
  PolicyResourceRequest,
  PolicyResourceResponse,
  PodFilesDownloadRequest,
  PodFilesDownloadResult,
  PodFilesListResult,
  PodFilesReadResult,
  PodFilesRequest,
  PortForwardInfo,
  PortForwardRequest,
  RbacSubjectRequest,
  RbacSubjectResponse,
  RbacRoleRequest,
  RbacRoleResponse,
  SelfSubjectAccessRequest,
  SelfSubjectAccessResponse,
  SelfSubjectRulesRequest,
  SelfSubjectRulesResponse,
  NodePodCounts,
  NodePodCountsRequest,
  ResourceCountRequest,
  ResourceCountResult,
  ResourceDiscoveryResult,
  ResourceKey,
  RestartRequest,
  ScaleRequest,
  ShellPathStatus,
  TerminalDataPayload,
  TerminalExitPayload,
  ThemeExportResult,
  ThemeImportResult,
  ThemeList,
  WatchEventBatch,
  WatchResourcesRequest,
} from "./types";

/** Every IPC channel used by mLens, in one place. */
export const IPC = {
  appInfo: "app:info",
  appMetrics: "app:metrics",
  appPerfStats: "app:perf-stats",
  appOpenExternal: "app:open-external",
  appMinimize: "app:window-minimize",
  appMaximize: "app:window-maximize",
  appClose: "app:window-close",
  appIsMaximized: "app:window-is-maximized",
  appWindowState: "app:window-state",
  appMenuCommand: "app:menu-command",
  appShellPath: "app:shell-path",

  kubeconfigList: "kube:config-list",
  kubeconfigAddDialog: "kube:config-add-dialog",
  kubeconfigAddPath: "kube:config-add-path",
  kubeconfigAddContent: "kube:config-add-content",
  kubeconfigRemove: "kube:config-remove",
  kubeconfigPickSyncFolders: "kube:config-pick-sync-folders",
  clusterConnect: "kube:cluster-connect",
  clusterDisconnect: "kube:cluster-disconnect",
  clusterHealth: "kube:cluster-health",
  clusterNamespaces: "kube:cluster-namespaces",

  resourcesDiscover: "kube:resources-discover",
  resourcesDiscoverProgress: "kube:resources-discover-progress",
  resourcesList: "kube:resources-list",
  resourcesGet: "kube:resources-get",
  resourcesWatch: "kube:resources-watch",
  resourcesUnwatch: "kube:resources-unwatch",
  resourcesCounts: "kube:resources-counts",
  resourcesNodePodCounts: "kube:resources-node-pod-counts",
  resourcesDelete: "kube:resources-delete",
  resourcesPatch: "kube:resources-patch",
  resourcesApply: "kube:resources-apply",
  resourcesScale: "kube:resources-scale",
  resourcesRestart: "kube:resources-restart",
  resourcesEvict: "kube:resources-evict",
  resourcesWatchEvent: "kube:resources-watch-event",
  podContainers: "kube:pod-containers",
  podDebug: "kube:pod-debug",
  metricsHistory: "kube:metrics-history",
  metricsClusterHistory: "kube:metrics-cluster-history",
  rbacSubject: "kube:rbac-subject",
  rbacRole: "kube:rbac-role",
  rbacSelfRules: "kube:rbac-self-rules",
  rbacSelfAccess: "kube:rbac-self-access",
  policyResource: "kube:policy-resource",
  helmList: "kube:helm-list",
  helmGet: "kube:helm-get",
  helmRollback: "kube:helm-rollback",
  helmCli: "kube:helm-cli",
  helmPickChart: "kube:helm-pick-chart",
  helmUpgrade: "kube:helm-upgrade",

  portForwardStart: "kube:portforward-start",
  portForwardStop: "kube:portforward-stop",
  portForwardList: "kube:portforward-list",
  portForwardSuggest: "kube:portforward-suggest",

  logsStart: "kube:logs-start",
  logsStop: "kube:logs-stop",
  logsChunk: "kube:logs-chunk",
  logsEnd: "kube:logs-end",

  execStart: "kube:exec-start",
  execInput: "kube:exec-input",
  execResize: "kube:exec-resize",
  execClose: "kube:exec-close",
  execData: "kube:exec-data",
  execExit: "kube:exec-exit",

  podFilesList: "kube:pod-files-list",
  podFilesDownload: "kube:pod-files-download",
  podFilesRead: "kube:pod-files-read",
  podFilesCancel: "kube:pod-files-cancel",

  terminalCreate: "terminal:create",
  terminalInput: "terminal:input",
  terminalResize: "terminal:resize",
  terminalClose: "terminal:close",
  terminalData: "terminal:data",
  terminalExit: "terminal:exit",

  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  settingsReset: "settings:reset",
  settingsChanged: "settings:changed",

  themesList: "themes:list",
  themesChanged: "themes:changed",
  themesImport: "themes:import",
  themesImportConfirm: "themes:import-confirm",
  themesExport: "themes:export",
  themesRemove: "themes:remove",
} as const;

export interface MlensApi {
  /** process.platform of the desktop process; used for native window chrome. */
  platform: string;
  app: {
    info(): Promise<AppInfo>;
    metrics(): Promise<AppMetrics>;
    perfStats(): Promise<AppPerfStats>;
    openExternal(url: string): Promise<void>;
    minimize(): Promise<void>;
    maximize(): Promise<void>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
    onWindowState(callback: (maximized: boolean) => void): () => void;
    /** Actions triggered from the native File/Edit/View/Help menu. */
    onMenuCommand(callback: (command: AppMenuCommand) => void): () => void;
    /** Whether the configured terminal shell exists and is executable. */
    shellPath(value: string): Promise<ShellPathStatus>;
  };
  clusters: {
    listKubeconfigs(): Promise<{ sources: KubeconfigSource[]; clusters: ClusterSummary[] }>;
    addKubeconfigDialog(): Promise<AddKubeconfigResult>;
    addKubeconfigPath(path: string): Promise<KubeconfigSource>;
    addKubeconfigContent(content: string, fileName?: string): Promise<KubeconfigSource>;
    removeKubeconfig(path: string): Promise<void>;
    /** Native picker for kubeconfig-sync folders (multi-select). */
    pickSyncFolders(): Promise<PickFoldersResult>;
    connect(id: ClusterId): Promise<ClusterConnectionInfo>;
    disconnect(id: ClusterId): Promise<void>;
    health(id: ClusterId): Promise<ClusterHealth>;
    namespaces(id: ClusterId): Promise<NamespaceInfo[]>;
  };
  resources: {
    discover(
      clusterId: ClusterId,
      force?: boolean,
      phase?: DiscoveryPhase,
    ): Promise<ResourceDiscoveryResult>;
    /** Live done/total progress of the base and full discovery phases. */
    onDiscoverProgress(callback: (progress: DiscoveryProgress) => void): () => void;
    list(request: ListResourcesRequest): Promise<ListResourcesResult>;
    get(request: ResourceKey): Promise<KubeObject>;
    watch(request: WatchResourcesRequest): Promise<void>;
    unwatch(subscriptionId: string): Promise<void>;
    counts(request: ResourceCountRequest): Promise<ResourceCountResult[]>;
    /** Pods per node, counted in main; cached briefly and shared by every caller. */
    nodePodCounts(request: NodePodCountsRequest): Promise<NodePodCounts>;
    delete(request: DeleteResourceRequest): Promise<void>;
    patch(request: PatchResourceRequest): Promise<KubeObject>;
    apply(request: ApplyYamlRequest): Promise<ApplyYamlResult[]>;
    scale(request: ScaleRequest): Promise<void>;
    restart(request: RestartRequest): Promise<void>;
    evict(request: EvictPodRequest): Promise<void>;
    onWatchEvent(callback: (event: WatchEventBatch) => void): () => void;
  };
  pods: {
    containers(clusterId: ClusterId, namespace: string, name: string): Promise<PodContainerInfo[]>;
    /** Creates an ephemeral debug container and waits until it is running. */
    debug(request: DebugPodRequest): Promise<DebugPodResult>;
  };
  metrics: {
    /**
     * Rolling CPU/memory samples collected by main from metrics.k8s.io while a
     * Metrics tab is in use. Live collection, not Prometheus history.
     */
    history(request: MetricsHistoryRequest): Promise<MetricsHistory>;
    /** Aggregated node CPU/memory samples for the cluster overview. */
    clusterHistory(request: ClusterUsageRequest): Promise<ClusterUsageHistory>;
  };
  rbac: {
    /** Effective permissions of a ServiceAccount (direct + group-inherited). */
    subject(request: RbacSubjectRequest): Promise<RbacSubjectResponse>;
    /** Bindings that reference one Role/ClusterRole, plus its rules. */
    role(request: RbacRoleRequest): Promise<RbacRoleResponse>;
    /** SelfSubjectRulesReview for the current kubeconfig identity. */
    selfRules(request: SelfSubjectRulesRequest): Promise<SelfSubjectRulesResponse>;
    /** SelfSubjectAccessReview for one verb/resource/namespace. */
    selfAccess(request: SelfSubjectAccessRequest): Promise<SelfSubjectAccessResponse>;
  };
  policy: {
    /** Policy-report findings for one resource; `not_installed` when no engine exists. */
    resource(request: PolicyResourceRequest): Promise<PolicyResourceResponse>;
  };
  helm: {
    /** Releases parsed from the `owner=helm` secrets (no Helm binary). */
    list(request: HelmReleasesRequest): Promise<HelmReleaseSummary[]>;
    /** One release with its values, manifests, revisions and created resources. */
    get(request: HelmReleaseRequest & { revision?: number }): Promise<HelmReleaseDetail>;
    /** Re-applies an older revision's manifest and records a new revision. */
    rollback(request: HelmRollbackRequest): Promise<HelmReleaseDetail>;
    /** Whether the optional Helm CLI is available for chart upgrades. */
    cli(): Promise<HelmCliInfo>;
    /** Native picker for a chart archive; null when cancelled. */
    pickChart(): Promise<string | null>;
    /** `helm upgrade --install` from a local chart archive. */
    upgrade(request: HelmUpgradeRequest): Promise<HelmUpgradeResult>;
  };
  portForward: {
    start(request: PortForwardRequest): Promise<PortForwardInfo>;
    stop(id: string): Promise<void>;
    list(): Promise<PortForwardInfo[]>;
    /** A free random loopback port, used as the dialog's local-port default. */
    suggest(): Promise<number>;
  };
  logs: {
    start(request: LogRequest): Promise<void>;
    stop(streamId: string): Promise<void>;
    onChunk(callback: (payload: LogChunkPayload) => void): () => void;
    onEnd(callback: (payload: LogEndPayload) => void): () => void;
  };
  exec: {
    start(request: ExecRequest): Promise<void>;
    input(sessionId: string, data: string): Promise<void>;
    resize(sessionId: string, cols: number, rows: number): Promise<void>;
    close(sessionId: string): Promise<void>;
    onData(callback: (payload: TerminalDataPayload) => void): () => void;
    onExit(callback: (payload: TerminalExitPayload) => void): () => void;
  };
  podFiles: {
    list(request: PodFilesRequest): Promise<PodFilesListResult>;
    /** Streams the download and opens the native save dialog. */
    download(request: PodFilesDownloadRequest): Promise<PodFilesDownloadResult>;
    /** Reads a bounded text preview; binary files return no text. */
    read(request: PodFilesRequest): Promise<PodFilesReadResult>;
    cancel(requestId: string): Promise<void>;
  };
  terminal: {
    create(request: LocalTerminalRequest): Promise<{ shell: string }>;
    input(sessionId: string, data: string): Promise<void>;
    resize(sessionId: string, cols: number, rows: number): Promise<void>;
    close(sessionId: string): Promise<void>;
    onData(callback: (payload: TerminalDataPayload) => void): () => void;
    onExit(callback: (payload: TerminalExitPayload) => void): () => void;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
    reset(): Promise<AppSettings>;
    onChanged(callback: (settings: AppSettings) => void): () => void;
  };
  themes: {
    list(): Promise<ThemeList>;
    import(): Promise<ThemeImportResult>;
    confirmImport(request: { importId: string; replace: boolean }): Promise<ThemeImportResult>;
    export(name: string): Promise<ThemeExportResult>;
    remove(name: string): Promise<{ removed: boolean }>;
    onChanged(callback: (list: ThemeList) => void): () => void;
  };
}
