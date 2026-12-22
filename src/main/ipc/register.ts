import electron from "electron";
import type { BrowserWindow as BrowserWindowType } from "electron";

const { app, BrowserWindow, dialog, ipcMain, shell } = electron;
import path from "node:path";
import fs from "node:fs";
import type {
  ApplyYamlRequest,
  ClusterConnectResult,
  ClusterUsageRequest,
  DebugPodRequest,
  DeleteResourceRequest,
  ExecRequest,
  HelmUpgradeRequest,
  ListResourcesRequest,
  LocalTerminalRequest,
  LogRequest,
  PolicyResourceRequest,
  RbacRoleRequest,
  RbacSubjectRequest,
  SelfSubjectAccessRequest,
  SelfSubjectRulesRequest,
  HelmReleaseRequest,
  HelmReleasesRequest,
  HelmRollbackRequest,
  PodFilesDownloadRequest,
  PodFilesRequest,
  NodePodCountsRequest,
  ResourceCountRequest,
  ResourceKey,
  RestartRequest,
  ScaleRequest,
  WatchEventBatch,
  WatchEventPayload,
  WatchResourcesRequest,
} from "@shared/types";
import { IPC } from "@shared/ipc";
import type { AppSettings, ShellPathStatus } from "@shared/types";
import type { SettingsStore } from "../settings/store";
import type { KubeconfigManager } from "../kubernetes/kubeconfig";
import type { ClusterManager } from "../kubernetes/cluster-manager";
import type { PtyManager } from "../terminal/pty-manager";
import type { PortForwardManager } from "../kubernetes/port-forwards";
import type { ThemeStore } from "../theme/store";
import { helmCliInfo, helmUpgrade } from "../kubernetes/helm-cli";
import { POD_FILES_CANCELLED } from "../kubernetes/pod-files";
import { localFileName } from "../kubernetes/pod-files-local";
import { requestGovernorStats } from "../kubernetes/request-governor";
import { normalizePodPath } from "@shared/pod-path";
import { augmentProcessPath } from "../path";
import { setKubeGzipSettings } from "../kubernetes/http";

interface Dependencies {
  settings: SettingsStore;
  kubeconfigs: KubeconfigManager;
  clusters: ClusterManager;
  terminals: PtyManager;
  portForwards: PortForwardManager;
  themes: ThemeStore;
  getWindow: () => BrowserWindowType | null;
}

function assertString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${name} must be a non-empty string`);
  return value;
}

function assertObject<T>(value: unknown, name: string): T {
  if (!value || typeof value !== "object") throw new Error(`${name} must be an object`);
  return value as T;
}

/** Shape check for every Pod file IPC payload (paths are normalized in main). */
function podFilesRequest(raw: unknown): PodFilesRequest {
  const request = assertObject<PodFilesRequest>(raw, "request");
  assertString(request.clusterId, "cluster id");
  assertString(request.namespace, "namespace");
  assertString(request.pod, "pod");
  assertString(request.container, "container");
  if (typeof request.path !== "string") throw new Error("path must be a string");
  return request;
}

/**
 * A3: coalesce watch events into one IPC message per ~150ms. One event used to
 * be one structured-clone + one React render of the whole workspace; bursts
 * (rolling deploys, namespace deletion) now cost a handful of renders instead
 * of hundreds. ERROR flips the badge immediately so status stays honest.
 */
class WatchEventBatcher {
  private readonly pending: WatchEventPayload[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly sendBatch: (batch: WatchEventBatch) => void) {}

  push(payload: WatchEventPayload): void {
    this.pending.push(payload);
    if (payload.type === "ERROR" || this.pending.length >= 250) {
      this.flush();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, 150);
    }
  }

  private flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.length === 0) return;
    this.sendBatch({ events: this.pending.splice(0, this.pending.length) });
  }
}

export function registerIpc({ settings, kubeconfigs, clusters, terminals, portForwards, themes, getWindow }: Dependencies): void {
  const send = (channel: string, payload: unknown): void => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
  };

  const watchBatcher = new WatchEventBatcher((batch) => send(IPC.resourcesWatchEvent, batch));
  clusters.setDiscoveryProgressListener((progress) => send(IPC.resourcesDiscoverProgress, progress));

  const windowFor = (event: Electron.IpcMainInvokeEvent): BrowserWindowType | null =>
    BrowserWindow.fromWebContents(event.sender) ?? getWindow();

  // ── App / window ──────────────────────────────────────────────
  ipcMain.handle(IPC.appInfo, () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
  }));

  ipcMain.handle(IPC.appShellPath, (_event, raw: unknown): ShellPathStatus => {
    const value = String(raw ?? "").trim();
    if (!value) return { path: "", exists: false, executable: false };
    const expand = value.replace(/^~(?=$|[\\/])/, process.env.HOME ?? "");
    const local = path.isAbsolute(expand) || expand.includes(path.sep);
    const candidates = local
      ? [expand]
      : (process.env.PATH ?? "")
          .split(path.delimiter)
          .filter(Boolean)
          .map((entry) => path.join(entry, expand));
    for (const candidate of candidates) {
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return { path: value, resolved: candidate, exists: true, executable: true };
      } catch {
        // Try the next PATH entry.
      }
    }
    return { path: value, exists: false, executable: false };
  });

  ipcMain.handle(IPC.appMetrics, () => {
    const metrics = app.getAppMetrics();
    let cpu = 0;
    let memoryKb = 0;
    for (const metric of metrics) {
      cpu += metric.cpu?.percentCPUUsage ?? 0;
      memoryKb += metric.memory?.workingSetSize ?? 0;
    }
    return { cpuPercent: Math.round(cpu * 10) / 10, memoryBytes: memoryKb * 1024 };
  });

  ipcMain.handle(IPC.appPerfStats, () => ({ governors: requestGovernorStats() }));

  ipcMain.handle(IPC.appOpenExternal, async (_event, url: unknown) => {
    const target = assertString(url, "url");
    if (!/^https?:\/\//i.test(target)) throw new Error("Only http(s) links can be opened externally");
    await shell.openExternal(target);
  });

  ipcMain.handle(IPC.appMinimize, (event) => windowFor(event)?.minimize());
  ipcMain.handle(IPC.appMaximize, (event) => {
    const window = windowFor(event);
    if (!window) return;
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  ipcMain.handle(IPC.appClose, (event) => windowFor(event)?.close());
  ipcMain.handle(IPC.appIsMaximized, (event) => windowFor(event)?.isMaximized() ?? false);

  // ── Kubeconfig catalog ────────────────────────────────────────
  ipcMain.handle(IPC.kubeconfigList, () => ({
    sources: kubeconfigs.listSources(),
    clusters: kubeconfigs.listClusters(),
  }));

  ipcMain.handle(IPC.kubeconfigAddDialog, async () => {
    const window = getWindow();
    const options: Electron.OpenDialogOptions = {
      title: "Import kubeconfig",
      properties: ["openFile", "multiSelections"],
      filters: [
        // Any file can be a kubeconfig (names differ: config, admin.conf, …).
        // The content is validated in addPath.
        { name: "All files", extensions: ["*"] },
        { name: "Kubeconfig", extensions: ["yaml", "yml", "conf", "kubeconfig"] },
      ],
    };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    if (result.canceled) return { canceled: true, paths: [] };

    const added: string[] = [];
    const failures: Array<{ path: string; error: string }> = [];
    for (const file of result.filePaths) {
      try {
        added.push(kubeconfigs.addPath(file).path);
      } catch (error) {
        failures.push({
          path: file,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return { canceled: false, paths: added, failures };
  });

  ipcMain.handle(IPC.kubeconfigAddPath, (_event, path: unknown) => kubeconfigs.addPath(assertString(path, "path")));

  ipcMain.handle(IPC.kubeconfigAddContent, (_event, content: unknown, fileName: unknown) =>
    kubeconfigs.addContent(
      assertString(content, "kubeconfig content"),
      path.join(app.getPath("userData"), "kubeconfigs"),
      typeof fileName === "string" ? fileName : undefined,
    ),
  );

  ipcMain.handle(IPC.kubeconfigRemove, async (_event, path: unknown) => {
    const target = assertString(path, "path");
    for (const cluster of kubeconfigs.listClusters()) {
      if (cluster.kubeconfigPath === target && clusters.isConnected(cluster.id)) {
        await clusters.disconnect(cluster.id);
      }
    }
    kubeconfigs.removePath(target);
  });

  ipcMain.handle(IPC.kubeconfigPickSyncFolders, async (event) => {
    const window = windowFor(event);
    const result = window
      ? await dialog.showOpenDialog(window, {
          title: "Choose folders to sync kubeconfigs from",
          properties: ["openDirectory", "multiSelections"],
        })
      : await dialog.showOpenDialog({ properties: ["openDirectory", "multiSelections"] });
    return { canceled: result.canceled, paths: result.filePaths };
  });

  // ── Cluster sessions ──────────────────────────────────────────
  // Return failures instead of throwing: an unreachable API server must not
  // produce Electron's "Error occurred in handler" stack dump in the terminal,
  // and the renderer needs the message for its Retry screen.
  ipcMain.handle(IPC.clusterConnect, async (_event, id: unknown): Promise<ClusterConnectResult> => {
    try {
      return { ok: true, info: await clusters.connect(assertString(id, "cluster id")) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/cancelled/i.test(message)) console.warn("[cluster] connect failed:", message);
      return { ok: false, error: message };
    }
  });
  ipcMain.handle(IPC.clusterDisconnect, async (_event, id: unknown) => {
    const clusterId = assertString(id, "cluster id");
    portForwards.stopCluster(clusterId);
    await clusters.disconnect(clusterId);
  });
  ipcMain.handle(IPC.clusterHealth, (_event, id: unknown) => clusters.health(assertString(id, "cluster id")));
  ipcMain.handle(IPC.clusterNamespaces, (_event, id: unknown) => clusters.namespaces(assertString(id, "cluster id")));

  // ── Resources ─────────────────────────────────────────────────
  ipcMain.handle(IPC.resourcesDiscover, (_event, clusterId: unknown, force: unknown, phase: unknown) =>
    clusters
      .connection(assertString(clusterId, "cluster id"))
      .catalog.refresh(force === true, undefined, phase === "base" ? "base" : "full"),
  );

  ipcMain.handle(IPC.resourcesList, (_event, raw: unknown) =>
    clusters.list(assertObject<ListResourcesRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesGet, (_event, raw: unknown) =>
    clusters.get(assertObject<ResourceKey>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesWatch, (_event, raw: unknown) =>
    clusters.watcher.start(assertObject<WatchResourcesRequest>(raw, "request"), (payload) =>
      watchBatcher.push(payload),
    ),
  );
  ipcMain.handle(IPC.resourcesUnwatch, (_event, id: unknown) => {
    clusters.watcher.stop(assertString(id, "subscription id"));
  });
  ipcMain.handle(IPC.resourcesCounts, (_event, raw: unknown) =>
    clusters.counts(assertObject<ResourceCountRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesNodePodCounts, (_event, raw: unknown) =>
    clusters.nodePodCounts(assertObject<NodePodCountsRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesDelete, (_event, raw: unknown) =>
    clusters.remove(assertObject<DeleteResourceRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesPatch, (_event, raw: unknown) =>
    clusters.patch(assertObject<import("@shared/types").PatchResourceRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesApply, (_event, raw: unknown) =>
    clusters.apply(assertObject<ApplyYamlRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesScale, (_event, raw: unknown) =>
    clusters.scale(assertObject<ScaleRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesRestart, (_event, raw: unknown) =>
    clusters.restart(assertObject<RestartRequest>(raw, "request")),
  );
  ipcMain.handle(IPC.resourcesEvict, (_event, raw: unknown) =>
    clusters.evict(assertObject<import("@shared/types").EvictPodRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.portForwardStart, (_event, raw: unknown) => {
    const request = assertObject<import("@shared/types").PortForwardRequest>(raw, "request");
    if (!Number.isInteger(request.remotePort) || request.remotePort <= 0 || request.remotePort > 65535) {
      throw new Error("Remote port must be between 1 and 65535");
    }
    if (request.localPort !== undefined && (!Number.isInteger(request.localPort) || request.localPort < 0 || request.localPort > 65535)) {
      throw new Error("Local port must be between 0 and 65535");
    }
    return portForwards.start(request);
  });
  ipcMain.handle(IPC.portForwardStop, (_event, id: unknown) => portForwards.stop(assertString(id, "port forward id")));
  ipcMain.handle(IPC.portForwardList, () => portForwards.list());
  ipcMain.handle(IPC.portForwardSuggest, () => portForwards.suggestPort());

  ipcMain.handle(IPC.podContainers, (_event, clusterId: unknown, namespace: unknown, name: unknown) =>
    clusters.podContainers(
      assertString(clusterId, "cluster id"),
      assertString(namespace, "namespace"),
      assertString(name, "name"),
    ),
  );

  ipcMain.handle(IPC.podDebug, (_event, raw: unknown) =>
    clusters.debugPod(assertObject<DebugPodRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.metricsHistory, (_event, raw: unknown) => {
    const request = assertObject<import("@shared/types").MetricsHistoryRequest>(raw, "request");
    assertString(request.clusterId, "cluster id");
    assertString(request.name, "name");
    if (request.kind !== "Pod" && request.kind !== "Node") throw new Error("kind must be Pod or Node");
    if (request.kind === "Pod") assertString(request.namespace, "namespace");
    return clusters.metricsHistory(request);
  });

  ipcMain.handle(IPC.metricsClusterHistory, (_event, raw: unknown) => {
    const request = assertObject<ClusterUsageRequest>(raw, "request");
    assertString(request.clusterId, "cluster id");
    return clusters.clusterMetricsHistory(request);
  });

  ipcMain.handle(IPC.rbacSubject, (_event, raw: unknown) =>
    clusters.rbacSubject(assertObject<RbacSubjectRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.rbacRole, (_event, raw: unknown) =>
    clusters.rbacRole(assertObject<RbacRoleRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.rbacSelfRules, (_event, raw: unknown) => {
    const request = assertObject<SelfSubjectRulesRequest>(raw, "request");
    assertString(request.clusterId, "cluster id");
    return clusters.selfSubjectRules(request);
  });

  ipcMain.handle(IPC.rbacSelfAccess, (_event, raw: unknown) => {
    const request = assertObject<SelfSubjectAccessRequest>(raw, "request");
    assertString(request.clusterId, "cluster id");
    assertString(request.verb, "verb");
    assertString(request.resource, "resource");
    return clusters.selfSubjectAccess(request);
  });

  ipcMain.handle(IPC.policyResource, (_event, raw: unknown) =>
    clusters.policyResource(assertObject<PolicyResourceRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.helmList, (_event, raw: unknown) =>
    clusters.helmReleases(assertObject<HelmReleasesRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.helmGet, (_event, raw: unknown) =>
    clusters.helmRelease(assertObject<HelmReleaseRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.helmRollback, (_event, raw: unknown) =>
    clusters.helmRollback(assertObject<HelmRollbackRequest>(raw, "request")),
  );

  ipcMain.handle(IPC.helmCli, () => helmCliInfo(settings.get().helmPath));

  ipcMain.handle(IPC.helmPickChart, async (event) => {
    const window = windowFor(event);
    const options: Electron.OpenDialogOptions = {
      title: "Choose a Helm chart",
      properties: ["openFile"],
      filters: [
        { name: "Helm chart", extensions: ["tgz", "gz"] },
        { name: "All files", extensions: ["*"] },
      ],
    };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(IPC.helmUpgrade, async (_event, raw: unknown) => {
    const request = assertObject<HelmUpgradeRequest>(raw, "request");
    assertString(request.clusterId, "cluster id");
    assertString(request.namespace, "namespace");
    assertString(request.name, "release name");
    assertString(request.chartPath, "chart path");
    const kubeconfigPath = await kubeconfigs.writeTerminalKubeconfig(
      request.clusterId,
      path.join(app.getPath("userData"), "terminal-kubeconfigs"),
      request.namespace,
    );
    const current = settings.get();
    return helmUpgrade({
      ...request,
      kubeconfigPath,
      serverSide: request.serverSide ?? current.helmServerSide,
      helmPath: current.helmPath,
    });
  });

  // ── Logs ──────────────────────────────────────────────────────
  ipcMain.handle(IPC.logsStart, (_event, raw: unknown) =>
    clusters.logs.start(
      assertObject<LogRequest>(raw, "request"),
      (payload) => send(IPC.logsChunk, payload),
      (payload) => send(IPC.logsEnd, payload),
    ),
  );
  ipcMain.handle(IPC.logsStop, (_event, id: unknown) => clusters.logs.stop(assertString(id, "stream id")));

  // ── Pod exec ──────────────────────────────────────────────────
  ipcMain.handle(IPC.execStart, (_event, raw: unknown) =>
    clusters.exec.start(
      assertObject<ExecRequest>(raw, "request"),
      (payload) => send(IPC.execData, payload),
      (payload) => send(IPC.execExit, payload),
    ),
  );
  ipcMain.handle(IPC.execInput, (_event, id: unknown, data: unknown) =>
    clusters.exec.input(assertString(id, "session id"), String(data ?? "")),
  );
  ipcMain.handle(IPC.execResize, (_event, id: unknown, cols: unknown, rows: unknown) =>
    clusters.exec.resize(assertString(id, "session id"), Number(cols) || 80, Number(rows) || 24),
  );
  ipcMain.handle(IPC.execClose, (_event, id: unknown) => clusters.exec.close(String(id)));

  // ── Pod file browser ──────────────────────────────────────────
  ipcMain.handle(IPC.podFilesList, (_event, raw: unknown) =>
    clusters.podFiles.list(podFilesRequest(raw)),
  );

  ipcMain.handle(IPC.podFilesRead, (_event, raw: unknown) =>
    clusters.podFiles.read(podFilesRequest(raw)),
  );

  ipcMain.handle(IPC.podFilesDownload, async (event, raw: unknown) => {
    const request = podFilesRequest(raw) as PodFilesDownloadRequest;
    assertString(request.requestId, "request id");
    if (typeof request.isDirectory !== "boolean") throw new Error("isDirectory must be a boolean");

    const normalized = normalizePodPath(request.path);
    const base = path.posix.basename(normalized) || "container";
    const fileName = localFileName(base, request.isDirectory);
    // The native save dialog cannot be driven by Playwright/CDP. Automation
    // may point this variable at a scratch directory; it is never reachable
    // from the renderer, so the UI cannot write arbitrary files.
    const testDirectory = process.env.MLENS_POD_FILES_TEST_DIR;
    let target: string;
    if (testDirectory) {
      const root = path.resolve(testDirectory);
      await fs.promises.mkdir(root, { recursive: true });
      target = path.join(root, fileName);
    } else {
      const window = windowFor(event);
      const options: Electron.SaveDialogOptions = {
        title: request.isDirectory ? "Save container folder" : "Save container file",
        defaultPath: path.join(app.getPath("downloads"), fileName),
        buttonLabel: "Download",
        filters: request.isDirectory ? [{ name: "Gzip archive", extensions: ["gz", "tgz"] }] : undefined,
      };
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { canceled: true };
      target = result.filePath;
    }

    try {
      const written = await clusters.podFiles.download(request, target);
      const revealed = !testDirectory;
      if (revealed) shell.showItemInFolder(target);
      return { canceled: false, path: target, bytes: written.bytes, revealed };
    } catch (error) {
      if (error instanceof Error && error.message === POD_FILES_CANCELLED) return { canceled: true };
      throw error;
    }
  });

  ipcMain.handle(IPC.podFilesCancel, (_event, id: unknown) =>
    clusters.podFiles.cancel(assertString(id, "request id")),
  );

  // ── Local terminals ───────────────────────────────────────────
  ipcMain.handle(IPC.terminalCreate, async (_event, raw: unknown) => {
    const request = assertObject<LocalTerminalRequest>(raw, "request");
    if (request.clusterId) {
      const kubeconfigPath = await kubeconfigs.writeTerminalKubeconfig(
        request.clusterId,
        path.join(app.getPath("userData"), "terminal-kubeconfigs"),
        request.namespace,
      );
      request.env = {
        ...request.env,
        KUBECONFIG: kubeconfigPath,
        MLENS_CLUSTER: request.clusterId,
        ...(request.namespace ? { MLENS_NAMESPACE: request.namespace } : {}),
      };
    }
    return terminals.create(
      request,
      (payload) => send(IPC.terminalData, payload),
      (payload) => send(IPC.terminalExit, payload),
    );
  });
  ipcMain.handle(IPC.terminalInput, (_event, id: unknown, data: unknown) =>
    terminals.input(assertString(id, "session id"), String(data ?? "")),
  );
  ipcMain.handle(IPC.terminalResize, (_event, id: unknown, cols: unknown, rows: unknown) =>
    terminals.resize(assertString(id, "session id"), Number(cols) || 80, Number(rows) || 24),
  );
  ipcMain.handle(IPC.terminalClose, (_event, id: unknown) => terminals.close(String(id)));

  // ── Settings ──────────────────────────────────────────────────
  ipcMain.handle(IPC.settingsGet, () => settings.get());
  ipcMain.handle(IPC.settingsUpdate, (_event, raw: unknown) => {
    const next = settings.update(assertObject<Partial<AppSettings>>(raw, "settings"));
    augmentProcessPath(next.customPath);
    setKubeGzipSettings(next.kubeGzip, next.kubeGzipKinds);
    return next;
  });
  ipcMain.handle(IPC.settingsReset, () => {
    const next = settings.reset();
    augmentProcessPath(next.customPath);
    setKubeGzipSettings(next.kubeGzip, next.kubeGzipKinds);
    return next;
  });

  // ── User themes ───────────────────────────────────────────────
  ipcMain.handle(IPC.themesList, () => themes.list());
  ipcMain.handle(IPC.themesImport, () => themes.importTheme());
  ipcMain.handle(IPC.themesImportConfirm, (_event, raw: unknown) => {
    const request = assertObject<{ importId: string; replace: boolean }>(raw, "theme import");
    return themes.confirmImport({
      importId: assertString(request.importId, "importId"),
      replace: Boolean(request.replace),
    });
  });
  ipcMain.handle(IPC.themesExport, (_event, raw: unknown) =>
    themes.exportTheme(assertString(raw, "theme name")),
  );
  ipcMain.handle(IPC.themesRemove, (_event, raw: unknown) =>
    themes.removeTheme(assertString(raw, "theme name")),
  );
}
