import type {
  ApplyYamlRequest,
  ApplyYamlResult,
  ClusterConnectionInfo,
  ClusterHealth,
  ClusterId,
  ClusterUsageHistory,
  ClusterUsageRequest,
  DeleteResourceRequest,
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
  SelfSubjectRulesRequest,
  SelfSubjectRulesResponse,
  ResourceCountRequest,
  ResourceCountResult,
  ResourceKey,
  RestartRequest,
  ScaleRequest,
} from "@shared/types";
import { dumpYaml, loadAllYaml } from "@kubernetes/client-node";
import { buildApiPath, errorMessage, KubeApiError, kubeRequest, stripServerMetadata } from "./http";
import type { KubeconfigManager } from "./kubeconfig";
import { ClusterConnection } from "./session";
import { ResourceWatcher } from "./resource-watcher";
import { LogStreams } from "./log-streams";
import { ExecSessions } from "./exec-sessions";
import { MetricsHistoryStore } from "./metrics-history";
import { policyResource } from "./policy";
import { getHelmRelease, listHelmReleases, prepareHelmRollback, createReleaseSecret } from "./helm";
import { rbacRole, rbacSubject } from "./rbac";
import type { SettingsStore } from "../settings/store";
import { applyConnectionProxy } from "../proxy";

interface ConnectedSession {
  connection: ClusterConnection;
  info: ClusterConnectionInfo;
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

export class ClusterManager {
  private readonly sessions = new Map<ClusterId, ConnectedSession>();
  /** In-flight connect per cluster; disconnect aborts it so Cancel is immediate. */
  private readonly connecting = new Map<ClusterId, AbortController>();
  readonly watcher = new ResourceWatcher((id) => this.connection(id));
  readonly logs = new LogStreams((id) => this.connection(id));
  readonly exec = new ExecSessions((id) => this.connection(id));
  readonly metrics = new MetricsHistoryStore((id) => this.connection(id));

  constructor(
    private readonly kubeconfigs: KubeconfigManager,
    private readonly settings: SettingsStore,
  ) {}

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

    try {
      const startedAt = Date.now();
      const version = await kubeRequest<VersionInfo>(resolved.kubeConfig, "/version", {
        timeoutMs: 15_000,
        signal,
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

      // Discovery and namespaces are permission-sensitive: a restricted user may
      // still use the cluster even if either call is denied.
      const namespaces = await this.fetchNamespaces(connection, signal).catch((error) => {
        if (cancelled()) throw error;
        console.warn("[cluster] namespace list failed", errorMessage(error));
        return [] as NamespaceInfo[];
      });
      if (cancelled()) throw new Error("Connection cancelled.");

      const info: ClusterConnectionInfo = {
        id,
        name: resolved.contextName,
        context: resolved.contextName,
        server: resolved.kubeConfig.getCurrentCluster()?.server ?? "",
        version: connection.version,
        gitVersion: connection.gitVersion,
        namespaces: namespaces.map((namespace) => namespace.name),
        defaultNamespace: resolved.kubeConfig.getContextObject(resolved.contextName)?.namespace ?? "default",
        user: resolved.kubeConfig.getCurrentUser()?.name,
        connectedAt: Date.now(),
      };

      this.sessions.set(id, { connection, info });
      this.settings.addRecentCluster(id);
      return info;
    } finally {
      if (this.connecting.get(id) === controller) this.connecting.delete(id);
    }
  }

  async disconnect(id: ClusterId): Promise<void> {
    // Abort a connect that is still waiting on an unreachable API server.
    this.connecting.get(id)?.abort();
    this.connecting.delete(id);
    const session = this.sessions.get(id);
    if (!session) return;
    this.watcher.stopCluster(id);
    this.logs.stopCluster(id);
    this.exec.closeCluster(id);
    this.metrics.stop(id);
    this.sessions.delete(id);
  }

  async health(id: ClusterId): Promise<ClusterHealth> {
    const session = this.sessions.get(id);
    if (!session) return { id, status: "disconnected" };
    const startedAt = Date.now();
    try {
      await kubeRequest<VersionInfo>(session.connection.kc, "/version", { timeoutMs: 8_000 });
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
    return this.fetchNamespaces(this.connection(id));
  }

  private async fetchNamespaces(connection: ClusterConnection, signal?: AbortSignal): Promise<NamespaceInfo[]> {
    const result = await kubeRequest<RawList<{ metadata: { name: string }; status?: { phase?: string } }>>(
      connection.kc,
      "/api/v1/namespaces",
      { query: { limit: 1000 }, signal },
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
      query: {
        limit: request.limit ?? 2_000,
        continue: request.continueToken,
        labelSelector: request.labelSelector,
        fieldSelector: request.fieldSelector,
      },
      timeoutMs: 45_000,
    });

    // List payloads are the highest-volume path (tables, loadAll, counts of
    // one row): managedFields is pure overhead there. Details `get` keeps it.
    const items = result.items ?? [];
    for (const item of items) stripServerMetadata(item);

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
    return await kubeRequest<KubeObject>(connection.kc, apiPath);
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
          { query: { limit: 1 }, timeoutMs: 20_000 },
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

  async patch(request: import("@shared/types").PatchResourceRequest): Promise<KubeObject> {
    const connection = this.connection(request.clusterId);
    const info = await connection.catalog.get(request.apiVersion, request.kind);
    const apiPath = `${buildApiPath(info.apiVersion, info.plural, info.namespaced ? request.namespace : undefined)}/${encodeURIComponent(request.name)}`;
    return await kubeRequest<KubeObject>(connection.kc, apiPath, {
      method: "PATCH",
      headers: { "Content-Type": "application/merge-patch+json" },
      body: request.patch,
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
      const existing = await kubeRequest<KubeObject>(connection.kc, itemPath);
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
        ? await kubeRequest<KubeObject>(connection.kc, itemPath, { method: "PUT", body: payload, query })
        : await kubeRequest<KubeObject>(connection.kc, collection, { method: "POST", body: payload, query });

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
    const specContainers = appContainers.concat(
      (pod.spec?.initContainers as Array<{ name: string; image: string }> | undefined) ?? [],
    );
    const statuses =
      ((pod.status?.containerStatuses as Array<Record<string, unknown>> | undefined) ?? []).concat(
        (pod.status?.initContainerStatuses as Array<Record<string, unknown>> | undefined) ?? [],
      );

    return specContainers.map((container) => {
      const status = statuses.find((candidate) => candidate.name === container.name);
      const state = (status?.state as Record<string, { reason?: string; startedAt?: string }> | undefined) ?? {};
      const stateKey = Object.keys(state)[0] ?? "waiting";
      // Init containers are not serving ports; only app containers feed the
      // port-forward picker.
      const declaredPorts = appContainers.find((candidate) => candidate.name === container.name)?.ports ?? [];
      return {
        name: container.name,
        image: container.image,
        ready: Boolean(status?.ready),
        restartCount: Number(status?.restartCount ?? 0),
        state: stateKey,
        startedAt: state.running?.startedAt ?? state.terminated?.startedAt,
        ports: declaredPorts.flatMap((port) => {
          const containerPort = Number(port.containerPort);
          if (!Number.isInteger(containerPort) || containerPort <= 0) return [];
          return [{ name: port.name, containerPort, protocol: port.protocol ?? "TCP" }];
        }),
      };
    });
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

  /** Serialize an object for the YAML tab (server JSON -> YAML). */
  toYaml(object: unknown): string {
    return dumpYaml(object);
  }

  disposeAll(): void {
    this.watcher.stopAll();
    this.logs.stopAll();
    this.exec.closeAll();
    this.metrics.stopAll();
  }
}
