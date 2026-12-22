import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Copy, LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import type { ApiResourceInfo, CustomColumn } from "@shared/types";
import { formatAge, formatCpuMilli, formatDurationSeconds, formatMemoryShort, formatRelativeTime, formatTimestamp, parseCpu, parseMemory, parseQuantityCount, formatBytes } from "./format";
import { cachedResourceStatus, certExpirySeverity, conditionToneFor, severityTone, toneDotClass, toneTextClass } from "./status";
import { cn } from "./cn";
import { ResourceBar } from "../design-system/components/ResourceBar";
import { copyText } from "./clipboard";
import { Tooltip } from "../design-system/components/Tooltip";
import { MiddleEllipsis } from "../design-system/components/MiddleEllipsis";
import { daysUntil, parseCertificate } from "./certificate";
import { eventFacts } from "./events";
import { podSecurity, SecurityFactChips, type PodSecurityPosture } from "./pod-security";
import { effectivePolicyTypeNames, formatLabelSelector } from "./network-policy";
import { readJsonPath } from "./jsonpath";
import type { NodeUsage, PodUsage } from "../features/resource-browser/useResourceMetrics";
import type { WarningEntry } from "../features/resource-browser/useWarningEvents";
import {
  summarizeConditions,
  truncateStatusText,
  useStatusSnapshot,
} from "./status-tooltip";
import { clipTooltipText } from "./text";
import { tr } from "./i18n";

export type AnyObject = any;

export interface ColumnDef {
  key: string;
  label: string;
  width?: number;
  flex?: boolean;
  align?: "left" | "right";
  sortable?: boolean;
  defaultHidden?: boolean;
  tooltip?: string;
  /** Tighter horizontal padding for narrow columns (Age, counts). */
  compact?: boolean;
  value?: (object: AnyObject, context?: CellContext) => string | number | undefined;
  cell: (object: AnyObject, context: CellContext) => ReactNode;
  filterValue?: (object: AnyObject, context?: CellContext) => string | undefined;
}

export interface RefTarget {
  kind: string;
  name: string;
  namespace?: string;
  apiVersion?: string;
}

export interface CellContext {
  /** Cluster the rows belong to; status tooltips fetch their details on demand. */
  clusterId?: string;
  showNamespace: boolean;
  podMetrics?: Map<string, PodUsage>;
  nodeMetrics?: Map<string, NodeUsage>;
  onSelectNamespace?: (namespace: string) => void;
  onOpenNode?: (name: string) => void;
  /** Opens any discovered resource from a table cell (owner, PV, PVC pod, …). */
  onOpenRef?: (target: RefTarget) => void;
  /** `${namespace}/${claimName}` → pod names that mount the claim. */
  claimPods?: Map<string, string[]>;
  /** `${namespace}/${service}` → ready address count from the Endpoints object. */
  serviceEndpoints?: Map<string, number>;
  /** `${namespace}/${name}` → latest Warning event (Freelens' warnings column). */
  warnings?: Map<string, WarningEntry>;
  /** Node name → number of pods currently scheduled on it (Nodes table). */
  nodePodCounts?: Map<string, number>;
}

const statusValue = (object: AnyObject, kind: string): string => cachedResourceStatus(object, kind).text;

function StatusCell({ object, kind, clusterId }: { object: AnyObject; kind: string; clusterId?: string }) {
  const status = cachedResourceStatus(object, kind);
  const [open, setOpen] = useState(false);
  // Nothing is fetched until the tooltip actually opens. The compact snapshot
  // is capped in `status-tooltip.ts`, so a resource with hundreds of conditions
  // (or a 150 KB message) never renders a giant hover card.
  const lazy = useStatusSnapshot(clusterId, object, open);
  const listConditions = useMemo(
    () => ((object.status?.conditions ?? []) as Array<Record<string, any>>),
    [object.status?.conditions],
  );
  const fallback = useMemo(() => summarizeConditions(listConditions), [listConditions]);
  const conditions = lazy.snapshot?.conditions ?? fallback.conditions;
  const conditionCount = lazy.snapshot?.conditionCount ?? fallback.conditionCount;
  const detail =
    lazy.snapshot?.detail ?? (status.detail ? truncateStatusText(status.detail) : undefined);
  // Borderless status: a tone dot + text, no pill outline.
  const badge = (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", toneDotClass(status.tone))} />
      <span
        className={cn(
          "inline-block max-w-full truncate text-[length:var(--type-body)] font-medium",
          toneTextClass(status.tone),
        )}
      >
        {status.text}
      </span>
    </span>
  );
  // The list already carries enough for a useful hover: show it immediately,
  // then replace it with the freshly read snapshot when the fetch settles.
  if (!detail && conditionCount === 0 && !lazy.loading && !lazy.error) return badge;
  return (
    <Tooltip
      wrapperClassName="min-w-0"
      onOpenChange={setOpen}
      content={
        <div className="max-w-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium text-theme-text-primary">{status.text}</div>
            {lazy.loading ? (
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary"
                aria-live="polite"
              >
                <LoaderCircle className="h-3 w-3 animate-spin" />
                {tr("Loading…")}
              </span>
            ) : null}
          </div>
          {detail ? (
            <div className="whitespace-pre-wrap break-words text-theme-text-secondary">{detail}</div>
          ) : null}
          {conditionCount > 0 ? (
            <>
              <div className="pt-0.5 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">
                {tr("Conditions")}
              </div>
              <ConditionsTooltip conditions={conditions} total={conditionCount} showMessages={false} />
            </>
          ) : null}
          {lazy.error ? (
            <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">
              {tr("Could not refresh status — showing the list snapshot.")}
            </div>
          ) : null}
        </div>
      }
    >
      {badge}
    </Tooltip>
  );
}

function AgeCell({ object }: { object: AnyObject }) {
  const timestamp = object.metadata?.creationTimestamp;
  const body = <span className="mono-nums text-theme-text-tertiary">{formatAge(timestamp)}</span>;
  if (!timestamp) return body;
  return (
    <Tooltip
      wrapperClassName="min-w-0"
      content={
        <div className="space-y-0.5">
          <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">{tr("Created")}</div>
          <div className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{formatTimestamp(timestamp)}</div>
        </div>
      }
    >
      {body}
    </Tooltip>
  );
}

function NameCell({ object }: { object: AnyObject }) {
  const terminating = Boolean(object.metadata?.deletionTimestamp);
  const name = object.metadata?.name ?? "";
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Tooltip content={name} side="bottom" delay={140} wrapperClassName="min-w-0 flex-1">
        <MiddleEllipsis
          text={name}
          title={null}
          className={cn(
            "text-sm font-medium",
            terminating ? "text-theme-text-tertiary line-through" : "text-theme-text-primary",
          )}
        />
      </Tooltip>
      <button
        type="button"
        title={tr("Copy name")}
        className="shrink-0 rounded p-0.5 text-theme-text-tertiary opacity-0 transition-opacity hover:bg-theme-hover hover:text-theme-text-primary group-hover/row:opacity-100"
        onClick={(event) => {
          event.stopPropagation();
          copyText(name, "Name copied");
        }}
      >
        <Copy className="h-3 w-3" />
      </button>
    </div>
  );
}

function Mono({ children, title }: { children: ReactNode; title?: string }) {
  const text =
    title ?? (typeof children === "string" || typeof children === "number" ? String(children) : undefined);
  const raw = typeof children === "string" || typeof children === "number" ? String(children) : null;
  const value =
    raw !== null ? (
      <MiddleEllipsis
        text={raw}
        title={text ? null : undefined}
        className="mono-nums text-theme-text-secondary"
      />
    ) : (
      <span className="mono-nums text-theme-text-secondary">{children}</span>
    );
  if (!text) return value;
  return (
    <Tooltip content={<span className="whitespace-pre-wrap">{clipTooltipText(text)}</span>} side="bottom" delay={140} wrapperClassName="flex w-full min-w-0">
      {value}
    </Tooltip>
  );
}

function TextCell({ children, title }: { children: ReactNode; title?: string }) {
  if (children === undefined || children === null || children === "" || children === "–") {
    return <span className="text-sm text-theme-text-tertiary">–</span>;
  }
  const text =
    title ?? (typeof children === "string" || typeof children === "number" ? String(children) : undefined);
  const raw = typeof children === "string" || typeof children === "number" ? String(children) : null;
  const value =
    raw !== null ? (
      <MiddleEllipsis text={raw} title={text ? null : undefined} className="text-sm text-theme-text-secondary" />
    ) : (
      <span className="block min-w-0 truncate text-sm text-theme-text-secondary">{children}</span>
    );
  if (!text) return value;
  return (
    <Tooltip content={<span className="whitespace-pre-wrap">{clipTooltipText(text)}</span>} side="bottom" delay={140} wrapperClassName="flex w-full min-w-0">
      {value}
    </Tooltip>
  );
}

function podContainers(object: AnyObject): Array<Record<string, any>> {
  return [
    ...(object.status?.initContainerStatuses ?? []),
    ...(object.status?.containerStatuses ?? []),
  ];
}

type ContainerState = "ready" | "running" | "waiting" | "completed" | "terminated" | "unknown";

/** Waiting states that are a normal part of starting, not a failure. */
const CREATING_REASONS = new Set(["ContainerCreating", "PodInitializing"]);

interface ContainerSquare {
  name: string;
  status: ContainerState;
  restarts: number;
  reason?: string;
  message?: string;
  exitCode?: number;
  startedAt?: string;
  finishedAt?: string;
  isInit?: boolean;
  /** Last termination — the signal that explains a CrashLoopBackOff. */
  lastTermination?: { reason?: string; exitCode?: number; startedAt?: string; finishedAt?: string };
}

function squareState(status: Record<string, any>, ready: boolean): ContainerState {
  const stateKey = status && typeof status === "object" ? Object.keys(status)[0] : undefined;
  if (!stateKey) return "unknown";
  if (stateKey === "running") return ready ? "ready" : "running";
  if (stateKey === "waiting") return "waiting";
  if (stateKey === "terminated") return status.terminated?.exitCode === 0 ? "completed" : "terminated";
  return "unknown";
}

/** Radar's `getContainerSquareStates`: one square per container, init first. */
function containerSquares(object: AnyObject): ContainerSquare[] {
  const initNames = new Set(
    ((object.spec?.initContainers ?? []) as Array<{ name: string }>).map((container) => container.name),
  );
  const toSquare = (status: Record<string, any>, isInit: boolean): ContainerSquare => {
    const stateKey = status?.state && typeof status.state === "object" ? Object.keys(status.state)[0] : undefined;
    const detail = stateKey ? status.state?.[stateKey] : undefined;
    const last = status.lastState?.terminated;
    return {
      name: String(status.name ?? ""),
      status: stateKey === "running" && status.ready ? "ready" : squareState(status.state ?? {}, Boolean(status.ready)),
      restarts: Number(status.restartCount ?? 0),
      reason: detail?.reason,
      message: detail?.message,
      exitCode: detail?.exitCode,
      startedAt: detail?.startedAt,
      finishedAt: detail?.finishedAt,
      isInit,
      lastTermination: last
        ? { reason: last.reason, exitCode: last.exitCode, startedAt: last.startedAt, finishedAt: last.finishedAt }
        : undefined,
    };
  };
  const init = ((object.status?.initContainerStatuses ?? []) as Array<Record<string, any>>).map((status) =>
    toSquare(status, initNames.has(String(status.name))),
  );
  const main = ((object.status?.containerStatuses ?? []) as Array<Record<string, any>>).map((status) =>
    toSquare(status, false),
  );
  return [...init, ...main];
}

function ago(timestamp?: string): string | null {
  if (!timestamp) return null;
  const ms = Date.now() - new Date(timestamp).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 60_000) return "just now";
  return `${formatAge(timestamp)} ago`;
}

function ranFor(start?: string, end?: string): string | null {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return ms > 0 ? formatDurationSeconds(Math.round(ms / 1000)) : null;
}

function ContainerTooltip({ square }: { square: ContainerSquare }) {
  const stateLabel =
    square.status === "ready"
      ? "Running"
      : square.status === "completed"
        ? "Completed"
        : square.status === "running"
          ? "Running (not ready)"
          : square.status === "waiting"
            ? "Waiting"
            : square.status === "terminated"
              ? "Terminated"
              : "Unknown";
  const uptime =
    square.status === "ready" || square.status === "running" ? ago(square.startedAt) : null;
  const duration =
    square.status === "completed" || square.status === "terminated"
      ? ranFor(square.startedAt, square.finishedAt)
      : null;
  const last = square.lastTermination;
  const restartAge = last?.finishedAt ? Date.now() - new Date(last.finishedAt).getTime() : null;
  const restartColor =
    restartAge !== null && restartAge < 600_000
      ? "text-status-error"
      : restartAge !== null && restartAge < 3_600_000
        ? "text-status-warning"
        : "text-status-orange";
  const startingUp = square.status === "waiting" && Boolean(square.reason && CREATING_REASONS.has(square.reason));
  const broken = square.status === "terminated" || (square.status === "waiting" && !startingUp);

  return (
    <div className="max-w-[280px] space-y-1">
      <div className="flex items-center gap-1.5">
        <span className="font-medium text-theme-text-primary">
          {square.isInit ? <span className="font-normal text-theme-text-tertiary">init · </span> : null}
          {square.name}
        </span>
        <span className="text-theme-text-tertiary">·</span>
        <span className="text-theme-text-secondary">{stateLabel}</span>
      </div>
      {square.reason && square.reason !== stateLabel ? (
        <div
          className={
            broken
              ? "font-medium text-status-error"
              : startingUp
                ? "font-medium text-status-warning"
                : "text-theme-text-secondary"
          }
        >
          {square.reason}
        </div>
      ) : null}
      {square.message ? (
        <div className="text-theme-text-secondary">
          {square.message.length > 120 ? `${square.message.slice(0, 120)}…` : square.message}
        </div>
      ) : null}
      {(square.exitCode !== undefined && square.status !== "ready" && square.status !== "running") ||
      uptime ||
      duration ? (
        <div className="flex items-center gap-1.5 text-theme-text-tertiary">
          {square.exitCode !== undefined && square.status !== "ready" && square.status !== "running" ? (
            <span className={square.exitCode !== 0 ? "text-status-error" : undefined}>
              exit {square.exitCode}
            </span>
          ) : null}
          {uptime ? <span>up {uptime.replace(" ago", "")}</span> : null}
          {duration ? <span>ran {duration}</span> : null}
        </div>
      ) : null}
      {square.restarts > 0 ? (
        <div className={`space-y-0.5 border-t border-theme-border/50 pt-1 ${restartColor}`}>
          <div className="flex items-center gap-1.5">
            <span>
              {square.restarts} restart{square.restarts === 1 ? "" : "s"}
            </span>
            {last?.finishedAt ? <span className="text-theme-text-tertiary">· last {ago(last.finishedAt)}</span> : null}
          </div>
          {last?.reason ? (
            <div className="text-theme-text-tertiary">
              {last.reason}
              {last.exitCode !== undefined && last.exitCode !== 0 ? ` (exit ${last.exitCode})` : ""}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Radar's container squares: one 10px tile per container, colour by state, an
 * muted grey ring while the container has restarts, and a separator between the
 * init block and the main containers.
 */
function ContainersCell({ object }: { object: AnyObject }) {
  const squares = containerSquares(object);
  if (squares.length === 0) return <span className="text-sm text-theme-text-tertiary">–</span>;
  const hasInit = squares.some((square) => square.isInit);
  return (
    <div className="flex w-full items-center justify-center gap-1">
      {squares.map((square, index) => {
        const showSeparator = hasInit && index > 0 && Boolean(square.isInit) !== Boolean(squares[index - 1].isInit);
        const background =
          square.status === "ready"
            ? "bg-status-success-fill"
            : square.status === "completed"
              ? "border border-theme-text-tertiary/60 bg-theme-text-tertiary/30"
              : square.status === "running"
                ? "bg-status-warning-fill"
                : square.status === "waiting"
                  ? square.reason && CREATING_REASONS.has(square.reason)
                    ? "bg-status-warning-fill"
                    : "bg-status-error-fill"
                  : square.status === "terminated"
                    ? "bg-status-error-fill"
                    : "border border-dashed border-theme-text-tertiary";
        return (
          <Fragment key={`${square.name}-${index}`}>
            {showSeparator ? (
              <span className="mx-0.5 h-3 w-px bg-theme-text-tertiary/40" aria-hidden />
            ) : null}
            <Tooltip content={<ContainerTooltip square={square} />} wrapperClassName="shrink-0">
              <span className={cn("h-2.5 w-2.5 rounded-sm", background, square.restarts > 0 && "ring-2 ring-theme-text-tertiary")} />
            </Tooltip>
          </Fragment>
        );
      })}
    </div>
  );
}

function PodSecurityTooltip({ posture }: { posture: PodSecurityPosture }) {
  const containers = posture.containers.filter((container) => container.facts.length > 0);
  return (
    <div className="max-w-[320px] space-y-2">
      <div className="font-medium text-theme-text-primary">Security context</div>
      {posture.podFacts.length > 0 ? (
        <div className="space-y-1">
          <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">Pod</div>
          <SecurityFactChips facts={posture.podFacts} />
        </div>
      ) : null}
      {containers.length > 0 ? (
        <div className="space-y-1.5">
          {containers.map((container) => (
            <div key={`${container.init ? "init-" : ""}${container.name}`}>
              <div className="break-all text-[length:var(--type-meta)] text-theme-text-secondary">
                {container.init ? <span className="text-theme-text-tertiary">init · </span> : null}
                {container.name}
              </div>
              <SecurityFactChips facts={container.facts} className="mt-0.5" />
            </div>
          ))}
        </div>
      ) : null}
      {!posture.configured ? (
        <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">
          No securityContext on the pod or its containers; the runtime and image defaults apply.
        </div>
      ) : null}
    </div>
  );
}

/**
 * `Security` column: the pod's most exposed container in one word. Pods with
 * nothing declared stay a quiet dash — a table full of warnings about unset
 * defaults would be noise, and the tooltip carries the per-container detail.
 */
function PodSecurityCell({ object }: { object: AnyObject }) {
  const posture = podSecurity(object);
  if (!posture.text) return <span className="text-sm text-theme-text-tertiary">–</span>;
  return (
    <Tooltip content={<PodSecurityTooltip posture={posture} />} side="bottom" delay={140} wrapperClassName="min-w-0">
      <span
        className={cn(
          "block truncate text-[length:var(--type-body)] font-medium",
          toneTextClass(posture.tone),
        )}
      >
        {posture.text}
      </span>
    </Tooltip>
  );
}

function sumContainerResources(object: AnyObject, kind: "cpu" | "memory", field: "requests" | "limits"): number {
  const containers = (object.spec?.containers ?? []) as Array<Record<string, any>>;
  return containers.reduce((sum, container) => {
    const value = container.resources?.[field]?.[kind];
    const parsed = kind === "cpu" ? parseCpu(value) : parseMemory(value);
    return sum + (parsed ?? 0);
  }, 0);
}

/** Actual live usage for a pod, used by the CPU/Memory sort. */
function podUsage(object: AnyObject, kind: "cpu" | "memory", metrics?: Map<string, PodUsage>): number {
  const key = `${object.metadata?.namespace}/${object.metadata?.name}`;
  const sample = metrics?.get(key);
  return sample ? sample.containers.reduce((sum, container) => sum + container[kind], 0) : 0;
}

function formatPercent(pct: number): string {
  if (!Number.isFinite(pct)) return "–";
  if (pct > 0 && pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

function PodUsageCell({
  object,
  kind,
  metrics,
  nodes,
}: {
  object: AnyObject;
  kind: "cpu" | "memory";
  metrics?: Map<string, PodUsage>;
  nodes?: Map<string, NodeUsage>;
}) {
  const key = `${object.metadata?.namespace}/${object.metadata?.name}`;
  const sample = metrics?.get(key);
  if (!sample) return <span className="text-sm text-theme-text-tertiary">–</span>;

  const formats = kind === "cpu" ? formatCpuMilli : formatMemoryShort;
  const usage = sample.containers.reduce((sum, container) => sum + container[kind], 0);
  if (usage <= 0) return <span className="text-sm text-theme-text-tertiary">–</span>;

  const requests = sumContainerResources(object, kind, "requests");
  const limits = sumContainerResources(object, kind, "limits");
  const specContainers = (object.spec?.containers ?? []) as Array<Record<string, any>>;

  const mode = limits > 0 ? "limit" : requests > 0 ? "request" : "none";

  // Node context: how full the pod's node is and how much of it this pod takes
  // (Radar's `X% used · this pod Y%` line). `cpuAllocatable`/`memoryAllocatable`
  // arrive from useResourceMetrics for the Pods table.
  const nodeName = typeof object.spec?.nodeName === "string" ? object.spec.nodeName : undefined;
  const node = nodeName ? nodes?.get(nodeName) : undefined;
  const nodeAllocatable = kind === "cpu" ? node?.cpuAllocatable : node?.memoryAllocatable;
  const nodeUsage = kind === "cpu" ? node?.cpu : node?.memory;
  const nodeUsedPct =
    nodeAllocatable && nodeAllocatable > 0 && nodeUsage !== undefined
      ? (nodeUsage / nodeAllocatable) * 100
      : undefined;
  const podSharePct =
    nodeAllocatable && nodeAllocatable > 0 ? (usage / nodeAllocatable) * 100 : undefined;

  const containerRows = sample.containers
    .map((container) => {
      const spec = specContainers.find((entry) => entry.name === container.name);
      const request = kind === "cpu"
        ? parseCpu(spec?.resources?.requests?.cpu)
        : parseMemory(spec?.resources?.requests?.memory);
      const limit = kind === "cpu"
        ? parseCpu(spec?.resources?.limits?.cpu)
        : parseMemory(spec?.resources?.limits?.memory);
      const yardstick = limit ?? request ?? 0;
      const pct = yardstick > 0 ? (container[kind] / yardstick) * 100 : 0;
      const detail =
        limit !== undefined && limit > 0
          ? `${formats(container[kind])} · ${formatPercent(pct)} · ${formats(limit)} limit${
              request !== undefined && request > 0 ? ` · req ${formats(request)}` : ""
            }`
          : request !== undefined && request > 0
            ? `${formats(container[kind])} · ${formatPercent(pct)} · ${formats(request)} request`
            : `${formats(container[kind])} · no limit`;
      return { name: container.name, pct, detail };
    })
    .sort((left, right) => right.pct - left.pct || left.name.localeCompare(right.name));

  const shown = containerRows.slice(0, 3);
  const remaining = containerRows.length - shown.length;

  const tooltip = (
    <div className="w-72 space-y-2 whitespace-normal">
      <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">
        {kind === "cpu" ? "CPU" : "Memory"} by container
      </div>
      <div className="space-y-1.5">
        {shown.map((row) => (
          <div key={row.name} className="space-y-0.5">
            <div className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary">{row.name}</div>
            <div className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{row.detail}</div>
          </div>
        ))}
        {remaining > 0 ? (
          <div className="border-t border-theme-border/50 pt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
            +{remaining} more
          </div>
        ) : null}
      </div>
      {nodeName ? (
        <div className="space-y-0.5 border-t border-theme-border/50 pt-1">
          <div className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary">Node {nodeName}</div>
          {nodeUsedPct !== undefined && podSharePct !== undefined && (nodeUsage ?? 0) > 0 ? (
            <div
              className={cn(
                "font-mono text-[length:var(--type-meta)]",
                nodeUsedPct >= 90 ? "text-status-warning" : "text-theme-text-secondary",
              )}
            >
              {formatPercent(nodeUsedPct)} used · this pod {formatPercent(podSharePct)}
            </div>
          ) : (
            <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">node metrics unavailable</div>
          )}
        </div>
      ) : null}
    </div>
  );

  if (mode === "none") {
    return (
      <Tooltip content={tooltip} wrapperClassName="min-w-0" delay={200}>
        <span className="font-mono text-[length:var(--type-chrome)] text-theme-text-secondary">{formats(usage)}</span>
      </Tooltip>
    );
  }

  const denom = mode === "limit" ? limits : requests;
  const percent = denom > 0 ? (usage / denom) * 100 : 0;
  const marker = mode === "limit" && requests > 0 && requests < limits ? (requests / limits) * 100 : undefined;

  return (
    <ResourceBar
      used={formats(usage)}
      total={formats(denom)}
      percent={percent}
      scheme={mode === "limit" ? "utilization" : "quiet"}
      markerPercent={marker}
      tooltip={tooltip}
    />
  );
}

const namespaceColumn: ColumnDef = {
  key: "namespace",
  label: "Namespace",
  width: 168,
  sortable: true,
  value: (object) => object.metadata?.namespace ?? "",
  cell: (object, context) =>
    object.metadata?.namespace ? (
      <Tooltip content={object.metadata.namespace} side="bottom" delay={140} wrapperClassName="max-w-full">
        <button
          type="button"
          className="min-w-0 truncate text-left text-accent-text hover:underline"
          onClick={(event) => {
            event.stopPropagation();
            context.onSelectNamespace?.(object.metadata.namespace!);
          }}
        >
          {object.metadata.namespace}
        </button>
      </Tooltip>
    ) : (
      <TextCell>–</TextCell>
    ),
  filterValue: (object) => object.metadata?.namespace,
};

const ageColumn: ColumnDef = {
  key: "age",
  label: "Age",
  width: 68,
  align: "right",
  sortable: true,
  compact: true,
  value: (object) => {
    const timestamp = object.metadata?.creationTimestamp;
    const parsed = timestamp ? Date.parse(timestamp) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  },
  cell: (object) => <AgeCell object={object} />,
};

const nameColumn: ColumnDef = {
  key: "name",
  label: "Name",
  flex: true,
  sortable: true,
  value: (object) => object.metadata?.name ?? "",
  cell: (object) => <NameCell object={object} />,
};

function statusColumn(kind: string, width = 168): ColumnDef {
  return {
    key: "status",
    label: "Status",
    width,
    sortable: true,
    value: (object) => statusValue(object, kind),
    cell: (object, context) => (
      <StatusCell object={object} kind={kind} clusterId={context?.clusterId} />
    ),
    filterValue: (object) => statusValue(object, kind),
  };
}

const utf8 = new TextEncoder();

/** Radar's `getConfigMapSize`: UTF-8 data plus decoded binaryData (≈ 0.75×). */
function configMapBytes(object: AnyObject): number {
  const data = (object.data ?? {}) as Record<string, string>;
  const binary = (object.binaryData ?? {}) as Record<string, string>;
  let total = 0;
  for (const value of Object.values(data)) total += utf8.encode(value).length;
  for (const value of Object.values(binary)) total += Math.floor(value.length * 0.75);
  return total;
}

/** TLS certificate inside a Secret, when there is a parseable one. */
function secretCertificate(object: AnyObject): { days: number | null; expires?: Date; failed?: boolean } | null {
  const crt = (object.data as Record<string, string> | undefined)?.["tls.crt"];
  if (!crt) return null;
  const info = parseCertificate(crt);
  if (!info?.notAfter) return { days: null, failed: true };
  return { days: daysUntil(info.notAfter), expires: info.notAfter };
}

const SECRET_TYPE_TONES: Record<string, string> = {
  "kubernetes.io/tls": "status-neutral",
  "kubernetes.io/dockercfg": "status-purple",
  "kubernetes.io/dockerconfigjson": "status-purple",
  "kubernetes.io/basic-auth": "status-orange",
  "kubernetes.io/ssh-auth": "status-violet",
  "kubernetes.io/service-account-token": "status-healthy",
  "bootstrap.kubernetes.io/token": "status-healthy",
};

function secretTypeLabel(type: string | undefined): string {
  const value = type ?? "Opaque";
  if (value === "Opaque") return "Opaque";
  if (value.includes("dockercfg") || value.includes("dockerconfigjson")) return "Docker";
  if (value === "kubernetes.io/basic-auth") return "Basic Auth";
  if (value === "kubernetes.io/ssh-auth") return "SSH";
  if (value === "kubernetes.io/service-account-token") return "SA Token";
  if (value === "kubernetes.io/tls") return "TLS";
  if (value === "bootstrap.kubernetes.io/token") return "Bootstrap";
  const tail = value.split("/").pop();
  return tail ?? value;
}

function SecretTypeCell({ object }: { object: AnyObject }) {
  const type = (object.type as string | undefined) ?? "Opaque";
  return (
    <Tooltip content={type} side="bottom" delay={140}>
      <span className={cn("badge-sm", SECRET_TYPE_TONES[type] ?? "status-unknown")}>
        {secretTypeLabel(type)}
      </span>
    </Tooltip>
  );
}

function SecretExpiresCell({ object }: { object: AnyObject }) {
  const cert = secretCertificate(object);
  if (!cert) return <span className="text-sm text-theme-text-tertiary">–</span>;
  if (cert.failed || cert.days === null) {
    return (
      <Tooltip content="The certificate in this Secret could not be parsed" side="bottom" delay={140}>
        <span className="text-sm text-status-warning">!</span>
      </Tooltip>
    );
  }
  const days = cert.days;
  // Severity ramp: expired/≤7d critical (red), ≤30d high (orange), <90d
  // medium (amber), healthy stays green — the same graduation the Secret
  // overview banner uses.
  const severity = certExpirySeverity(days);
  const tone =
    severity === "unknown" ? "text-status-success" : toneTextClass(severityTone(severity));
  return (
    <Tooltip
      content={tr("Certificate expires {time}", { time: formatTimestamp(cert.expires?.toISOString()) })}
      side="bottom"
      delay={140}
    >
      <span className={cn("mono-nums text-sm", tone)}>
        {days < 0 ? `Expired ${Math.abs(days)}d ago` : `${days}d`}
      </span>
    </Tooltip>
  );
}

function ServiceTypeCell({ object }: { object: AnyObject }) {
  const type = (object.spec?.type as string | undefined) ?? "ClusterIP";
  const tone =
    type === "LoadBalancer" || type === "NodePort"
      ? "status-violet"
      : type === "ExternalName"
        ? "status-alert"
        : "status-neutral";
  return (
    <Tooltip content={type} side="bottom" delay={140}>
      <span className={cn("badge-sm", tone)}>{type}</span>
    </Tooltip>
  );
}

/** Helm release status → badge tone (helm.sh/release vocabulary). */
export const HELM_STATUS_TONES: Record<string, string> = {
  deployed: "status-healthy",
  failed: "status-unhealthy",
  pending: "status-degraded",
  "pending-install": "status-degraded",
  "pending-upgrade": "status-degraded",
  "pending-rollback": "status-degraded",
  uninstalling: "status-degraded",
  superseded: "status-unknown",
  uninstalled: "status-unknown",
  unknown: "status-unknown",
};

function HelmStatusCell({ object }: { object: AnyObject }) {
  const phase = String(object.status?.phase ?? "unknown");
  return (
    <Tooltip content={phase} side="bottom" delay={140}>
      <span className={cn("badge-sm", HELM_STATUS_TONES[phase] ?? "status-unknown")}>{phase}</span>
    </Tooltip>
  );
}

function externalAddresses(object: AnyObject): string[] {
  return ((object.status?.loadBalancer?.ingress ?? []) as Array<{ ip?: string; hostname?: string }>)
    .map((entry) => entry.ip ?? entry.hostname ?? "")
    .filter(Boolean);
}

interface EndpointsValue {
  label: string;
  count?: number;
}

/** Radar's endpoints cell value: External / None / Active / No endpoints. */
function serviceEndpointsValue(object: AnyObject, context?: CellContext): EndpointsValue {
  if (object.spec?.type === "ExternalName") return { label: "External" };
  const selector = (object.spec?.selector ?? {}) as Record<string, string>;
  if (Object.keys(selector).length === 0) return { label: "None" };
  const count = context?.serviceEndpoints?.get(`${object.metadata?.namespace}/${object.metadata?.name}`);
  // Undefined means the Endpoints list was not fetched, not "no addresses".
  if (count === undefined) return { label: "" };
  return count > 0 ? { label: "Active", count } : { label: "No endpoints", count: 0 };
}

function ServiceEndpointsCell({ object, context }: { object: AnyObject; context?: CellContext }) {
  const value = serviceEndpointsValue(object, context);
  if (!value.label) return <span className="text-sm text-theme-text-tertiary">–</span>;
  if (value.label === "External") {
    return (
      <Tooltip content="ExternalName Service — no endpoints" side="bottom" delay={140}>
        <span className="badge-sm status-violet">External</span>
      </Tooltip>
    );
  }
  if (value.label === "None") {
    return (
      <Tooltip content="No pod selector — endpoints are managed manually" side="bottom" delay={140}>
        <span className="badge-sm status-unknown">None</span>
      </Tooltip>
    );
  }
  if (value.label === "No endpoints") {
    return (
      <Tooltip content="The Endpoints object has no addresses" side="bottom" delay={140}>
        <span className="badge-sm status-degraded">No endpoints</span>
      </Tooltip>
    );
  }
  return (
    <Tooltip
      content={tr("{count} addresses", { count: value.count ?? 0 })}
      side="bottom"
      delay={140}
    >
      <span className="badge-sm status-healthy">Active</span>
    </Tooltip>
  );
}

/** `sa:`/`grp:` preview of a binding's subjects, Radar's RoleBinding cell. */
function SubjectsCell({ object }: { object: AnyObject }) {
  const subjects = (object.subjects ?? []) as Array<{ kind?: string; name?: string; namespace?: string }>;
  if (subjects.length === 0) return <span className="text-sm text-theme-text-secondary">0</span>;
  const prefix = (kind: string | undefined) =>
    kind === "ServiceAccount" ? "sa:" : kind === "Group" ? "grp:" : kind === "User" ? "usr:" : "";
  const title = subjects
    .map((subject) => `${subject.kind}:${subject.namespace ? `${subject.namespace}/` : ""}${subject.name}`)
    .join("\n");
  return (
    <Tooltip content={<span className="whitespace-pre-wrap">{title}</span>} side="bottom" delay={140} wrapperClassName="flex w-full min-w-0">
      <span className="block min-w-0 truncate text-sm text-theme-text-secondary">
        {subjects.slice(0, 2).map((subject) => `${prefix(subject.kind)}${subject.name}`).join(", ")}
        {subjects.length > 2 ? <span className="text-theme-text-tertiary"> +{subjects.length - 2}</span> : null}
      </span>
    </Tooltip>
  );
}

function RoleRefCell({ object }: { object: AnyObject }) {
  const role = object.roleRef as { kind?: string; name?: string } | undefined;
  if (!role?.name) return <TextCell>–</TextCell>;
  const cluster = role.kind === "ClusterRole";
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className={cn("badge-sm shrink-0", cluster ? "status-violet" : "status-neutral")}>
        {cluster ? "CR" : "R"}
      </span>
      <Tooltip content={`${role.kind}/${role.name}`} side="bottom" delay={140} wrapperClassName="min-w-0">
        <span className="truncate text-sm text-theme-text-secondary">{role.name}</span>
      </Tooltip>
    </span>
  );
}

/** Kinds whose table carries the Warnings column (Freelens' pods-warning column). */
export const WARNING_KINDS = new Set([
  "Pod",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "Job",
  "CronJob",
  "Node",
]);

const warningEventKey = (object: AnyObject): string =>
  object.metadata?.uid ?? `${object.metadata?.namespace ?? ""}/${object.metadata?.name}`;

/**
 * Freelens' `Pod.hasIssues()`: a running, Ready pod with healthy containers has
 * no issues, so a transient Warning event (a readiness probe that failed once)
 * stops showing in the Warnings column once the pod recovers.
 */
function podHasIssues(pod: AnyObject): boolean {
  const phase = pod.status?.phase;
  if (!phase) return true;
  if (phase === "Succeeded") return false;
  if (phase === "Failed" || phase === "Pending" || phase === "Unknown") return true;

  const appStatuses = (pod.status?.containerStatuses ?? []) as Array<Record<string, any>>;
  const initStatuses = (pod.status?.initContainerStatuses ?? []) as Array<Record<string, any>>;
  if (
    [...appStatuses, ...initStatuses].some(
      (container) => container.state?.waiting?.reason === "CrashLoopBackOff",
    )
  ) {
    return true;
  }

  const ready = ((pod.status?.conditions ?? []) as Array<Record<string, any>>).some(
    (condition) => condition.type === "Ready" && condition.status === "True",
  );
  if (ready) return false;

  const statusesByName = new Map<string, Record<string, any>>();
  for (const status of initStatuses) statusesByName.set(status.name, status);
  for (const status of appStatuses) statusesByName.set(status.name, status);
  const isUnready = (status?: Record<string, any>) => {
    if (!status) return true;
    if (status.ready) return false;
    return status.state?.terminated?.exitCode !== 0;
  };

  for (const container of (pod.spec?.initContainers ?? []) as Array<Record<string, any>>) {
    if (container.restartPolicy !== "Always") continue;
    if (isUnready(statusesByName.get(container.name))) return true;
  }
  for (const container of (pod.spec?.containers ?? []) as Array<Record<string, any>>) {
    if (isUnready(statusesByName.get(container.name))) return true;
  }

  const gates = (pod.spec?.readinessGates ?? []) as Array<Record<string, any>>;
  if (gates.length > 0) {
    const conditionStatus = new Map(
      ((pod.status?.conditions ?? []) as Array<Record<string, any>>).map((condition) => [
        condition.type,
        condition.status,
      ]),
    );
    for (const gate of gates) {
      if (conditionStatus.get(gate.conditionType) !== "True") return true;
    }
  }
  return false;
}

function warningsFor(object: AnyObject, context?: CellContext): WarningEntry | undefined {
  const entry = context?.warnings?.get(warningEventKey(object));
  if (!entry) return undefined;
  if (object.kind === "Pod" && !podHasIssues(object)) return undefined;
  return entry;
}

function WarningsCell({ object, context }: { object: AnyObject; context?: CellContext }) {
  const entry = warningsFor(object, context);
  if (!entry) return null;
  return (
    <Tooltip
      wrapperClassName="inline-flex"
      content={
        <div className="max-w-[300px] space-y-1">
          <div className="font-medium text-status-warning">{clipTooltipText(entry.reason ?? tr("Warning"))}</div>
          <div className="text-theme-text-secondary">{clipTooltipText(entry.message)}</div>
          {entry.count > 1 ? (
            <div className="text-theme-text-tertiary">{entry.count} {tr("warning events")}</div>
          ) : null}
        </div>
      }
    >
      <span className="inline-flex items-center gap-1 text-status-warning">
        <TriangleExclamationPoint className="h-3.5 w-3.5" />
        <span className="font-mono text-[length:var(--type-meta)]">{entry.count}</span>
      </span>
    </Tooltip>
  );
}

function warningsColumn(): ColumnDef {
  return {
    key: "warnings",
    label: "Warnings",
    width: 104,
    tooltip: "Warning events for this resource — hover for the latest message",
    sortable: true,
    value: (object, context) => warningsFor(object, context)?.count ?? 0,
    cell: (object, context) => <WarningsCell object={object} context={context} />,
    filterValue: (object, context) => warningsFor(object, context)?.reason,
  };
}

/** Label/annotation value for a user-defined column; undefined when absent. */
function customColumnValue(object: AnyObject, column: CustomColumn): string | undefined {
  const metadata = object.metadata ?? {};
  const source = column.source === "label" ? metadata.labels : metadata.annotations;
  const value = (source ?? {})[column.key];
  return typeof value === "string" ? value : undefined;
}

function customColumnDef(column: CustomColumn): ColumnDef {
  const source = column.source === "label" ? "Label" : "Annotation";
  // The header defaults to the last key segment (`minihub.mms.ru/tags` → `tags`)
  // so a long annotation key does not eat the table; the hover title keeps the
  // full key, and the dialog lets the user override it.
  const label = column.name?.trim() || column.key.split("/").pop() || column.key;
  return {
    key: `custom:${column.id}`,
    label,
    width: 160,
    sortable: true,
    tooltip: `${source} ${column.key} on ${column.kind} — empty when the ${column.source} is absent`,
    value: (object) => customColumnValue(object, column),
    cell: (object) => <TextCell>{customColumnValue(object, column) ?? "–"}</TextCell>,
    filterValue: (object) => customColumnValue(object, column),
  };
}

export function getColumnsForKind(
  resource: ApiResourceInfo,
  showNamespace: boolean,
  customColumns: CustomColumn[] = [],
): ColumnDef[] {
  const kind = resource.kind;
  const lower = kind.toLowerCase();
  // A CRD can reuse a built-in kind name (`metalmonk.pinata.m.cloud/v1beta1`
  // also serves `Node`). Built-in columns would read spec/status fields that
  // custom object does not have (Conditions/Taints/Version showed "Unknown"),
  // so custom kinds always take the printer-column branch.
  const builtinKind = resource.isCrd ? "" : lower;
  const columns: ColumnDef[] = [nameColumn];
  const base: ColumnDef[] = [];

  switch (builtinKind) {
    case "pod": {
      base.push(
        {
          key: "containers",
          label: "Containers",
          width: 102,
          cell: (object) => <ContainersCell object={object} />,
          value: (object) => podContainers(object).filter((container) => container.ready).length,
        },
        {
          key: "security",
          label: "Security",
          width: 132,
          defaultHidden: true,
          tooltip: "Container security context — privileged, root, privilege escalation, read-only root filesystem",
          sortable: true,
          value: (object) => podSecurity(object).exposure,
          cell: (object) => <PodSecurityCell object={object} />,
          filterValue: (object) => podSecurity(object).text,
        },
        statusColumn("Pod"),
        {
          key: "ports",
          label: "Ports",
          width: 132,
          defaultHidden: true,
          value: (object) =>
            ((object.spec?.containers ?? []) as Array<Record<string, any>>)
              .flatMap((container) => container.ports ?? [])
              .map((port: any) => port.containerPort)
              .join(","),
          cell: (object) => {
            const ports = ((object.spec?.containers ?? []) as Array<Record<string, any>>)
              .flatMap((container) =>
                ((container.ports ?? []) as Array<Record<string, any>>).map(
                  (port) => `${port.containerPort}/${port.protocol ?? "TCP"}`,
                ),
              );
            return <TextCell>{ports.join(", ") || "–"}</TextCell>;
          },
        },
        {
          key: "cpu",
          label: "CPU",
          width: 196,
          tooltip: "CPU usage / limit (marker = request)",
          sortable: true,
          value: (object, context) => podUsage(object, "cpu", context?.podMetrics),
          cell: (object, context) => (
            <PodUsageCell object={object} kind="cpu" metrics={context.podMetrics} nodes={context.nodeMetrics} />
          ),
        },
        {
          key: "memory",
          label: "Memory",
          width: 196,
          tooltip: "Memory usage / limit (marker = request)",
          sortable: true,
          value: (object, context) => podUsage(object, "memory", context?.podMetrics),
          cell: (object, context) => (
            <PodUsageCell object={object} kind="memory" metrics={context.podMetrics} nodes={context.nodeMetrics} />
          ),
        },
        {
          key: "restarts",
          label: "Restarts",
          width: 112,
          align: "right",
          sortable: true,
          value: (object) =>
            podContainers(object).reduce((sum, container) => sum + Number(container.restartCount ?? 0), 0),
          cell: (object) => {
            const containers = podContainers(object);
            const total = containers.reduce((sum, container) => sum + Number(container.restartCount ?? 0), 0);
            const detail = containers
              .filter((container) => Number(container.restartCount ?? 0) > 0)
              .map((container) => `${container.name}: ${Number(container.restartCount)} restart${Number(container.restartCount) === 1 ? "" : "s"}`)
              .join("\n");
            return (
              <Tooltip
                content={<span className="whitespace-pre-wrap">{detail || tr("No container restarts")}</span>}
                side="bottom"
                delay={140}
              >
                <span
                  className={cn(
                    "mono-nums",
                    total > 5 ? "text-status-error" : total > 0 ? "text-status-warning" : "text-theme-text-tertiary",
                  )}
                >
                  {total}
                </span>
              </Tooltip>
            );
          },
          filterValue: () => undefined,
        },
        {
          key: "owner",
          label: "Controlled by",
          width: 190,
          defaultHidden: true,
          value: (object) =>
            object.metadata?.ownerReferences?.[0]
              ? `${object.metadata.ownerReferences[0].kind}/${object.metadata.ownerReferences[0].name}`
              : "",
          cell: (object, context) => {
            const owner = object.metadata?.ownerReferences?.[0];
            if (!owner) return <TextCell>–</TextCell>;
            return (
              <button
                type="button"
                className="truncate text-left text-accent-text hover:underline"
                title={`Open owner ${owner.kind}/${owner.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  context.onOpenRef?.({
                    kind: owner.kind,
                    apiVersion: owner.apiVersion,
                    namespace: owner.namespace ?? object.metadata?.namespace,
                    name: owner.name,
                  });
                }}
              >
                {owner.kind}/{owner.name}
              </button>
            );
          },
        },
        {
          key: "node",
          label: "Node",
          width: 200,
          sortable: true,
          value: (object) => object.spec?.nodeName ?? "",
          cell: (object, context) =>
            object.spec?.nodeName ? (
              <Tooltip content={object.spec.nodeName} side="bottom" delay={140} wrapperClassName="min-w-0">
                <button
                  type="button"
                  className="min-w-0 truncate text-left text-accent-text hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    context.onOpenNode?.(object.spec.nodeName);
                  }}
                >
                  {object.spec.nodeName}
                </button>
              </Tooltip>
            ) : (
              <TextCell>–</TextCell>
            ),
          filterValue: (object) => object.spec?.nodeName,
        },
        {
          key: "podIP",
          label: "Pod IP",
          width: 132,
          defaultHidden: true,
          value: (object) => object.status?.podIP ?? "",
          cell: (object) => <Mono>{object.status?.podIP ?? "–"}</Mono>,
        },
        {
          key: "qos",
          label: "QoS",
          width: 104,
          defaultHidden: true,
          value: (object) => object.status?.qosClass ?? "",
          cell: (object) => <TextCell>{object.status?.qosClass ?? "–"}</TextCell>,
          filterValue: (object) => object.status?.qosClass,
        },
      );
      break;
    }
    case "deployment":
    case "statefulset": {
      base.push(
        {
          key: "ready",
          label: "Ready",
          width: 96,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.readyReplicas ?? 0),
          cell: (object) => (
            <span className="mono-nums text-theme-text-secondary">
              {object.status?.readyReplicas ?? 0}/{object.spec?.replicas ?? 0}
            </span>
          ),
        },
        statusColumn(kind, 150),
        {
          key: "upToDate",
          label: "Up-to-date",
          width: 104,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.updatedReplicas ?? 0),
          cell: (object) => <Mono>{object.status?.updatedReplicas ?? 0}</Mono>,
        },
        {
          key: "available",
          label: "Available",
          width: 100,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.availableReplicas ?? 0),
          cell: (object) => <Mono>{object.status?.availableReplicas ?? 0}</Mono>,
        },
      );
      break;
    }
    case "daemonset": {
      base.push(
        {
          key: "desired",
          label: "Desired",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.desiredNumberScheduled ?? 0),
          cell: (object) => <Mono>{object.status?.desiredNumberScheduled ?? 0}</Mono>,
        },
        {
          key: "ready",
          label: "Ready",
          width: 80,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.numberReady ?? 0),
          cell: (object) => <Mono>{object.status?.numberReady ?? 0}</Mono>,
        },
        {
          key: "updated",
          label: "Up-to-date",
          width: 104,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.updatedNumberScheduled ?? 0),
          cell: (object) => <Mono>{object.status?.updatedNumberScheduled ?? 0}</Mono>,
        },
        statusColumn(kind, 150),
      );
      break;
    }
    case "replicaset": {
      base.push(
        {
          key: "desired",
          label: "Desired",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Number(object.spec?.replicas ?? 0),
          cell: (object) => <Mono>{object.spec?.replicas ?? 0}</Mono>,
        },
        {
          key: "current",
          label: "Current",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.replicas ?? 0),
          cell: (object) => <Mono>{object.status?.replicas ?? 0}</Mono>,
        },
        {
          key: "ready",
          label: "Ready",
          width: 80,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.readyReplicas ?? 0),
          cell: (object) => <Mono>{object.status?.readyReplicas ?? 0}</Mono>,
        },
        statusColumn(kind, 150),
      );
      break;
    }
    case "job": {
      base.push(
        statusColumn(kind, 140),
        {
          key: "completions",
          label: "Completions",
          width: 104,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.succeeded ?? 0),
          cell: (object) => (
            <span className="mono-nums text-theme-text-secondary">
              {object.status?.succeeded ?? 0}/{object.spec?.completions ?? 1}
            </span>
          ),
        },
        {
          key: "duration",
          label: "Duration",
          width: 100,
          align: "right",
          sortable: true,
          value: (object) => {
            const start = new Date(object.status?.startTime ?? object.metadata?.creationTimestamp ?? 0).getTime();
            const end = object.status?.completionTime ? new Date(object.status.completionTime).getTime() : Date.now();
            return Math.max(0, Math.round((end - start) / 1000));
          },
          cell: (object) => {
            const start = new Date(object.status?.startTime ?? object.metadata?.creationTimestamp ?? 0).getTime();
            const end = object.status?.completionTime ? new Date(object.status.completionTime).getTime() : Date.now();
            const seconds = Math.max(0, Math.round((end - start) / 1000));
            return <Mono>{formatDurationSeconds(seconds)}</Mono>;
          },
        },
        {
          key: "owner",
          label: "Owner",
          width: 200,
          defaultHidden: true,
          value: (object) => object.metadata?.ownerReferences?.[0]?.name ?? "",
          cell: (object) => <TextCell>{object.metadata?.ownerReferences?.[0]?.name ?? "–"}</TextCell>,
          filterValue: (object) => object.metadata?.ownerReferences?.[0]?.kind,
        },
      );
      break;
    }
    case "cronjob": {
      base.push(
        statusColumn(kind, 130),
        {
          key: "schedule",
          label: "Schedule",
          width: 148,
          sortable: true,
          value: (object) => object.spec?.schedule ?? "",
          cell: (object) => <Mono>{object.spec?.schedule ?? "–"}</Mono>,
          filterValue: (object) => object.spec?.schedule,
        },
        {
          key: "suspend",
          label: "Suspend",
          width: 84,
          sortable: true,
          value: (object) => (object.spec?.suspend ? 1 : 0),
          cell: (object) => <TextCell>{object.spec?.suspend ? "Yes" : "No"}</TextCell>,
          filterValue: (object) => (object.spec?.suspend ? "Yes" : "No"),
        },
        {
          key: "active",
          label: "Active",
          width: 76,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.active?.length ?? 0),
          cell: (object) => <Mono>{object.status?.active?.length ?? 0}</Mono>,
        },
        {
          key: "lastSchedule",
          label: "Last schedule",
          width: 140,
          sortable: true,
          value: (object) => object.status?.lastScheduleTime ?? "",
          cell: (object) => (
            <Tooltip content={formatTimestamp(object.status?.lastScheduleTime)} side="bottom" delay={140}>
              <span className="text-xs text-theme-text-tertiary">
                {formatRelativeTime(object.status?.lastScheduleTime)}
              </span>
            </Tooltip>
          ),
        },
      );
      break;
    }
    case "service": {
      base.push(
        {
          key: "type",
          label: "Type",
          width: 132,
          sortable: true,
          value: (object) => object.spec?.type ?? "ClusterIP",
          cell: (object) => <ServiceTypeCell object={object} />,
          filterValue: (object) => object.spec?.type ?? "ClusterIP",
        },
        {
          key: "selector",
          label: "Selector",
          width: 230,
          value: (object) =>
            Object.entries((object.spec?.selector ?? {}) as Record<string, string>)
              .map(([key, value]) => `${key}=${value}`)
              .join(","),
          cell: (object) => {
            const entries = Object.entries((object.spec?.selector ?? {}) as Record<string, string>);
            return <TextCell title={entries.map(([key, value]) => `${key}=${value}`).join("\n")}>{entries.map(([key, value]) => `${key}=${value}`).join(", ") || "–"}</TextCell>;
          },
          filterValue: (object) =>
            Object.entries((object.spec?.selector ?? {}) as Record<string, string>)
              .map(([key, value]) => `${key}=${value}`)
              .join(","),
        },
        {
          key: "endpoints",
          label: "Endpoints",
          width: 140,
          tooltip: "Addresses behind this Service, from its Endpoints object (Active / None / External)",
          sortable: true,
          value: (object, context) => serviceEndpointsValue(object, context)?.label ?? "",
          cell: (object, context) => <ServiceEndpointsCell object={object} context={context} />,
          filterValue: (object, context) => serviceEndpointsValue(object, context)?.label,
        },
        {
          key: "ports",
          label: "Ports",
          width: 140,
          value: (object) =>
            ((object.spec?.ports ?? []) as Array<{ port: number; protocol?: string; nodePort?: number }>)
              .map((port) => `${port.port}${port.nodePort ? `:${port.nodePort}` : ""}/${port.protocol ?? "TCP"}`)
              .join(", "),
          cell: (object) => {
            const ports = (object.spec?.ports ?? []) as Array<{
              port: number;
              protocol?: string;
              nodePort?: number;
            }>;
            return <TextCell>{ports.map((port) => `${port.port}/${port.protocol ?? "TCP"}`).join(", ") || "–"}</TextCell>;
          },
        },
        {
          key: "external",
          label: "External",
          width: 190,
          tooltip: "Load balancer IPs or hostnames assigned to this Service",
          value: (object) => externalAddresses(object).join(", "),
          cell: (object) => {
            const entries = externalAddresses(object);
            return entries.length ? (
              <Mono>{entries.join(", ")}</Mono>
            ) : (
              <span className="text-sm text-theme-text-tertiary">–</span>
            );
          },
        },
        {
          key: "clusterIP",
          label: "Cluster IP",
          width: 140,
          defaultHidden: true,
          value: (object) => object.spec?.clusterIP ?? "",
          cell: (object) => <Mono>{object.spec?.clusterIP ?? "–"}</Mono>,
        },
      );
      break;
    }
    case "ingress": {
      base.push(
        {
          key: "class",
          label: "Class",
          width: 148,
          sortable: true,
          value: (object) => object.spec?.ingressClassName ?? "",
          cell: (object) => <TextCell>{object.spec?.ingressClassName ?? "–"}</TextCell>,
          filterValue: (object) => object.spec?.ingressClassName,
        },
        {
          key: "hosts",
          label: "Hosts",
          width: 260,
          value: (object) =>
            ((object.spec?.rules ?? []) as Array<{ host?: string }>).map((rule) => rule.host ?? "*").join(", "),
          cell: (object) => {
            const hosts = ((object.spec?.rules ?? []) as Array<{ host?: string }>).map((rule) => rule.host ?? "*");
            return <TextCell title={hosts.join("\n")}>{hosts.join(", ") || "–"}</TextCell>;
          },
        },
        {
          key: "address",
          label: "Address",
          width: 190,
          value: (object) => {
            const ingress = object.status?.loadBalancer?.ingress?.[0];
            return ingress?.ip ?? ingress?.hostname ?? "";
          },
          cell: (object) => {
            const ingress = object.status?.loadBalancer?.ingress?.[0];
            return <Mono>{ingress?.ip ?? ingress?.hostname ?? "–"}</Mono>;
          },
        },
        statusColumn(kind, 110),
      );
      break;
    }
    case "networkpolicy": {
      base.push(
        {
          key: "podSelector",
          label: "Pod selector",
          width: 260,
          value: (object) => {
            const text = formatLabelSelector(object.spec?.podSelector ?? {});
            return text === "all" ? "All pods" : text;
          },
          cell: (object) => {
            const text = formatLabelSelector(object.spec?.podSelector ?? {});
            return <TextCell title={text}>{text === "all" ? "All pods" : text}</TextCell>;
          },
        },
        {
          key: "types",
          label: "Policy types",
          width: 200,
          value: (object) => effectivePolicyTypeNames(object.spec ?? {}).join(", "),
          cell: (object) => <TextCell>{effectivePolicyTypeNames(object.spec ?? {}).join(", ") || "–"}</TextCell>,
        },
        ageColumn,
      );
      break;
    }
    case "configmap": {
      base.push(
        {
          key: "keys",
          label: "Keys",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Object.keys(object.data ?? {}).length + Object.keys(object.binaryData ?? {}).length,
          cell: (object) => (
            <Mono>{Object.keys(object.data ?? {}).length + Object.keys(object.binaryData ?? {}).length}</Mono>
          ),
        },
        {
          key: "size",
          label: "Size",
          width: 104,
          align: "right",
          sortable: true,
          tooltip:
            "Estimated size of data values, including decoded binary data. Kubernetes rejects ConfigMaps whose combined data exceeds 1 MiB.",
          value: (object) => configMapBytes(object),
          cell: (object) => <Mono>{formatBytes(configMapBytes(object))}</Mono>,
        },
        {
          key: "immutable",
          label: "Immutable",
          width: 100,
          defaultHidden: true,
          value: (object) => (object.immutable ? "Yes" : "No"),
          cell: (object) => <TextCell>{object.immutable ? "Yes" : "No"}</TextCell>,
        },
      );
      break;
    }
    case "secret": {
      base.push(
        {
          key: "type",
          label: "Type",
          width: 132,
          sortable: true,
          value: (object) => object.type ?? "Opaque",
          cell: (object) => <SecretTypeCell object={object} />,
          filterValue: (object) => object.type ?? "Opaque",
        },
        {
          key: "keys",
          label: "Keys",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Object.keys(object.data ?? {}).length,
          cell: (object) => <Mono>{Object.keys(object.data ?? {}).length}</Mono>,
        },
        {
          key: "expires",
          label: "Expires",
          width: 132,
          tooltip:
            "Days until the certificate in a TLS Secret expires. Blank for Secrets carrying no readable TLS certificate; ! means the expiry lookup itself failed.",
          sortable: true,
          value: (object) => secretCertificate(object)?.expires?.getTime(),
          cell: (object) => <SecretExpiresCell object={object} />,
          filterValue: (object) => {
            const cert = secretCertificate(object);
            if (!cert || cert.days === null || cert.failed) return undefined;
            return cert.days < 0 ? "expired" : cert.days < 30 ? "expiring" : "valid";
          },
        },
      );
      break;
    }
    case "node": {
      base.push(
        statusColumn("Node", 168),
        {
          key: "roles",
          label: "Roles",
          width: 150,
          value: (object) => nodeRoles(object).join(", "),
          cell: (object) => <TextCell>{nodeRoles(object).join(", ") || " "}</TextCell>,
          filterValue: (object) => nodeRoles(object)[0],
        },
        {
          key: "cpu",
          label: "CPU",
          width: 196,
          tooltip: "Current CPU usage / allocatable — sorted by usage",
          sortable: true,
          value: (object, context) => context?.nodeMetrics?.get(object.metadata?.name ?? "")?.cpu ?? 0,
          cell: (object, context) => {
            const sample = context.nodeMetrics?.get(object.metadata?.name ?? "");
            const allocatable = parseCpu(object.status?.allocatable?.cpu) ?? 0;
            if (!sample || sample.cpu <= 0 || allocatable <= 0) {
              return <span className="text-sm text-theme-text-tertiary">–</span>;
            }
            return (
              <ResourceBar
                used={formatCpuMilli(sample.cpu)}
                total={formatCpuMilli(allocatable)}
                percent={(sample.cpu / allocatable) * 100}
              />
            );
          },
        },
        {
          key: "memory",
          label: "Memory",
          width: 196,
          tooltip: "Current memory usage / allocatable — sorted by usage",
          sortable: true,
          value: (object, context) =>
            context?.nodeMetrics?.get(object.metadata?.name ?? "")?.memory ?? 0,
          cell: (object, context) => {
            const sample = context.nodeMetrics?.get(object.metadata?.name ?? "");
            const allocatable = parseMemory(object.status?.allocatable?.memory) ?? 0;
            if (!sample || sample.memory <= 0 || allocatable <= 0) {
              return <span className="text-sm text-theme-text-tertiary">–</span>;
            }
            return (
              <ResourceBar
                used={formatMemoryShort(sample.memory)}
                total={formatMemoryShort(allocatable)}
                percent={(sample.memory / allocatable) * 100}
              />
            );
          },
        },
        {
          key: "pods",
          label: "Pods",
          width: 132,
          tooltip: "Pods scheduled on this node / allocatable pod capacity",
          sortable: true,
          value: (object, context) =>
            context?.nodePodCounts?.get(object.metadata?.name ?? "") ?? 0,
          cell: (object, context) => {
            const count = context.nodePodCounts?.get(object.metadata?.name ?? "");
            const max =
              parseQuantityCount(object.status?.allocatable?.pods) ??
              parseQuantityCount(object.status?.capacity?.pods);
            if (count === undefined) {
              return (
                <Tooltip content="Pod count is not loaded yet" side="bottom" delay={140}>
                  <span className="text-sm text-theme-text-tertiary">–</span>
                </Tooltip>
              );
            }
            if (!max || max <= 0) return <Mono>{String(count)}</Mono>;
            return (
              <ResourceBar
                used={String(count)}
                total={String(Math.round(max))}
                percent={(count / max) * 100}
                scheme="count"
                tooltip={
                  <div className="space-y-0.5">
                    <div className="font-medium text-theme-text-primary">Pods</div>
                    <div className="text-theme-text-secondary">
                      {count} scheduled of {Math.round(max)} allocatable
                    </div>
                  </div>
                }
              />
            );
          },
        },
        {
          key: "conditions",
          label: "Conditions",
          width: 190,
          value: (object) => nodeConditionSummary(object).text,
          cell: (object) => <NodeConditionsCell object={object} />,
          filterValue: (object) => nodeConditionSummary(object).text,
        },
        {
          key: "taints",
          label: "Taints",
          width: 170,
          value: (object) => nodeTaints(object).map((taint) => taint.text).join(", "),
          cell: (object) => <NodeTaintsCell object={object} />,
          filterValue: (object) => nodeTaints(object).map((taint) => taint.effect).join(",") || "none",
        },
        {
          key: "version",
          label: "Version",
          width: 120,
          sortable: true,
          value: (object) => object.status?.nodeInfo?.kubeletVersion ?? "",
          cell: (object) => <Mono>{object.status?.nodeInfo?.kubeletVersion ?? "–"}</Mono>,
          filterValue: (object) => object.status?.nodeInfo?.kubeletVersion,
        },
        {
          key: "os",
          label: "OS",
          width: 100,
          defaultHidden: true,
          value: (object) => object.status?.nodeInfo?.osImage ?? "",
          cell: (object) => <TextCell>{object.status?.nodeInfo?.osImage ?? "–"}</TextCell>,
        },
      );
      break;
    }
    case "namespace": {
      base.push(
        statusColumn("Namespace", 130),
        {
          key: "labels",
          label: "Labels",
          width: 240,
          defaultHidden: true,
          value: (object) => Object.keys(object.metadata?.labels ?? {}).length,
          cell: (object) => <TextCell>{Object.keys(object.metadata?.labels ?? {}).length || "–"}</TextCell>,
        },
      );
      break;
    }
    case "event": {
      base.push(
        statusColumn("Event", 100),
        {
          key: "reason",
          label: "Reason",
          width: 200,
          sortable: true,
          value: (object) => eventFacts(object).reason,
          cell: (object) => <TextCell>{eventFacts(object).reason || "–"}</TextCell>,
          filterValue: (object) => eventFacts(object).reason,
        },
        {
          key: "object",
          label: "Object",
          width: 240,
          value: (object) => {
            const regarding = eventFacts(object).regarding;
            return regarding.name ? `${regarding.kind}/${regarding.name}` : "";
          },
          cell: (object) => {
            const regarding = eventFacts(object).regarding;
            return (
              <TextCell>
                {regarding.name ? `${regarding.kind}/${regarding.name}` : "–"}
              </TextCell>
            );
          },
          filterValue: (object) => eventFacts(object).regarding.kind,
        },
        {
          key: "message",
          label: "Message",
          width: 420,
          value: (object) => eventFacts(object).message,
          cell: (object) => {
            const message = eventFacts(object).message;
            return <TextCell title={message}>{message || "–"}</TextCell>;
          },
        },
        {
          key: "count",
          label: "Count",
          width: 72,
          align: "right",
          sortable: true,
          value: (object) => eventFacts(object).count,
          cell: (object) => <Mono>{eventFacts(object).count}</Mono>,
        },
        {
          key: "lastSeen",
          label: "Last seen",
          width: 120,
          sortable: true,
          value: (object) => eventFacts(object).timestamp ?? "",
          cell: (object) => (
            <span className="text-xs text-theme-text-tertiary">
              {formatRelativeTime(eventFacts(object).timestamp)}
            </span>
          ),
        },
      );
      break;
    }
    case "persistentvolumeclaim": {
      base.push(
        statusColumn("PersistentVolumeClaim", 112),
        {
          key: "pods",
          label: "Pods",
          width: 220,
          value: (object, context) =>
            (context?.claimPods?.get(`${object.metadata?.namespace}/${object.metadata?.name}`) ?? []).join(","),
          cell: (object, context) => {
            const names = context.claimPods?.get(`${object.metadata?.namespace}/${object.metadata?.name}`) ?? [];
            if (names.length === 0) return <TextCell>–</TextCell>;
            return (
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                {names.slice(0, 3).map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="truncate text-left text-accent-text hover:underline"
                    title={`Open pod ${name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      context.onOpenRef?.({ kind: "Pod", namespace: object.metadata?.namespace, name });
                    }}
                  >
                    {name}
                  </button>
                ))}
                {names.length > 3 ? (
                  <span className="text-[length:var(--type-meta)] text-theme-text-disabled">+{names.length - 3}</span>
                ) : null}
              </div>
            );
          },
          filterValue: (object, context) =>
            (context?.claimPods?.get(`${object.metadata?.namespace}/${object.metadata?.name}`) ?? []).join(","),
        },
        {
          key: "volume",
          label: "Volume",
          width: 200,
          value: (object) => object.spec?.volumeName ?? "",
          cell: (object, context) =>
            object.spec?.volumeName ? (
              <button
                type="button"
                className="truncate text-left font-mono text-accent-text hover:underline"
                title={`Open PersistentVolume ${object.spec.volumeName}`}
                onClick={(event) => {
                  event.stopPropagation();
                  context.onOpenRef?.({ kind: "PersistentVolume", name: object.spec.volumeName });
                }}
              >
                {object.spec.volumeName}
              </button>
            ) : (
              <Mono>–</Mono>
            ),
          filterValue: (object) => object.spec?.volumeName,
        },
        {
          key: "capacity",
          label: "Capacity",
          width: 100,
          align: "right",
          sortable: true,
          value: (object) => parseMemory(object.status?.capacity?.storage) ?? 0,
          cell: (object) => <Mono>{object.status?.capacity?.storage ?? "–"}</Mono>,
        },
        {
          key: "accessModes",
          label: "Access modes",
          width: 130,
          value: (object) => (object.spec?.accessModes ?? []).join(", "),
          cell: (object) => <TextCell>{(object.spec?.accessModes ?? []).join(", ") || "–"}</TextCell>,
        },
        {
          key: "storageClass",
          label: "Storage class",
          width: 160,
          sortable: true,
          value: (object) => object.spec?.storageClassName ?? "",
          cell: (object, context) =>
            object.spec?.storageClassName ? (
              <button
                type="button"
                className="truncate text-left text-accent-text hover:underline"
                title={`Open StorageClass ${object.spec.storageClassName}`}
                onClick={(event) => {
                  event.stopPropagation();
                  context.onOpenRef?.({ kind: "StorageClass", name: object.spec.storageClassName });
                }}
              >
                {object.spec.storageClassName}
              </button>
            ) : (
              <TextCell>–</TextCell>
            ),
          filterValue: (object) => object.spec?.storageClassName,
        },
      );
      break;
    }
    case "persistentvolume": {
      base.push(
        statusColumn("PersistentVolume", 112),
        {
          key: "capacity",
          label: "Capacity",
          width: 100,
          align: "right",
          sortable: true,
          value: (object) => parseMemory(object.spec?.capacity?.storage) ?? 0,
          cell: (object) => <Mono>{object.spec?.capacity?.storage ?? "–"}</Mono>,
        },
        {
          key: "accessModes",
          label: "Access modes",
          width: 140,
          value: (object) => (object.spec?.accessModes ?? []).join(", "),
          cell: (object) => <TextCell>{(object.spec?.accessModes ?? []).join(", ") || "–"}</TextCell>,
        },
        {
          key: "reclaim",
          label: "Reclaim",
          width: 110,
          sortable: true,
          value: (object) => object.spec?.persistentVolumeReclaimPolicy ?? "",
          cell: (object) => <TextCell>{object.spec?.persistentVolumeReclaimPolicy ?? "–"}</TextCell>,
          filterValue: (object) => object.spec?.persistentVolumeReclaimPolicy,
        },
        {
          key: "claim",
          label: "Claim",
          width: 200,
          value: (object) => object.spec?.claimRef?.name ?? "",
          cell: (object) => <TextCell>{object.spec?.claimRef?.name ?? "–"}</TextCell>,
        },
        {
          key: "storageClass",
          label: "Storage class",
          width: 160,
          sortable: true,
          value: (object) => object.spec?.storageClassName ?? "",
          cell: (object, context) =>
            object.spec?.storageClassName ? (
              <button
                type="button"
                className="truncate text-left text-accent-text hover:underline"
                title={`Open StorageClass ${object.spec.storageClassName}`}
                onClick={(event) => {
                  event.stopPropagation();
                  context.onOpenRef?.({ kind: "StorageClass", name: object.spec.storageClassName });
                }}
              >
                {object.spec.storageClassName}
              </button>
            ) : (
              <TextCell>–</TextCell>
            ),
          filterValue: (object) => object.spec?.storageClassName,
        },
      );
      break;
    }
    case "storageclass": {
      base.push(
        {
          key: "provisioner",
          label: "Provisioner",
          width: 260,
          sortable: true,
          value: (object) => object.provisioner ?? "",
          cell: (object) => <TextCell>{object.provisioner ?? "–"}</TextCell>,
          filterValue: (object) => object.provisioner,
        },
        {
          key: "reclaim",
          label: "Reclaim",
          width: 110,
          value: (object) => object.reclaimPolicy ?? "Delete",
          cell: (object) => <TextCell>{object.reclaimPolicy ?? "Delete"}</TextCell>,
        },
        {
          key: "binding",
          label: "Volume binding",
          width: 150,
          value: (object) => object.volumeBindingMode ?? "Immediate",
          cell: (object) => <TextCell>{object.volumeBindingMode ?? "Immediate"}</TextCell>,
        },
        {
          key: "default",
          label: "Default",
          width: 90,
          value: (object) =>
            object.metadata?.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true" ? "Yes" : "",
          cell: (object) =>
            object.metadata?.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true" ? (
              <span className="badge status-neutral">default</span>
            ) : (
              <span className="text-sm text-theme-text-tertiary">–</span>
            ),
        },
      );
      break;
    }
    case "serviceaccount": {
      base.push(
        {
          key: "automount",
          label: "Automount",
          width: 124,
          tooltip:
            "Default automatic API-token mounting for pods using this ServiceAccount. A pod can override this setting.",
          value: (object) => (object.automountServiceAccountToken === false ? "No" : "Yes"),
          cell: (object) => {
            const off = object.automountServiceAccountToken === false;
            return (
              <span className={cn("badge-sm", off ? "status-healthy" : "status-degraded")}>
                {off ? "No" : "Yes"}
              </span>
            );
          },
          filterValue: (object) => (object.automountServiceAccountToken === false ? "No" : "Yes"),
        },
        {
          key: "secrets",
          label: "Secrets",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Number(object.secrets?.length ?? 0),
          cell: (object) => <Mono>{object.secrets?.length ?? 0}</Mono>,
        },
      );
      break;
    }
    case "role":
    case "clusterrole": {
      base.push(
        {
          key: "rules",
          label: "Rules",
          width: 88,
          align: "right",
          sortable: true,
          value: (object) => Number(object.rules?.length ?? 0),
          cell: (object) => <Mono>{object.rules?.length ?? 0}</Mono>,
        },
        {
          key: "resources",
          label: "Resources",
          width: 320,
          defaultHidden: true,
          value: (object) =>
            [...new Set((object.rules ?? []).flatMap((rule: any) => rule.resources ?? []))].join(", "),
          cell: (object) => (
            <TextCell>
              {[...new Set((object.rules ?? []).flatMap((rule: any) => rule.resources ?? []))].join(", ") || "–"}
            </TextCell>
          ),
        },
      );
      break;
    }
    case "rolebinding":
    case "clusterrolebinding": {
      base.push(
        {
          key: "role",
          label: "Role",
          width: 240,
          value: (object) => object.roleRef?.name ?? "",
          cell: (object) => <RoleRefCell object={object} />,
          filterValue: (object) => object.roleRef?.name,
        },
        {
          key: "subjects",
          label: "Subjects",
          width: 260,
          value: (object) => (object.subjects ?? []).map((subject: any) => subject.name).join(", "),
          cell: (object) => <SubjectsCell object={object} />,
          filterValue: (object) => (object.subjects ?? []).map((subject: any) => subject.name).join(", "),
        },
      );
      break;
    }
    case "horizontalpodautoscaler": {
      base.push(
        statusColumn("HorizontalPodAutoscaler", 130),
        {
          key: "reference",
          label: "Reference",
          width: 240,
          value: (object) =>
            object.spec?.scaleTargetRef ? `${object.spec.scaleTargetRef.kind}/${object.spec.scaleTargetRef.name}` : "",
          cell: (object) => (
            <TextCell>
              {object.spec?.scaleTargetRef
                ? `${object.spec.scaleTargetRef.kind}/${object.spec.scaleTargetRef.name}`
                : "–"}
            </TextCell>
          ),
        },
        {
          key: "replicas",
          label: "Replicas",
          width: 120,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.currentReplicas ?? 0),
          cell: (object) => (
            <span className="mono-nums text-theme-text-secondary">
              {object.status?.currentReplicas ?? 0} / {object.status?.desiredReplicas ?? 0}
            </span>
          ),
        },
        {
          key: "range",
          label: "Min / Max",
          width: 110,
          align: "right",
          value: (object) => Number(object.spec?.minReplicas ?? 1),
          cell: (object) => (
            <Mono>
              {object.spec?.minReplicas ?? 1} / {object.spec?.maxReplicas ?? "–"}
            </Mono>
          ),
        },
      );
      break;
    }
    case "poddisruptionbudget": {
      base.push(
        statusColumn("PodDisruptionBudget", 190),
        {
          key: "budget",
          label: "Budget",
          width: 170,
          value: (object) =>
            object.spec?.minAvailable
              ? `min ${object.spec.minAvailable}`
              : `max unavailable ${object.spec?.maxUnavailable ?? "–"}`,
          cell: (object) => (
            <TextCell>
              {object.spec?.minAvailable
                ? `min available ${object.spec.minAvailable}`
                : `max unavailable ${object.spec?.maxUnavailable ?? "–"}`}
            </TextCell>
          ),
        },
        {
          key: "healthy",
          label: "Healthy",
          width: 90,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.currentHealthy ?? 0),
          cell: (object) => <Mono>{object.status?.currentHealthy ?? 0}</Mono>,
        },
        {
          key: "disruptions",
          label: "Allowed",
          width: 90,
          align: "right",
          sortable: true,
          value: (object) => Number(object.status?.disruptionsAllowed ?? 0),
          cell: (object) => <Mono>{object.status?.disruptionsAllowed ?? 0}</Mono>,
        },
      );
      break;
    }
    case "customresourcedefinition": {
      base.push(
        {
          key: "kind",
          label: "Kind",
          width: 190,
          sortable: true,
          tooltip: "The kind this definition creates",
          value: (object) => object.spec?.names?.kind ?? "",
          cell: (object) => <TextCell>{object.spec?.names?.kind ?? "–"}</TextCell>,
          filterValue: (object) => object.spec?.names?.kind,
        },
        {
          key: "group",
          label: "Group",
          width: 220,
          sortable: true,
          value: (object) => object.spec?.group ?? "",
          cell: (object) => <TextCell>{object.spec?.group ?? "–"}</TextCell>,
          filterValue: (object) => object.spec?.group,
        },
        {
          key: "scope",
          label: "Scope",
          width: 110,
          value: (object) => object.spec?.scope ?? "",
          cell: (object) => <TextCell>{object.spec?.scope ?? "–"}</TextCell>,
        },
        {
          key: "versions",
          label: "Versions",
          width: 200,
          value: (object) =>
            (object.spec?.versions ?? []).map((version: any) => `${version.name}${version.storage ? " (s)" : ""}`).join(", "),
          cell: (object) => (
            <TextCell>
              {(object.spec?.versions ?? []).map((version: any) => version.name).join(", ") || "–"}
            </TextCell>
          ),
        },
        statusColumn("CustomResourceDefinition", 168),
      );
      break;
    }
    case "helmrelease": {
      base.push(
        {
          key: "status",
          label: "Status",
          width: 148,
          sortable: true,
          value: (object) => String(object.status?.phase ?? "unknown"),
          cell: (object) => <HelmStatusCell object={object} />,
          filterValue: (object) => String(object.status?.phase ?? "unknown"),
        },
        {
          key: "chart",
          label: "Chart",
          width: 240,
          sortable: true,
          value: (object) => String(object.spec?.chart ?? ""),
          cell: (object) => <TextCell>{String(object.spec?.chart ?? "–")}</TextCell>,
          filterValue: (object) => String(object.spec?.chartName ?? ""),
        },
        {
          key: "revision",
          label: "Revision",
          width: 96,
          align: "right",
          sortable: true,
          value: (object) => Number(object.spec?.revision ?? 1),
          cell: (object) => <Mono>{String(object.spec?.revision ?? 1)}</Mono>,
        },
        {
          key: "appVersion",
          label: "App version",
          width: 128,
          sortable: true,
          value: (object) => String(object.spec?.appVersion ?? ""),
          cell: (object) => <TextCell>{String(object.spec?.appVersion || "–")}</TextCell>,
          filterValue: (object) => String(object.spec?.appVersion ?? "") || undefined,
        },
      );
      break;
    }
    default: {
      base.push(statusColumn(kind, 180));
      for (const printer of resource.printerColumns ?? []) {
        if ((printer.priority ?? 0) > 0) continue;
        // CAPI-style CRDs declare their own Age column; the table already has a
        // generic one, so showing both would duplicate the header.
        if (printer.name.trim().toLowerCase() === "age") continue;
        if (printer.jsonPath === ".metadata.creationTimestamp") continue;
        base.push({
          key: `printer:${printer.name}`,
          label: printer.name,
          width: 70,
          sortable: true,
          value: (object) => printerValue(object, printer.jsonPath, printer.type),
          cell: (object) => {
            const value = printerValue(object, printer.jsonPath, printer.type);
            if (printer.type === "date" && typeof value === "string" && value) {
              return <AgeCell object={{ ...object, metadata: { ...object.metadata, creationTimestamp: value } }} />;
            }
            return <TextCell>{value ?? "–"}</TextCell>;
          },
          filterValue: (object) => {
            const value = printerValue(object, printer.jsonPath, printer.type);
            return value === undefined ? undefined : String(value);
          },
        });
      }
      break;
    }
  }

  // User-defined label/annotation columns belong to this exact kind and are
  // shared across clusters (settings.customColumns, keyed by apiVersion+kind).
  for (const custom of customColumns) {
    if (custom.apiVersion !== resource.apiVersion || custom.kind !== resource.kind) continue;
    base.push(customColumnDef(custom));
  }

  if (showNamespace && resource.namespaced) columns.push(namespaceColumn);
  if (builtinKind && WARNING_KINDS.has(kind)) base.push(warningsColumn());
  // Radar's default tail: Status immediately before Age. Saved column orders
  // (`settings.tableColumnOrder`) are applied afterwards, so a user who moved
  // columns keeps their arrangement.
  const statusColumns = base.filter((column) => column.key === "status");
  const rest = base.filter((column) => column.key !== "status" && column.key !== "age");
  columns.push(...rest, ...statusColumns, ageColumn);
  return columns;
}

export function nodeRoles(node: AnyObject): string[] {
  const labels = (node.metadata?.labels ?? {}) as Record<string, string>;
  return Object.keys(labels)
    .filter((key) => key.startsWith("node-role.kubernetes.io/"))
    .map((key) => key.replace("node-role.kubernetes.io/", ""))
    .filter(Boolean);
}

/** Pressure/network conditions that are only a problem while they are True. */
const NODE_PRESSURE_CONDITIONS = ["DiskPressure", "MemoryPressure", "PIDPressure", "NetworkUnavailable"];

/**
 * Radar's node conditions: genuine problems only — a cordoned node is an
 * intentional operator action and is surfaced by the Status badge instead.
 */
export function nodeConditionSummary(node: AnyObject): { healthy: boolean; problems: string[]; text: string } {
  const conditions = (node.status?.conditions ?? []) as Array<Record<string, any>>;
  const problems: string[] = [];
  let readiness = "Unknown";
  for (const condition of conditions) {
    if (condition.type === "Ready") {
      readiness = condition.status === "True" ? "Ready" : condition.status === "False" ? "NotReady" : "Unknown";
      if (condition.status !== "True") {
        problems.push(`Node is ${readiness}${condition.message ? `: ${condition.message}` : ""}`);
      }
    }
    if (condition.status === "True" && NODE_PRESSURE_CONDITIONS.includes(condition.type)) {
      const label =
        condition.type === "DiskPressure"
          ? "Disk pressure"
          : condition.type === "MemoryPressure"
            ? "Memory pressure"
            : condition.type === "PIDPressure"
              ? "PID pressure"
              : "Network unavailable";
      problems.push(`${label}${condition.message ? `: ${condition.message}` : ""}`);
    }
  }
  const healthy = problems.length === 0 && readiness === "Ready";
  return { healthy, problems, text: healthy ? "Healthy" : problems.length ? problems.join(", ") : readiness };
}

export interface NodeTaint {
  /** `key=value:effect`, the form the table cell and its tooltip use. */
  text: string;
  effect: string;
  key: string;
  value?: string;
  /** RFC3339 add time, when the API reported it. */
  timeAdded?: string;
}

export function nodeTaints(node: AnyObject): NodeTaint[] {
  const taints = (node.spec?.taints ?? []) as Array<Record<string, any>>;
  return taints.map((taint) => ({
    text: `${taint.key ?? ""}${taint.value ? `=${taint.value}` : ""}:${taint.effect ?? "All"}`,
    effect: taint.effect ?? "All",
    key: String(taint.key ?? ""),
    value: taint.value === undefined || taint.value === null ? undefined : String(taint.value),
    timeAdded: taint.timeAdded ? String(taint.timeAdded) : undefined,
  }));
}

function NodeConditionsCell({ object }: { object: AnyObject }) {
  const summary = nodeConditionSummary(object);
  const text = summary.healthy
    ? "Healthy"
    : summary.problems.length > 0
      ? summary.problems.join(", ")
      : summary.text;
  return (
    <Tooltip
      content={<ConditionsTooltip conditions={(object.status?.conditions ?? []) as Array<Record<string, any>>} />}
      wrapperClassName="min-w-0 w-full"
    >
      <span
        className={cn(
          "block truncate text-sm",
          summary.healthy
            ? "text-status-success"
            : "text-status-warning",
        )}
      >
        {text}
      </span>
    </Tooltip>
  );
}

/**
 * Hover card for `status.conditions` of any resource: newest transition first,
 * each with state, reason/message and the time it last changed.
 */
export function ConditionsTooltip({
  conditions,
  total,
  showMessages = true,
}: {
  conditions: Array<Record<string, any>>;
  /** Total before the caller capped the list; adds a "see the rest" footer. */
  total?: number;
  /** Table status cards stay compact; Details keeps the full message. */
  showMessages?: boolean;
}) {
  if (conditions.length === 0) {
    return <div className="text-theme-text-tertiary">No conditions reported.</div>;
  }
  const sorted = [...conditions].sort((left, right) => {
    const l = new Date(left.lastTransitionTime ?? left.lastUpdateTime ?? 0).getTime();
    const r = new Date(right.lastTransitionTime ?? right.lastUpdateTime ?? 0).getTime();
    return r - l;
  });
  const hidden = Math.max(0, (total ?? conditions.length) - conditions.length);
  return (
    <div className="max-w-xs space-y-1.5">
      {sorted.map((condition, index) => {
        const state = String(condition.status ?? "Unknown");
        const tone = conditionToneFor(condition);
        const dot =
          tone === "error"
            ? "bg-status-error-fill"
            : tone === "warning"
              ? "bg-status-warning-fill"
              : tone === "success"
                ? "bg-status-success-fill"
                : "bg-theme-text-disabled";
        const timestamp = condition.lastTransitionTime ?? condition.lastUpdateTime;
        return (
          <div key={`${condition.type}-${index}`} className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
              <span className="min-w-0 truncate font-medium text-theme-text-primary">
                {condition.type}
              </span>
              <span className="shrink-0 text-theme-text-tertiary">{state}</span>
              {timestamp ? (
                <span className="ml-auto shrink-0 text-[length:var(--type-meta)] text-theme-text-disabled">
                  {formatRelativeTime(timestamp)}
                </span>
              ) : null}
            </div>
            {condition.reason || (showMessages && condition.message) ? (
              <div className="break-words pl-3 text-[length:var(--type-meta)] leading-snug text-theme-text-tertiary">
                {condition.reason ? (
                  <span className="text-theme-text-secondary">{clipTooltipText(String(condition.reason))}</span>
                ) : null}
                {showMessages && condition.reason && condition.message ? " · " : null}
                {showMessages && condition.message ? clipTooltipText(String(condition.message)) : null}
              </div>
            ) : null}
            {timestamp ? (
              <div className="pl-3 text-[length:var(--type-meta)] text-theme-text-disabled">
                {formatTimestamp(timestamp)}
              </div>
            ) : null}
          </div>
        );
      })}
      {hidden > 0 ? (
        <div className="border-t border-theme-border-subtle pt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
          +{hidden} more — open the resource to see all conditions.
        </div>
      ) : null}
    </div>
  );
}

function taintEffectDot(effect: string): string {
  if (effect === "NoExecute") return "bg-status-error-fill";
  if (effect === "NoSchedule") return "bg-status-warning-fill";
  return "bg-status-info-fill";
}

/** Hover card for a node's taints: colour dot + `key=value:effect`, wrapping. */
export function NodeTaintsTooltip({ taints }: { taints: NodeTaint[] }) {
  return (
    <div className="max-w-xs space-y-1">
      {taints.map((taint, index) => (
        <div
          key={`${taint.text}-${index}`}
          className="flex items-start gap-1.5 font-mono text-[length:var(--type-meta)] leading-snug"
        >
          <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${taintEffectDot(taint.effect)}`} />
          <span className="min-w-0 break-all text-theme-text-secondary">{taint.text}</span>
        </div>
      ))}
    </div>
  );
}

function NodeTaintsCell({ object }: { object: AnyObject }) {
  const taints = nodeTaints(object);
  if (taints.length === 0) return <span className="text-sm text-theme-text-secondary">&lt;none&gt;</span>;
  return (
    <Tooltip content={<NodeTaintsTooltip taints={taints} />} wrapperClassName="min-w-0">
      <span className="text-sm text-status-warning">
        {taints.length} taint{taints.length === 1 ? "" : "s"}
      </span>
    </Tooltip>
  );
}

function printerValue(object: AnyObject, jsonPath: string | undefined, type: string): string | number | undefined {
  if (!jsonPath) return undefined;
  const current = readJsonPath(object, jsonPath);
  if (current === undefined || current === null) return undefined;
  if (type === "integer" || type === "number") {
    const number = Number(current);
    return Number.isNaN(number) ? String(current) : number;
  }
  if (typeof current === "object") return JSON.stringify(current);
  return String(current);
}

const NUMERIC_COLLATOR = new Intl.Collator(undefined, { numeric: true });

export function sortObjects(
  objects: AnyObject[],
  column: ColumnDef | undefined,
  direction: "asc" | "desc",
  context?: CellContext,
): AnyObject[] {
  if (!column?.value) return objects;
  const factor = direction === "asc" ? 1 : -1;
  // A12: evaluate each row's sort value once — calling `column.value` inside
  // the comparator cost O(n log n) value evaluations per re-sort.
  const value = column.value;
  const decorated = objects.map((object) => ({ object, key: value(object, context) }));
  decorated.sort((a, b) => {
    if (typeof a.key === "number" && typeof b.key === "number") return (a.key - b.key) * factor;
    return NUMERIC_COLLATOR.compare(String(a.key ?? ""), String(b.key ?? "")) * factor;
  });
  return decorated.map((entry) => entry.object);
}

export function formatColumnWidth(column: ColumnDef, override?: number): string {
  if (override) return `${override}px`;
  // First open of a kind: the flexible Name column may take at most half of
  // the table. Resizing stores an explicit pixel width per kind tab.
  if (column.flex) return "minmax(220px, 50%)";
  return `${column.width ?? 140}px`;
}

