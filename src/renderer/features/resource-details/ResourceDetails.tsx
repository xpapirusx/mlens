import { useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  Ban,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileCode,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  Pause,
  Pencil,
  Play,
  Plug,
  RotateCcw,
  RotateCw,
  Scale,
  ScrollText,
  Server,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react";
import type { ApiResourceInfo, KubeObject, ResourceKey } from "@shared/types";
import { useCatalogStore } from "../../stores/catalog-store";
import { useSessionStore, sameRef, type DetailTab } from "../../stores/session-store";
import { getKindIcon, kindColor, kindLabel } from "../../lib/icons";
import { resourceStatus, toneClass } from "../../lib/status";
import { ConditionsTooltip } from "../../lib/columns";
import { Tooltip } from "../../design-system/components/Tooltip";
import { formatAge } from "../../lib/format";
import { cn } from "../../lib/cn";
import { Spinner } from "../../design-system/components/Spinner";
import { InlineError } from "../../design-system/components/EmptyState";
import { Button } from "../../design-system/components/Button";
import { ErrorBoundary } from "../../design-system/components/ErrorBoundary";
import { ConfirmActionDialog, ScaleDialog } from "../resource-browser/ResourceDialogs";
import { StartPortForwardDialog } from "../port-forward/PortForwardDialog";
import { ExecDialog } from "../terminal/ExecDialog";
import { EditDataDialog } from "./EditDataDialog";
import { SetImageDialog } from "./SetImageDialog";
import { NodeDrainDialog } from "./NodeDrainDialog";
import { NodeDebugDialog } from "./NodeDebugDialog";
import { Tabs } from "../../design-system/components/Tabs";
import { toast } from "../../design-system/components/Toast";
import { api, call, errorText } from "../../lib/api";
import {
  findReplicaScaler,
  isDeploymentPaused,
  isSuspended,
  restartWorkload,
  scaleWorkload,
  setWorkloadPaused,
  setWorkloadSuspended,
  triggerCronJob,
  workloadCapabilities,
} from "../../lib/workload-actions";
import { useEvents, useRelatedResources, useResourceObject } from "./useDetailsData";
import { OverviewTab } from "./OverviewTab";
import { DetailsTab } from "./DetailsTab";
import { YamlTab } from "./YamlTab";
import { EventsTab } from "./EventsTab";
import { RelatedTab } from "./RelatedTab";
import { LogsTab } from "./LogsTab";
import { MetricsTab } from "./MetricsTab";

/** Drawer header status badge: status text + conditions on hover. */
function DrawerStatus({ object, kind }: { object: KubeObject; kind?: string }) {
  const status = resourceStatus(object, kind);
  const conditions = (object.status?.conditions ?? []) as Array<Record<string, any>>;
  const badge = <span className={cn("badge-sm", toneClass(status.tone))}>{status.text}</span>;
  if (!status.detail && conditions.length === 0) return badge;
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
              <div className="pt-0.5 text-[calc(10px*var(--font-scale))] uppercase tracking-wide text-theme-text-disabled">
                Conditions
              </div>
              <ConditionsTooltip conditions={conditions} />
            </>
          ) : null}
        </div>
      }
    >
      {badge}
    </Tooltip>
  );
}

// Stable fallbacks: selector results must keep their identity (React #185).
const EMPTY_RESOURCES: ApiResourceInfo[] = [];
const EMPTY_TABS: ResourceKey[] = [];

export function ResourceDetails({
  clusterId,
  active,
  paneId,
  refKey,
  tab: activeTab,
  expanded,
  onToggleExpanded,
}: {
  clusterId: string;
  active: boolean;
  paneId: string;
  refKey: ResourceKey;
  tab: DetailTab;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  // Stable fallbacks: a fresh `[]` per notification re-renders while the
  // session is absent (React #185 pattern).
  const resources = useSessionStore((state) => state.sessions[clusterId]?.resources) ?? EMPTY_RESOURCES;
  const paneTabs =
    useSessionStore(
      (state) =>
        state.sessions[clusterId]?.editor.panes.find((pane) => pane.id === paneId)?.tabs,
    ) ?? EMPTY_TABS;
  const activateResource = useSessionStore((state) => state.activateResource);
  const setPaneTab = useSessionStore((state) => state.setPaneTab);
  const closePaneTab = useSessionStore((state) => state.closePaneTab);
  const minimizeDetails = useSessionStore((state) => state.minimizeDetails);
  const openInPane = useSessionStore((state) => state.openInPane);
  const openYamlTab = useSessionStore((state) => state.openYamlTab);
  const openLogsTab = useSessionStore((state) => state.openLogsTab);
  const settings = useCatalogStore((state) => state.settings);
  const yamlInDock = settings?.yamlInDock ?? true;
  const logsInDock = settings?.logsInDock ?? true;

  // Alias kept so the (large) drawer body keeps reading `details.ref`.
  const details = { ref: refKey };

  const refreshSeconds = settings?.refreshIntervalSeconds ?? 30;
  const data = useResourceObject(clusterId, refKey, Math.min(15, refreshSeconds || 15), active);
  const object = data.object;

  const resource: ApiResourceInfo | undefined = useMemo(
    () =>
      resources.find(
        (entry) => entry.apiVersion === refKey.apiVersion && entry.kind === refKey.kind,
      ),
    [resources, refKey],
  );

  const isHelmRelease = refKey.kind === "HelmRelease" && refKey.apiVersion === "helm.sh/v1";
  const requestedTab: DetailTab = activeTab;
  // A Helm release only has the Overview surface — values and manifests live
  // there, and the other tabs would query a kind the API server does not serve.
  const tab: DetailTab = isHelmRelease && requestedTab !== "overview" ? "overview" : requestedTab;
  const events = useEvents(clusterId, refKey, refreshSeconds, tab === "events");
  const related = useRelatedResources(clusterId, refKey, object, tab === "related");

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [forwardPort, setForwardPort] = useState<number | null>(null);
  const [editDataOpen, setEditDataOpen] = useState(false);
  const [scaleOpen, setScaleOpen] = useState(false);
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [setImageOpen, setSetImageOpen] = useState(false);
  const [drainOpen, setDrainOpen] = useState(false);
  const [cordonConfirm, setCordonConfirm] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [requestYamlEdit, setRequestYamlEdit] = useState(false);
  const [execOpen, setExecOpen] = useState(false);

  const switchResource = (delta: number) => {
    if (paneTabs.length < 2) return;
    const at = paneTabs.findIndex((tab) => sameRef(tab, refKey));
    if (at < 0) return;
    const next = paneTabs[(at + delta + paneTabs.length) % paneTabs.length];
    if (next) activateResource(clusterId, next);
  };

  const navigate = (kind: string, name: string, namespace?: string, apiVersion?: string) => {
    if (!kind || !name) return;
    const lower = kind.toLowerCase();    const target = resources.find(
      (entry) => entry.kind.toLowerCase() === lower && (!apiVersion || entry.apiVersion === apiVersion),
    );
    const chosenApiVersion = apiVersion ?? target?.apiVersion;
    if (!chosenApiVersion) {
      toast.error("Cannot open related resource", `${kind} has no apiVersion in the relationship data.`);
      return;
    }
    const isNamespaced = target ? target.namespaced : Boolean(namespace);
    openInPane(clusterId, paneId, {
      clusterId,
      apiVersion: chosenApiVersion,
      kind: target?.kind ?? kind,
      namespace: isNamespaced ? (namespace ?? object?.metadata?.namespace) : undefined,
      name,
    });
  };

  const openShell = () => {
    if (!object?.metadata?.namespace || !object.metadata.name) return;
    setExecOpen(true);
  };

  const quickPortForward = async (port: number) => {
    if (!details.ref.namespace) return;
    try {
      const info = await call(
        api.portForward.start({
          clusterId,
          namespace: details.ref.namespace,
          pod: details.ref.name,
          remotePort: port,
          localPort: 0,
        }),
      );
      toast.success(
        `Forwarding localhost:${info.localPort} → ${details.ref.name}:${port}`,
        "Manage it in the Port forwards panel (Plug in the top bar).",
      );
      if (settings?.portForwardOpenBrowser ?? true) {
        void api.app.openExternal(`http://127.0.0.1:${info.localPort}`);
      }
    } catch (error) {
      toast.error("Cannot start port forward", errorText(error));
    }
  };

  const deleteResource = async () => {
    if (!object) return;
    setDeleting(true);
    try {
      await call(
        api.resources.delete({
          clusterId,
          apiVersion: details.ref.apiVersion,
          kind: details.ref.kind,
          namespace: details.ref.namespace,
          name: details.ref.name,
          propagationPolicy: "Background",
        }),
      );
      toast.success(`${details.ref.kind} deleted`, details.ref.name);
      setConfirmDelete(false);
      closePaneTab(clusterId, paneId, refKey);
    } catch (error) {
      toast.error("Delete failed", errorText(error));
    } finally {
      setDeleting(false);
    }
  };

  const Icon = getKindIcon(details.ref.kind, resource?.group);
  // A CRD can be served under a built-in kind name (`metalmonk…/Node`); it must
  // not inherit Pod/Node tabs, Logs or metrics.
  const isCustom = resource?.isCrd === true;
  const isPod = !isCustom && details.ref.kind === "Pod";
  const isNode = !isCustom && details.ref.kind === "Node";
  const caps = workloadCapabilities(details.ref.kind, details.ref.apiVersion);
  const fullHeightTab = tab === "yaml" || tab === "logs";

  const actionTarget = () => ({
    clusterId,
    apiVersion: details.ref.apiVersion,
    kind: details.ref.kind,
    namespace: details.ref.namespace,
    name: details.ref.name,
  });

  const openScaleDialog = async () => {
    const scaler = await findReplicaScaler(
      clusterId,
      details.ref.namespace,
      details.ref.kind,
      details.ref.name,
    );
    if (scaler) {
      toast.error(
        "Replicas are controlled by an autoscaler",
        `${scaler.kind}/${scaler.name} manages this workload; change the scaler instead.`,
      );
      return;
    }
    setScaleOpen(true);
  };

  const applyScale = async (replicas: number) => {
    setActionBusy("scale");
    try {
      await scaleWorkload(actionTarget(), replicas);
      toast.success("Scaled", `${details.ref.name} → ${replicas} replicas`);
      setScaleOpen(false);
      await data.refresh();
    } catch (error) {
      toast.error("Scale failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  const applyRestart = async () => {
    setActionBusy("restart");
    try {
      await restartWorkload(actionTarget());
      toast.success("Rollout restarted", details.ref.name);
      setRestartConfirm(false);
      await data.refresh();
    } catch (error) {
      toast.error("Restart failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  const togglePause = async () => {
    if (!object) return;
    const paused = isDeploymentPaused(object);
    setActionBusy("pause");
    try {
      await setWorkloadPaused(actionTarget(), !paused);
      toast.success(paused ? "Rollout resumed" : "Rollout paused", details.ref.name);
      await data.refresh();
    } catch (error) {
      toast.error(paused ? "Resume failed" : "Pause failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  const toggleSuspend = async () => {
    if (!object) return;
    const suspended = isSuspended(object);
    setActionBusy("suspend");
    try {
      await setWorkloadSuspended(actionTarget(), !suspended);
      toast.success(suspended ? "Resource resumed" : "Resource suspended", details.ref.name);
      await data.refresh();
    } catch (error) {
      toast.error(suspended ? "Resume failed" : "Suspend failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  const trigger = async () => {
    if (!object) return;
    setActionBusy("trigger");
    try {
      const name = await triggerCronJob(clusterId, object);
      toast.success("CronJob triggered", `Created Job ${name}`);
      await data.refresh();
    } catch (error) {
      toast.error("Trigger failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  const toggleCordon = async () => {
    if (!object) return;
    const cordoned = object.spec?.unschedulable === true;
    setActionBusy("cordon");
    try {
      await call(
        api.resources.patch({
          clusterId,
          apiVersion: details.ref.apiVersion,
          kind: details.ref.kind,
          namespace: details.ref.namespace,
          name: details.ref.name,
          patch: { spec: { unschedulable: !cordoned } },
        }),
      );
      toast.success(cordoned ? "Node uncordoned" : "Node cordoned", details.ref.name);
      await data.refresh();
    } catch (error) {
      toast.error(cordoned ? "Uncordon failed" : "Cordon failed", errorText(error));
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-theme-surface"
      aria-label="Resource details"
    >
      <div className="shrink-0 border-b border-theme-border">
        <div className="flex items-center gap-1.5 px-3 pt-2.5">
          <span className={cn("kind-outline", kindColor(details.ref.kind))}>
            <Icon className="h-3.5 w-3.5" />
            {kindLabel(details.ref.kind, resource?.plural)}
          </span>
          {object ? <DrawerStatus object={object} kind={details.ref.kind} /> : null}
          {object?.metadata?.deletionTimestamp ? (
            <span className="badge-sm status-degraded">Terminating</span>
          ) : null}
          <span className="ml-1 font-mono text-[calc(10px*var(--font-scale))] text-theme-text-disabled">{details.ref.apiVersion}</span>

          <div className="ml-auto flex items-center gap-0.5">
            <button
              type="button"
              className="shell-icon-button h-[34px] w-[34px] disabled:opacity-30"
              onClick={() => switchResource(-1)}
              disabled={paneTabs.length < 2}
              title="Previous open resource"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              className="shell-icon-button h-[34px] w-[34px] disabled:opacity-30"
              onClick={() => switchResource(1)}
              disabled={paneTabs.length < 2}
              title="Next open resource"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <DetailIcon
              icon={<RotateCw />}
              title="Reload data"
              disabled={data.loading}
              onClick={() => void data.refresh()}
            />
            <button
              type="button"
              className="shell-icon-button h-[34px] w-[34px]"
              onClick={() => {
                if (yamlInDock) {
                  openYamlTab(clusterId, refKey, true);
                  return;
                }
                setPaneTab(clusterId, paneId, "yaml");
                setRequestYamlEdit(true);
              }}
              title="Edit YAML"
            >
              <Pencil className="h-5 w-5" />
            </button>
            {isHelmRelease ? null : (
              <DetailIcon
                icon={<Trash2 />}
                title="Delete resource"
                danger
                onClick={() => setConfirmDelete(true)}
              />
            )}
            <div className="ml-1 flex items-center gap-0.5 rounded-md border border-theme-border bg-theme-base/40 p-0.5">
              <button
                type="button"
                className="shell-icon-button h-[34px] w-[34px]"
                onClick={onToggleExpanded}
                title={expanded ? "Restore editor area" : "Expand editor area"}
              >
                {expanded ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
              </button>
              <button
                type="button"
                className="shell-icon-button h-[34px] w-[34px]"
                onClick={() => minimizeDetails(clusterId)}
                title="Minimize the editor area (open tabs stay) — ⌘⇧B"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
              <button
                type="button"
                className="shell-icon-button h-[34px] w-[34px]"
                onClick={() => closePaneTab(clusterId, paneId, refKey)}
                title="Close tab"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 px-3 pb-2 pt-1">
          <h2 className="min-w-0 truncate text-[calc(16px*var(--font-scale))] font-semibold text-theme-text-primary" title={details.ref.name}>
            {details.ref.name}
          </h2>
          <button
            type="button"
            title="Copy name"
            className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
            onClick={() => void navigator.clipboard.writeText(details.ref.name)}
          >
            <Copy className="h-3 w-3" />
          </button>
          {details.ref.namespace ? (
            <span className="shrink-0 rounded bg-theme-elevated px-1.5 py-0.5 font-mono text-[calc(10px*var(--font-scale))] text-theme-text-tertiary">
              {details.ref.namespace}
            </span>
          ) : null}
          {object ? (
            <span className="ml-auto shrink-0 text-[calc(10px*var(--font-scale))] text-theme-text-disabled">
              {formatAge(object.metadata?.creationTimestamp)} old
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1 px-3 pb-1.5">
          {isPod ? (
            <>
              <DetailAction
                icon={<ScrollText />}
                label="Logs"
                onClick={() =>
                  logsInDock ? openLogsTab(clusterId, refKey) : setPaneTab(clusterId, paneId, "logs")
                }
              />
              <DetailAction icon={<SquareTerminal />} label="Exec" onClick={() => void openShell()} />
              <DetailAction icon={<Plug />} label="Forward" onClick={() => setForwardPort(8080)} />
            </>
          ) : null}

          {caps.scalable ? (
            <DetailAction
              icon={<Scale />}
              label="Scale"
              busy={actionBusy === "scale"}
              onClick={() => void openScaleDialog()}
            />
          ) : null}

          {caps.restartable ? (
            <DetailAction
              icon={<RotateCcw />}
              label="Restart"
              busy={actionBusy === "restart"}
              onClick={() => {
                if (isDeploymentPaused(object)) {
                  toast.error("Rollout is paused", "Resume the rollout before restarting it.");
                  return;
                }
                setRestartConfirm(true);
              }}
            />
          ) : null}

          {caps.pausable ? (
            <DetailAction
              icon={isDeploymentPaused(object) ? <Play /> : <Pause />}
              label={isDeploymentPaused(object) ? "Resume rollout" : "Pause rollout"}
              busy={actionBusy === "pause"}
              onClick={() => void togglePause()}
            />
          ) : null}

          {caps.suspendable ? (
            <DetailAction
              icon={isSuspended(object) ? <Play /> : <Pause />}
              label={isSuspended(object) ? "Resume" : "Suspend"}
              busy={actionBusy === "suspend"}
              onClick={() => void toggleSuspend()}
            />
          ) : null}

          {caps.imageEditable ? (
            <DetailAction icon={<Box />} label="Set image" onClick={() => setSetImageOpen(true)} />
          ) : null}

          {caps.triggerable ? (
            <DetailAction
              icon={<Play />}
              label="Trigger"
              busy={actionBusy === "trigger"}
              onClick={() => void trigger()}
            />
          ) : null}

          {isNode ? (
            <DetailAction
              icon={<Ban />}
              label={object?.spec?.unschedulable ? "Uncordon" : "Cordon"}
              busy={actionBusy === "cordon"}
              onClick={() => setCordonConfirm(true)}
            />
          ) : null}

          {isNode ? (
            <DetailAction
              icon={<Server />}
              label="Drain"
              busy={actionBusy === "drain"}
              onClick={() => setDrainOpen(true)}
            />
          ) : null}

          {isNode ? (
            <DetailAction
              icon={<SquareTerminal />}
              label="Debug shell"
              onClick={() => setDebugOpen(true)}
            />
          ) : null}
        </div>

        <div className="px-1.5">
          <Tabs<DetailTab>
            className="w-fit rounded-lg border border-theme-border bg-theme-base p-0.5"
            value={tab}
            onChange={(next) => {
              if (next === "yaml" && yamlInDock) {
                openYamlTab(clusterId, refKey, false);
                return;
              }
              setPaneTab(clusterId, paneId, next);
            }}
            tabs={((isHelmRelease ? [
              { id: "overview", label: "Overview", icon: <Layers /> },
            ] : [
              { id: "overview", label: "Overview", icon: <Layers /> },
              { id: "details", label: "Details", icon: <FileText /> },
              {
                id: "events",
                label: "Events",
                icon: <Activity />,
                badge: events.events.length ? (
                  <span className="rounded bg-theme-elevated px-1 font-mono text-[calc(9px*var(--font-scale))] text-theme-text-tertiary">
                    {events.events.length}
                  </span>
                ) : null,
              },
              {
                id: "related",
                label: "Related",
                icon: <Network />,
                badge: related.groups.length ? (
                  <span className="rounded bg-theme-elevated px-1 font-mono text-[calc(9px*var(--font-scale))] text-theme-text-tertiary">
                    {related.groups.reduce((sum, group) => sum + group.items.length, 0)}
                  </span>
                ) : null,
              },

              ...(isPod && !logsInDock
                ? [{ id: "logs" as const, label: "Logs", icon: <SquareTerminal /> }]
                : []),
              ...(isPod || isNode ? [{ id: "metrics" as const, label: "Metrics", icon: <Activity /> }] : []),
              { id: "yaml", label: "YAML", icon: <FileCode /> },
            ]) as Array<{ id: DetailTab; label: ReactNode; icon?: ReactNode; badge?: ReactNode }>).filter((entry) => !(yamlInDock && entry.id === "yaml"))}
          />
        </div>
      </div>

      <div className={cn("min-h-0 flex-1", fullHeightTab ? "overflow-hidden" : "overflow-y-auto")}>
        {!object ? (
          data.error ? (
            <div className="p-3">
              <InlineError
                title={`Cannot load ${details.ref.kind}`}
                message={data.error}
                action={
                  <Button size="sm" variant="secondary" onClick={() => void data.refresh()}>
                    Retry
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <Spinner label="Loading resource…" />
            </div>
          )
        ) : (
          <ErrorBoundary
            resetKey={`${details.ref.kind}|${details.ref.namespace ?? ""}|${details.ref.name}|${tab}`}
            title="This resource view failed to render"
          >
            {tab === "overview" ? (
              <OverviewTab
                object={object}
                resource={resource ?? fallbackResource(details.ref)}
                onNavigate={navigate}
                onPortForward={(port) => setForwardPort(port)}
                onQuickPortForward={(port) => void quickPortForward(port)}
                onEditData={() => setEditDataOpen(true)}
                onScale={() => void openScaleDialog()}
                onTogglePause={() => void togglePause()}
                onToggleSuspend={() => void toggleSuspend()}
                onToggleCordon={() => setCordonConfirm(true)}
                onRefresh={() => void data.refresh()}
                clusterId={clusterId}
              />
            ) : null}
            {tab === "details" ? (
              <DetailsTab
                object={object}
                clusterId={clusterId}
                onNavigate={navigate}
                onMetadataChanged={() => void data.refresh()}
              />
            ) : null}
            {tab === "yaml" ? (
              <YamlTab
                clusterId={clusterId}
                object={object}
                onApplied={() => void data.refresh()}
                startEditing={requestYamlEdit}
                onEditingStarted={() => setRequestYamlEdit(false)}
              />
            ) : null}
            {tab === "events" ? (
              <EventsTab events={events.events} loading={events.loading} error={events.error} />
            ) : null}
            {tab === "related" ? (
              <RelatedTab
                groups={related.groups}
                loading={related.loading}
                error={related.error}
                warnings={related.warnings}
                onNavigate={navigate}
              />
            ) : null}
            {tab === "logs" && isPod ? <LogsTab clusterId={clusterId} object={object} /> : null}
            {tab === "metrics" && (isPod || isNode) ? (
              <MetricsTab
                clusterId={clusterId}
                object={object}
                resources={resources}
              />
            ) : null}
          </ErrorBoundary>
        )}
      </div>

      <div className="flex h-6 shrink-0 items-center gap-2 border-t border-theme-border bg-theme-base px-3 text-[calc(10px*var(--font-scale))] text-theme-text-disabled">
        <ChevronLeft className="h-2.5 w-2.5" />
        <span className="font-mono">{resource?.plural ?? details.ref.kind}</span>
        <span className="ml-auto">{data.loading ? "Refreshing…" : "Live data"}</span>
      </div>

      <EditDataDialog
        open={editDataOpen}
        onClose={() => setEditDataOpen(false)}
        clusterId={clusterId}
        object={object}
        onSaved={() => void data.refresh()}
      />

      {isPod && details.ref.namespace ? (
        <ExecDialog
          open={execOpen}
          onClose={() => setExecOpen(false)}
          clusterId={clusterId}
          namespace={details.ref.namespace}
          pod={details.ref.name}
        />
      ) : null}

      {isPod && details.ref.namespace && object ? (
        <StartPortForwardDialog
          open={forwardPort !== null}
          onClose={() => setForwardPort(null)}
          clusterId={clusterId}
          namespace={details.ref.namespace}
          pod={details.ref.name}
          defaultRemotePort={forwardPort ?? undefined}
        />
      ) : null}

      <ScaleDialog
        open={scaleOpen}
        onClose={() => setScaleOpen(false)}
        onConfirm={(replicas) => void applyScale(replicas)}
        current={Number(object?.spec?.replicas ?? 1)}
        title={details.ref.name}
        busy={actionBusy === "scale"}
      />

      <ConfirmActionDialog
        open={restartConfirm}
        onClose={() => setRestartConfirm(false)}
        onConfirm={() => void applyRestart()}
        title={`Restart ${details.ref.kind}`}
        confirmLabel="Restart"
        busy={actionBusy === "restart"}
        description={
          <p>
            Patch <span className="inline-code">spec.template.metadata.annotations</span> on{" "}
            <span className="font-medium text-theme-text-primary">{details.ref.name}</span> to trigger a rolling
            restart.
          </p>
        }
      />

      {object ? (
        <SetImageDialog
          open={setImageOpen}
          onClose={() => setSetImageOpen(false)}
          clusterId={clusterId}
          object={object}
          onSaved={() => void data.refresh()}
        />
      ) : null}

      {isNode ? (
        <ConfirmActionDialog
          open={cordonConfirm}
          onClose={() => setCordonConfirm(false)}
          onConfirm={() => {
            setCordonConfirm(false);
            void toggleCordon();
          }}
          title={object?.spec?.unschedulable ? "Uncordon this node?" : "Cordon this node?"}
          confirmLabel={object?.spec?.unschedulable ? "Uncordon node" : "Cordon node"}
          danger
          busy={actionBusy === "cordon"}
          description={
            <p>
              {object?.spec?.unschedulable
                ? "New pods will be allowed to schedule on"
                : "New pods will stop scheduling on"}{" "}
              <span className="font-medium text-theme-text-primary">{details.ref.name}</span>. Existing pods are
              not evicted.
            </p>
          }
        />
      ) : null}

      {isNode ? (
        <NodeDrainDialog
          open={drainOpen}
          onClose={() => setDrainOpen(false)}
          clusterId={clusterId}
          node={details.ref.name}
          onDone={() => void data.refresh()}
        />
      ) : null}

      {isNode ? (
        <NodeDebugDialog
          open={debugOpen}
          onClose={() => setDebugOpen(false)}
          clusterId={clusterId}
          nodeName={details.ref.name}
        />
      ) : null}

      <ConfirmActionDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void deleteResource()}
        title={`Delete ${details.ref.kind}`}
        confirmLabel="Delete resource"
        danger
        busy={deleting}
        description={
          <>
            <p>
              Delete <span className="font-medium text-theme-text-primary">{details.ref.name}</span>
              {details.ref.namespace ? ` in ${details.ref.namespace}` : ""}? This cannot be undone.
            </p>
            <p className="mt-2 text-xs text-theme-text-tertiary">
              Dependents are removed with the Background propagation policy.
            </p>
          </>
        }
      />
    </div>
  );
}

function DetailAction({
  icon,
  label,
  onClick,
  busy,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={cn(
        "flex h-6 items-center gap-1 rounded-full border px-2 text-[calc(11px*var(--font-scale))] font-medium transition-colors disabled:opacity-40 [&>svg]:h-3.5 [&>svg]:w-3.5",
        actionToneFor(label),
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/** Colour-coded action pills: Logs/Exec/Forward and the kind actions read at a glance. */
function actionToneFor(label: string): string {
  switch (label) {
    case "Logs":
      return "border-sky-500/35 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300";
    case "Exec":
    case "Debug shell":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300";
    case "Forward":
      return "border-violet-500/35 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:text-violet-300";
    case "Scale":
      return "border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300";
    case "Restart":
      return "border-orange-500/35 bg-orange-500/10 text-orange-700 hover:bg-orange-500/20 dark:text-orange-300";
    case "Set image":
      return "border-cyan-500/35 bg-cyan-500/10 text-cyan-700 hover:bg-cyan-500/20 dark:text-cyan-300";
    case "Trigger":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300";
    case "Cordon":
    case "Uncordon":
      return "border-orange-500/35 bg-orange-500/10 text-orange-700 hover:bg-orange-500/20 dark:text-orange-300";
    case "Drain":
      return "border-red-500/35 bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-300";
    default:
      if (label.startsWith("Resume") || label.startsWith("Pause") || label === "Suspend") {
        return "border-amber-500/35 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300";
      }
      return "border-theme-border bg-theme-elevated/50 text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary";
  }
}

function DetailIcon({
  icon,
  title,
  onClick,
  disabled,
  danger,
}: {
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-[34px] w-[34px] items-center justify-center rounded-md text-theme-text-primary transition-colors hover:bg-theme-hover disabled:opacity-40 [&>svg]:h-5 [&>svg]:w-5",
        danger && "text-red-400 hover:bg-red-500/10 hover:text-red-300",
      )}
    >
      {icon}
    </button>
  );
}

function fallbackResource(ref: { apiVersion: string; kind: string }): ApiResourceInfo {
  return {
    group: ref.apiVersion.includes("/") ? ref.apiVersion.split("/")[0] : "",
    version: ref.apiVersion.includes("/") ? ref.apiVersion.split("/")[1] : ref.apiVersion,
    apiVersion: ref.apiVersion,
    kind: ref.kind,
    plural: ref.kind.toLowerCase(),
    singular: ref.kind.toLowerCase(),
    namespaced: true,
    verbs: ["get", "list"],
    shortNames: [],
    categories: [],
    isCrd: false,
    printerColumns: [],
    iconKey: ref.kind.toLowerCase(),
    catalogGroup: "other",
  };
}
