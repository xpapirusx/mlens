import { contextBridge, ipcRenderer } from "electron";
import { IPC, type MlensApi } from "@shared/ipc";
import type {
  AddKubeconfigResult,
  AppInfo,
  AppMenuCommand,
  AppMetrics,
  AppPerfStats,
  AppSettings,
  ApplyYamlRequest,
  ApplyYamlResult,
  ClusterConnectResult,
  ClusterHealth,
  ClusterId,
  ClusterUsageHistory,
  ClusterUsageRequest,
  DebugPodRequest,
  DebugPodResult,
  DeleteResourceRequest,
  DiscoveryProgress,
  ExecRequest,
  HelmCliInfo,
  HelmReleaseDetail,
  HelmReleaseRequest,
  HelmReleaseSummary,
  HelmReleasesRequest,
  HelmRollbackRequest,
  HelmUpgradeRequest,
  HelmUpgradeResult,
  PatchResourceRequest,
  KubeObject,
  KubeconfigSource,
  ListResourcesRequest,
  ListResourcesResult,
  LocalTerminalRequest,
  LogChunkPayload,
  LogEndPayload,
  LogRequest,
  MetricsHistory,
  MetricsHistoryRequest,
  NamespaceInfo,
  PickFoldersResult,
  PodContainerInfo,
  PodFilesDownloadRequest,
  PodFilesDownloadResult,
  PodFilesListResult,
  PodFilesReadResult,
  PodFilesRequest,
  PolicyResourceRequest,
  PolicyResourceResponse,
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
  EvictPodRequest,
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
} from "@shared/types";

function on<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: MlensApi = {
  platform: process.platform,
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo) as Promise<AppInfo>,
    metrics: () => ipcRenderer.invoke(IPC.appMetrics) as Promise<AppMetrics>,
    perfStats: () => ipcRenderer.invoke(IPC.appPerfStats) as Promise<AppPerfStats>,
    openExternal: (url) => ipcRenderer.invoke(IPC.appOpenExternal, url) as Promise<void>,
    minimize: () => ipcRenderer.invoke(IPC.appMinimize) as Promise<void>,
    maximize: () => ipcRenderer.invoke(IPC.appMaximize) as Promise<void>,
    close: () => ipcRenderer.invoke(IPC.appClose) as Promise<void>,
    isMaximized: () => ipcRenderer.invoke(IPC.appIsMaximized) as Promise<boolean>,
    onWindowState: (callback) => on<boolean>(IPC.appWindowState, callback),
    onMenuCommand: (callback) => on<AppMenuCommand>(IPC.appMenuCommand, callback),
    shellPath: (value: string) => ipcRenderer.invoke(IPC.appShellPath, value) as Promise<ShellPathStatus>,
  },
  clusters: {
    listKubeconfigs: () =>
      ipcRenderer.invoke(IPC.kubeconfigList) as Promise<{
        sources: KubeconfigSource[];
        clusters: import("@shared/types").ClusterSummary[];
      }>,
    addKubeconfigDialog: () => ipcRenderer.invoke(IPC.kubeconfigAddDialog) as Promise<AddKubeconfigResult>,
    addKubeconfigPath: (path) => ipcRenderer.invoke(IPC.kubeconfigAddPath, path) as Promise<KubeconfigSource>,
    addKubeconfigContent: (content, fileName) =>
      ipcRenderer.invoke(IPC.kubeconfigAddContent, content, fileName) as Promise<KubeconfigSource>,
    removeKubeconfig: (path) => ipcRenderer.invoke(IPC.kubeconfigRemove, path) as Promise<void>,
    pickSyncFolders: () => ipcRenderer.invoke(IPC.kubeconfigPickSyncFolders) as Promise<PickFoldersResult>,
    connect: async (id) => {
      const result = (await ipcRenderer.invoke(IPC.clusterConnect, id)) as ClusterConnectResult;
      if (!result.ok) throw new Error(result.error);
      return result.info;
    },
    disconnect: (id) => ipcRenderer.invoke(IPC.clusterDisconnect, id) as Promise<void>,
    health: (id) => ipcRenderer.invoke(IPC.clusterHealth, id) as Promise<ClusterHealth>,
    namespaces: (id) => ipcRenderer.invoke(IPC.clusterNamespaces, id) as Promise<NamespaceInfo[]>,
  },
  resources: {
    discover: (clusterId, force, phase) =>
      ipcRenderer.invoke(IPC.resourcesDiscover, clusterId, force === true, phase ?? "full") as Promise<ResourceDiscoveryResult>,
    onDiscoverProgress: (callback) => on<DiscoveryProgress>(IPC.resourcesDiscoverProgress, callback),
    list: (request: ListResourcesRequest) =>
      ipcRenderer.invoke(IPC.resourcesList, request) as Promise<ListResourcesResult>,
    get: (request: ResourceKey) => ipcRenderer.invoke(IPC.resourcesGet, request) as Promise<KubeObject>,
    watch: (request: WatchResourcesRequest) => ipcRenderer.invoke(IPC.resourcesWatch, request) as Promise<void>,
    unwatch: (subscriptionId) => ipcRenderer.invoke(IPC.resourcesUnwatch, subscriptionId) as Promise<void>,
    counts: (request: ResourceCountRequest) =>
      ipcRenderer.invoke(IPC.resourcesCounts, request) as Promise<ResourceCountResult[]>,
    nodePodCounts: (request: NodePodCountsRequest) =>
      ipcRenderer.invoke(IPC.resourcesNodePodCounts, request) as Promise<NodePodCounts>,
    delete: (request: DeleteResourceRequest) => ipcRenderer.invoke(IPC.resourcesDelete, request) as Promise<void>,
    patch: (request: PatchResourceRequest) => ipcRenderer.invoke(IPC.resourcesPatch, request) as Promise<KubeObject>,
    apply: (request: ApplyYamlRequest) =>
      ipcRenderer.invoke(IPC.resourcesApply, request) as Promise<ApplyYamlResult[]>,
    scale: (request: ScaleRequest) => ipcRenderer.invoke(IPC.resourcesScale, request) as Promise<void>,
    restart: (request: RestartRequest) => ipcRenderer.invoke(IPC.resourcesRestart, request) as Promise<void>,
    evict: (request: EvictPodRequest) => ipcRenderer.invoke(IPC.resourcesEvict, request) as Promise<void>,
    onWatchEvent: (callback) => on<WatchEventBatch>(IPC.resourcesWatchEvent, callback),
  },
  pods: {
    containers: (clusterId: ClusterId, namespace: string, name: string) =>
      ipcRenderer.invoke(IPC.podContainers, clusterId, namespace, name) as Promise<PodContainerInfo[]>,
    debug: (request: DebugPodRequest) =>
      ipcRenderer.invoke(IPC.podDebug, request) as Promise<DebugPodResult>,
  },
  metrics: {
    history: (request: MetricsHistoryRequest) =>
      ipcRenderer.invoke(IPC.metricsHistory, request) as Promise<MetricsHistory>,
    clusterHistory: (request: ClusterUsageRequest) =>
      ipcRenderer.invoke(IPC.metricsClusterHistory, request) as Promise<ClusterUsageHistory>,
  },
  rbac: {
    subject: (request: RbacSubjectRequest) =>
      ipcRenderer.invoke(IPC.rbacSubject, request) as Promise<RbacSubjectResponse>,
    role: (request: RbacRoleRequest) => ipcRenderer.invoke(IPC.rbacRole, request) as Promise<RbacRoleResponse>,
    selfRules: (request: SelfSubjectRulesRequest) =>
      ipcRenderer.invoke(IPC.rbacSelfRules, request) as Promise<SelfSubjectRulesResponse>,
    selfAccess: (request: SelfSubjectAccessRequest) =>
      ipcRenderer.invoke(IPC.rbacSelfAccess, request) as Promise<SelfSubjectAccessResponse>,
  },
  policy: {
    resource: (request: PolicyResourceRequest) =>
      ipcRenderer.invoke(IPC.policyResource, request) as Promise<PolicyResourceResponse>,
  },
  helm: {
    list: (request: HelmReleasesRequest) => ipcRenderer.invoke(IPC.helmList, request) as Promise<HelmReleaseSummary[]>,
    get: (request: HelmReleaseRequest) => ipcRenderer.invoke(IPC.helmGet, request) as Promise<HelmReleaseDetail>,
    rollback: (request: HelmRollbackRequest) => ipcRenderer.invoke(IPC.helmRollback, request) as Promise<HelmReleaseDetail>,
    cli: () => ipcRenderer.invoke(IPC.helmCli) as Promise<HelmCliInfo>,
    pickChart: () => ipcRenderer.invoke(IPC.helmPickChart) as Promise<string | null>,
    upgrade: (request: HelmUpgradeRequest) =>
      ipcRenderer.invoke(IPC.helmUpgrade, request) as Promise<HelmUpgradeResult>,
  },
  portForward: {
    start: (request: PortForwardRequest) =>
      ipcRenderer.invoke(IPC.portForwardStart, request) as Promise<PortForwardInfo>,
    stop: (id: string) => ipcRenderer.invoke(IPC.portForwardStop, id) as Promise<void>,
    list: () => ipcRenderer.invoke(IPC.portForwardList) as Promise<PortForwardInfo[]>,
    suggest: () => ipcRenderer.invoke(IPC.portForwardSuggest) as Promise<number>,
  },
  logs: {
    start: (request: LogRequest) => ipcRenderer.invoke(IPC.logsStart, request) as Promise<void>,
    stop: (streamId) => ipcRenderer.invoke(IPC.logsStop, streamId) as Promise<void>,
    onChunk: (callback) => on<LogChunkPayload>(IPC.logsChunk, callback),
    onEnd: (callback) => on<LogEndPayload>(IPC.logsEnd, callback),
  },
  exec: {
    start: (request: ExecRequest) => ipcRenderer.invoke(IPC.execStart, request) as Promise<void>,
    input: (sessionId, data) => ipcRenderer.invoke(IPC.execInput, sessionId, data) as Promise<void>,
    resize: (sessionId, cols, rows) => ipcRenderer.invoke(IPC.execResize, sessionId, cols, rows) as Promise<void>,
    close: (sessionId) => ipcRenderer.invoke(IPC.execClose, sessionId) as Promise<void>,
    onData: (callback) => on<TerminalDataPayload>(IPC.execData, callback),
    onExit: (callback) => on<TerminalExitPayload>(IPC.execExit, callback),
  },
  podFiles: {
    list: (request: PodFilesRequest) =>
      ipcRenderer.invoke(IPC.podFilesList, request) as Promise<PodFilesListResult>,
    download: (request: PodFilesDownloadRequest) =>
      ipcRenderer.invoke(IPC.podFilesDownload, request) as Promise<PodFilesDownloadResult>,
    read: (request: PodFilesRequest) =>
      ipcRenderer.invoke(IPC.podFilesRead, request) as Promise<PodFilesReadResult>,
    cancel: (requestId) => ipcRenderer.invoke(IPC.podFilesCancel, requestId) as Promise<void>,
  },
  terminal: {
    create: (request: LocalTerminalRequest) =>
      ipcRenderer.invoke(IPC.terminalCreate, request) as Promise<{ shell: string }>,
    input: (sessionId, data) => ipcRenderer.invoke(IPC.terminalInput, sessionId, data) as Promise<void>,
    resize: (sessionId, cols, rows) => ipcRenderer.invoke(IPC.terminalResize, sessionId, cols, rows) as Promise<void>,
    close: (sessionId) => ipcRenderer.invoke(IPC.terminalClose, sessionId) as Promise<void>,
    onData: (callback) => on<TerminalDataPayload>(IPC.terminalData, callback),
    onExit: (callback) => on<TerminalExitPayload>(IPC.terminalExit, callback),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet) as Promise<AppSettings>,
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch) as Promise<AppSettings>,
    reset: () => ipcRenderer.invoke(IPC.settingsReset) as Promise<AppSettings>,
    onChanged: (callback) => on<AppSettings>(IPC.settingsChanged, callback),
  },
  themes: {
    list: () => ipcRenderer.invoke(IPC.themesList) as Promise<ThemeList>,
    import: () => ipcRenderer.invoke(IPC.themesImport) as Promise<ThemeImportResult>,
    confirmImport: (request) =>
      ipcRenderer.invoke(IPC.themesImportConfirm, request) as Promise<ThemeImportResult>,
    export: (name) => ipcRenderer.invoke(IPC.themesExport, name) as Promise<ThemeExportResult>,
    remove: (name) => ipcRenderer.invoke(IPC.themesRemove, name) as Promise<{ removed: boolean }>,
    onChanged: (callback) => on<ThemeList>(IPC.themesChanged, callback),
  },
};

contextBridge.exposeInMainWorld("mlens", api);
