import type {
  ApplyYamlRequest,
  ApplyYamlResult,
  ClusterConnectionInfo,
  ClusterHealth,
  ClusterId,
  ClusterUsageHistory,
  ClusterUsageRequest,
  DebugPodRequest,
  DebugPodResult,
  DeleteResourceRequest,
  DiscoveryProgress,
  EvictPodRequest,
  KubeObject,
  ListResourcesRequest,
  ListResourcesResult,
  NamespaceInfo,
  PodContainerInfo,
  HelmReleaseDetail,
  HelmReleaseRequest,
  HelmReleaseSummary,
  HelmReleasesRequest,
  HelmRollbackRequest,
  MetricsHistory,
  MetricsHistoryRequest,
  PolicyResourceRequest,
  PolicyResourceResponse,
  RbacSubjectRequest,
  RbacSubjectResponse,
  RbacPolicyRule,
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
  ResourceKey,
  RestartRequest,
  ScaleRequest,
} from "@shared/types";
import { loadAllYaml } from "@kubernetes/client-node";
import { boundListPayload, buildApiPath, errorMessage, KubeApiError, kubeRequest, releaseKubeAgents, stripServerMetadata } from "./http";
import type { KubeconfigManager } from "./kubeconfig";
import { ClusterConnection } from "./session";
import { ResourceWatcher } from "./resource-watcher";
import { LogStreams } from "./log-streams";
import { ExecSessions } from "./exec-sessions";
import { PodFiles } from "./pod-files";
import { MetricsHistoryStore } from "./metrics-history";
import { policyResource } from "./policy";
import { clearHelmCache, getHelmRelease, listHelmReleases, prepareHelmRollback, createReleaseSecret } from "./helm";
import { clearRbacCache, rbacRole, rbacSubject } from "./rbac";
import type { SettingsStore } from "../settings/store";
import { applyConnectionProxy } from "../proxy";
import { scheduleMemoryRelease } from "../memory";
import { pruneCrdListObject } from "./list-prune";

interface ConnectedSession {
  connection: ClusterConnection;
  info: ClusterConnectionInfo;
  /** Aborts background discovery, namespace loads and in-flight requests on close. */
  controller: AbortController;
}

interface RawList<T> {
  items: T[];
  metadata?: {
    resourceVersion?: string;
    continue?: string;
    remainingItemCount?: number;
  };
}

interface VersionInfo {
  major?: string;
  minor?: string;
  gitVersion?: string;
}

import { resourceCountKey } from "@shared/keys";
import { mapWithConcurrency } from "./concurrency";

/** Pod-per-node counts are shared by the Nodes table and the overview. */
const NODE_POD_COUNT_TTL_MS = 30_000;
const NODE_POD_COUNT_MAX_PAGES = 10;

export class ClusterManager {
  private readonly sessions = new Map<ClusterId, ConnectedSession>();
  private readonly nodePodCache = new Map<ClusterId, { at: number; value: Promise<NodePodCounts> }>();
  /** In-flight connect per cluster; disconnect aborts it so Cancel is immediate. */
  private readonly connecting = new Map<ClusterId, AbortController>();
  /** One namespace list per cluster at a time (connect opens before it lands). */
  private readonly namespaceLoads = new Map<ClusterId, Promise<NamespaceInfo[]>>();
  /** Set by registerIpc; discovery streams phase progress over IPC. */
  private discoveryProgressListener?: (progress: DiscoveryProgress) => void;
  readonly watcher = new ResourceWatcher((id) => this.connection(id));
  readonly logs = new LogStreams((id) => this.connection(id));
  readonly exec = new ExecSessions((id) => this.connection(id));
  readonly podFiles = new PodFiles((id) => this.connection(id));
  readonly metrics = new MetricsHistoryStore((id) => this.connection(id));

  constructor(
    private readonly kubeconfigs: KubeconfigManager,
    private readonly settings: SettingsStore,
  ) {}

  setDiscoveryProgressListener(listener: (progress: DiscoveryProgress) => void): void {
    this.discoveryProgressListener = listener;
  }

  isConnected(id: ClusterId): boolean {
    return this.sessions.has(id);
  }

  connection(id: ClusterId): ClusterConnection {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Cluster is not connected. Reconnect it from the catalog.");
    return session.connection;
  }

  async connect(id: ClusterId): Promise<ClusterConnectionInfo> {
    const existing = this.sessions.get(id);
    if (existing) return existing.info;

    const resolved = this.kubeconfigs.resolve(id);
    await applyConnectionProxy(resolved.kubeConfig, this.settings.get(), id);
    const connection = new ClusterConnection(id, resolved.kubeConfig);

    // A newer connect attempt (or disconnect) cancels the previous one.
    this.connecting.get(id)?.abort();
    const controller = new AbortController();
    this.connecting.set(id, controller);
    const signal = controller.signal;
    const cancelled = () => signal.aborted;

    // Report base/full discovery progress for this connection (including the
    // background refresh started below); a cancelled connect emits nothing.
    connection.discovery.onProgress = (progress) => {
      if (cancelled()) return;
      this.discoveryProgressListener?.({ clusterId: id, ...progress });
    };

    let stored = false;
    try {
      const startedAt = Date.now();
      const version = await kubeRequest<VersionInfo>(resolved.kubeConfig, "/version", {
        timeoutMs: 15_000,
        signal,
        kind: "details",
      });
      connection.latencyMs = Date.now() - startedAt;
      connection.version = [version.major, version.minor].filter(Boolean).join(".") || version.gitVersion || "unknown";
      connection.gitVersion = version.gitVersion ?? "";
      if (cancelled()) throw new Error("Connection cancelled.");

      // Start discovery in parallel with the namespace list, but do not wait for
      // it: the renderer opens the workspace and joins this in-flight discovery
      // in the background. Large clusters take seconds to enumerate every group.
      void connection.catalog.refresh(false, signal).catch((error) => {
        if (!cancelled()) console.warn("[cluster] discovery failed", errorMessage(error));
      });

      // Namespaces load after the workspace opens: on a large cluster the list
      // can take seconds, and it must not gate the cluster tab. The renderer
      // calls `kube:cluster-namespaces` right after connect and fills the
      // selector when the answer arrives.
      if (cancelled()) throw new Error("Connection cancelled.");

      const info: ClusterConnectionInfo = {
        id,
        name: resolved.contextName,
        context: resolved.contextName,
        server: resolved.kubeConfig.getCurrentCluster()?.server ?? "",
        version: connection.version,
        gitVersion: connection.gitVersion,
        namespaces: [],
        defaultNamespace: resolved.kubeConfig.getContextObject(resolved.contextName)?.namespace ?? "default",
        user: resolved.kubeConfig.getCurrentUser()?.name,
        connectedAt: Date.now(),
      };

      this.sessions.set(id, { connection, info, controller });
      stored = true;
      this.settings.addRecentCluster(id);
      return info;
    } finally {
      if (this.connecting.get(id) === controller) this.connecting.delete(id);
      if (!stored) {
        // Failed/cancelled connect: stop background discovery and release the
        // pooled sockets of a connection that will never enter `sessions`.
        controller.abort();
        releaseKubeAgents(connection.kc);
        clearRbacCache(id);
        clearHelmCache(id);
        scheduleMemoryRelease(true);
      }
    }
  }

  async disconnect(id: ClusterId): Promise<void> {
    // Abort a connect that is still waiting on an unreachable API server.
    this.connecting.get(id)?.abort();
    this.connecting.delete(id);
    const session = this.sessions.get(id);
    if (session) {
      // Stop background discovery (and any in-flight namespace list) before
      // dropping the session; otherwise a large CRD inventory keeps downloading
      // into a closed cluster and stays reachable from its promise.
      session.controller.abort();
      this.sessions.delete(id);
    }
    this.watcher.stopCluster(id);
    this.logs.stopCluster(id);
    this.exec.closeCluster(id);
    this.podFiles.closeCluster(id);
    this.metrics.stop(id);
    this.nodePodCache.delete(id);
    this.namespaceLoads.delete(id);
    // Global caches keyed by cluster id must not keep RBAC snapshots and
    // decoded Helm release Secrets reachable after the tab is closed.
    clearRbacCache(id);
    clearHelmCache(id);
    if (session) releaseKubeAgents(session.connection.kc);
    scheduleMemoryRelease(true);
  }

  async health(id: ClusterId): Promise<ClusterHealth> {
    const session = this.sessions.get(id);
    if (!session) return { id, status: "disconnected" };
    const startedAt = Date.now();
    try {
      await kubeRequest<VersionInfo>(session.connection.kc, "/version", { timeoutMs: 8_000, kind: "details" });
      session.connection.latencyMs = Date.now() - startedAt;
      return { id, status: "connected", latencyMs: session.connection.latencyMs, checkedAt: Date.now() };
    } catch (error) {
      return {
        id,
        status: "error",
        error: errorMessage(error),
        latencyMs: Date.now() - startedAt,
        checkedAt: Date.now(),
      };
    }
  }

  async namespaces(id: ClusterId): Promise<NamespaceInfo[]> {
    const existing = this.namespaceLoads.get(id);
    if (existing) return existing;
    const session = this.sessions.get(id);
    const connection = this.connection(id);
    const pending = this.fetchNamespaces(connection, session?.controller.signal).finally(() => {
      if (this.namespaceLoads.get(id) === pending) this.namespaceLoads.delete(id);
    });
    this.namespaceLoads.set(id, pending);
    return pending;
  }

  private async fetchNamespaces(connection: ClusterConnection, signal?: AbortSignal): Promise<NamespaceInfo[]> {
    const result = await kubeRequest<RawList<{ metadata: { name: string }; status?: { phase?: string } }>>(
      connection.kc,
      "/api/v1/namespaces",
      { query: { limit: 1000 }, signal, kind: "lists" },
    );
    return (result.items ?? [])
      .map((item) => ({
        name: item.metadata.name,
        status: item.status?.phase ?? "Active",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async list(request: ListResourcesRequest): Promise<ListResourcesResult> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = buildApiPath(info.apiVersion, info.plural, info.namespaced ? request.namespace : undefined);

    const result = await kubeRequest<RawList<KubeObject>>(connection.kc, apiPath, {
      kind: "lists",
      query: {
        limit: request.limit ?? 2_000,
        continue: request.continueToken,
        labelSelector: request.labelSelector,
        fieldSelector: request.fieldSelector,
      },
      timeoutMs: 45_000,
    });

    // List payloads are the highest-volume path (tables, loadAll, counts of
    // one row): managedFields and embedded manifests are pure overhead there.
    // Details `get` keeps both so YAML still shows the complete object.
    const items = result.items ?? [];
    for (const item of items) {
      stripServerMetadata(item);
      if (info.isCrd) pruneCrdListObject(item, info.printerColumns);
      boundListPayload(item);
    }
    // A huge CR list is held by the renderer after this response; once main has
    // finished slicing it, let the collected heap (and RSS) drop back down.
    scheduleMemoryRelease(false);

    return {
      items,
      resourceVersion: result.metadata?.resourceVersion,
      continueToken: result.metadata?.continue,
      remainingItemCount: result.metadata?.remainingItemCount,
    };
  }

  async get(request: ResourceKey): Promise<KubeObject> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, info.namespaced ? request.namespace : undefined)}/${encodeURIComponent(request.name)}`;
    return await kubeRequest<KubeObject>(connection.kc, apiPath, { kind: "details" });
  }

  async counts(request: ResourceCountRequest): Promise<ResourceCountResult[]> {
    const connection = this.connection(request.clusterId);
    const results = await mapWithConcurrency(request.resources, 6, async (resource) => {
      const key = resourceCountKey(request.clusterId, resource.apiVersion, resource.kind, resource.namespace);
      try {
        const info = await connection.catalog.get(resource.apiVersion, resource.kind);
        const result = await kubeRequest<RawList<KubeObject>>(
          connection.kc,
          buildApiPath(info.apiVersion, info.plural, info.namespaced ? resource.namespace : undefined),
          { query: { limit: 1 }, timeoutMs: 20_000, kind: "lists" },
        );
        const remaining = result.metadata?.remainingItemCount;
        const count = (result.items?.length ?? 0) + (remaining ?? 0);
        return { key, count, atLeast: remaining !== undefined };
      } catch (error) {
        return { key, count: 0, error: errorMessage(error) };
      }
    });
    return results;
  }

  /**
   * Pods per node, counted here so the renderer never receives the Pod
   * inventory. Concurrent callers share one pass; failures are not cached.
   */
  async nodePodCounts(request: NodePodCountsRequest): Promise<NodePodCounts> {
    const connection = this.connection(request.clusterId);
    const cached = this.nodePodCache.get(request.clusterId);
    if (cached && Date.now() - cached.at < NODE_POD_COUNT_TTL_MS) return cached.value;
    const value = this.countPodsByNode(connection);
    const entry = { at: Date.now(), value };
    this.nodePodCache.set(request.clusterId, entry);
    value.catch(() => {
      if (this.nodePodCache.get(request.clusterId) === entry) this.nodePodCache.delete(request.clusterId);
    });
    return value;
  }

  private async countPodsByNode(connection: ClusterConnection): Promise<NodePodCounts> {
    const counts: NodePodCounts = {};
    let token: string | undefined;
    let pages = 0;
    do {
      const page = await kubeRequest<RawList<KubeObject>>(connection.kc, "/api/v1/pods", {
        query: { limit: 2_000, continue: token },
        timeoutMs: 45_000,
        kind: "lists",
      });
      for (const pod of page.items ?? []) {
        const node = pod.spec?.nodeName;
        if (typeof node === "string" && node) counts[node] = (counts[node] ?? 0) + 1;
      }
      token = page.metadata?.continue;
      pages += 1;
    } while (token && pages < NODE_POD_COUNT_MAX_PAGES);
    return counts;
  }

  async patch(request: import("@shared/types").PatchResourceRequest): Promise<KubeObject> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, info.namespaced ? request.namespace : undefined)}/${encodeURIComponent(request.name)}`;
    return await kubeRequest<KubeObject>(connection.kc, apiPath, {
      method: "PATCH",
      headers: { "Content-Type": "application/merge-patch+json" },
      body: request.patch,
      kind: "mutations",
    });
  }

  async remove(request: DeleteResourceRequest): Promise<void> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, info.namespaced ? request.namespace : undefined)}/${encodeURIComponent(request.name)}`;
    const mode = request.deleteMode ?? (request.force ? "force_delete" : "delete");

    if (mode === "force_finalize") {
      // A terminating object with finalizers cannot be removed by DELETE; the
      // API server waits for finalizers forever. Clear them (Freelens' Force
      // Finalize); the pending deletion then completes on its own.
      try {
        await kubeRequest<KubeObject>(connection.kc, apiPath, {
          method: "PATCH",
          headers: { "Content-Type": "application/merge-patch+json" },
          body: { metadata: { finalizers: [] } },
          kind: "mutations",
        });
      } catch (error) {
        if (!(error instanceof KubeApiError && error.statusCode === 404)) throw error;
      }
      return;
    }

    try {
      await kubeRequest(connection.kc, apiPath, {
        method: "DELETE",
        body: {
          apiVersion: "v1",
          kind: "DeleteOptions",
          propagationPolicy: request.propagationPolicy ?? "Background",
          ...(mode === "force_delete" ? { gracePeriodSeconds: 0 } : {}),
        },
        kind: "mutations",
      });
    } catch (error) {
      if (mode === "force_delete" && error instanceof KubeApiError && error.statusCode === 404) return;
      throw error;
    }
  }

  async apply(request: ApplyYamlRequest): Promise<ApplyYamlResult[]> {
    const connection = this.connection(request.clusterId);
    let documents: unknown[];
    try {
      documents = loadAllYaml(request.yaml).filter(Boolean);
    } catch (error) {
      throw new Error(`Invalid YAML: ${error instanceof Error ? error.message : String(error)}`);
    }

    const results: ApplyYamlResult[] = [];
    const dryRun = Boolean(request.dryRun);
    const createOnly = Boolean(request.createOnly);
    for (const raw of documents) {
      const object = raw as KubeObject & { items?: KubeObject[] };
      if (object?.kind === "List" && Array.isArray(object.items)) {
        for (const item of object.items) {
          results.push(await this.applyObject(connection, item, dryRun, createOnly));
        }
        continue;
      }
      results.push(await this.applyObject(connection, object, dryRun, createOnly));
    }
    return results;
  }

  private async applyObject(
    connection: ClusterConnection,
    object: KubeObject,
    dryRun: boolean,
    createOnly: boolean,
  ): Promise<ApplyYamlResult> {
    if (!object?.kind || !object?.apiVersion) {
      throw new Error("Every YAML document needs apiVersion and kind.");
    }
    const name = object.metadata?.name;
    if (!name) throw new Error(`${object.kind} is missing metadata.name.`);

    const info = await connection.catalog.get(object.apiVersion, object.kind);
    const namespace = info.namespaced ? (object.metadata.namespace ?? "default") : undefined;
    const collection = buildApiPath(info.apiVersion, info.plural, namespace);
    const itemPath = `${collection}/${encodeURIComponent(name)}`;

    const payload = { ...object, metadata: { ...object.metadata, namespace } } as KubeObject;
    delete (payload as Record<string, unknown>).status;
    if (payload.metadata) delete payload.metadata.managedFields;

    let action: "created" | "updated" = "created";
    try {
      const existing = await kubeRequest<KubeObject>(connection.kc, itemPath, { kind: "details" });
      if (createOnly) {
        throw new Error(
          `${info.kind}/${name}${namespace ? ` in namespace ${namespace}` : ""} already exists — open it and edit its YAML instead of creating it again.`,
        );
      }
      action = "updated";
      // Only server-owned bookkeeping is inherited from the live object. The
      // document is authoritative for user metadata, so deleting `finalizers`
      // (or labels/annotations) in the YAML tab actually removes them.
      const existingMetadata = existing.metadata as unknown as Record<string, unknown>;
      const nextMetadata: Record<string, unknown> = {
        ...(payload.metadata as unknown as Record<string, unknown>),
        resourceVersion: existing.metadata.resourceVersion,
      };
      for (const key of ["uid", "generation", "creationTimestamp", "managedFields", "selfLink"]) {
        if (nextMetadata[key] === undefined && existingMetadata[key] !== undefined) {
          nextMetadata[key] = existingMetadata[key];
        }
      }
      payload.metadata = nextMetadata as unknown as KubeObject["metadata"];
    } catch (error) {
      if (!(error instanceof KubeApiError && error.statusCode === 404)) throw error;
    }

    const query = dryRun ? { dryRun: "All" } : undefined;
    const result =
      action === "updated"
        ? await kubeRequest<KubeObject>(connection.kc, itemPath, { method: "PUT", body: payload, query, kind: "mutations" })
        : await kubeRequest<KubeObject>(connection.kc, collection, { method: "POST", body: payload, query, kind: "mutations" });

    return {
      kind: result?.kind ?? info.kind,
      name: result?.metadata?.name ?? name,
      namespace,
      action: dryRun ? ("updated" as const) : action,
    };
  }

  async scale(request: ScaleRequest): Promise<void> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, request.namespace)}/${encodeURIComponent(request.name)}`;
    await kubeRequest(connection.kc, apiPath, {
      method: "PATCH",
      headers: { "Content-Type": "application/merge-patch+json" },
      body: { spec: { replicas: request.replicas } },
      kind: "mutations",
    });
  }

  async restart(request: RestartRequest): Promise<void> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, request.namespace)}/${encodeURIComponent(request.name)}`;
    await kubeRequest(connection.kc, apiPath, {
      method: "PATCH",
      headers: { "Content-Type": "application/merge-patch+json" },
      body: {
        spec: {
          template: {
            metadata: {
              annotations: {
                "kubectl.kubernetes.io/restartedAt": new Date().toISOString(),
                "mlens.io/restartedAt": new Date().toISOString(),
              },
            },
          },
        },
      },
      kind: "mutations",
    });
  }

  async evict(request: EvictPodRequest): Promise<void> {
    const connection = this.connection(request.clusterId);
    try {
      await kubeRequest(connection.kc, `/api/v1/namespaces/${encodeURIComponent(request.namespace)}/pods/${encodeURIComponent(request.name)}/eviction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: {
          apiVersion: "policy/v1",
          kind: "Eviction",
          metadata: { name: request.name, namespace: request.namespace },
          deleteOptions: { gracePeriodSeconds: request.gracePeriodSeconds },
        },
        kind: "mutations",
      });
    } catch (error) {
      // Clusters older than 1.22 do not serve policy/v1 Eviction; fall back to
      // a normal delete so Drain still works there.
      if (!(error instanceof KubeApiError && error.statusCode === 404)) throw error;
      await kubeRequest(
        connection.kc,
        `/api/v1/namespaces/${encodeURIComponent(request.namespace)}/pods/${encodeURIComponent(request.name)}`,
        {
          method: "DELETE",
          body: {
            apiVersion: "v1",
            kind: "DeleteOptions",
            gracePeriodSeconds: request.gracePeriodSeconds,
          },
          kind: "mutations",
        },
      );
    }
  }

  /** Rolling CPU/memory samples for a Pod or Node (see MetricsHistoryStore). */
  async metricsHistory(request: MetricsHistoryRequest): Promise<MetricsHistory> {
    // Reads the connection lazily inside the store so a disconnected cluster
    // reports a clear error instead of an empty chart.
    return this.metrics.history(request);
  }

  async clusterMetricsHistory(request: ClusterUsageRequest): Promise<ClusterUsageHistory> {
    return this.metrics.clusterHistory(request);
  }

  async podContainers(clusterId: ClusterId, namespace: string, name: string): Promise<PodContainerInfo[]> {
    const pod = await this.get({ clusterId, apiVersion: "v1", kind: "Pod", namespace, name });
    const appContainers =
      (pod.spec?.containers as Array<{
        name: string;
        image: string;
        ports?: Array<{ name?: string; containerPort?: number; protocol?: string }>;
      }> | undefined) ?? [];
    const initContainers =
      (pod.spec?.initContainers as Array<{ name: string; image: string }> | undefined) ?? [];
    const ephemeralContainers =
      (pod.spec?.ephemeralContainers as Array<{ name: string; image: string }> | undefined) ?? [];
    const groups = [
      { containers: appContainers, init: false, ephemeral: false },
      { containers: initContainers, init: true, ephemeral: false },
      { containers: ephemeralContainers, init: false, ephemeral: true },
    ];
    const statuses =
      ((pod.status?.containerStatuses as Array<Record<string, unknown>> | undefined) ?? []).concat(
        (pod.status?.initContainerStatuses as Array<Record<string, unknown>> | undefined) ?? [],
        (pod.status?.ephemeralContainerStatuses as Array<Record<string, unknown>> | undefined) ?? [],
      );

    return groups.flatMap((group) =>
      group.containers.map((container) => {
        const status = statuses.find((candidate) => candidate.name === container.name);
        const state = (status?.state as Record<string, { reason?: string; startedAt?: string }> | undefined) ?? {};
        const stateKey = Object.keys(state)[0] ?? "waiting";
        // Only app containers feed the port-forward picker; init and debug
        // containers do not serve the workload's ports.
        const declaredPorts = group.init || group.ephemeral
          ? []
          : appContainers.find((candidate) => candidate.name === container.name)?.ports ?? [];
        return {
          name: container.name,
          image: container.image,
          ready: Boolean(status?.ready),
          restartCount: Number(status?.restartCount ?? 0),
          state: stateKey,
          startedAt: state.running?.startedAt ?? state.terminated?.startedAt,
          init: group.init || undefined,
          ephemeral: group.ephemeral || undefined,
          ports: declaredPorts.flatMap((port) => {
            const containerPort = Number(port.containerPort);
            if (!Number.isInteger(containerPort) || containerPort <= 0) return [];
            return [{ name: port.name, containerPort, protocol: port.protocol ?? "TCP" }];
          }),
        };
      }),
    );
  }

  /** What the cluster's policy engine reports for one resource. */
  async policyResource(request: PolicyResourceRequest): Promise<PolicyResourceResponse> {
    if (typeof request.kind !== "string" || !request.kind) throw new Error("A resource kind is required.");
    if (typeof request.name !== "string" || !request.name) throw new Error("A resource name is required.");
    return policyResource(this.connection(request.clusterId), request);
  }

  /** Effective RBAC permissions for a ServiceAccount (Radar's reverse lookup). */
  async rbacSubject(request: RbacSubjectRequest): Promise<RbacSubjectResponse> {
    if (typeof request.namespace !== "string" || !request.namespace) {
      throw new Error("A ServiceAccount namespace is required.");
    }
    if (typeof request.name !== "string" || !request.name) {
      throw new Error("A ServiceAccount name is required.");
    }
    return rbacSubject(this.connection(request.clusterId), request);
  }

  /** Bindings referencing a Role/ClusterRole, plus the role's own rules. */
  async rbacRole(request: RbacRoleRequest): Promise<RbacRoleResponse> {
    if (typeof request.name !== "string" || !request.name) throw new Error("A role name is required.");
    if (request.kind !== "Role" && request.kind !== "ClusterRole") {
      throw new Error("Only Role and ClusterRole subjects are supported.");
    }
    if (request.kind === "Role" && !request.namespace) throw new Error("A Role namespace is required.");
    return rbacRole(this.connection(request.clusterId), request);
  }

  /**
   * What the current kubeconfig identity may do in one namespace (or
   * cluster-wide when namespace is empty), computed by the apiserver itself.
   */
  async selfSubjectRules(request: SelfSubjectRulesRequest): Promise<SelfSubjectRulesResponse> {
    const namespace = request.namespace?.trim() || undefined;
    const response = await kubeRequest<{
      status?: {
        resourceRules?: RbacPolicyRule[];
        nonResourceRules?: RbacPolicyRule[];
        incomplete?: boolean;
        evaluationError?: string;
      };
    }>(
      this.connection(request.clusterId).kc,
      "/apis/authorization.k8s.io/v1/selfsubjectrulesreviews",
      {
        method: "POST",
        body: {
          apiVersion: "authorization.k8s.io/v1",
          kind: "SelfSubjectRulesReview",
          spec: namespace ? { namespace } : {},
        },
        timeoutMs: 15_000,
        kind: "details",
      },
    );
    const status = response.status ?? {};
    return {
      namespace,
      resourceRules: status.resourceRules ?? [],
      nonResourceRules: status.nonResourceRules ?? [],
      incomplete: Boolean(status.incomplete),
      evaluationError: status.evaluationError,
    };
  }

  /**
   * One verb/resource/namespace check for the current kubeconfig identity.
   * Used by the renderer to hide or disable actions the user cannot perform.
   */
  async selfSubjectAccess(request: SelfSubjectAccessRequest): Promise<SelfSubjectAccessResponse> {
    const verb = request.verb?.trim();
    const resource = request.resource?.trim();
    if (!verb || !resource) throw new Error("A verb and resource are required.");
    const response = await kubeRequest<{
      status?: {
        allowed?: boolean;
        denied?: boolean;
        reason?: string;
        evaluationError?: string;
      };
    }>(
      this.connection(request.clusterId).kc,
      "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews",
      {
        method: "POST",
        body: {
          apiVersion: "authorization.k8s.io/v1",
          kind: "SelfSubjectAccessReview",
          spec: {
            resourceAttributes: {
              verb,
              resource,
              group: request.group ?? "",
              namespace: request.namespace?.trim() || undefined,
            },
          },
        },
        timeoutMs: 15_000,
        kind: "details",
      },
    );
    const status = response.status ?? {};
    return {
      allowed: Boolean(status.allowed),
      denied: Boolean(status.denied),
      reason: status.reason,
      evaluationError: status.evaluationError,
    };
  }

  /**
   * `kubectl debug` equivalent without the binary: add an ephemeral container
   * through the pods/ephemeralcontainers subresource and wait until it runs.
   */
  async debugPod(request: DebugPodRequest): Promise<DebugPodResult> {
    const namespace = request.namespace?.trim();
    const podName = request.pod?.trim();
    if (!namespace || !podName) throw new Error("A pod namespace and name are required.");
    const connection = this.connection(request.clusterId);
    const path = `/api/v1/namespaces/${encodeURIComponent(namespace)}/pods/${encodeURIComponent(podName)}`;
    const pod = await kubeRequest<KubeObject & { spec?: Record<string, any>; status?: Record<string, any> }>(
      connection.kc,
      path,
      { kind: "details" },
    );
    const existing = (pod.spec?.ephemeralContainers ?? []) as Array<Record<string, any>>;
    const token = Date.now().toString(36).slice(-5);
    let name = `debugger-${token}`;
    let suffix = 0;
    while (existing.some((container) => container.name === name)) {
      suffix += 1;
      name = `debugger-${token}-${suffix}`;
    }
    const container: Record<string, unknown> = {
      name,
      image: request.image?.trim() || "busybox:1.36",
      command: ["sh"],
      stdin: true,
      tty: true,
    };
    if (request.targetContainer) container.targetContainerName = request.targetContainer;

    await kubeRequest(
      connection.kc,
      `${path}/ephemeralcontainers`,
      {
        method: "PUT",
        body: {
          ...pod,
          spec: {
            ...pod.spec,
            ephemeralContainers: [...existing, container],
          },
        },
        timeoutMs: 30_000,
        kind: "mutations",
      },
    );

    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const current = await kubeRequest<KubeObject & { status?: Record<string, any> }>(connection.kc, path, {
        kind: "details",
      });
      const status = (current.status?.ephemeralContainerStatuses as Array<Record<string, any>> | undefined)?.find(
        (entry) => entry.name === name,
      );
      if (status?.state?.running) return { container: name };
      if (status?.state?.terminated) {
        const reason = status.state.terminated.reason ?? `exit ${status.state.terminated.exitCode}`;
        throw new Error(`The debug container ${name} exited (${reason}). Open a new debugger to try again.`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error(
      `The debug container ${name} was added but did not start within 90s. It stays in the pod; open its terminal manually once it is running.`,
    );
  }

  /** Helm releases parsed from release secrets — no Helm binary involved. */
  async helmReleases(request: HelmReleasesRequest): Promise<HelmReleaseSummary[]> {
    return listHelmReleases(this.connection(request.clusterId), request);
  }

  async helmRelease(request: HelmReleaseRequest): Promise<HelmReleaseDetail> {
    if (!request.namespace) throw new Error("A release namespace is required.");
    if (!request.name) throw new Error("A release name is required.");
    return getHelmRelease(this.connection(request.clusterId), request);
  }

  /**
   * Rollback without a Helm binary: re-apply the target revision's stored
   * manifest, then append a new revision record (history is append-only, the
   * same model Helm uses).
   */
  async helmRollback(request: HelmRollbackRequest): Promise<HelmReleaseDetail> {
    if (!request.namespace || !request.name) throw new Error("A release namespace and name are required.");
    if (!Number.isInteger(request.revision) || request.revision < 1) {
      throw new Error("A revision number is required.");
    }
    const connection = this.connection(request.clusterId);
    const prepared = await prepareHelmRollback(connection, request);
    if (prepared.manifest.trim()) {
      await this.apply({ clusterId: request.clusterId, yaml: prepared.manifest });
    }
    await createReleaseSecret(connection, prepared);
    return getHelmRelease(connection, {
      clusterId: request.clusterId,
      namespace: request.namespace,
      name: request.name,
    });
  }

  disposeAll(): void {
    this.watcher.stopAll();
    this.logs.stopAll();
    this.exec.closeAll();
    this.podFiles.closeAll();
    this.metrics.stopAll();
  }
}
