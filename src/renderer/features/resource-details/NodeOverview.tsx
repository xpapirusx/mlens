import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Box, ChevronRight, Cpu, Database, Globe, Info, ListFilter, Server, ShieldCheck, Tag } from "lucide-react";
import type { KubeObject } from "@shared/types";
import { api, call, errorText } from "../../lib/api";
import { formatBytes, formatCpu, formatRelativeTime, formatTimestamp, parseCpu, parseMemory, parseQuantityCount } from "../../lib/format";
import { resourceStatus, toneClass, type Tone } from "../../lib/status";
import { ConditionsTooltip, nodeConditionSummary, nodeRoles, nodeTaints } from "../../lib/columns";
import { Tooltip } from "../../design-system/components/Tooltip";
import { SearchInput } from "../../design-system/components/SearchInput";
import { SegmentBar } from "../../design-system/components/SegmentBar";
import { StatusPill } from "../../design-system/components/Badge";
import { ConditionsList, DetailSection, Property, PropertyList, AgeProperty } from "./DetailSections";
import { CertaintyGlyph } from "../../design-system/components/CertaintyGlyph";
import { Collapse } from "../../design-system/components/Collapse";
import { cn } from "../../lib/cn";
import { useSessionStore } from "../../stores/session-store";
import { Button } from "../../design-system/components/Button";
import { toast } from "../../design-system/components/Toast";
import type { OverviewProps } from "./OverviewTab";
import { tr } from "../../lib/i18n";

type AnyObject = any;

const PODS_LIMIT = 500;

/** Node status pill: the shared StatusPill (badge + solid status
 * circle) with the node's conditions behind a tooltip. */
function NodeStatusPill({ object, kind }: { object: AnyObject; kind: string }) {
  const status = resourceStatus(object, kind);
  const conditions = (object.status?.conditions ?? []) as Array<Record<string, any>>;
  return (
    <Tooltip
      wrapperClassName="min-w-0"
      content={
        <div className="max-w-xs space-y-1.5">
          <div className="font-medium text-theme-text-primary">{status.text}</div>
          {status.detail ? (
            <div className="whitespace-pre-wrap break-words text-theme-text-secondary">{status.detail}</div>
          ) : null}
          {conditions.length > 0 ? (
            <>
              <div className="pt-0.5 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">
                {tr("Conditions")}
              </div>
              <ConditionsTooltip conditions={conditions} />
            </>
          ) : null}
        </div>
      }
    >
      <StatusPill tone={status.tone}>{status.text}</StatusPill>
    </Tooltip>
  );
}

function Banner({
  tone,
  title,
  children,
}: {
  tone: "error" | "warning" | "info";
  title: string;
  children?: ReactNode;
}) {
  const palette =
    tone === "error"
      ? "border-status-error-border bg-status-error-bg text-status-error"
      : tone === "warning"
        ? "border-status-warning-border bg-status-warning-bg text-status-warning"
        : "border-status-info-border bg-status-info-bg text-status-info";
  return (
    <div className={`rounded-lg border px-3 py-2 text-[length:var(--type-chrome)] leading-relaxed ${palette}`}>
      <div className="font-medium">{title}</div>
      {children ? <div className="mt-1 space-y-0.5">{children}</div> : null}
    </div>
  );
}

/** Pods scheduled on this node — the node's live workload list. */
function useNodePods(clusterId: string, nodeName: string | undefined, refreshSeconds: number) {
  const [pods, setPods] = useState<KubeObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    if (!nodeName) return;
    let disposed = false;
    const load = async () => {
      setLoading(true);
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "v1",
            kind: "Pod",
            fieldSelector: `spec.nodeName=${nodeName}`,
            limit: PODS_LIMIT,
          }),
        );
        if (disposed) return;
        const sorted = [...result.items].sort((a, b) => {
          const left = `${a.metadata?.namespace ?? ""}/${a.metadata?.name ?? ""}`;
          const right = `${b.metadata?.namespace ?? ""}/${b.metadata?.name ?? ""}`;
          return left.localeCompare(right);
        });
        setPods(sorted);
        setTruncated(Boolean(result.continueToken));
        setError(null);
      } catch (listError) {
        if (!disposed) setError(errorText(listError));
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(30, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [clusterId, nodeName, refreshSeconds]);

  return { pods, loading, error, truncated };
}

/** Live metrics.k8s.io sample for a single node; absent API is reported honestly. */
function useNodeMetrics(clusterId: string, nodeName: string | undefined, refreshSeconds: number) {
  const [sample, setSample] = useState<{ cpu: number; memory: number; timestamp?: string } | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  useEffect(() => {
    if (!nodeName) return;
    let disposed = false;
    const load = async () => {
      try {
        const metrics = (await call(
          api.resources.get({
            clusterId,
            apiVersion: "metrics.k8s.io/v1beta1",
            kind: "NodeMetrics",
            name: nodeName,
          }),
        )) as KubeObject & { usage?: { cpu?: string; memory?: string }; timestamp?: string };
        if (disposed) return;
        setSample({
          cpu: parseCpu(metrics.usage?.cpu) ?? 0,
          memory: parseMemory(metrics.usage?.memory) ?? 0,
          timestamp: metrics.timestamp,
        });
        setUnavailable(null);
      } catch (metricsError) {
        if (disposed) return;
        setSample(null);
        setUnavailable(errorText(metricsError));
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(60, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [clusterId, nodeName, refreshSeconds]);

  return { sample, unavailable };
}

function capacityRow(value: string | number | undefined, key: string): string {
  if (value === undefined || value === null || value === "") return "–";
  if (key === "cpu") return formatCpu(parseCpu(value));
  if (key === "memory" || key === "ephemeral-storage" || key.startsWith("hugepages-")) {
    return formatBytes(parseMemory(value));
  }
  return String(value);
}

/** Friendly names for the common extended resources; other keys stay as-is. */
function nodeResourceLabel(key: string): string {
  if (key.startsWith("hugepages-")) return `Hugepages ${key.slice("hugepages-".length)}`;
  if (key === "nvidia.com/gpu") return "GPU (nvidia.com/gpu)";
  if (key === "amd.com/gpu") return "GPU (amd.com/gpu)";
  return key;
}

function NodePodsSection({
  clusterId,
  nodeName,
  pods,
  loading,
  error,
  truncated,
  onNavigate,
}: {
  clusterId: string;
  nodeName: string;
  pods: KubeObject[];
  loading: boolean;
  error: string | null;
  truncated: boolean;
  onNavigate: OverviewProps["onNavigate"];
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const selectKind = useSessionStore((state) => state.selectKind);
  const updateKindState = useSessionStore((state) => state.updateKindState);

  // The node's pod list is a snapshot; this opens the real Pods table scoped to
  // the node with a Node column filter (clearable in the toolbar), instead of
  // duplicating the table inside the details pane.
  const openPodsOnNode = () => {
    if (!clusterId || !nodeName) return;
    selectKind(clusterId, { apiVersion: "v1", kind: "Pod" });
    updateKindState(clusterId, "v1", "Pod", (previous) => ({
      ...previous,
      search: "",
      problemsOnly: false,
      filters: { node: [nodeName] },
      // The filter only makes sense when the Node column is readable.
      hiddenColumns: previous.hiddenColumns.filter((key) => key !== "node"),
    }));
    toast.info(
      `Showing pods on ${nodeName}`,
      "The Pods table is filtered by node; remove the Node filter chip to see every pod.",
    );
  };
  const term = query.trim().toLowerCase();
  const matching = term
    ? pods.filter((pod) => {
        const name = String(pod.metadata?.name ?? "").toLowerCase();
        const namespace = String(pod.metadata?.namespace ?? "").toLowerCase();
        return name.includes(term) || namespace.includes(term) || `${namespace}/${name}`.includes(term);
      })
    : pods;
  const visible = expanded ? matching : matching.slice(0, 30);

  // Stacked segment bar: the status distribution of the pods on this node,
  // one segment per tone with the count inside. Tones keep a fixed order so
  // the bar does not reshuffle between renders.
  const podSegments = useMemo(() => {
    const counts = new Map<Tone, number>();
    for (const pod of pods) {
      const tone = resourceStatus(pod, "Pod").tone;
      counts.set(tone, (counts.get(tone) ?? 0) + 1);
    }
    const ORDER: Array<{ tone: Tone; label: string }> = [
      { tone: "success", label: "Healthy" },
      { tone: "warning", label: "Warning" },
      { tone: "error", label: "Failed" },
      { tone: "info", label: "Info" },
      { tone: "orange", label: "Alert" },
      { tone: "violet", label: "Other" },
      { tone: "neutral", label: "Neutral" },
      { tone: "unknown", label: "Unknown" },
    ];
    return ORDER.filter((entry) => counts.has(entry.tone)).map((entry) => ({
      label: entry.label,
      value: counts.get(entry.tone) ?? 0,
      tone: entry.tone,
    }));
  }, [pods]);

  const [open, setOpen] = useState(false);
  return (
    <div className="border-b-subtle pb-4 last:border-0">
      <div className="mb-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-theme-text-secondary transition-colors hover:text-theme-text-primary"
        >
          <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 collapse-chevron", open && "rotate-90")} />
          <span className="flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
            <Box />
          </span>
          <span className="truncate text-[length:var(--type-ui)] font-medium">
            {tr("Pods on this node")}
          </span>
          <span className="ml-1 rounded bg-theme-elevated px-1 py-px font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
            {matching.length}
          </span>
        </button>
        {open && pods.length > 0 ? (
          <SearchInput
            value={query}
            onChange={setQuery}
            size="sm"
            shortcut=""
            placeholder={tr("Name or namespace…")}
            aria-label={tr("Filter pods by name or namespace")}
            className="w-44"
          />
        ) : null}
        {nodeName ? (
          <Tooltip
            content={tr("Open the Pods table filtered to {node}", { node: nodeName })}
            side="bottom"
            delay={140}
            wrapperClassName="shrink-0"
          >
            <Button
              size="sm"
              variant="secondary"
              icon={<ListFilter className="h-3.5 w-3.5" />}
              onClick={openPodsOnNode}
            >
              {tr("View pods on node")}
            </Button>
          </Tooltip>
        ) : null}
      </div>
      <Collapse open={open}>
        <div className="pl-5">
          {pods.length > 0 ? (
            <SegmentBar
              className="mb-2 max-w-[280px]"
              ariaLabel={tr("Pods on this node by status")}
              segments={podSegments}
            />
          ) : null}
          {error ? (
            <div className="text-xs text-theme-text-tertiary">{tr("Pod list unavailable:")} {error}</div>
          ) : loading && pods.length === 0 ? (
            <div className="text-xs text-theme-text-tertiary">{tr("Loading pods…")}</div>
          ) : pods.length === 0 ? (
            <div className="text-xs text-theme-text-tertiary">{tr("No pods are scheduled on this node.")}</div>
          ) : matching.length === 0 ? (
            <div className="text-xs text-theme-text-tertiary">{tr("No pods match “")}{query.trim()}”.</div>
          ) : (
            <div className="space-y-0.5">
              {visible.map((pod) => {
                const status = resourceStatus(pod, "Pod");
                const key = `${pod.metadata?.namespace}/${pod.metadata?.name}`;
                return (
                  <button
                    key={key}
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-theme-hover"
                    onClick={() => onNavigate("Pod", pod.metadata?.name ?? "", pod.metadata?.namespace)}
                    title={`Open Pod ${key}`}
                  >
                    <span className={`badge-sm shrink-0 ${toneClass(status.tone)}`}>{status.text}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                      {pod.metadata?.name}
                    </span>
                    <span className="shrink-0 text-[length:var(--type-meta)] text-theme-text-tertiary">{pod.metadata?.namespace}</span>
                  </button>
                );
              })}
              {matching.length > visible.length ? (
                <button
                  type="button"
                  className="mt-1 w-full rounded-md border border-theme-border-subtle px-2 py-1 text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover"
                  onClick={() => setExpanded(true)}
                >
                  {tr("Show all")} {matching.length} {term ? "matching " : ""}{tr("pods")}
                </button>
              ) : null}
              {truncated ? (
                <div className="pt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
                  {tr("The API truncated this list at")} {PODS_LIMIT} {tr("pods.")}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </Collapse>
    </div>
  );
}

export function NodeOverview({ object, onNavigate, clusterId, refreshSeconds = 60 }: OverviewProps & { refreshSeconds?: number }) {
  const status = object.status ?? {};
  const capacity = status.capacity ?? {};
  const allocatable = status.allocatable ?? {};
  const info = status.nodeInfo ?? {};
  const labels = (object.metadata?.labels ?? {}) as Record<string, string>;
  const nodeName = String(object.metadata?.name ?? "");
  const cordoned = object.spec?.unschedulable === true;
  const roles = nodeRoles(object);
  const conditions = nodeConditionSummary(object);
  const taints = nodeTaints(object);
  const addresses = (status.addresses ?? []) as Array<{ type: string; address: string }>;

  const { pods, loading: podsLoading, error: podsError, truncated: podsTruncated } = useNodePods(
    clusterId,
    nodeName,
    refreshSeconds,
  );
  const { sample: metrics, unavailable: metricsUnavailable } = useNodeMetrics(clusterId, nodeName, refreshSeconds);

  const instanceType = labels["node.kubernetes.io/instance-type"];
  const zone = labels["topology.kubernetes.io/zone"];
  const region = labels["topology.kubernetes.io/region"];
  const nodePool = labels["cloud.google.com/gke-nodepool"] || labels["eks.amazonaws.com/nodegroup"] || labels["karpenter.sh/nodepool"];
  const machineFamily = labels["cloud.google.com/machine-family"];
  const hasPlatform = Boolean(instanceType || zone || region || nodePool || machineFamily);

  const inUse = {
    pods: pods.length,
  };

  const extraCapacityEntries = useMemo(() => {
    const known = new Set(["cpu", "memory", "pods", "ephemeral-storage"]);
    return [...new Set([...Object.keys(capacity), ...Object.keys(allocatable)])]
      .filter((key) => !known.has(key) && key.length > 0)
      .sort((left, right) => left.localeCompare(right))
      .map((key) => ({
        key,
        label: nodeResourceLabel(key),
        icon: key.startsWith("hugepages-") ? (
          <Database className="h-3.5 w-3.5" />
        ) : key.includes("/") ? (
          <Cpu className="h-3.5 w-3.5" />
        ) : (
          <Server className="h-3.5 w-3.5" />
        ),
      }));
  }, [capacity, allocatable]);

  const capacityEntries = [
    { key: "pods", label: "Pods", icon: <Box className="h-3.5 w-3.5" /> },
    { key: "ephemeral-storage", label: "Ephemeral storage", icon: <Server className="h-3.5 w-3.5" /> },
    ...extraCapacityEntries,
  ];

  const usageRows = [
    {
      key: "cpu",
      label: "CPU",
      used: metrics?.cpu,
      allocatable: parseCpu(allocatable.cpu) ?? 0,
      format: (value: number) => formatCpu(value),
      detail: `${allocatable.cpu ?? "–"} allocatable`,
    },
    {
      key: "memory",
      label: "Memory",
      used: metrics?.memory,
      allocatable: parseMemory(allocatable.memory) ?? 0,
      format: (value: number) => formatBytes(value),
      detail: `${capacityRow(allocatable.memory, "memory")} allocatable`,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {conditions.problems.length > 0 ? (
        <Banner tone={conditions.healthy ? "info" : "error"} title={tr("Issues detected")}>
          {conditions.problems.map((problem) => (
            <div key={problem}>{problem}</div>
          ))}
        </Banner>
      ) : null}
      {cordoned ? (
        <Banner tone="warning" title={tr("Cordoned")}>
          {tr("New pods will not be scheduled on this node. Resume scheduling only after confirming maintenance has finished.")}
        </Banner>
      ) : null}

      <DetailSection title={tr("Status")} icon={<Info />}>
        <PropertyList>
          <Property label="Status" value={<NodeStatusPill object={object} kind="Node" />} />
          <Property label="Schedulable" value={cordoned ? "No (cordoned)" : "Yes"} />
          <Property label="Roles" value={roles.join(", ") || " "} />
          <AgeProperty timestamp={object.metadata?.creationTimestamp} />
        </PropertyList>
        {/* {onToggleCordon ? (
          <div className="mt-3 flex items-center gap-2 border-t border-theme-border-subtle pt-2.5">
            <button
              type="button"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-theme-border-light bg-theme-elevated px-2.5 text-[length:var(--type-meta)] font-medium text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
              onClick={onToggleCordon}
            >
              <Ban className="h-3 w-3" />
              {cordoned ? "Uncordon node" : "Cordon node"}
            </button>
          </div>
        ) : null} */}
      </DetailSection>

      <DetailSection title={tr("Node info")} icon={<Server />}>
        <PropertyList>
          <Property label="OS" value={info.osImage} />
          <Property label="Architecture" value={info.architecture} />
          <Property label="Kernel" value={info.kernelVersion} mono />
          <Property label="Container runtime" value={info.containerRuntimeVersion} mono />
          <Property label="Kubelet" value={info.kubeletVersion} mono />
          {/* <Property label="Kube-proxy" value={info.kubeProxyVersion} mono /> */}
        </PropertyList>
      </DetailSection>

      {addresses.length > 0 ? (
        <DetailSection title={tr("Addresses")} icon={<Globe />}>
          <PropertyList>
            {addresses.map((address) => (
              <Property
                key={`${address.type}-${address.address}`}
                label={address.type}
                value={address.address}
                copyable
              />
            ))}
          </PropertyList>
        </DetailSection>
      ) : null}

      <DetailSection title={tr("Conditions")} icon={<ShieldCheck />} count={status.conditions?.length ?? 0}>
        <ConditionsList conditions={status.conditions ?? []} />
      </DetailSection>

      <DetailSection title={tr("Resource usage")} icon={<Cpu />} defaultOpen={Boolean(metrics)}>
        {!metrics ? (
          <div className="text-xs text-theme-text-tertiary">
            {metricsUnavailable ? `metrics.k8s.io is unavailable for this cluster: ${metricsUnavailable}` : "No metrics sample yet."}
          </div>
        ) : (
          <div className="space-y-3">
            {usageRows.map((row) => {
              const percent = row.allocatable > 0 && row.used !== undefined ? (row.used / row.allocatable) * 100 : 0;
              const bar =
                percent > 85 ? "bg-status-error-fill" : percent > 60 ? "bg-status-warning-fill" : "bg-status-success-fill";
              return (
                <div key={row.key} className="card-inner-lg">
                  <div className="mb-1.5 flex items-baseline justify-between text-xs">
                    <span className="font-medium text-theme-text-primary">{row.label}</span>
                    <span className="text-theme-text-tertiary">{row.detail}</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <CertaintyGlyph
                      certainty={row.used !== undefined ? "exact" : "unknown"}
                      title={row.used !== undefined ? tr("Observed metrics sample") : tr("No metrics sample for this resource")}
                    />
                    <span className="font-mono text-lg font-semibold text-theme-text-primary">
                      {row.used !== undefined ? row.format(row.used) : "–"}
                    </span>
                    <span className="text-xs text-theme-text-tertiary">
                      / {row.allocatable > 0 ? row.format(row.allocatable) : "–"}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-theme-elevated">
                    <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, percent)}%` }} />
                  </div>
                </div>
              );
            })}
            {metrics.timestamp ? (
              <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("Last updated")} {formatTimestamp(metrics.timestamp)}
              </div>
            ) : null}
          </div>
        )}
      </DetailSection>

      <DetailSection
        title={tr("Capacity")}
        icon={<Cpu />}
        count={capacityEntries.length}
        defaultOpen={false}
      >
        <div className="space-y-3">
          {capacityEntries.map((entry) => {
            const cap = capacity[entry.key];
            const alloc = allocatable[entry.key];
            const allocValue = entry.key === "pods" ? parseQuantityCount(allocatable.pods) : undefined;
            const usedValue = entry.key === "pods" ? inUse.pods : undefined;
            const percent =
              allocValue !== undefined && allocValue > 0 && usedValue !== undefined
                ? (usedValue / allocValue) * 100
                : null;
            const bar =
              percent === null
                ? "bg-theme-text-disabled/20"
                : percent > 85
                  ? "bg-status-error-fill"
                  : percent > 60
                    ? "bg-status-warning-fill"
                    : "bg-status-success-fill";
            return (
              <div key={entry.key} className="card-inner-lg">
                <div className="mb-1.5 flex items-baseline justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-theme-text-primary">
                    {entry.icon}
                    {entry.label}
                  </span>
                  <span className="text-theme-text-tertiary">
                    {tr("Capacity")} {capacityRow(cap, entry.key)}
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <CertaintyGlyph
                    certainty={usedValue !== undefined ? "exact" : "unknown"}
                    title={
                      usedValue !== undefined
                        ? tr("Reported in use")
                        : tr("Usage is not reported for this resource")
                    }
                  />
                  <span className="font-mono text-lg font-semibold text-theme-text-primary">
                    {usedValue !== undefined ? usedValue : "–"}
                  </span>
                  <span className="text-xs text-theme-text-tertiary">
                    / {capacityRow(alloc, entry.key)} {tr("allocatable")}
                  </span>
                </div>
                <div
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-theme-elevated"
                  title={
                    percent === null
                      ? tr("Usage is not reported for this resource.")
                      : tr("{percent}% used", { percent: Math.round(percent) })
                  }
                >
                  <div
                    className={`h-full rounded-full ${bar}`}
                    style={{ width: `${Math.min(100, percent ?? 0)}%` }}
                  />
                </div>
                {percent === null ? (
                  <div className="mt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
                    {tr("Usage is not reported for this resource.")}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </DetailSection>

      <NodePodsSection
        clusterId={clusterId}
        nodeName={nodeName}
        pods={pods}
        loading={podsLoading}
        error={podsError}
        truncated={podsTruncated}
        onNavigate={onNavigate}
      />

      <DetailSection title={tr("Taints")} icon={<ShieldCheck />} count={taints.length}>
        {taints.length === 0 ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No taints.")}</div>
        ) : (
          <>
            <div className="overflow-hidden rounded-md border border-theme-border">
              {taints.map((taint, index) => (
                <div
                  key={`${taint.text}-${index}`}
                  className={cn(
                    "flex items-center gap-2 px-2 py-1.5",
                    index > 0 && "border-t border-theme-border-subtle",
                  )}
                >
                  <span
                    className={cn(
                      "badge-sm shrink-0",
                      taint.effect === "NoExecute"
                        ? "status-unhealthy"
                        : taint.effect === "NoSchedule"
                          ? "status-degraded"
                          : "status-neutral",
                    )}
                  >
                    {taint.effect}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-chrome)] text-theme-text-primary">
                    {taint.key}
                    {taint.value !== undefined ? (
                      <span className="text-theme-text-secondary">={taint.value}</span>
                    ) : null}
                  </span>
                  {taint.timeAdded ? (
                    <span className="shrink-0 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                      {formatRelativeTime(taint.timeAdded)}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="mt-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
              {tr("Taints repel pods that do not tolerate them; NoExecute also evicts running pods.")}
            </div>
          </>
        )}
      </DetailSection>

      {hasPlatform ? (
        <DetailSection title={tr("Platform")} icon={<Tag />} defaultOpen={false}>
          <PropertyList>
            <Property label="Instance type" value={instanceType} mono />
            <Property label="Zone" value={zone} mono />
            <Property label="Region" value={region} mono />
            <Property label="Node pool" value={nodePool} mono />
            <Property label="Machine family" value={machineFamily} mono />
          </PropertyList>
        </DetailSection>
      ) : null}
    </div>
  );
}
