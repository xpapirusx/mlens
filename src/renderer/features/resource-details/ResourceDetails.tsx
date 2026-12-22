import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { DETAIL_VIEW_FALLBACK_KEY } from "@shared/detail-views";
import {
  Ban,
  Box,
  Bug,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Maximize2,
  Minimize2,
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
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { contentFontScale } from "../../lib/font-size";
import { useSessionStore, sameRef, type DetailTab } from "../../stores/session-store";
import { getKindIcon, kindColor, kindLabel } from "../../lib/icons";
import { resourceStatus } from "../../lib/status";
import { StatusPill } from "../../design-system/components/Badge";
import { ConditionsTooltip } from "../../lib/columns";
import { Tooltip } from "../../design-system/components/Tooltip";
import { formatAge, formatTimestamp } from "../../lib/format";
import { copyText } from "../../lib/clipboard";
import { useResourceAccess } from "../../lib/use-resource-access";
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
import { PodDebugDialog } from "./PodDebugDialog";
import { Tabs } from "../../design-system/components/Tabs";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../design-system/components/Menu";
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
import { useEvents, useEventProbe, useOwnerChain, useRelatedResources, useResourceObject } from "./useDetailsData";
import { paneYamlDraftKey, clearYamlDraft } from "../../lib/yaml-drafts";
import { OverviewTab } from "./OverviewTab";
import { DetailsTab } from "./DetailsTab";
import { YamlTab } from "./YamlTab";
import { EventsTab } from "./EventsTab";
import { RelatedTab } from "./RelatedTab";
import { ResourceMapTab } from "./ResourceMapTab";
import { LogsTab } from "./LogsTab";
import { FilesTab } from "./FilesTab";
import { MetricsTab } from "./MetricsTab";
import { tr, useLanguage } from "../../lib/i18n";

/** Drawer header status badge: status text + conditions on hover. */
function DrawerStatus({ object, kind }: { object: KubeObject; kind?: string }) {
  const status = resourceStatus(object, kind);
  const conditions = (object.status?.conditions ?? []) as Array<Record<string, any>>;
  const badge = <StatusPill tone={status.tone} size="sm">{status.text}</StatusPill>;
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
              <div className="pt-0.5 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">
                {tr("Conditions")}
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
const EMPTY_HIDDEN_TABS: string[] = [];

export function ResourceDetails({
  clusterId,
  active,
  paneId,
  refKey,
  tab: activeTab,
  expanded,
  foldUp = false,
  onToggleExpanded,
}: {
  clusterId: string;
  active: boolean;
  paneId: string;
  refKey: ResourceKey;
  tab: DetailTab;
  expanded: boolean;
  /** Classic layout collapses into the top tab strip, so the chevron points up. */
  foldUp?: boolean;
  onToggleExpanded: () => void;
}) {
  const language = useLanguage();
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
  const setPaneLogsContainer = useSessionStore((state) => state.setPaneLogsContainer);
  const paneLogsContainer = useSessionStore(
    (state) => state.sessions[clusterId]?.editor.panes.find((pane) => pane.id === paneId)?.logsContainer,
  );
  const closePaneTab = useSessionStore((state) => state.closePaneTab);
  const minimizeDetails = useSessionStore((state) => state.minimizeDetails);
  const openInPane = useSessionStore((state) => state.openInPane);
  const openYamlTab = useSessionStore((state) => state.openYamlTab);
  const openLogsTab = useSessionStore((state) => state.openLogsTab);
  const openTerminal = useSessionStore((state) => state.openTerminal);
  const settings = useSettingsSlice((current) => ({
    fontScale: current?.fontScale,
    tableTextSize: current?.tableTextSize,
    yamlInDock: current?.yamlInDock,
    logsInDock: current?.logsInDock,
    detailActionsCollapsed: current?.detailActionsCollapsed,
    detailResourceNav: current?.detailResourceNav,
    detailStatusHidden: current?.detailStatusHidden,
    detailNamespacePlacement: current?.detailNamespacePlacement,
    detailSectionPrefs: current?.detailSectionPrefs,
    detailTabPrefs: current?.detailTabPrefs,
    refreshIntervalSeconds: current?.refreshIntervalSeconds,
    reduceApiLoad: current?.reduceApiLoad,
    mapTab: current?.mapTab,
    filesTab: current?.filesTab,
    portForwardOpenBrowser: current?.portForwardOpenBrowser,
  }));
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const yamlInDock = settings?.yamlInDock ?? true;
  const logsInDock = settings?.logsInDock ?? true;
  const focusedPane = useSessionStore(
    (state) => state.sessions[clusterId]?.editor.activePaneId === paneId,
  );

  // Alias kept so the (large) drawer body keeps reading `details.ref`.
  const details = { ref: refKey };
  // Per-kind Details layout: an exact `apiVersion|kind` entry wins over `*`.
  const viewKindKey = `${details.ref.apiVersion}|${details.ref.kind}`;
  const sectionPrefs =
    settings?.detailSectionPrefs?.[viewKindKey] ??
    settings?.detailSectionPrefs?.[DETAIL_VIEW_FALLBACK_KEY] ??
    null;
  const hiddenTabs =
    settings?.detailTabPrefs?.[viewKindKey] ??
    settings?.detailTabPrefs?.[DETAIL_VIEW_FALLBACK_KEY] ??
    EMPTY_HIDDEN_TABS;
  const apiResource = resources.find(
    (entry) => entry.apiVersion === refKey.apiVersion && entry.kind === refKey.kind,
  );
  const access = useResourceAccess({
    clusterId,
    group: apiResource?.group ?? "",
    resource: apiResource?.plural ?? "",
    namespace: refKey.namespace,
    enabled: Boolean(apiResource),
  });
  const canDelete = access.delete !== false;
  const canPatch = access.patch !== false;
  // Unmounting the YAML tab (inner tab or another resource) must not lose the
  // buffer; the key also keeps one resource's draft out of the next resource.
  const yamlDraftKey = paneYamlDraftKey(clusterId, details.ref);
  const actionsKey = `${details.ref.apiVersion}|${details.ref.kind}`;
  const actionsCollapsed = settings?.detailActionsCollapsed?.[actionsKey] ?? false;
  const toggleActions = () => {
    void updateSettings({
      detailActionsCollapsed: {
        ...(settings?.detailActionsCollapsed ?? {}),
        [actionsKey]: !actionsCollapsed,
      },
    });
  };

  const baseRefreshSeconds = settings?.refreshIntervalSeconds ?? 30;
  const lowApiLoad = settings?.reduceApiLoad ?? false;
  // Low API load keeps the drawer useful but stops the 15s object poll; the
  // Events tab and other detail polls also slow down.
  const detailRefreshSeconds =
    baseRefreshSeconds > 0
      ? lowApiLoad
        ? Math.max(60, baseRefreshSeconds)
        : Math.min(15, baseRefreshSeconds)
      : 0;
  const data = useResourceObject(clusterId, refKey, detailRefreshSeconds, active);
  const refreshSeconds =
    baseRefreshSeconds > 0 && lowApiLoad
      ? Math.max(baseRefreshSeconds, 120)
      : baseRefreshSeconds;
  const object = data.object;
  const suggestedPort = (() => {
    const containers =
      (object?.spec?.containers as Array<{ ports?: Array<{ containerPort?: number }> }> | undefined) ?? [];
    for (const container of containers) {
      for (const port of container.ports ?? []) {
        if (typeof port.containerPort === "number" && port.containerPort > 0) return port.containerPort;
      }
    }
    return 8080;
  })();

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
  const events = useEvents(
    clusterId,
    refKey,
    refreshSeconds,
    tab === "events",
    object?.metadata?.uid,
  );
  const eventsProbe = useEventProbe(
    clusterId,
    refKey,
    !isHelmRelease && tab !== "events",
    object?.metadata?.uid,
  );
  const eventCount = tab === "events" ? events.events.length || eventsProbe : eventsProbe;
  const showEventsTab = !isHelmRelease && (eventCount > 0 || tab === "events");
  const related = useRelatedResources(
    clusterId,
    refKey,
    object,
    active && !isHelmRelease,
  );
  const ownerChain = useOwnerChain(
    clusterId,
    object,
    active && !isHelmRelease,
  );
  const mapTabEnabled = settings?.mapTab ?? false;
  const filesTabEnabled = settings?.filesTab ?? true;
  const relatedGroups = useMemo(() => {
    const chain = ownerChain.levels.flat();
    if (chain.length === 0) return related.groups;
    const items = chain.map((entry) => ({
      kind: entry.kind,
      apiVersion: entry.apiVersion,
      namespace: entry.namespace,
      name: entry.name,
      relationship: "owner",
      status:
        entry.status ??
        (entry.note
          ? {
              text: entry.note === "Owner no longer exists" ? "gone" : "unreadable",
              tone: "warning",
            }
          : undefined),
    }));
    return [
      { title: "Owner chain", items },
      ...related.groups.filter((group) => !/^owners?$|^owner chain$/i.test(group.title)),
    ];
  }, [related.groups, ownerChain.levels]);
  const relatedCount = relatedGroups.reduce((sum, group) => sum + group.items.length, 0);
  const showRelatedTab = !isHelmRelease && (relatedCount > 0 || tab === "related");
  const mapGroups = useMemo(
    () =>
      ownerChain.levels.length > 0
        ? relatedGroups.filter((group) => !/^owners?$|^owner chain$/i.test(group.title))
        : related.groups,
    [ownerChain.levels.length, relatedGroups, related.groups],
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [forwardPort, setForwardPort] = useState<number | null>(null);
  const [editDataOpen, setEditDataOpen] = useState(false);
  const [scaleOpen, setScaleOpen] = useState(false);
  const [restartConfirm, setRestartConfirm] = useState(false);
  const [setImageOpen, setSetImageOpen] = useState(false);
  const [drainOpen, setDrainOpen] = useState(false);
  const [cordonConfirm, setCordonConfirm] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [podDebugOpen, setPodDebugOpen] = useState(false);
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
      toast.error("Could not open related resource", `${kind} has no apiVersion in the relationship data.`);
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

  /** Map navigation keeps the graph open on the next resource. */
  const navigateFromMap = (kind: string, name: string, namespace?: string, apiVersion?: string) => {
    navigate(kind, name, namespace, apiVersion);
    setPaneTab(clusterId, paneId, "map");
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
      toast.error("Could not start port forward", errorText(error));
    }
  };

  const deleteResource = async () => {
    if (!object) return;
    setDialogError(null);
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
      clearYamlDraft(yamlDraftKey);
      setConfirmDelete(false);
      closePaneTab(clusterId, paneId, refKey);
    } catch (error) {
      setDialogError(errorText(error));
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
  const containerRunning = [
    ...(((object?.status?.containerStatuses as Array<{ state?: { running?: unknown } }> | undefined) ?? [])),
    ...(((object?.status?.ephemeralContainerStatuses as Array<{ state?: { running?: unknown } }> | undefined) ?? [])),
  ].some((status) => Boolean(status.state?.running));
  const filesAvailable =
    isPod && filesTabEnabled && object?.status?.phase === "Running" && containerRunning;
  // A tab can disappear when its setting is turned off or the pod leaves
  // Running; never leave the pane on a tab that no longer exists.
  useEffect(() => {
    if (tab === "files" && !filesAvailable) setPaneTab(clusterId, paneId, "overview");
  }, [tab, filesAvailable, clusterId, paneId, setPaneTab]);
  useEffect(() => {
    if (tab === "map" && !mapTabEnabled) setPaneTab(clusterId, paneId, "overview");
  }, [tab, mapTabEnabled, clusterId, paneId, setPaneTab]);
  const caps = workloadCapabilities(details.ref.kind, details.ref.apiVersion);
  // Generic CRs and Helm releases have no kind actions; an empty strip (and a
  // chevron that would collapse nothing) is noise, so it is not rendered.
  const hasActions =
    isPod ||
    isNode ||
    caps.scalable ||
    caps.restartable ||
    caps.pausable ||
    caps.suspendable ||
    caps.triggerable ||
    caps.imageEditable;
  const fullHeightTab = tab === "yaml" || tab === "logs" || tab === "files" || tab === "map";

  const detailTabs = useMemo(() => {
    if (isHelmRelease) return [{ id: "overview" as const, label: tr("Overview") }];
    const tabs = [
      { id: "overview" as const, label: tr("Overview") },
      { id: "details" as const, label: tr("Details") },
      ...(showEventsTab
        ? [{
            id: "events" as const,
            label: tr("Events"),
            badge: eventCount > 0 ? (
              <span className="rounded bg-theme-elevated px-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {eventCount}
              </span>
            ) : null,
          }]
        : []),
      ...(showRelatedTab
        ? [{
            id: "related" as const,
            label: tr("Related"),
            badge: relatedCount > 0 ? (
              <span className="rounded bg-theme-elevated px-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {relatedCount}
              </span>
            ) : null,
          }]
        : []),
      ...(mapTabEnabled ? [{ id: "map" as const, label: tr("Map") }] : []),
      ...(isPod && !logsInDock ? [{ id: "logs" as const, label: tr("Logs") }] : []),
      ...(isPod || isNode ? [{ id: "metrics" as const, label: tr("Metrics") }] : []),
      { id: "yaml" as const, label: "YAML" },
      ...(filesAvailable ? [{ id: "files" as const, label: tr("Files") }] : []),
    ] as Array<{ id: DetailTab; label: ReactNode; icon?: ReactNode; badge?: ReactNode }>;
    return tabs.filter((entry) => !hiddenTabs.includes(entry.id));
  }, [
    isHelmRelease,
    showEventsTab,
    eventCount,
    showRelatedTab,
    relatedCount,
    mapTabEnabled,
    isPod,
    isNode,
    logsInDock,
    filesAvailable,
    hiddenTabs,
    language,
  ]);

  // Hiding the tab that is currently open (from Settings) must not leave the
  // pane blank; fall back to the always-present Overview.
  const activeTabHidden = hiddenTabs.includes(tab);
  useEffect(() => {
    if (activeTabHidden) setPaneTab(clusterId, paneId, "overview");
  }, [activeTabHidden, clusterId, paneId, setPaneTab]);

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
    setDialogError(null);
    setActionBusy("restart");
    try {
      await restartWorkload(actionTarget());
      toast.success("Rollout restarted", details.ref.name);
      setRestartConfirm(false);
      await data.refresh();
    } catch (error) {
      setDialogError(errorText(error));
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

  const toggleCordon = async (): Promise<string | null> => {
    if (!object) return "The node is not loaded.";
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
      return null;
    } catch (error) {
      return errorText(error);
    } finally {
      setActionBusy(null);
    }
  };

  const namespacePlacement = settings?.detailNamespacePlacement ?? "top";
  const namespaceBadge = details.ref.namespace ? (
    <span
      className="min-w-0 shrink-[20] truncate rounded bg-theme-elevated px-1.5 py-0.5 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
      title={`Namespace ${details.ref.namespace}`}
    >
      {details.ref.namespace}
    </span>
  ) : null;

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-theme-surface"
      role="region"
      aria-label={tr("Resource details")}
    >
      <div className="shrink-0 border-b border-theme-border">
        {/* Row 1: kind, apiVersion, namespace, status and the top utility controls. */}
        <div className="flex items-center gap-1.5 px-3 pt-2.5">
          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            <span
              className={cn("kind-outline shrink-0", kindColor(details.ref.kind))}
              title={`${details.ref.apiVersion} ${details.ref.kind}`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{kindLabel(details.ref.kind, resource?.plural)}</span>
            </span>
            {namespacePlacement === "top" ? (
              <span
                className="min-w-0 shrink-[40] truncate font-mono text-[length:var(--type-meta)] text-theme-text-disabled"
                title={details.ref.apiVersion}
              >
                {details.ref.apiVersion}
              </span>
            ) : null}
            {namespacePlacement === "top" ? namespaceBadge : null}
            {object && !settings?.detailStatusHidden ? <DrawerStatus object={object} kind={details.ref.kind} /> : null}
            {settings?.detailResourceNav ? (
              <div className="flex shrink-0 items-center gap-0.5">
                <Tooltip content="Previous open resource">
                  <button
                    type="button"
                    className="shell-icon-button h-7 w-7 shrink-0 disabled:opacity-30"
                    onClick={() => switchResource(-1)}
                    disabled={paneTabs.length < 2}
                    aria-label={tr("Previous open resource")}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </Tooltip>
                <Tooltip content="Next open resource">
                  <button
                    type="button"
                    className="shell-icon-button h-7 w-7 shrink-0 disabled:opacity-30"
                    onClick={() => switchResource(1)}
                    disabled={paneTabs.length < 2}
                    aria-label={tr("Next open resource")}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </Tooltip>
              </div>
            ) : null}
            {namespacePlacement === "bottom" ? (
              <span
                className="ml-1 min-w-0 shrink-[40] truncate font-mono text-[length:var(--type-meta)] text-theme-text-disabled"
                title={details.ref.apiVersion}
              >
                {details.ref.apiVersion}
              </span>
            ) : null}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <DetailIcon
              icon={<RotateCw />}
              title={tr("Reload data")}
              disabled={data.loading}
              onClick={() => void data.refresh()}
            />
            <DetailIcon
              icon={<Pencil />}
              title={tr("Edit YAML")}
              accent
              onClick={() => {
                if (yamlInDock) {
                  openYamlTab(clusterId, refKey, true);
                  return;
                }
                setPaneTab(clusterId, paneId, "yaml");
                setRequestYamlEdit(true);
              }}
            />
            {isHelmRelease ? null : (
              <DetailIcon
                icon={<Trash2 />}
                title={canDelete ? tr("Delete resource") : tr("You do not have permission to delete this resource")}
                danger
                disabled={!canDelete}
                onClick={() => {
                  setDialogError(null);
                  setConfirmDelete(true);
                }}
              />
            )}
            <div className="ml-1 flex shrink-0 items-center gap-0.5 rounded-md border border-theme-border bg-theme-base/40 p-0.5">
              <DetailIcon
                icon={expanded ? <Minimize2 /> : <Maximize2 />}
                title={expanded ? tr("Restore editor area") : tr("Expand editor area")}
                onClick={onToggleExpanded}
              />
              <DetailIcon
                icon={foldUp ? <ChevronUp /> : <ChevronDown />}
                title={foldUp ? tr("Minimize editor area (fold up)") : tr("Minimize editor area")}
                onClick={() => minimizeDetails(clusterId)}
              />
              <DetailIcon
                icon={<X />}
                title={tr("Close tab")}
                onClick={() => closePaneTab(clusterId, paneId, refKey)}
              />
            </div>
          </div>
        </div>

        {/* Row 2: resource name and context. */}
        <div className="flex items-center gap-2 px-3 pb-2 pt-1">
          <div className="group/name flex min-w-0 shrink-[1] items-center gap-0.5">
            <h2
              className="min-w-0 truncate text-[length:var(--type-title)] font-semibold text-theme-text-primary"
              title={details.ref.name}
            >
              {details.ref.name}
            </h2>
            <button
              type="button"
              title={tr("Copy name")}
              aria-label={tr("Copy resource name")}
              className="shrink-0 rounded p-0.5 text-theme-text-tertiary opacity-0 transition-opacity hover:bg-theme-hover hover:text-theme-text-primary focus-visible:opacity-100 group-hover/name:opacity-100"
              onClick={() => copyText(details.ref.name, "Name copied")}
            >
              <Copy className="h-3 w-3" />
            </button>
          </div>
          {namespacePlacement === "bottom" ? namespaceBadge : null}
          {object ? (
            <span
              className="ml-auto shrink-0 text-[length:var(--type-meta)] text-theme-text-disabled"
              title={formatTimestamp(object.metadata?.creationTimestamp)}
            >
              {formatAge(object.metadata?.creationTimestamp)} {tr("old")}
            </span>
          ) : null}
        </div>

        {/* Row 3: details tabs and kind actions, on their own toolbar strip. */}
        <div className="flex h-12 items-center gap-2 border-t border-theme-border bg-theme-base px-2">
          <Tabs<DetailTab>
            variant="underline"
            className={cn(
              "min-w-0",
              actionsCollapsed || !hasActions ? "flex-1" : "max-w-[65%] shrink-0",
            )}
            value={tab}
            onChange={(next) => setPaneTab(clusterId, paneId, next)}
            tabs={detailTabs}
          />

          {hasActions ? (
            <div
              className={cn(
                "flex h-full items-center gap-1 pl-1",
                actionsCollapsed ? "shrink-0" : "min-w-0 flex-1 overflow-x-auto",
              )}
            >
            <button
              type="button"
              onClick={toggleActions}
              aria-expanded={!actionsCollapsed}
              title={actionsCollapsed ? tr("Show resource actions") : tr("Hide resource actions")}
              aria-label={actionsCollapsed ? tr("Show resource actions") : tr("Hide resource actions")}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
            >
              {actionsCollapsed ? (
                <ChevronLeft className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
            {!actionsCollapsed ? (
              <>
                {isPod && object ? (
              <>
                <LogsAction
                  object={object}
                  onOpen={(container) => {
                    if (logsInDock) openLogsTab(clusterId, refKey, container);
                    else {
                      setPaneLogsContainer(clusterId, paneId, container);
                      setPaneTab(clusterId, paneId, "logs");
                    }
                  }}
                />
                <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-theme-border" />
                <DetailAction icon={<SquareTerminal />} label="Exec" onClick={() => void openShell()} />
                <DetailAction icon={<Plug />} label="Forward" onClick={() => setForwardPort(suggestedPort)} />
                <DetailAction
                  icon={<Bug />}
                  label="Debug"
                  title={tr("Add an ephemeral debug container (kubectl debug)")}
                  onClick={() => setPodDebugOpen(true)}
                />
              </>
            ) : null}

            {isNode ? (
              <>
                <DetailAction
                  icon={<SquareTerminal />}
                  label="Debug shell"
                  onClick={() => setDebugOpen(true)}
                />
                <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-theme-border" />
                <DetailAction
                  icon={<Ban />}
                  label={object?.spec?.unschedulable ? "Uncordon" : "Cordon"}
                  busy={actionBusy === "cordon"}
                  disabled={!canPatch}
                  onClick={() => {
                    setDialogError(null);
                    setCordonConfirm(true);
                  }}
                />
                <DetailAction
                  icon={<Server />}
                  label="Drain"
                  busy={actionBusy === "drain"}
                  onClick={() => setDrainOpen(true)}
                />
              </>
            ) : null}

            {!isPod && !isNode ? (
              <>
                {caps.scalable ? (
                  <DetailAction
                    icon={<Scale />}
                    label="Scale"
                    busy={actionBusy === "scale"}
                    disabled={!canPatch}
                    onClick={() => void openScaleDialog()}
                  />
                ) : null}

                {caps.restartable ? (
                  <DetailAction
                    icon={<RotateCcw />}
                    label="Restart"
                    busy={actionBusy === "restart"}
                    disabled={!canPatch}
                    onClick={() => {
                      if (isDeploymentPaused(object)) {
                        toast.error("Rollout is paused", "Resume the rollout before restarting it.");
                        return;
                      }
                      setDialogError(null);
                      setRestartConfirm(true);
                    }}
                  />
                ) : null}

                {caps.pausable ? (
                  <DetailAction
                    icon={isDeploymentPaused(object) ? <Play /> : <Pause />}
                    label={isDeploymentPaused(object) ? "Resume rollout" : "Pause rollout"}
                    busy={actionBusy === "pause"}
                    disabled={!canPatch}
                    onClick={() => void togglePause()}
                  />
                ) : null}

                {caps.suspendable ? (
                  <DetailAction
                    icon={isSuspended(object) ? <Play /> : <Pause />}
                    label={isSuspended(object) ? "Resume" : "Suspend"}
                    busy={actionBusy === "suspend"}
                    disabled={!canPatch}
                    onClick={() => void toggleSuspend()}
                  />
                ) : null}

                {caps.triggerable ? (
                  <DetailAction
                    icon={<Play />}
                    label="Trigger"
                    busy={actionBusy === "trigger"}
                    disabled={!canPatch}
                    onClick={() => void trigger()}
                  />
                ) : null}

                {caps.imageEditable ? (
                  <DetailAction
                    icon={<Box />}
                    label="Set image"
                    disabled={!canPatch}
                    onClick={() => setSetImageOpen(true)}
                  />
                ) : null}
              </>
            ) : null}
              </>
            ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <div
        className={cn("min-h-0 flex-1", fullHeightTab ? "overflow-hidden" : "overflow-y-auto")}
        // The resource page content reads at the table's size, like the catalog
        // and the browser toolbar; every text keeps its calc(px * var(--font-scale)).
        // The header and tab strip stay on the global scale so they keep their room.
        style={{ "--font-scale": String(contentFontScale(settings)) } as CSSProperties}
      >
        {!object ? (
          data.error ? (
            <div className="p-3">
              <InlineError
                title={data.notFound ? `${details.ref.kind} no longer exists` : `Could not load ${details.ref.kind}`}
                message={
                  data.notFound
                    ? "It was deleted or replaced. Close the tab or pick another resource."
                    : data.error
                }
                action={
                  <Button size="sm" variant="secondary" onClick={() => void data.refresh()}>
                    Retry
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <Spinner label={tr("Loading resource…")} />
            </div>
          )
        ) : (
          <ErrorBoundary
            resetKey={`${details.ref.kind}|${details.ref.namespace ?? ""}|${details.ref.name}|${tab}`}
            title={tr("This resource view failed to render")}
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
                onToggleCordon={() => {
                  setDialogError(null);
                  setCordonConfirm(true);
                }}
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
                sectionPrefs={sectionPrefs}
              />
            ) : null}
            {tab === "yaml" ? (
              <YamlTab
                key={yamlDraftKey}
                clusterId={clusterId}
                object={object}
                draftKey={yamlDraftKey}
                onApplied={() => void data.refresh()}
                startEditing={requestYamlEdit}
                onEditingStarted={() => setRequestYamlEdit(false)}
              />
            ) : null}
            {tab === "events" ? (
              <EventsTab
                events={events.events}
                loading={events.loading}
                error={events.error}
                truncated={events.truncated}
                onRetry={events.refresh}
              />
            ) : null}
            {tab === "related" ? (
              <RelatedTab
                groups={relatedGroups}
                loading={related.loading}
                error={related.error}
                warnings={related.warnings}
                onNavigate={navigate}
                onRetry={related.refresh}
              />
            ) : null}
            {tab === "map" && mapTabEnabled ? (
              <ResourceMapTab
                object={object}
                groups={mapGroups}
                ownerLevels={ownerChain.levels}
                ownerLinks={ownerChain.links}
                loading={related.loading}
                error={related.error}
                warnings={related.warnings}
                onNavigate={navigateFromMap}
                onRetry={related.refresh}
              />
            ) : null}
            {tab === "logs" && isPod ? (
              <LogsTab
                clusterId={clusterId}
                object={object}
                active={active && focusedPane && !logsInDock}
                initialContainer={logsInDock ? undefined : paneLogsContainer}
              />
            ) : null}
            {tab === "files" && filesAvailable ? (
              <FilesTab clusterId={clusterId} object={object} />
            ) : null}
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

      <div className="flex h-6 shrink-0 items-center gap-2 border-t border-theme-border bg-theme-base px-3 text-[length:var(--type-meta)] text-theme-text-disabled">
        <ChevronLeft className="h-2.5 w-2.5" />
        <span className="font-mono">{resource?.plural ?? details.ref.kind}</span>
        <span
          className="ml-auto min-w-0 truncate"
          title={
            data.lastUpdated ? `Last successful refresh: ${formatTimestamp(new Date(data.lastUpdated).toISOString())}` : undefined
          }
        >
          {data.notFound ? (
            <span className="text-theme-text-tertiary">{tr("Removed · object no longer exists")}</span>
          ) : data.error ? (
            <span className="text-status-warning">
              {data.lastUpdated
                ? `Stale · last updated ${formatTimestamp(new Date(data.lastUpdated).toISOString())}`
                : "Refresh failed"}
            </span>
          ) : data.loading ? (
            "Refreshing…"
          ) : data.lastUpdated ? (
            `Updated ${formatTimestamp(new Date(data.lastUpdated).toISOString())}`
          ) : (
            "Live data"
          )}
        </span>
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
        confirmLabel={tr("Restart")}
        busy={actionBusy === "restart"}
        error={dialogError}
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
            setDialogError(null);
            void toggleCordon().then((message) => {
              if (message) setDialogError(message);
              else setCordonConfirm(false);
            });
          }}
          title={object?.spec?.unschedulable ? tr("Uncordon this node?") : tr("Cordon this node?")}
          confirmLabel={object?.spec?.unschedulable ? "Uncordon node" : "Cordon node"}
          danger
          busy={actionBusy === "cordon"}
          error={dialogError}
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

      {isPod && object ? (
        <PodDebugDialog
          open={podDebugOpen}
          clusterId={clusterId}
          object={object}
          onClose={() => setPodDebugOpen(false)}
          onStarted={(container) => {
            setPodDebugOpen(false);
            if (!refKey.namespace) return;
            openTerminal(clusterId, {
              type: "pod",
              clusterId,
              namespace: refKey.namespace,
              pod: refKey.name,
              container,
              shell: "sh",
            });
          }}
        />
      ) : null}

      <ConfirmActionDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void deleteResource()}
        title={tr("Delete {kind}", { kind: details.ref.kind })}
        confirmLabel={tr("Delete resource")}
        danger
        busy={deleting}
        error={dialogError}
        description={
          <>
            <p>
              {tr("Delete")}{" "}
              <span className="font-medium text-theme-text-primary">{details.ref.name}</span>
              {details.ref.namespace
                ? ` ${tr("in {namespace}", { namespace: details.ref.namespace })}`
                : ""}
              ? {tr("This cannot be undone.")}
            </p>
            <p className="mt-2 text-xs text-theme-text-tertiary">
              {tr("Dependents are removed with the Background propagation policy.")}
            </p>
          </>
        }
      />
    </div>
  );
}

function LogsAction({
  object,
  onOpen,
}: {
  object: KubeObject;
  onOpen: (container?: string) => void;
}) {
  const entries = logContainers(object);
  if (entries.length === 0) {
    return <DetailAction icon={<ScrollText />} label="Logs" onClick={() => onOpen()} />;
  }
  if (entries.length === 1) {
    const only = entries[0]!;
    return (
      <DetailAction
        icon={<ScrollText />}
        label="Logs"
        title={tr("Open {container} logs", { container: only.name })}
        onClick={() => onOpen(only.name)}
      />
    );
  }
  return (
    <Menu
      width={280}
      align="start"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          title={tr("Logs — {count} containers; choose which one to open", { count: entries.length })}
          aria-label={tr("Open logs for a container")}
          aria-haspopup="menu"
          aria-expanded={open}
          className={cn(
            "flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[length:var(--type-meta)] font-medium transition-colors [&>svg]:h-3.5 [&>svg]:w-3.5 focus-ring",
            actionToneFor("Logs"),
            open && "bg-status-info-bg",
          )}
        >
          <ScrollText />
          {tr("Logs")}
          <ChevronDown className="!h-3 !w-3" />
        </button>
      )}
    >
      {({ close }) => (
        <>
          <MenuLabel>{tr("Open logs")}</MenuLabel>
          {entries.map((entry, index) => {
            const previous = entries[index - 1];
            return (
              <Fragment key={`${entry.kind}-${entry.name}`}>
                {previous && previous.kind !== entry.kind ? <MenuSeparator /> : null}
                <MenuItem
                  icon={
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        entry.tone === "success"
                          ? "bg-status-success-fill"
                          : entry.tone === "warning"
                            ? "bg-status-warning-fill"
                            : entry.tone === "error"
                              ? "bg-status-error-fill"
                              : "bg-theme-text-disabled/50",
                      )}
                    />
                  }
                  shortcut={entry.state}
                  onClick={() => {
                    onOpen(entry.name);
                    close();
                  }}
                >
                  <span className="truncate">
                    {entry.name}
                    {entry.kind === "init" ? (
                      <span className="ml-1 text-theme-text-tertiary">{tr("(init)")}</span>
                    ) : entry.kind === "ephemeral" ? (
                      <span className="ml-1 text-theme-text-tertiary">{tr("(ephemeral)")}</span>
                    ) : null}
                  </span>
                </MenuItem>
              </Fragment>
            );
          })}
        </>
      )}
    </Menu>
  );
}

interface LogContainerEntry {
  name: string;
  kind: "main" | "init" | "ephemeral";
  state: string;
  tone: "success" | "warning" | "error" | "neutral";
}

function logContainers(object: KubeObject): LogContainerEntry[] {
  const spec = (object.spec ?? {}) as Record<string, any>;
  const statuses = new Map<string, Record<string, any>>();
  for (const status of [
    ...((object.status?.initContainerStatuses ?? []) as Array<Record<string, any>>),
    ...((object.status?.containerStatuses ?? []) as Array<Record<string, any>>),
    ...((object.status?.ephemeralContainerStatuses ?? []) as Array<Record<string, any>>),
  ]) {
    if (status?.name) statuses.set(String(status.name), status);
  }
  const toEntry = (container: Record<string, any>, kind: LogContainerEntry["kind"]): LogContainerEntry => {
    const status = statuses.get(String(container.name));
    const key = status?.state && typeof status.state === "object" ? Object.keys(status.state)[0] : undefined;
    if (!status) return { name: String(container.name), kind, state: "not started", tone: "neutral" };
    if (key === "running") {
      return {
        name: String(container.name),
        kind,
        state: status.ready ? "running" : "starting",
        tone: status.ready ? "success" : "warning",
      };
    }
    if (key === "terminated") {
      const code = status.state.terminated?.exitCode;
      return {
        name: String(container.name),
        kind,
        state: code === 0 ? "completed" : `exit ${code ?? "?"}`,
        tone: code === 0 ? "success" : "error",
      };
    }
    if (key === "waiting") {
      const reason = String(status.state.waiting?.reason ?? "waiting");
      return {
        name: String(container.name),
        kind,
        state: reason,
        tone: ["ContainerCreating", "PodInitializing"].includes(reason) ? "warning" : "error",
      };
    }
    return { name: String(container.name), kind, state: "unknown", tone: "neutral" };
  };
  return [
    ...((spec.containers ?? []) as Array<Record<string, any>>).map((container) => toEntry(container, "main")),
    ...((spec.initContainers ?? []) as Array<Record<string, any>>).map((container) => toEntry(container, "init")),
    ...((spec.ephemeralContainers ?? []) as Array<Record<string, any>>).map((container) =>
      toEntry(container, "ephemeral"),
    ),
  ];
}

function DetailAction({
  icon,
  label,
  onClick,
  busy,
  disabled,
  disabledReason,
  title,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  title?: string;
}) {
  const button = (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
      title={title}
      className={cn(
        "flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[length:var(--type-meta)] font-medium transition-colors disabled:opacity-40 [&>svg]:h-3.5 [&>svg]:w-3.5 focus-ring",
        actionToneFor(label),
      )}
    >
      {icon}
      {tr(label)}
    </button>
  );
  const blockedReason =
    disabledReason ?? (disabled ? tr("You do not have permission to perform this action.") : undefined);
  return blockedReason ? <Tooltip content={blockedReason}>{button}</Tooltip> : button;
}

/** Quiet action row: the tone lives in the icon/label, not in a filled pill. */
function actionToneFor(label: string): string {
  switch (label) {
    case "Logs":
    case "Set image":
      return "text-status-info hover:bg-status-info-bg";
    case "Exec":
    case "Debug shell":
    case "Trigger":
      return "text-status-success hover:bg-status-success-bg";
    case "Forward":
      return "text-status-cyan hover:bg-status-cyan-bg";
    case "Restart":
      return "text-status-violet hover:bg-status-violet-bg";
    case "Scale":
    case "Cordon":
    case "Uncordon":
      return "text-status-warning hover:bg-status-warning-bg";
    case "Drain":
      return "text-status-error hover:bg-status-error-bg";
    default:
      if (label.startsWith("Resume") || label.startsWith("Pause") || label === "Suspend") {
        return "text-status-warning hover:bg-status-warning-bg";
      }
      return "text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary";
  }
}

function DetailIcon({
  icon,
  title,
  onClick,
  disabled,
  danger,
  accent,
}: {
  icon: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Warm accent for the primary editing action (Edit YAML). */
  accent?: boolean;
}) {
  return (
    <Tooltip content={title}>
      <button
        type="button"
        aria-label={title}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-theme-text-primary transition-colors hover:bg-theme-hover disabled:opacity-40 [&>svg]:h-4 [&>svg]:w-4 focus-ring",
          danger && "text-danger hover:bg-danger-bg hover:text-danger",
          accent &&
            "text-[color:var(--status-warning-fill)] hover:bg-status-warning-bg hover:text-[color:var(--status-warning-fill)]",
        )}
      >
        {icon}
      </button>
    </Tooltip>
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
