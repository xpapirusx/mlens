import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Boxes,
  Cpu,
  Database,
  FolderOpen,
  Layers,
  Network,
  RefreshCw,
  Server,
  ShieldCheck,
  TriangleExclamationPoint,
} from "lucide-react";
import type { ApiResourceInfo, KubeObject } from "@shared/types";
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { useSessionStore } from "../../stores/session-store";
import { api, call, errorText } from "../../lib/api";
import { cn } from "../../lib/cn";
import { formatBytes, formatCpu, parseCpu, parseMemory } from "../../lib/format";
import { eventFacts, eventTimestampValue } from "../../lib/events";
import { getKindIcon, kindLabel } from "../../lib/icons";
import { Spinner } from "../../design-system/components/Spinner";
import { MetricsChart } from "../../design-system/components/MetricsChart";
import { SegmentBar } from "../../design-system/components/SegmentBar";
import { Segmented } from "../../design-system/components/Segmented";
import { useClusterUsage } from "./useClusterUsage";
import { tr } from "../../lib/i18n";

interface KindCount {
  key: string;
  kind: string;
  apiVersion: string;
  value: number | null;
  atLeast?: boolean;
  error?: string;
}

const COUNT_KINDS = [
  { kind: "Pod", apiVersion: "v1", label: "Pods" },
  { kind: "Deployment", apiVersion: "apps/v1", label: "Deployments" },
  { kind: "StatefulSet", apiVersion: "apps/v1", label: "StatefulSets" },
  { kind: "DaemonSet", apiVersion: "apps/v1", label: "DaemonSets" },
  { kind: "ReplicaSet", apiVersion: "apps/v1", label: "ReplicaSets" },
  { kind: "Job", apiVersion: "batch/v1", label: "Jobs" },
  { kind: "CronJob", apiVersion: "batch/v1", label: "CronJobs" },
  { kind: "Service", apiVersion: "v1", label: "Services" },
  { kind: "ConfigMap", apiVersion: "v1", label: "ConfigMaps" },
  { kind: "Secret", apiVersion: "v1", label: "Secrets" },
  { kind: "PersistentVolumeClaim", apiVersion: "v1", label: "PVCs" },
  { kind: "Namespace", apiVersion: "v1", label: "Namespaces" },
];

function Card({
  title,
  icon,
  value,
  hint,
  tone,
  compact = false,
  extra,
}: {
  title: string;
  icon: React.ReactNode;
  value: string;
  hint?: string;
  tone?: "warning" | "success";
  compact?: boolean;
  /** Optional content under the value (SegmentBar); rendered only in the card layout. */
  extra?: React.ReactNode;
}) {
  if (compact) {
    return (
      <div className="flex min-w-0 items-center justify-between gap-3 border-b border-theme-border-subtle py-1.5 last:border-0">
        <div className="flex min-w-0 items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary">
          {icon}
          <span className="truncate">{title}</span>
          {hint ? <span className="truncate text-theme-text-tertiary">· {hint}</span> : null}
        </div>
        <div
          key={value}
          className={cn(
            "motion-count shrink-0 font-mono text-[length:var(--type-body)] font-semibold",
            tone === "warning" ? "text-status-warning" : tone === "success" ? "text-status-success" : "text-theme-text-primary",
          )}
        >
          {value}
        </div>
      </div>
    );
  }
  return (
    <div className="card-inner flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1.5 text-[length:var(--type-meta)] font-medium uppercase tracking-wider text-theme-text-tertiary">
        {icon}
        <span className="truncate">{title}</span>
      </div>
      <div
        key={value}
        className={cn(
          "motion-count font-mono text-[length:var(--type-title-lg)] font-semibold leading-tight",
          tone === "warning" ? "text-status-warning" : tone === "success" ? "text-status-success" : "text-theme-text-primary",
        )}
      >
        {value}
      </div>
      {hint ? <div className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary">{hint}</div> : null}
      {extra ? <div className="pt-1">{extra}</div> : null}
    </div>
  );
}

// Stable fallbacks: selector results must keep their identity (React #185).
const EMPTY_RESOURCES: ApiResourceInfo[] = [];
const EMPTY_NAMESPACES: string[] = [];

export function ClusterOverview({ clusterId, active }: { clusterId: string; active: boolean }) {
  // A14: field-level session selectors (this view polls every 30s+).
  const status = useSessionStore((state) => state.sessions[clusterId]?.status);
  const resources = useSessionStore((state) => state.sessions[clusterId]?.resources) ?? EMPTY_RESOURCES;
  const selectedNamespaces =
    useSessionStore((state) => state.sessions[clusterId]?.selectedNamespaces) ?? EMPTY_NAMESPACES;
  const info = useSessionStore((state) => state.sessions[clusterId]?.info) ?? null;
  const selectKind = useSessionStore((state) => state.selectKind);
  const openDetails = useSessionStore((state) => state.openDetails);
  const clusters = useCatalogStore((state) => state.clusters);
  const settings = useSettingsSlice((current) => ({
    refreshIntervalSeconds: current?.refreshIntervalSeconds,
    reduceApiLoad: current?.reduceApiLoad,
    clusterOverviewStyle: current?.clusterOverviewStyle,
  }));

  const [counts, setCounts] = useState<KindCount[]>([]);
  const [nodes, setNodes] = useState<KubeObject[]>([]);
  const [warnings, setWarnings] = useState<KubeObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nodesError, setNodesError] = useState<string | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const [rangeMinutes, setRangeMinutes] = useState<15 | 60>(15);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const namespaces = selectedNamespaces;
  const singleNamespace = namespaces.length === 1 ? namespaces[0] : undefined;
  const scopeLabel = singleNamespace
    ? tr("in namespace {namespace}", { namespace: singleNamespace })
    : tr("across all namespaces");
  const cluster = clusters.find((entry) => entry.id === clusterId);
  const baseRefreshSeconds = settings?.refreshIntervalSeconds ?? 60;
  const refreshSeconds =
    settings?.reduceApiLoad && baseRefreshSeconds > 0
      ? Math.max(baseRefreshSeconds, 300)
      : baseRefreshSeconds;

  const byKind = useMemo(() => {
    const map = new Map<string, KindCount>();
    for (const entry of counts) map.set(entry.kind, entry);
    return map;
  }, [counts]);

  const countText = (kind: string): string => {
    const entry = byKind.get(kind);
    if (!entry || entry.error || entry.value === null) return "–";
    return `${entry.value}${entry.atLeast ? "+" : ""}`;
  };

  useEffect(() => {
    if (!active || status !== "connected") return;
    let disposed = false;

    const load = async (quiet: boolean) => {
      if (!quiet) setLoading(true);
      try {
        const resolved = COUNT_KINDS.map((entry) => {
          const resource = resources.find(
            (candidate) => candidate.kind === entry.kind && candidate.apiVersion === entry.apiVersion,
          );
          return resource ? { ...entry, resource } : null;
        }).filter((entry): entry is (typeof COUNT_KINDS)[number] & { resource: ApiResourceInfo } => Boolean(entry));

        const [countResult, nodeOutcome, eventOutcome] = await Promise.all([
          resolved.length
            ? call(
                api.resources.counts({
                  clusterId,
                  resources: resolved.map((entry) => ({
                    apiVersion: entry.resource.apiVersion,
                    kind: entry.resource.kind,
                    namespace: entry.resource.namespaced ? singleNamespace : undefined,
                  })),
                }),
              )
            : Promise.resolve([]),
          call(api.resources.list({ clusterId, apiVersion: "v1", kind: "Node", limit: 500 })).then(
            (value) => ({ ok: true as const, value }),
            (nodeError: unknown) => ({ ok: false as const, error: errorText(nodeError) }),
          ),
          call(
            api.resources.list({
              clusterId,
              apiVersion: "v1",
              kind: "Event",
              namespace: singleNamespace,
              fieldSelector: "type=Warning",
              limit: 20,
            }),
          ).then(
            (value) => ({ ok: true as const, value }),
            (eventError: unknown) => ({ ok: false as const, error: errorText(eventError) }),
          ),
        ]);

        if (disposed) return;

        setCounts(
          resolved.map((entry, index) => {
            const result = countResult[index];
            return {
              key: `${entry.resource.apiVersion}|${entry.resource.kind}`,
              kind: entry.kind,
              apiVersion: entry.resource.apiVersion,
              value: result?.error ? null : (result?.count ?? 0),
              atLeast: result?.atLeast,
              error: result?.error,
            };
          }),
        );
        setNodes(nodeOutcome.ok ? (nodeOutcome.value.items ?? []) : []);
        setNodesError(nodeOutcome.ok ? null : nodeOutcome.error);
        setEventsError(eventOutcome.ok ? null : eventOutcome.error);
        setWarnings(
          eventOutcome.ok
            ? [...(eventOutcome.value.items ?? [])].sort(
                (left, right) =>
                  eventTimestampValue(eventFacts(right)) - eventTimestampValue(eventFacts(left)),
              )
            : [],
        );
        setError(null);
        setUpdatedAt(Date.now());
      } catch (loadError) {
        if (!disposed) setError(errorText(loadError));
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    void load(false);
    const interval =
      refreshSeconds > 0 ? window.setInterval(() => void load(true), Math.max(30, refreshSeconds) * 1000) : null;
    return () => {
      disposed = true;
      if (interval) window.clearInterval(interval);
    };
    // `resources` identity is stable for a connected session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, clusterId, status, selectedNamespaces, refreshSeconds, refreshKey]);

  const readyNodes = nodes.filter((node) =>
    ((node.status?.conditions ?? []) as Array<Record<string, unknown>>).some(
      (condition) => condition.type === "Ready" && condition.status === "True",
    ),
  ).length;

  const totals = useMemo(() => {
    let cpuCapacity = 0;
    let cpuAllocatable = 0;
    let memoryCapacity = 0;
    let memoryAllocatable = 0;
    for (const node of nodes) {
      const capacity = node.status?.capacity as Record<string, string> | undefined;
      const allocatable = node.status?.allocatable as Record<string, string> | undefined;
      cpuCapacity += parseCpu(capacity?.cpu) ?? 0;
      cpuAllocatable += parseCpu(allocatable?.cpu) ?? 0;
      memoryCapacity += parseMemory(capacity?.memory) ?? 0;
      memoryAllocatable += parseMemory(allocatable?.memory) ?? 0;
    }
    return { cpuCapacity, cpuAllocatable, memoryCapacity, memoryAllocatable };
  }, [nodes]);

  const crdCount = resources.filter((resource) => resource.isCrd).length;
  const warningCount = warnings.length;
  const usage = useClusterUsage({ clusterId, active: active && status === "connected" });
  const compactOverview = settings?.clusterOverviewStyle === "compact";
  const chartPoints = useMemo(() => {
    const cutoff = Date.now() - rangeMinutes * 60_000;
    return (usage.history?.points ?? []).filter((point) => point.timestamp >= cutoff);
  }, [usage.history, rangeMinutes]);
  const latestUsage = chartPoints[chartPoints.length - 1];
  const usageUnavailable = usage.history?.unavailable === true;  const openKind = (kind: string) => {
    const resource = resources.find((candidate) => candidate.kind === kind);
    if (resource) selectKind(clusterId, { apiVersion: resource.apiVersion, kind: resource.kind });
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-theme-base">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-theme-border bg-theme-base px-4">
        <Layers className="h-4 w-4 text-accent-text" />
        <h1 className="text-[length:var(--type-body)] font-semibold text-theme-text-primary">{tr("Cluster overview")}</h1>
        <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {cluster?.name ?? ""} {info?.version ? `· ${info.version}` : ""}
        </span>
        <div className="ml-auto flex items-center gap-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {loading ? <Spinner label="" /> : null}
          {updatedAt ? (
            <span>
              {tr("updated {time}", { time: new Date(updatedAt).toLocaleTimeString() })}
            </span>
          ) : null}
          <button
            type="button"
            className="shell-icon-button h-7 w-7"
            title={tr("Reload overview")}
            onClick={() => {
              // Keep the previous values on screen while the new load runs.
              setRefreshKey((value) => value + 1);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1400px] space-y-4 p-4">
          {error ? (
            <div className="rounded-lg border border-status-error-border bg-status-error-bg px-3 py-2 text-[length:var(--type-chrome)] text-status-error">
              {error}
            </div>
          ) : null}

          <div
            className={cn(
              compactOverview
                ? "grid grid-cols-1 gap-x-6 rounded-lg border border-theme-border bg-theme-surface px-3 py-1 sm:grid-cols-2 xl:grid-cols-3"
                : "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6",
            )}
          >
            <Card
              compact={compactOverview}
              title={tr("Nodes ready")}
              icon={<Server className="h-3.5 w-3.5" />}
              value={nodesError ? "–" : `${readyNodes}/${nodes.length || "–"}`}
              hint={
                nodesError
                  ? tr("nodes unavailable")
                  : tr("{value} CPU allocatable", {
                      value: totals.cpuAllocatable ? formatCpu(totals.cpuAllocatable) : "–",
                    })
              }
              tone={!nodesError && nodes.length > 0 && readyNodes === nodes.length ? "success" : undefined}
              extra={
                !nodesError && nodes.length > 0 && !compactOverview ? (
                  <SegmentBar
                    ariaLabel={tr("{ready} of {total} nodes ready", {
                      ready: readyNodes,
                      total: nodes.length,
                    })}
                    segments={[
                      { label: tr("Ready"), value: readyNodes, tone: "success" },
                      { label: tr("Not ready"), value: nodes.length - readyNodes, tone: "error" },
                    ]}
                  />
                ) : undefined
              }
            />
            <Card
              compact={compactOverview}
              title={tr("Pods")}
              icon={<Boxes className="h-3.5 w-3.5" />}
              value={countText("Pod")}
              hint={scopeLabel}
            />
            <Card compact={compactOverview} title={tr("Deployments")} icon={<Layers className="h-3.5 w-3.5" />} value={countText("Deployment")} hint={tr("workloads")} />
            <Card compact={compactOverview} title={tr("Namespaces")} icon={<FolderOpen className="h-3.5 w-3.5" />} value={countText("Namespace")} hint={tr("cluster-wide")} />
            <Card compact={compactOverview} title={tr("Services")} icon={<Network className="h-3.5 w-3.5" />} value={countText("Service")} hint={tr("network")} />
            <Card
              compact={compactOverview}
              title={tr("Warning events")}
              icon={<TriangleExclamationPoint className="h-3.5 w-3.5" />}
              value={eventsError ? "–" : loading && warnings.length === 0 ? "–" : String(warningCount)}
              hint={
                eventsError
                  ? tr("events unavailable")
                  : warningCount > 0
                    ? tr("most recent 20 are fetched")
                    : tr("none in scope")
              }
              tone={!eventsError && warningCount > 0 ? "warning" : undefined}
            />
          </div>

          <div className="rounded-lg border border-theme-border bg-theme-surface">
            <div className="flex items-center gap-2 border-b border-theme-border px-3 py-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
              <Activity className="h-3.5 w-3.5" />
              {tr("Usage")}
              <span className="ml-auto flex items-center gap-1 font-normal normal-case">
                <Segmented
                  ariaLabel={tr("Usage range")}
                  value={rangeMinutes}
                  onChange={(minutes) => setRangeMinutes(minutes as 15 | 60)}
                  options={[
                    { value: 15, label: "15m", title: tr("Last 15 minutes") },
                    { value: 60, label: "1h", title: tr("Last hour") },
                  ]}
                />
              </span>
            </div>
            {usageUnavailable ? (
              <div className="px-3 py-4 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                {tr("metrics.k8s.io is not available in this cluster. Usage history appears when metrics-server (or a compatible metrics API) is installed.")}
              </div>
            ) : usage.error ? (
              <div className="px-3 py-4 text-[length:var(--type-meta)] text-status-warning">
                {tr("Usage history unavailable: {error}", { error: usage.error })}
              </div>
            ) : (
              <div className="grid gap-3 p-3 lg:grid-cols-2">
                <div className="min-w-0">
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
                      {tr("CPU")}
                    </span>
                    <span className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                      {latestUsage ? formatCpu(latestUsage.cpu) : "–"}
                      <span className="text-theme-text-tertiary">
                        {" "}
                        / {totals.cpuAllocatable ? formatCpu(totals.cpuAllocatable) : "–"}
                      </span>
                    </span>
                  </div>
                  <MetricsChart
                    points={chartPoints}
                    metric="cpu"
                    height={104}
                    windowMs={rangeMinutes * 60_000}
                    format={(value) => formatCpu(value)}
                    emptyLabel={tr("Waiting for the first node sample…")}
                  />
                </div>
                <div className="min-w-0">
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
                      {tr("Memory")}
                    </span>
                    <span className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                      {latestUsage ? formatBytes(latestUsage.memory) : "–"}
                      <span className="text-theme-text-tertiary">
                        {" "}
                        / {totals.memoryAllocatable ? formatBytes(totals.memoryAllocatable) : "–"}
                      </span>
                    </span>
                  </div>
                  <MetricsChart
                    points={chartPoints}
                    metric="memory"
                    height={104}
                    windowMs={rangeMinutes * 60_000}
                    format={(value) => formatBytes(value)}
                    emptyLabel={tr("Waiting for the first node sample…")}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-theme-border bg-theme-surface">
              <div className="flex items-center gap-2 border-b border-theme-border px-3 py-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                <Cpu className="h-3.5 w-3.5" />
                {tr("Capacity")}
              </div>
              <div className="grid grid-cols-2 gap-2 p-3">
                <Card
                  title={tr("CPU allocatable")}
                  icon={<Cpu className="h-3.5 w-3.5" />}
                  value={nodesError ? "–" : totals.cpuAllocatable ? formatCpu(totals.cpuAllocatable) : "–"}
                  hint={
                    nodesError
                      ? tr("nodes unavailable")
                      : tr("capacity {value}", {
                          value: totals.cpuCapacity ? formatCpu(totals.cpuCapacity) : "–",
                        })
                  }
                  extra={
                    !nodesError && latestUsage && totals.cpuAllocatable > 0 ? (
                      <SegmentBar
                        ariaLabel={tr("CPU used and free")}
                        format={(value) => formatCpu(value)}
                        segments={[
                          { label: tr("Used"), value: Math.min(latestUsage.cpu, totals.cpuAllocatable), tone: "info" },
                          {
                            label: tr("Free"),
                            value: Math.max(totals.cpuAllocatable - latestUsage.cpu, 0),
                            tone: "neutral",
                          },
                        ]}
                      />
                    ) : undefined
                  }
                />
                <Card
                  title={tr("Memory allocatable")}
                  icon={<Database className="h-3.5 w-3.5" />}
                  value={nodesError ? "–" : totals.memoryAllocatable ? formatBytes(totals.memoryAllocatable) : "–"}
                  hint={
                    nodesError
                      ? tr("nodes unavailable")
                      : tr("capacity {value}", {
                          value: totals.memoryCapacity ? formatBytes(totals.memoryCapacity) : "–",
                        })
                  }
                  extra={
                    !nodesError && latestUsage && totals.memoryAllocatable > 0 ? (
                      <SegmentBar
                        ariaLabel={tr("Memory used and free")}
                        format={(value) => formatBytes(value)}
                        segments={[
                          {
                            label: tr("Used"),
                            value: Math.min(latestUsage.memory, totals.memoryAllocatable),
                            tone: "violet",
                          },
                          {
                            label: tr("Free"),
                            value: Math.max(totals.memoryAllocatable - latestUsage.memory, 0),
                            tone: "neutral",
                          },
                        ]}
                      />
                    ) : undefined
                  }
                />
              </div>
            </div>

            <div className="rounded-lg border border-theme-border bg-theme-surface">
              <div className="flex items-center gap-2 border-b border-theme-border px-3 py-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                <ShieldCheck className="h-3.5 w-3.5" />
                {tr("Workloads & config")}
              </div>
              <div className="grid grid-cols-3 gap-2 p-3">
                {[
                  "StatefulSet",
                  "DaemonSet",
                  "ReplicaSet",
                  "Job",
                  "CronJob",
                  "ConfigMap",
                  "Secret",
                  "PersistentVolumeClaim",
                ].map((kind) => {
                  const Icon = getKindIcon(kind);
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => openKind(kind)}
                      className="flex min-w-0 items-center gap-2 rounded-md border border-theme-border-subtle bg-theme-base px-2 py-1.5 text-left transition-colors hover:border-theme-border hover:bg-overlay-hover"
                      title={tr("Open {kind}", { kind: kindLabel(kind) })}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                      <span className="min-w-0 flex-1 truncate text-[length:var(--type-meta)] text-theme-text-secondary">
                        {kindLabel(kind)}
                      </span>
                      <span className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{countText(kind)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-theme-border bg-theme-surface">
              <div className="flex items-center gap-2 border-b border-theme-border px-3 py-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                <TriangleExclamationPoint className="h-3.5 w-3.5" />
                {tr("Recent warnings")}
                {warnings.length > 0 ? (
                  <span className="font-mono text-[length:var(--type-meta)] font-normal normal-case text-theme-text-disabled">
                    {warnings.length}
                  </span>
                ) : null}
                {warnings.length > 8 ? (
                  <button
                    type="button"
                    className="ml-auto font-normal normal-case text-accent-text hover:underline"
                    onClick={() => setShowAllWarnings((value) => !value)}
                  >
                    {showAllWarnings
                      ? tr("Show latest 8")
                      : tr("Show all {count}", { count: warnings.length })}
                  </button>
                ) : null}
              </div>
              <div className="max-h-72 overflow-y-auto">
                {warnings.length === 0 ? (
                  <div className="px-3 py-4 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                    {eventsError
                      ? tr("Warning events could not be read: {error}", { error: eventsError })
                      : tr("No warning events {scope}.", { scope: scopeLabel })}
                  </div>
                ) : (
                  warnings.slice(0, showAllWarnings ? warnings.length : 8).map((event, index) => {
                    const involved = (event as any).involvedObject ?? {};
                    return (
                      <button
                        key={`${event.metadata?.uid ?? index}`}
                        type="button"
                        className="flex w-full items-start gap-2 border-b border-theme-border-subtle px-3 py-2 text-left transition-colors last:border-0 hover:bg-overlay-hover"
                        title={tr("Open {kind} {name}", {
                          kind: involved.kind ?? tr("object"),
                          name: involved.name ?? "",
                        })}
                        onClick={() => {
                          if (!involved.name || !involved.kind) return;
                          const resource = resources.find(
                            (candidate) =>
                              candidate.kind === involved.kind &&
                              (!involved.apiVersion || candidate.apiVersion === involved.apiVersion),
                          );
                          if (!resource) return;
                          openDetails(clusterId, {
                            clusterId,
                            apiVersion: resource.apiVersion,
                            kind: resource.kind,
                            namespace: involved.namespace,
                            name: involved.name,
                          });
                        }}
                      >
                        <Activity className="mt-0.5 h-3 w-3 shrink-0 text-status-warning" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[length:var(--type-meta)] font-medium text-theme-text-primary">
                              {(event as any).reason ?? tr("Warning")}
                            </span>
                            <span className="truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                              {involved.kind}/{involved.name}
                            </span>
                          </div>
                          <div className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary">
                            {(event as any).message ?? ""}
                          </div>
                        </div>
                        {event.metadata?.namespace ? (
                          <span className="shrink-0 font-mono text-[length:var(--type-meta)] text-theme-text-disabled">
                            {event.metadata.namespace}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-lg border border-theme-border bg-theme-surface">
              <div className="flex items-center gap-2 border-b border-theme-border px-3 py-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                <Network className="h-3.5 w-3.5" />
                {tr("API surface")}
              </div>
              <div className="grid grid-cols-2 gap-2 p-3">
                <Card title={tr("API kinds")} icon={<Boxes className="h-3.5 w-3.5" />} value={String(resources.length)} hint={tr("discovered in this cluster")} />
                <Card title={tr("Custom resources")} icon={<Database className="h-3.5 w-3.5" />} value={String(crdCount)} hint={tr("CRDs served")} />
                <Card
                  title={tr("Secrets")}
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                  value={countText("Secret")}
                  hint={tr("values are never listed in tables")}
                />
                <Card
                  title={tr("Namespaces visible")}
                  icon={<Server className="h-3.5 w-3.5" />}
                  value={String(info?.namespaces.length ?? "–")}
                  hint={tr("in the API discovery scope")}
                />
              </div>
            </div>
          </div>

          <div className="text-[length:var(--type-meta)] leading-relaxed text-theme-text-disabled">
            {tr(
              "Unavailable values are shown as –. Warning cards list the 20 most recent Warning events{scope}.",
              {
                scope: singleNamespace
                  ? ` ${tr("in namespace {namespace}", { namespace: singleNamespace })}`
                  : ` ${tr("across all namespaces")}`,
              },
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
