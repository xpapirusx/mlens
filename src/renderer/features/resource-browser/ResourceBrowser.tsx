import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowLeftRight,
  Ban,
  Box,
  ChevronDown,
  Check,
  CircleCheck,
  Copy,
  Diff,
  FileCode,
  Leaf,
  ListFilter,
  LoaderCircle,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Scale,
  Search,
  Server,
  Tags,
  TriangleExclamationPoint,
  ScrollText,
  SquareTerminal,
  Trash2,
  Wifi,
  WifiOff,
  X,
  Eraser,
  Wand2,
} from "lucide-react";
import type { ApiResourceInfo, CustomColumn, KubeObject, ResourceKey, TableSort } from "@shared/types";
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { useOnlineStatus } from "../../lib/online";
import { toolbarFontScale } from "../../lib/font-size";
import { activePaneOf, useSessionStore, type DetailTab, type KindState, emptyKindState } from "../../stores/session-store";
import { findResource, HELM_RELEASES_RESOURCE } from "../../lib/catalog";
import { cachedResourceStatus } from "../../lib/status";
import { createResourceSearchMatcher, searchPatternError, type ResourceSearchField } from "../../lib/resource-search";
import { deleteModesFor, type DeleteMode } from "../../lib/delete-modes";
import { useResourceAccess } from "../../lib/use-resource-access";
import { getColumnsForKind, sortObjects, WARNING_KINDS, type CellContext, type ColumnDef } from "../../lib/columns";
import { getKindIcon, kindLabel } from "../../lib/icons";
import { cn } from "../../lib/cn";
import { SHORTCUTS, matchesShortcut } from "../../lib/shortcuts";
import { copyText } from "../../lib/clipboard";
import { Button } from "../../design-system/components/Button";
import { SearchInput } from "../../design-system/components/SearchInput";
import { Tooltip } from "../../design-system/components/Tooltip";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../design-system/components/Menu";
import { ContextMenu } from "../../design-system/components/ContextMenu";
import { toast } from "../../design-system/components/Toast";
import { api, call, errorText } from "../../lib/api";
import { useDebouncedValue, useResourceList } from "./useResourceList";
import { endPerf, startPerf } from "../../lib/perf";
import { hasOverlay } from "../../lib/overlay";
import { useResourceMetrics } from "./useResourceMetrics";
import { ResourceTable } from "./ResourceTable";
import { NamespacePicker, ColumnPicker } from "./TableControls";
import { ToolbarResizer } from "./ToolbarResizer";
import { SiblingSwitcher } from "./PageTabs";
import { buildFilterOptions, FilterPopover } from "./FilterPopover";
import { ConfirmActionDialog, ScaleDialog } from "./ResourceDialogs";
import { SetImageDialog } from "../resource-details/SetImageDialog";
import { LabelsAnnotationsDialog } from "../resource-details/LabelsAnnotationsDialog";
import { PresetDialog } from "./PresetDialog";
import { CopyNamesDialog } from "./CopyNamesDialog";
import { ResourceDiffDialog } from "./ResourceDiffDialog";
import { BulkMetadataDialog } from "./BulkMetadataDialog";
import { GuidedCreateDialog } from "./GuidedCreateDialog";
import { SnippetDialog } from "./SnippetDialog";
import { NodeDrainDialog } from "../resource-details/NodeDrainDialog";
import { NodeDebugDialog } from "../resource-details/NodeDebugDialog";
import { ExecDialog } from "../terminal/ExecDialog";
import { ClusterOverview } from "../overview/ClusterOverview";
import { useClaimPods } from "./useClaimPods";
import { useServiceEndpoints } from "./useServiceEndpoints";
import { useWarningEvents } from "./useWarningEvents";
import { useNodePodCounts } from "./useNodePodCounts";
import { isDeploymentPaused, isSuspended, restartWorkload, scaleWorkload, setWorkloadPaused, setWorkloadSuspended, triggerCronJob, workloadCapabilities } from "../../lib/workload-actions";
import { tr } from "../../lib/i18n";

interface DialogState {
  type:
    | "scale"
    | "delete"
    | "restart"
    | "bulk-delete"
    | "set-image"
    | "drain"
    | "cordon"
    | "debug"
    | "labels"
    | "copy-names"
    | "diff"
    | "bulk-metadata";
  object?: KubeObject;
  deleteMode?: DeleteMode;
  /** bulk-metadata: which metadata field the dialog edits. */
  applyField?: "labels" | "annotations";
  /** diff: the exact pair to compare (same or different clusters). */
  diffLeft?: ResourceKey;
  diffRight?: ResourceKey;
}

function rowKey(object: KubeObject): string {
  return object.metadata?.uid ?? `${object.metadata?.namespace}/${object.metadata?.name}`;
}

function shellArg(value: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

// Stable fallbacks: selector results must keep their identity between store
// notifications (a fresh `[]` per call is the classic React #185 loop).
const EMPTY_RESOURCES: ApiResourceInfo[] = [];
const EMPTY_NAMESPACES: string[] = [];
const EMPTY_RECENT_NAMESPACES: string[] = [];
const EMPTY_SELECTED: KubeObject[] = [];
const EMPTY_KIND_STATES: Record<string, KindState> = {};
// A stable fallback: `emptyKindState()` allocates fresh `hiddenColumns` /
// `pinnedColumns` arrays, which used to rebuild `visible` on every render for
// kinds that never got a kind state (custom resources with no default-hidden
// columns). `ResourceTable` clears its fit-resize memory when the columns array
// changes, so double-click-to-restore silently stopped working for CRDs.
const EMPTY_KIND_STATE: KindState = emptyKindState();
const EMPTY_CUSTOM_COLUMNS: CustomColumn[] = [];
const EMPTY_FILTER_OPTIONS: ReturnType<typeof buildFilterOptions> = [];

export function ResourceBrowser({
  clusterId,
  active,
  side,
}: {
  clusterId: string;
  active: boolean;
  /** Editor area; rendered beside the table, below the toolbar row. */
  side?: ReactNode;
}) {
  // A14: field-level session selectors — a keystroke in search updates only
  // `kindStates`, not every subscriber of the whole session object.
  const hasSession = useSessionStore((state) => Boolean(state.sessions[clusterId]));
  const selectedRef = useSessionStore((state) => {
    const session = state.sessions[clusterId];
    const pane = session?.editor.panes.find((entry) => entry.id === session.editor.activePaneId);
    return pane?.active ?? null;
  });
  const selectedKey = selectedRef
    ? `${selectedRef.apiVersion}|${selectedRef.kind}|${selectedRef.namespace ?? ""}|${selectedRef.name}`
    : null;
  const [detailAnnouncement, setDetailAnnouncement] = useState("");
  const previousSelectedKey = useRef<string | null>(null);
  // A screen reader should hear the panel change even though the row keeps
  // focus. Only open/close transitions are announced, not every refresh.
  useEffect(() => {
    const previous = previousSelectedKey.current;
    if (selectedKey && selectedKey !== previous) {
      setDetailAnnouncement(
        `${selectedRef?.kind ?? "Resource"} ${selectedRef?.name ?? ""} opened in details`.trim(),
      );
    } else if (!selectedKey && previous) {
      setDetailAnnouncement("Resource details closed");
    }
    previousSelectedKey.current = selectedKey;
  }, [selectedKey, selectedRef?.kind, selectedRef?.name]);
  const resources = useSessionStore((state) => state.sessions[clusterId]?.resources) ?? EMPTY_RESOURCES;
  const selectedKind = useSessionStore((state) => state.sessions[clusterId]?.selectedKind) ?? null;
  const selectedNamespaces =
    useSessionStore((state) => state.sessions[clusterId]?.selectedNamespaces) ?? EMPTY_NAMESPACES;
  const kindStates = useSessionStore((state) => state.sessions[clusterId]?.kindStates) ?? EMPTY_KIND_STATES;
  const namespaces = useSessionStore((state) => state.sessions[clusterId]?.namespaces) ?? EMPTY_NAMESPACES;
  const sessionInfo = useSessionStore((state) => state.sessions[clusterId]?.info) ?? null;
  const settings = useSettingsSlice((current) => ({
    recentNamespaces: current?.recentNamespaces,
    lastNamespaces: current?.lastNamespaces,
    refreshIntervalSeconds: current?.refreshIntervalSeconds,
    reduceApiLoad: current?.reduceApiLoad,
    fontScale: current?.fontScale,
    tableToolbarFontSize: current?.tableToolbarFontSize,
    tableSearchWidth: current?.tableSearchWidth,
    tableNamespaceWidth: current?.tableNamespaceWidth,
    liveWatch: current?.liveWatch,
    tableColumnOrder: current?.tableColumnOrder,
    tableSorts: current?.tableSorts,
    tableColumnWidths: current?.tableColumnWidths,
    labelPresets: current?.labelPresets,
    annotationPresets: current?.annotationPresets,
    customColumns: current?.customColumns,
    showSystemNamespaces: current?.showSystemNamespaces,
    tableFilterButtons: current?.tableFilterButtons,
    guidedCreate: current?.guidedCreate,
    tableRowHeight: current?.tableRowHeight,
    tableTextSize: current?.tableTextSize,
    tableBorders: current?.tableBorders,
    tableMiddleEllipsis: current?.tableMiddleEllipsis,
    yamlInDock: current?.yamlInDock,
  }));
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const recentNamespaces = settings?.recentNamespaces?.[clusterId] ?? EMPTY_RECENT_NAMESPACES;

  // Remember the exact scope (including "All namespaces") per cluster. The
  // session is seeded from this on the next open, so Pods/DaemonSets reopen on
  // the namespace you used last. Do not wipe a saved scope before the
  // namespace list has loaded (an unseeded session starts with []).
  const savedNamespaces = settings?.lastNamespaces?.[clusterId];
  useEffect(() => {
    if (!settings) return;
    const saved = savedNamespaces ?? [];
    if (selectedNamespaces.length === 0 && saved.length > 0 && namespaces.length === 0) return;
    if (
      saved.length === selectedNamespaces.length &&
      saved.every((name, index) => name === selectedNamespaces[index])
    ) {
      return;
    }
    void updateSettings({
      lastNamespaces: { ...(settings.lastNamespaces ?? {}), [clusterId]: [...selectedNamespaces] },
    });
  }, [clusterId, namespaces.length, savedNamespaces, selectedNamespaces, settings, updateSettings]);
  const allClusters = useCatalogStore((state) => state.allClusters);
  const compareSelection = useCatalogStore((state) => state.compareSelection);
  const setCompareSelection = useCatalogStore((state) => state.setCompareSelection);
  const updateKindState = useSessionStore((state) => state.updateKindState);
  const setSelectedNamespaces = useSessionStore((state) => state.setSelectedNamespaces);

  /** Apply a namespace scope and remember newly chosen namespaces (max 5). */
  const applyNamespaceSelection = (next: string[]) => {
    setSelectedNamespaces(clusterId, next);
    const added = next.filter((namespace) => !selectedNamespaces.includes(namespace));
    if (added.length === 0) return;
    const merged = [...added, ...recentNamespaces.filter((namespace) => !added.includes(namespace))].slice(0, 5);
    void updateSettings({
      recentNamespaces: { ...(settings?.recentNamespaces ?? {}), [clusterId]: merged },
    });
  };
  const openDetails = useSessionStore((state) => state.openDetails);
  const openYamlTab = useSessionStore((state) => state.openYamlTab);
  const setDetailsTab = useSessionStore((state) => state.setDetailsTab);

  const resource = useMemo(() => {
    const selected = selectedKind;
    const found = findResource(resources, selected);
    if (found) return found;
    // Helm releases are parsed from secrets, so discovery never lists them:
    // the synthetic resource stands in for the selected kind.
    if (selected?.kind === "HelmRelease" && selected.apiVersion === "helm.sh/v1") {
      return HELM_RELEASES_RESOURCE;
    }
    return undefined;
  }, [resources, selectedKind]);

  const accessNamespace =
    resource?.namespaced && selectedNamespaces.length === 1 ? selectedNamespaces[0] : undefined;
  const access = useResourceAccess({
    clusterId,
    group: resource?.group ?? "",
    resource: resource?.plural ?? "",
    namespace: accessNamespace,
    enabled: Boolean(resource && resource.kind !== "HelmRelease"),
  });
  const canDelete = access.delete !== false;
  const canPatch = access.patch !== false;
  const canCreate = access.create !== false;

  const baseRefreshSeconds = settings?.refreshIntervalSeconds ?? 30;
  const lowApiLoad = settings?.reduceApiLoad ?? false;
  // Low API load keeps the watches (the primary source) but stretches every
  // fallback poll: list fallback, warnings, counts, metrics and details.
  const refreshSeconds = active
    ? lowApiLoad && baseRefreshSeconds > 0
      ? Math.max(baseRefreshSeconds, 300)
      : baseRefreshSeconds
    : 0;
  // The toolbar follows the table's effective size (table text size × global
  // scale), adjusted by its own control.
  const toolbarScale = toolbarFontScale(settings);
  const watchEnabled = settings?.liveWatch ?? true;
  const list = useResourceList({
    clusterId,
    resource,
    namespaces: selectedNamespaces,
    refreshSeconds,
    watchEnabled,
    active,
  });

  const kindState: KindState = hasSession && resource
    ? (kindStates[`${resource.apiVersion}|${resource.kind}`] ?? EMPTY_KIND_STATE)
    : EMPTY_KIND_STATE;

  // Keep the Namespace column even when a single namespace is selected.
  // Clicking a namespace cell scopes the list; flipping the column off at that
  // moment rebuilds `columns`, resets table highlight/layout and yanks the
  // column out from under the cursor. Filtering should remove rows, not
  // columns — the column picker can still hide it on purpose.
  const showNamespace = Boolean(resource?.namespaced);
  const customColumns = settings?.customColumns ?? EMPTY_CUSTOM_COLUMNS;
  const customColumnsForKind = useMemo(
    () =>
      resource
        ? customColumns.filter(
            (column) =>
              column.apiVersion === resource.apiVersion && column.kind === resource.kind,
          )
        : EMPTY_CUSTOM_COLUMNS,
    [customColumns, resource],
  );
  const baseColumns = useMemo(
    () => (resource ? getColumnsForKind(resource, showNamespace, customColumnsForKind) : []),
    [resource, showNamespace, customColumnsForKind],
  );
  const columnOrderKey = resource ? `${resource.apiVersion}|${resource.kind}` : "";
  const preferredOrder = settings?.tableColumnOrder?.[columnOrderKey] ?? [];
  const columns = useMemo(() => {
    const originalIndex = new Map(baseColumns.map((column, index) => [column.key, index]));
    return [...baseColumns].sort((a, b) => {
      const ai = preferredOrder.indexOf(a.key);
      const bi = preferredOrder.indexOf(b.key);
      if (ai === -1 && bi === -1) return (originalIndex.get(a.key) ?? 0) - (originalIndex.get(b.key) ?? 0);
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseColumns, preferredOrder.join("|")]);

  // Sort precedence: the choice made in this session, then the persisted sort
  // for this `<apiVersion>|<kind>`, then (for a first opening) newest first.
  // Any saved key that no longer exists for the kind is ignored.
  const hasSortColumn = (sort: TableSort | null | undefined): sort is TableSort =>
    Boolean(sort && columns.some((column) => column.key === sort.key));
  const savedSort = columnOrderKey ? settings?.tableSorts?.[columnOrderKey] : undefined;
  const defaultSort: TableSort = columns.some((column) => column.key === "age")
    ? { key: "age", direction: "desc" }
    : { key: "name", direction: "asc" };
  const effectiveSort: TableSort =
    (hasSortColumn(kindState.sort) ? kindState.sort : null) ??
    (hasSortColumn(savedSort) ? savedSort : null) ??
    defaultSort;

  const columnWidths = useMemo(() => {
    const result: Record<string, number> = {};
    for (const column of baseColumns) {
      // Per kind-tab key (`<apiVersion>|<kind>|<column>`), with the legacy
      // `<kind>|<column>` key still honoured for widths saved before the split.
      const value =
        (columnOrderKey ? settings?.tableColumnWidths?.[`${columnOrderKey}|${column.key}`] : undefined) ??
        (resource ? settings?.tableColumnWidths?.[`${resource.kind}|${column.key}`] : undefined);
      if (typeof value === "number") result[column.key] = value;
    }
    return result;
  }, [baseColumns, settings?.tableColumnWidths, columnOrderKey, resource?.kind]);
  // Columns marked `defaultHidden` (Pod IP, QoS, images, …) start hidden for
  // each kind. Persist that initial choice through the kind state so the
  // column picker and the user's later toggles agree.
  const kindStateKey = resource ? `${resource.apiVersion}|${resource.kind}` : null;
  useEffect(() => {
    if (!resource || !kindStateKey) return;
    if (kindStates[kindStateKey]) return;
    const defaults = columns.filter((column) => column.defaultHidden).map((column) => column.key);
    if (defaults.length === 0) return;
    updateKindState(clusterId, resource.apiVersion, resource.kind, { hiddenColumns: defaults });
  }, [kindStateKey, resource, columns, kindStates, clusterId, updateKindState]);

  const hidden = useMemo(() => new Set(kindState.hiddenColumns), [kindState.hiddenColumns]);
  const pinnedKeys = useMemo(() => new Set(kindState.pinnedColumns), [kindState.pinnedColumns]);
  const visible = useMemo(() => {
    const shown = columns.filter((column) => !hidden.has(column.key));
    if (pinnedKeys.size === 0) return shown;
    const pinned = shown.filter((column) => pinnedKeys.has(column.key));
    const rest = shown.filter((column) => !pinnedKeys.has(column.key));
    return [...pinned, ...rest];
  }, [columns, hidden, pinnedKeys]);
  const claimPods = useClaimPods({
    clusterId,
    resource,
    namespaces: selectedNamespaces,
    active,
    refreshSeconds,
  });
  const serviceEndpoints = useServiceEndpoints({
    clusterId,
    resource,
    namespaces: selectedNamespaces,
    active,
    refreshSeconds,
  });
  const warningEvents = useWarningEvents({
    clusterId,
    namespaces: selectedNamespaces,
    active,
    applicable: !resource?.isCrd && WARNING_KINDS.has(resource?.kind ?? ""),
    refreshSeconds,
  });
  const nodePodCounts = useNodePodCounts({
    clusterId,
    active,
    applicable: !resource?.isCrd && resource?.kind === "Node",
    refreshSeconds,
  });
  const openRef = (target: { kind: string; name: string; namespace?: string; apiVersion?: string }) => {
    const lower = target.kind.toLowerCase();
    const match = resources.find(
      (entry) => entry.kind.toLowerCase() === lower && (!target.apiVersion || entry.apiVersion === target.apiVersion),
    );
    const apiVersion = target.apiVersion ?? match?.apiVersion;
    if (!apiVersion) {
      toast.error("Could not open resource", `${target.kind} is not discovered in this cluster.`);
      return;
    }
    const namespaced = match ? match.namespaced : Boolean(target.namespace);
    const namespace = namespaced
      ? (target.namespace ??
        list.items.find((item) => item.metadata?.name === target.name)?.metadata?.namespace ??
        selectedNamespaces[0])
      : undefined;
    openDetails(clusterId, {
      clusterId,
      apiVersion,
      kind: match?.kind ?? target.kind,
      namespace,
      name: target.name,
    });
  };

  const metrics = useResourceMetrics({
    clusterId,
    resource,
    resources,
    namespaces: selectedNamespaces,
    refreshSeconds,
    active: active && visible.some((column) => column.key === "cpu" || column.key === "memory"),
  });

  const cellContext = useMemo<CellContext>(
    () => ({
      clusterId,
      showNamespace,
      claimPods,
      serviceEndpoints,
      warnings: warningEvents,
      nodePodCounts,
      podMetrics: metrics.pods,
      nodeMetrics: metrics.nodes,
    }),
    [clusterId, showNamespace, claimPods, serviceEndpoints, warningEvents, nodePodCounts, metrics],
  );

  const searchField: ResourceSearchField = kindState.searchField ?? "general";

  const searchError = useMemo(
    () => searchPatternError(kindState.search, searchField, kindState.regex),
    [kindState.search, searchField, kindState.regex],
  );

  // A10: the input writes the store per keystroke (the box stays instant),
  // but the inventory scan runs only after typing pauses.
  const debouncedSearch = useDebouncedValue(kindState.search, 200);

  const problemsOnly = kindState.problemsOnly ?? false;

  // A20: which columns can be filtered is a property of the columns. The
  // option lists used to be built for every filterable column over the whole
  // inventory on every list/context change; they are now built when the
  // popover opens (`filterOptions` below).
  const filterableKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const column of columns) {
      if (!column.filterValue) continue;
      // Namespace has a dedicated scope picker, so it must not open a second
      // namespace menu from the column header.
      if (column.key === "namespace") continue;
      keys.add(column.key);
    }
    return keys;
  }, [columns]);

  // The search box scans one set of fields at a time. The default is the
  // general search (name, namespace, UID, labels and per-kind fields such as a
  // Pod's node/IP/ports or a ConfigMap's data keys); the label and annotation
  // buttons switch it to metadata keys, and `key=value` narrows the value.
  // Everything comes from the already-loaded objects — switching the mode
  // never fetches. The selected kind is passed explicitly because list items
  // may omit `apiVersion`/`kind`.
  const searchMatcher = useMemo(
    () =>
      createResourceSearchMatcher(
        debouncedSearch,
        searchField,
        kindState.regex,
        resource ? { apiVersion: resource.apiVersion, kind: resource.kind } : undefined,
      ),
    [debouncedSearch, searchField, kindState.regex, resource],
  );

  // Status parsing is the expensive part of the filter scan; the shared cache
  // in lib/status.ts reuses results for object references P2 kept stable.
  const { rows: filtered, problemCount } = useMemo(() => {
    const perfStarted = startPerf();
    const filterColumns = Object.entries(kindState.filters)
      .filter(([, values]) => values.length > 0)
      .map(([key, values]) => ({ column: columns.find((entry) => entry.key === key), values }));
    const narrowing = searchMatcher !== null || (problemsOnly && Boolean(resource)) || filterColumns.length > 0;

    let problems = 0;
    const rows: KubeObject[] = [];
    for (let index = 0; index < list.items.length; index += 1) {
      const row = list.items[index];
      let isProblem = false;
      if (resource) {
        const status = cachedResourceStatus(row, resource.kind);
        isProblem = status.tone === "warning" || status.tone === "error";
        if (isProblem) problems += 1;
      }
      if (!narrowing) continue;
      if (searchMatcher && !searchMatcher(row)) continue;
      if (problemsOnly && resource && !isProblem) continue;
      let passes = true;
      for (const { column, values } of filterColumns) {
        const value = column?.filterValue?.(row);
        if (value === undefined || !values.includes(value)) {
          passes = false;
          break;
        }
      }
      if (!passes) continue;
      rows.push(row);
    }
    endPerf("table.filter", perfStarted, `${resource?.kind ?? "resource"} · ${list.items.length} rows`);
    return narrowing ? { rows, problemCount: problems } : { rows: list.items, problemCount: problems };
  }, [list.items, resource, searchMatcher, kindState.filters, problemsOnly, columns]);

  const sortedRef = useRef<ReturnType<typeof sortObjects>>([]);
  const sortedInputRef = useRef<KubeObject[]>([]);
  const sortStateRef = useRef<{ key: string; direction: string; context: CellContext } | null>(null);

  // Map identity changes only matter when the active sort column reads that
  // data. Name/Age/Status must not re-sort all 8 000 rows because a metrics or
  // warning poll replaced an unrelated Map.
  const sortContextKey = useMemo(() => {
    switch (effectiveSort.key) {
      case "warnings":
        return warningEvents;
      case "cpu":
      case "memory":
        return [metrics.pods, metrics.nodes] as const;
      case "endpoints":
        return serviceEndpoints;
      case "pods":
        return [claimPods, nodePodCounts] as const;
      default:
        return null;
    }
  }, [
    effectiveSort.key,
    warningEvents,
    metrics.pods,
    metrics.nodes,
    serviceEndpoints,
    claimPods,
    nodePodCounts,
  ]);
  // Intentionally follows only the sort-relevant key, not every cellContext
  // change: the context is passed to sortObjects but an unrelated Map update
  // must not invalidate the sorted array.
  const sortCellContext = useMemo(() => cellContext, [sortContextKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = useMemo(() => {
    const sortColumn = columns.find((column) => column.key === effectiveSort.key);
    const previousInput = sortedInputRef.current;
    const previousState = sortStateRef.current;
    let next: KubeObject[] | null = null;

    // Watch updates normally replace a few objects while keeping the input
    // order. If their sort value did not change, keep the existing order and
    // only swap the object references; a full O(n log n) sort is unnecessary.
    if (
      previousState &&
      previousState.key === effectiveSort.key &&
      previousState.direction === effectiveSort.direction &&
      previousState.context === sortCellContext &&
      previousInput.length === filtered.length
    ) {
      const changed = new Map<string, KubeObject>();
      let reusable = true;
      for (let index = 0; index < filtered.length; index += 1) {
        const old = previousInput[index];
        const row = filtered[index];
        if (old === row) continue;
        const oldKey = rowKey(old);
        const newKey = rowKey(row);
        if (oldKey !== newKey) {
          reusable = false;
          break;
        }
        if (sortColumn?.value) {
          const oldValue = sortColumn.value(old, sortCellContext);
          const newValue = sortColumn.value(row, sortCellContext);
          if (!Object.is(oldValue, newValue)) {
            reusable = false;
            break;
          }
        }
        changed.set(newKey, row);
      }
      if (reusable) {
        next =
          changed.size === 0
            ? sortedRef.current
            : sortedRef.current.map((row) => changed.get(rowKey(row)) ?? row);
      }
    }

    if (!next) next = sortObjects(filtered, sortColumn, effectiveSort.direction, sortCellContext);

    sortedInputRef.current = filtered;
    sortStateRef.current = {
      key: effectiveSort.key,
      direction: effectiveSort.direction,
      context: sortCellContext,
    };

    // A12: keep the previous identity when the order did not change.
    const prev = sortedRef.current;
    if (prev.length === next.length && next.every((row, index) => row === prev[index])) return prev;
    sortedRef.current = next;
    return next;
  }, [filtered, effectiveSort.key, effectiveSort.direction, columns, sortCellContext]);

  const [filterPanel, setFilterPanel] = useState<{ key: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ object: KubeObject; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [execTarget, setExecTarget] = useState<{ namespace: string; pod: string } | null>(null);
  const [attachTarget, setAttachTarget] = useState<{ namespace: string; pod: string } | null>(null);
  const [presetEditor, setPresetEditor] = useState<"labels" | "annotations" | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);

  // A20: filter option lists are built only while the popover is open, from
  // the current rows — closing it costs nothing on later list changes.
  const filterOptions = useMemo(() => {
    if (!filterPanel) return EMPTY_FILTER_OPTIONS;
    const column = columns.find((entry) => entry.key === filterPanel.key);
    return column ? buildFilterOptions(list.items, column, cellContext) : EMPTY_FILTER_OPTIONS;
  }, [filterPanel, list.items, columns, cellContext]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (hasOverlay()) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      // Mod+F focuses the table search too, except while Monaco's own find has
      // focus (the YAML editor handles it).
      const inMonaco = Boolean(target?.closest?.(".monaco-editor"));
      const inTerminal = Boolean(target?.closest?.(".xterm"));
      // Logs own the search shortcut while the focused pane shows the Logs tab
      // ("find in logs").
      const session = useSessionStore.getState().sessions[clusterId];
      const logsInDock = useCatalogStore.getState().settings?.logsInDock ?? true;
      const logsActive = Boolean(
        !logsInDock && session && !session.editor.minimized && activePaneOf(session)?.tab === "logs",
      );
      // Logs in the bottom dock own the search shortcut too; otherwise this
      // handler would focus the table search while the visible log viewer
      // opened its own find bar.
      const dockLogsActive = Boolean(
        session?.dock.open &&
          session.dock.tabs.some(
            (tab) => tab.kind === "logs" && tab.id === session.dock.activeTabId,
          ),
      );
      const find =
        matchesShortcut(event, SHORTCUTS.search) &&
        !inMonaco &&
        !inTerminal &&
        !logsActive &&
        !dockLogsActive;
      if ((matchesShortcut(event, SHORTCUTS.tableSearch) && !typing) || find) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    // Filters may reference columns hidden by a kind switch.
    if (filterPanel && !filterableKeys.has(filterPanel.key)) setFilterPanel(null);
  }, [filterPanel, filterableKeys]);

  useEffect(() => {
    setSelectedKeys(new Set());
  }, [kindStateKey, selectedNamespaces.join(",")]);

  useEffect(() => {
    setDialogError(null);
  }, [dialog?.type]);

  // Search and column filters run client-side over loaded rows. Pull the
  // remaining pages, so a name in page 2/3 (4000+ inventories) is still found.
  const wantsEveryPage =
    debouncedSearch.trim().length > 0 ||
    Object.values(kindState.filters).some((values) => values.length > 0);
  useEffect(() => {
    if (!wantsEveryPage || !list.hasMore) return;
    void list.loadAll();
  }, [wantsEveryPage, list.hasMore, list.loadAll]);

  if (!hasSession) return null;

  const setKindPatch = (patch: Partial<typeof kindState>) => {
    if (!resource) return;
    updateKindState(clusterId, resource.apiVersion, resource.kind, patch);
  };
  const setProblemsOnly = (value: boolean) => setKindPatch({ problemsOnly: value });

  /** Add (or relabel) a label/annotation column for the current kind. */
  const saveCustomColumn = (draft: {
    source: "label" | "annotation";
    key: string;
    name?: string;
  }) => {
    if (!resource) return;
    const key = draft.key.trim();
    if (!key) return;
    const name = draft.name?.trim();
    const current = settings?.customColumns ?? EMPTY_CUSTOM_COLUMNS;
    const existing = current.find(
      (column) =>
        column.apiVersion === resource.apiVersion &&
        column.kind === resource.kind &&
        column.source === draft.source &&
        column.key === key,
    );
    const next = existing
      ? current.map((column) =>
          column.id === existing.id
            ? { ...column, name: name ? name : undefined }
            : column,
        )
      : [
          ...current,
          {
            id: crypto.randomUUID(),
            apiVersion: resource.apiVersion,
            kind: resource.kind,
            source: draft.source,
            key,
            ...(name ? { name } : {}),
          },
        ];
    void updateSettings({ customColumns: next });
  };

  const removeCustomColumn = (id: string) => {
    void updateSettings({
      customColumns: (settings?.customColumns ?? EMPTY_CUSTOM_COLUMNS).filter(
        (column) => column.id !== id,
      ),
    });
  };

  const onSort = (key: string) => {
    // Explicit sorts are two-state and are persisted per kind; the first click
    // on a new column sorts ascending, the next one descending.
    const next: TableSort =
      effectiveSort.key === key && effectiveSort.direction === "asc"
        ? { key, direction: "desc" }
        : { key, direction: "asc" };
    setKindPatch({ sort: next });
    if (!columnOrderKey) return;
    void updateSettings({
      tableSorts: { ...(settings?.tableSorts ?? {}), [columnOrderKey]: next },
    });
  };

  const clearFilters = () => setKindPatch({ filters: {}, search: "" });

  const activeFilterChips = Object.entries(kindState.filters)
    .filter(([, values]) => values.length > 0)
    .map(([key, values]) => ({
      key,
      label: columns.find((column) => column.key === key)?.label ?? key,
      values,
    }));
  const filterCount = activeFilterChips.length;
  const filterableColumns = columns.filter((column) => filterableKeys.has(column.key));

  const openFilter = (column: ColumnDef, event: React.MouseEvent) => {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setFilterPanel({ key: column.key, x: rect.left, y: rect.bottom + 4 });
  };

  const openTab = (object: KubeObject, tab?: DetailTab) => {
    if (!resource) return;
    openDetails(clusterId, {
      clusterId,
      apiVersion: resource.apiVersion,
      kind: resource.kind,
      namespace: object.metadata?.namespace,
      name: object.metadata?.name,
    });
    if (tab) setDetailsTab(clusterId, tab);
  };

  const openExec = (object: KubeObject) => {
    const podNamespace = object.metadata?.namespace;
    const podName = object.metadata?.name;
    if (!podNamespace || !podName) return;
    setExecTarget({ namespace: podNamespace, pod: podName });
  };

  const openAttachDialog = (object: KubeObject) => {
    const podNamespace = object.metadata?.namespace;
    const podName = object.metadata?.name;
    if (!podNamespace || !podName) return;
    setAttachTarget({ namespace: podNamespace, pod: podName });
  };

  const toggleRowSelection = (object: KubeObject) => {
    const key = rowKey(object);
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /** Shift-click/Shift-Space applies one operation to the whole visible range. */
  const selectRowRange = (objects: KubeObject[], selected: boolean) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      for (const object of objects) {
        const key = rowKey(object);
        if (selected) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  };

  const toggleAllSelection = () => {
    setSelectedKeys((current) => {
      const visibleKeys = sorted.map(rowKey);
      const allSelected = visibleKeys.every((key) => current.has(key));
      if (allSelected) {
        const next = new Set(current);
        for (const key of visibleKeys) next.delete(key);
        return next;
      }
      return new Set([...current, ...visibleKeys]);
    });
  };

  const selectedObjects = useMemo(
    () => (selectedKeys.size === 0 ? EMPTY_SELECTED : list.items.filter((object) => selectedKeys.has(rowKey(object)))),
    [list.items, selectedKeys],
  );

  // A/B for the diff follow the order the user sees: the first selected row in
  // the table is the original side. `list.items` order can differ after sorting.
  const selectedInView = useMemo(
    () => (selectedKeys.size === 0 ? EMPTY_SELECTED : sorted.filter((object) => selectedKeys.has(rowKey(object)))),
    [sorted, selectedKeys],
  );
  const diffPair = selectedInView.length === 2 ? selectedInView : selectedObjects.length === 2 ? selectedObjects : [];
  /** Full identity of a row — used by the diff and by the compare pin. */
  const diffTarget = (object: KubeObject | undefined): ResourceKey | null =>
    object
      ? {
          clusterId,
          apiVersion: object.apiVersion ?? resource?.apiVersion ?? "",
          kind: object.kind ?? resource?.kind ?? "",
          namespace: object.metadata?.namespace,
          name: object.metadata?.name ?? "",
        }
      : null;
  const sameTarget = (a: ResourceKey, b: ResourceKey) =>
    a.clusterId === b.clusterId &&
    a.apiVersion === b.apiVersion &&
    a.kind === b.kind &&
    (a.namespace ?? "") === (b.namespace ?? "") &&
    a.name === b.name;
  const clusterName = (id: string) =>
    allClusters.find((cluster) => cluster.id === id)?.name ?? id.split("::").pop() ?? id;

  const presetEntries = (field: "labels" | "annotations"): Array<[string, string]> =>
    Object.entries(
      (field === "labels" ? settings?.labelPresets : settings?.annotationPresets) ?? {},
    ).sort(([left], [right]) => left.localeCompare(right));

  /** Applies every ticked saved label/annotation to every selected resource. */
  const applyPresets = async (field: "labels" | "annotations", keys: string[]) => {
    if (!resource || selectedObjects.length === 0 || keys.length === 0) return;
    const saved = (field === "labels" ? settings?.labelPresets : settings?.annotationPresets) ?? {};
    const values: Record<string, string> = {};
    for (const key of keys) {
      const value = saved[key];
      if (value !== undefined) values[key] = value;
    }
    const appliedKeys = Object.keys(values);
    if (appliedKeys.length === 0) return;
    const noun = field === "labels" ? "label" : "annotation";

    setBusy(true);
    let updated = 0;
    const failures: string[] = [];
    for (const object of selectedObjects) {
      try {
        await call(
          api.resources.patch({
            clusterId,
            apiVersion: object.apiVersion ?? resource.apiVersion,
            kind: object.kind ?? resource.kind,
            namespace: object.metadata?.namespace,
            name: object.metadata?.name ?? "",
            patch: { metadata: { [field]: values } },
          }),
        );
        updated += 1;
      } catch (patchError) {
        failures.push(`${object.metadata?.name}: ${errorText(patchError)}`);
      }
    }
    setBusy(false);
    setDialog(null);
    await list.refresh(true);
    if (failures.length === 0) {
      toast.success(
        `${appliedKeys.length} ${noun}${appliedKeys.length === 1 ? "" : "s"} set on ${updated} resource${updated === 1 ? "" : "s"}`,
        appliedKeys.join("\n"),
      );
      // Selection stays on purpose — applying presets is not destructive and
      // the same rows often get another preset afterwards.
    } else {
      toast.error(`Updated ${updated}, failed ${failures.length}`, failures.slice(0, 4).join("\n"));
    }
  };

  const deleteSelected = async () => {
    if (!resource || selectedObjects.length === 0) return;
    setBusy(true);
    let deleted = 0;
    const failures: string[] = [];
    for (const object of selectedObjects) {
      try {
        await call(
          api.resources.delete({
            clusterId,
            apiVersion: resource.apiVersion,
            kind: resource.kind,
            namespace: object.metadata?.namespace,
            name: object.metadata?.name,
            propagationPolicy: "Background",
          }),
        );
        deleted += 1;
      } catch (deleteError) {
        failures.push(`${object.metadata?.name}: ${errorText(deleteError)}`);
      }
    }
    setBusy(false);
    setDialog(null);
    setSelectedKeys(new Set());
    await list.refresh(true);
    if (failures.length === 0) {
      toast.success(`${deleted} ${resource.kind}${deleted === 1 ? "" : "s"} deleted`);
    } else {
      toast.error(
        `Deleted ${deleted}, failed ${failures.length}`,
        failures.slice(0, 4).join("\n"),
      );
    }
  };

  const deleteObject = async () => {
    if (!resource || !dialog?.object) return;
    const mode = dialog.deleteMode ?? "delete";
    setDialogError(null);
    setBusy(true);
    try {
      await call(
        api.resources.delete({
          clusterId,
          apiVersion: resource.apiVersion,
          kind: resource.kind,
          namespace: dialog.object.metadata?.namespace,
          name: dialog.object.metadata?.name,
          propagationPolicy: "Background",
          deleteMode: mode,
        }),
      );
      toast.success(
        mode === "force_delete"
          ? "Resource force-deleted"
          : mode === "force_finalize"
            ? "Finalizers cleared — deletion will complete"
            : "Resource deleted",
        `${resource.kind}/${dialog.object.metadata?.name}`,
      );
      setDialog(null);
      await list.refresh(true);
    } catch (error) {
      setDialogError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const restartObject = async () => {
    if (!resource || !dialog?.object) return;
    setDialogError(null);
    setBusy(true);
    try {
      await restartWorkload({
        clusterId,
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        namespace: dialog.object.metadata?.namespace,
        name: dialog.object.metadata?.name,
      });
      toast.success("Rollout restarted", dialog.object.metadata?.name);
      setDialog(null);
      await list.refresh(true);
    } catch (error) {
      setDialogError(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const scaleObject = async (replicas: number) => {
    if (!resource || !dialog?.object) return;
    setBusy(true);
    try {
      await scaleWorkload(
        {
          clusterId,
          apiVersion: resource.apiVersion,
          kind: resource.kind,
          namespace: dialog.object.metadata?.namespace,
          name: dialog.object.metadata?.name,
        },
        replicas,
      );
      toast.success("Scaled", `${dialog.object.metadata?.name} → ${replicas} replicas`);
      setDialog(null);
      await list.refresh(true);
    } catch (error) {
      toast.error("Scale failed", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  if (selectedKind?.kind === "__overview__") {
    // The editor area must stay mounted next to the overview too: otherwise
    // switching to a cluster whose table sits on Overview unmounts it, and
    // switching back replays the editor's opening animation despite its tabs
    // never having been closed.
    return (
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ClusterOverview clusterId={clusterId} active={active} />
        </div>
        {side}
      </div>
    );
  }

  if (!resource) {
    return (
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col">
          <EmptyState
            icon={<FileCode />}
            title={tr("Select a resource kind")}
            description="Pick a Kubernetes resource from the catalog on the left, or expand a CRD group."
          />
        </div>
        {side}
      </div>
    );
  }

  const Icon = getKindIcon(resource.kind, resource.group);
  const lowerKind = resource.kind.toLowerCase();
  const caps = workloadCapabilities(resource.kind, resource.apiVersion);
  const canScale = caps.scalable;
  const canRestart = caps.restartable;
  const canPause = caps.pausable;
  const canSuspend = caps.suspendable;
  // Built-in row actions only: a CRD can be named `Pod`/`Node` in its own group.
  const isCustom = resource.isCrd;
  const isPod = !isCustom && lowerKind === "pod";
  const isNode = !isCustom && lowerKind === "node";

  const toggleCordon = async (object: KubeObject): Promise<string | null> => {
    if (!resource) return "Resource is not available.";
    const cordoned = Boolean(object.spec?.unschedulable);
    try {
      await call(
        api.resources.patch({
          clusterId,
          apiVersion: resource.apiVersion,
          kind: resource.kind,
          namespace: object.metadata?.namespace,
          name: object.metadata?.name,
          patch: { spec: { unschedulable: !cordoned } },
        }),
      );
      toast.success(cordoned ? "Node uncordoned" : "Node cordoned", object.metadata?.name);
      await list.refresh(true);
      return null;
    } catch (error) {
      return errorText(error);
    }
  };

  const toggleSuspend = async (object: KubeObject) => {
    if (!resource) return;
    const suspended = isSuspended(object);
    try {
      await setWorkloadSuspended(
        {
          clusterId,
          apiVersion: resource.apiVersion,
          kind: resource.kind,
          namespace: object.metadata?.namespace,
          name: object.metadata?.name,
        },
        !suspended,
      );
      toast.success(suspended ? "Resource resumed" : "Resource suspended", object.metadata?.name);
      await list.refresh(true);
    } catch (error) {
      toast.error(suspended ? "Resume failed" : "Suspend failed", errorText(error));
    }
  };

  const togglePause = async (object: KubeObject) => {
    if (!resource) return;
    const paused = isDeploymentPaused(object);
    try {
      await setWorkloadPaused(
        {
          clusterId,
          apiVersion: resource.apiVersion,
          kind: resource.kind,
          namespace: object.metadata?.namespace,
          name: object.metadata?.name,
        },
        !paused,
      );
      toast.success(paused ? "Rollout resumed" : "Rollout paused", object.metadata?.name);
      await list.refresh(true);
    } catch (error) {
      toast.error(paused ? "Resume failed" : "Pause failed", errorText(error));
    }
  };
  const triggerObject = async (object: KubeObject) => {
    try {
      const name = await triggerCronJob(clusterId, object);
      toast.success("CronJob triggered", `Created Job ${name}`);
      await list.refresh(true);
    } catch (error) {
      toast.error("Trigger failed", errorText(error));
    }
  };
  const contextObject = menu?.object;
  const contextTarget = diffTarget(contextObject);
  const contextIsPinned = Boolean(contextTarget && compareSelection && sameTarget(contextTarget, compareSelection));
  const deleteMode = dialog?.deleteMode ?? "delete";

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-theme-surface">
      <span className="sr-only" role="status" aria-atomic="true">
        {detailAnnouncement}
      </span>
      <div
        role="toolbar"
        aria-label={tr("Resource browser toolbar")}
        className="sticky top-0 z-10 flex h-[var(--shell-toolbar-height)] min-w-0 shrink-0 items-center gap-2 overflow-hidden border-b border-theme-border bg-theme-base px-3"
        style={{ "--font-scale": String(toolbarScale) } as CSSProperties}
      >
        {selectedKeys.size > 0 ? (
          <BulkToolbar
            count={selectedKeys.size}
            allVisibleSelected={
              sorted.length > 0 && sorted.every((row) => selectedKeys.has(rowKey(row)))
            }
            onToggleVisible={toggleAllSelection}
            onClear={() => setSelectedKeys(new Set())}
            onLabels={() => setDialog({ type: "bulk-metadata", applyField: "labels" })}
            onAnnotate={() => setDialog({ type: "bulk-metadata", applyField: "annotations" })}
            onCopy={() => setDialog({ type: "copy-names" })}
            onDiff={() =>
              setDialog({
                type: "diff",
                diffLeft: diffTarget(diffPair[0]) ?? undefined,
                diffRight: diffTarget(diffPair[1]) ?? undefined,
              })
            }
            onDelete={() => setDialog({ type: "bulk-delete" })}
            canDelete={canDelete}
            canPatch={canPatch}
            diffEnabled={diffPair.length === 2}
            showDiff={resource?.kind !== "HelmRelease"}
            diffTitle={
              diffPair.length === 2
                ? `Diff ${diffPair[0].metadata?.name} ↔ ${diffPair[1].metadata?.name}`
                : "Select exactly two resources to compare their YAML"
            }
          />
        ) : (
          <>
        <Icon className="h-4 w-4 shrink-0 text-accent-text" />
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="truncate text-[length:var(--type-body)] font-semibold text-theme-text-primary">
            {kindLabel(resource.kind, resource.plural)}
          </h1>
          <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary tabular-nums">
            {filtered.length !== list.items.length ? `${filtered.length} / ` : ""}
            {list.total ?? list.items.length}
          </span>
        </div>
        <SiblingSwitcher clusterId={clusterId} resources={resources} />

        <div className="ml-auto flex min-w-0 shrink items-center gap-1.5">
          {resource.namespaced ? (
            <NamespacePicker
              namespaces={namespaces}
              value={selectedNamespaces}
              recent={recentNamespaces}
              onChange={applyNamespaceSelection}
              showSystemNamespaces={settings?.showSystemNamespaces ?? true}
              onShowSystemNamespacesChange={(show) => void updateSettings({ showSystemNamespaces: show })}
              width={settings?.tableNamespaceWidth ?? 0}
              onWidthChange={(width) => void updateSettings({ tableNamespaceWidth: width })}
            />
          ) : null}

          <div
            ref={searchWrapRef}
            className="relative min-w-0 shrink-0"
            style={{ width: `${settings?.tableSearchWidth ?? 300}px` }}
          >
            <SearchInput
              ref={searchRef}
              value={kindState.search}
              onChange={(search) => setKindPatch({ search })}
              regex={kindState.regex}
              onRegexChange={(regex) => setKindPatch({ regex })}
              regexError={searchError}
              trailing={
                <div className="flex items-center gap-0.5" role="group" aria-label={tr("Search field")}>
                  <Tooltip
                    side="bottom"
                    content={
                      <div className="max-w-[300px] space-y-0.5">
                        <div className="font-medium text-theme-text-primary">{tr("Search all fields")}</div>
                        <div>{tr("Name, namespace, UID and labels, plus fields for the open kind.")}</div>
                        <div>
                          {tr("Pods also match node, IP, ports and container states; Services selector/ports; Nodes addresses and versions; Events message/reason; ConfigMaps and Secrets match their data keys.")}
                        </div>
                        <div className="text-theme-text-tertiary">
                          {tr("On by default. Click to search names only; label and annotation modes switch it off automatically.")}
                        </div>
                      </div>
                    }
                  >
                    <button
                      type="button"
                      aria-pressed={searchField === "general"}
                      aria-label={tr("Search all fields")}
                      title={
                        searchField === "general"
                          ? tr("Search all fields (click for names only)")
                          : tr("Search all fields")
                      }
                      onClick={() =>
                        setKindPatch({ searchField: searchField === "general" ? "name" : "general" })
                      }
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                        searchField === "general"
                          ? "bg-skyhook-500/20 text-accent-text"
                          : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                      )}
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip
                    side="bottom"
                    content={
                      <div className="space-y-0.5">
                        <div className="font-medium text-theme-text-primary">{tr("Search by label")}</div>
                        <div><span className="font-mono">{tr("key")}</span> {tr("— any label key")}</div>
                        <div><span className="font-mono">{tr("key=value")}</span> {tr("or")} <span className="font-mono">{tr("key: value")}</span></div>
                        <div><span className="font-mono">{tr("=value")}</span> {tr("— any key with that value")}</div>
                        <div>{tr("Regex works; without a separator it spans the whole")} <span className="font-mono">{tr("key=value")}</span> {tr("pair.")}</div>
                      </div>
                    }
                  >
                    <button
                      type="button"
                      aria-pressed={searchField === "labels"}
                      aria-label={tr("Search by label keys")}
                      title={tr("Search by label keys")}
                      onClick={() => setKindPatch({ searchField: searchField === "labels" ? "general" : "labels" })}
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                        searchField === "labels"
                          ? "bg-skyhook-500/20 text-accent-text"
                          : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                      )}
                    >
                      <Tags className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip
                    side="bottom"
                    content={
                      <div className="space-y-0.5">
                        <div className="font-medium text-theme-text-primary">{tr("Search by annotation")}</div>
                        <div><span className="font-mono">{tr("key")}</span> {tr("— any annotation key")}</div>
                        <div><span className="font-mono">{tr("key=value")}</span> {tr("or")} <span className="font-mono">{tr("key: value")}</span></div>
                        <div><span className="font-mono">{tr("=value")}</span> {tr("— any key with that value")}</div>
                        <div>{tr("Regex works; without a separator it spans the whole")} <span className="font-mono">{tr("key=value")}</span> {tr("pair.")}</div>
                      </div>
                    }
                  >
                    <button
                      type="button"
                      aria-pressed={searchField === "annotations"}
                      aria-label={tr("Search by annotation keys")}
                      title={tr("Search by annotation keys")}
                      onClick={() => setKindPatch({ searchField: searchField === "annotations" ? "general" : "annotations" })}
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                        searchField === "annotations"
                          ? "bg-skyhook-500/20 text-accent-text"
                          : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                      )}
                    >
                      <ScrollText className="h-3.5 w-3.5" />
                    </button>
                  </Tooltip>
                </div>
              }
              placeholder={
                searchField === "labels"
                  ? tr("Search label keys or key=value…")
                  : searchField === "annotations"
                    ? tr("Search annotation keys or key=value…")
                    : searchField === "name"
                      ? tr("Search {kind} by name…", {
                          kind: kindLabel(resource.kind, resource.plural),
                        })
                      : tr("Search {kind}…", {
                          kind: kindLabel(resource.kind, resource.plural),
                        })
              }
              title={
                searchField === "labels"
                  ? tr("Matches label keys; add =value or : value to narrow the value. Regex applies.")
                  : searchField === "annotations"
                    ? tr("Matches annotation keys; add =value or : value to narrow the value. Regex applies.")
                    : searchField === "name"
                      ? tr("Matches the resource name only. Turn All fields back on for namespace, labels and kind-specific values.")
                      : tr("Matches name, namespace, UID, labels and kind-specific fields (for Pods: node, IP, ports, status). Use column filters for other cells.")
              }
              size="md"
            />
            <ToolbarResizer
              targetRef={searchWrapRef}
              min={160}
              max={640}
              onCommit={(width) => void updateSettings({ tableSearchWidth: width })}
              onReset={() => void updateSettings({ tableSearchWidth: 300 })}
              label="Resize the search box"
            />
          </div>

          {settings?.tableFilterButtons
            ? [...filterableKeys]
                // A hidden column should not advertise itself in the toolbar. Only
                // keep it when a filter is active, otherwise there would be no way
                // to see or clear it.
                .filter((key) => !hidden.has(key) || (kindState.filters[key]?.length ?? 0) > 0)
                .slice(0, 3)
                .map((key) => {
                  const column = columns.find((entry) => entry.key === key);
                  if (!column) return null;
                  const count = kindState.filters[key]?.length ?? 0;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={(event) => openFilter(column, event)}
                      className={cn(
                        "hidden h-8 items-center gap-1 rounded-lg border px-2 text-[length:var(--type-meta)] transition-colors lg:flex",
                        count > 0
                          ? "border-skyhook-500/40 bg-skyhook-500/10 text-accent-text"
                          : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                      )}
                      title={tr("Filter by {column}", { column: tr(column.label) })}
                    >
                      <ListFilter className="h-3 w-3" />
                      <span className="hidden xl:inline">{tr(column.label)}</span>
                      {count > 0 ? <span className="font-mono">{count}</span> : null}
                    </button>
                  );
                })
            : null}
          <Menu
            width={250}
            align="end"
            trigger={({ open, toggle }) => (
              <Tooltip
                side="bottom"
                disabled={open}
                content={
                  <div className="space-y-0.5">
                    <div className="font-medium text-theme-text-primary">{tr("Quick filters")}</div>
                    <div>
                      {tr("Filter the table by status and column values, or show only resources with warnings and errors. Active filters stay highlighted.")}
                    </div>
                  </div>
                }
              >
                <button
                  ref={filtersButtonRef}
                  type="button"
                  onClick={toggle}
                  aria-label={tr("Filters")}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-md border px-2 text-[length:var(--type-meta)] font-medium transition-colors focus-ring",
                    filterCount > 0 || problemsOnly
                      ? "border-skyhook-500/40 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
                    open && "bg-theme-hover",
                  )}
                >
                  <ListFilter className="h-3.5 w-3.5" />
                  {filterCount > 0 ? (
                    <span className="rounded bg-skyhook-500/20 px-1 font-mono text-[length:var(--type-meta)]">
                      {filterCount}
                    </span>
                  ) : null}
                  {problemsOnly ? (
                    <span className="rounded bg-status-warning-bg px-1 font-mono text-[length:var(--type-meta)] text-status-warning">
                      !
                    </span>
                  ) : null}
                </button>
              </Tooltip>
            )}
          >
            {({ close }) => (
              <>
                <MenuLabel>{tr("Quick filters")}</MenuLabel>
                <MenuItem
                  icon={<TriangleExclamationPoint className="h-3.5 w-3.5" />}
                  shortcut={problemsOnly ? "✓" : undefined}
                  onClick={() => {
                    setProblemsOnly(!problemsOnly);
                    close();
                  }}
                >
                  {tr("Problems only")}{problemCount > 0 ? ` (${problemCount})` : ""}
                </MenuItem>
                <MenuSeparator />
                <MenuLabel>{tr("Column filters")}</MenuLabel>
                {filterableColumns.length === 0 ? (
                  <MenuItem disabled>{tr("No filterable columns")}</MenuItem>
                ) : (
                  filterableColumns.map((column) => {
                    const count = kindState.filters[column.key]?.length ?? 0;
                    return (
                      <MenuItem
                        key={column.key}
                        icon={<ListFilter className="h-3.5 w-3.5" />}
                        shortcut={count > 0 ? String(count) : undefined}
                        onClick={() => {
                          const rect = filtersButtonRef.current?.getBoundingClientRect();
                          if (rect) {
                            setFilterPanel({
                              key: column.key,
                              x: Math.max(8, rect.right - 260),
                              y: rect.bottom + 4,
                            });
                          }
                          close();
                        }}
                      >
                        {tr(column.label)}
                      </MenuItem>
                    );
                  })
                )}
                <MenuSeparator />
                <MenuItem
                  icon={<X className="h-3.5 w-3.5" />}
                  disabled={filterCount === 0 && !problemsOnly}
                  onClick={() => {
                    clearFilters();
                    setProblemsOnly(false);
                    close();
                  }}
                >
                  {tr("Clear all filters")}
                </MenuItem>
              </>
            )}
          </Menu>
          <ColumnPicker
            columns={columns}
            hidden={hidden}
            pinned={pinnedKeys}
            resource={resource}
            customColumns={customColumnsForKind}
            onSaveCustomColumn={saveCustomColumn}
            onRemoveCustomColumn={removeCustomColumn}
            onTogglePin={(key) =>
              setKindPatch({
                pinnedColumns: pinnedKeys.has(key)
                  ? kindState.pinnedColumns.filter((entry) => entry !== key)
                  : [...kindState.pinnedColumns, key],
              })
            }
            onChange={(next) => setKindPatch({ hiddenColumns: next })}
            onReset={() => {
              setKindPatch({ hiddenColumns: [], pinnedColumns: [] });
              if (!columnOrderKey) return;
              const next = { ...(settings?.tableColumnOrder ?? {}) };
              delete next[columnOrderKey];
              void updateSettings({ tableColumnOrder: next });
            }}
            onMove={(key, direction) => {
              if (!resource) return;
              const keys = columns.map((column) => column.key);
              const index = keys.indexOf(key);
              const target = direction === "up" ? index - 1 : index + 1;
              if (index < 0 || target < 0 || target >= keys.length) return;
              [keys[index], keys[target]] = [keys[target], keys[index]];
              void updateSettings({
                tableColumnOrder: {
                  ...(settings?.tableColumnOrder ?? {}),
                  [columnOrderKey]: keys,
                },
              });
            }}
          />

          <div className="hidden lg:flex">
            <Tooltip
              side="bottom"
              content={
                <>
                  <span className="block font-medium text-theme-text-primary">{tr("Reload data")}</span>
                  <span className="mt-0.5 block">
                    {tr("Refresh visible resources now and reset the auto-refresh timer.")}
                  </span>
                </>
              }
            >
              <button
                type="button"
                onClick={() => {
                  void list.refresh(false, true);
                  if (list.watchState === "error") list.restartWatch();
                }}
                className="shell-icon-button h-8 w-8"
                aria-label={tr("Reload data")}
                disabled={list.loading}
              >
                <RotateCw className={cn("h-4 w-4", list.loading && "animate-spin")} />
              </button>
            </Tooltip>
          </div>

          <Menu
            width={220}
            align="end"
            trigger={({ open, toggle }) => (
              <button
                type="button"
                onClick={toggle}
                className={cn("shell-icon-button h-8 w-8 lg:hidden", open && "bg-theme-hover text-theme-text-primary")}
                title={tr("More table actions")}
                aria-label={tr("More table actions")}
                aria-haspopup="menu"
                aria-expanded={open}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            )}
          >
            {({ close }) => (
              <>
                <MenuLabel>{tr("Table")}</MenuLabel>
                <MenuItem
                  icon={<RotateCw className="h-3.5 w-3.5" />}
                  onClick={() => {
                    void list.refresh(false, true);
                    if (list.watchState === "error") list.restartWatch();
                    close();
                  }}
                >
                  {tr("Reload data")}
                </MenuItem>
              </>
            )}
          </Menu>

          {resource?.kind === "HelmRelease" ? null : (
            <Menu
              width={250}
              align="end"
              trigger={({ open: menuOpen, toggle }) => (
                <Button
                  variant="primary"
                  size="md"
                  className="w-[112px] justify-center"
                  disabled={!canCreate}
                  title={canCreate ? tr("Create resource") : tr("Not permitted")}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={toggle}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">{tr("Create")}</span>
                  <span className="lg:hidden">{tr("New")}</span>
                  <ChevronDown className="h-3 w-3" />
                </Button>
              )}
            >
              {({ close }) => (
                <>
                  <MenuLabel>{tr("Create")}</MenuLabel>
                  {settings?.guidedCreate ? (
                    <>
                      <MenuItem
                        icon={<Wand2 className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setCreateOpen(true);
                          close();
                        }}
                      >
                        {tr("Guided create…")}
                      </MenuItem>
                      <MenuItem
                        icon={<FileCode className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setSnippetOpen(true);
                          close();
                        }}
                      >
                        {tr("From snippet…")}
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem
                        icon={<FileCode className="h-3.5 w-3.5" />}
                        onClick={() => {
                          openYamlTab(clusterId);
                          close();
                        }}
                      >
                        {tr("Blank YAML")}
                      </MenuItem>
                    </>
                  ) : (
                    <>
                      <MenuItem
                        icon={<FileCode className="h-3.5 w-3.5" />}
                        onClick={() => {
                          openYamlTab(clusterId);
                          close();
                        }}
                      >
                        {tr("Blank YAML")}
                      </MenuItem>
                      <MenuItem
                        icon={<FileCode className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setSnippetOpen(true);
                          close();
                        }}
                      >
                        {tr("From snippet…")}
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem
                        icon={<Wand2 className="h-3.5 w-3.5" />}
                        onClick={() => {
                          setCreateOpen(true);
                          close();
                        }}
                      >
                        {tr("Guided create…")}
                      </MenuItem>
                    </>
                  )}
                </>
              )}
            </Menu>
          )}
        </div>
          </>
        )}
      </div>

      {/* Toolbar above spans the full width; the editor area is rendered as a
          root-level overlay (after this row) so it paints above Create /
          Reload data / search as well as the table. */}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {list.watchState === "error" ? (
        <div role="status" className="flex h-7 shrink-0 items-center gap-2 border-b border-status-warning-border bg-status-warning-bg px-3 text-[length:var(--type-meta)] text-status-warning">
          <Pause className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">
            {tr("Live updates stopped")}
            {refreshSeconds ? ` — polling every ${refreshSeconds}s` : " — showing the last loaded data"}
            .
          </span>
          <button
            type="button"
            className="ml-auto shrink-0 underline hover:no-underline"
            onClick={() => list.restartWatch()}
          >
            {tr("Reconnect watch")}
          </button>
        </div>
      ) : null}

      {compareSelection ? (
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-theme-border bg-skyhook-500/10 px-3 text-[length:var(--type-meta)]">
          <ArrowLeftRight className="h-3 w-3 shrink-0 text-accent-text" />
          <span className="shrink-0 text-accent-text">{tr("For comparison")}</span>
          <span className="min-w-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
            {compareSelection.kind}/{compareSelection.namespace ? `${compareSelection.namespace}/` : ""}
            {compareSelection.name}
          </span>
          <span className="shrink-0 text-theme-text-tertiary">· {clusterName(compareSelection.clusterId)}</span>
          <span className="ml-auto hidden min-w-0 truncate text-theme-text-tertiary lg:inline">
            {tr("Open another resource&apos;s ⋮ menu → Compare with selected")}
          </span>
          <button
            type="button"
            className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary lg:ml-0"
            title={tr("Clear comparison selection")}
            onClick={() => setCompareSelection(null)}
          >
            <X className="h-3 w-3" />
            {tr("Clear")}
          </button>
        </div>
      ) : null}

      {problemsOnly ? (
        <div role="status" className="flex h-7 shrink-0 items-center gap-2 border-b border-status-warning-border bg-status-warning-bg px-3 text-[length:var(--type-meta)] text-status-warning">
          <TriangleExclamationPoint className="h-3 w-3" aria-hidden="true" />
          {tr("Showing")} {problemCount} {tr("resource")}{problemCount === 1 ? "" : "s"} {tr("with warning/error status")}
          <button type="button" className="ml-auto underline" onClick={() => setProblemsOnly(false)}>
            {tr("clear")}
          </button>
        </div>
      ) : null}

      {activeFilterChips.length > 0 ? (
        <div className="flex h-8 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-theme-border bg-theme-base/60 px-3">
          <span className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">{tr("Filters")}</span>
          {activeFilterChips.map((chip) => (
            <span
              key={chip.key}
              className="flex items-center gap-1 rounded-md border border-skyhook-500/30 bg-skyhook-500/10 px-1.5 py-0.5 text-[length:var(--type-meta)] text-accent-text"
            >
              <span className="text-theme-text-tertiary">{chip.label}:</span>
              <span className="max-w-[16rem] truncate">{chip.values.join(", ")}</span>
              <button
                type="button"
                className="rounded p-0.5 hover:bg-skyhook-500/20 focus-ring"
                title={tr("Remove {label} filter", { label: chip.label })}
                aria-label={tr("Remove {label} filter", { label: chip.label })}
                onClick={() => {
                  const next = { ...kindState.filters };
                  delete next[chip.key];
                  setKindPatch({ filters: next });
                }}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
          <button
            type="button"
            className="ml-auto shrink-0 text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
            onClick={clearFilters}
          >
            {tr("Clear all")}
          </button>
        </div>
      ) : null}

      {list.error ? (
        <div className="p-3">
          <InlineError
            title={tr("Could not list {kind}", { kind: resource.kind })}
            message={list.error}
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void list.refresh(false, true);
                  if (list.watchState === "error") list.restartWatch();
                }}
              >
                {tr("Retry")}
              </Button>
            }
          />
        </div>
      ) : (
        <ResourceTable
          rows={sorted}
          columns={visible}
          clusterId={clusterId}
          showNamespace={showNamespace}
          sort={effectiveSort}
          onSort={onSort}
          selectedRef={selectedRef}
          onOpen={(object) => openTab(object)}
          onContextMenu={(object, event) => {
            // Helm releases have no mutating actions: the menu would only offer
            // API calls that cannot succeed.
            if (resource?.kind === "HelmRelease") return;
            setMenu({ object, x: event.clientX, y: event.clientY });
          }}
          onRowMenu={(object, event) => {
            if (resource?.kind === "HelmRelease") return;
            const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
            setMenu({ object, x: rect.left, y: rect.bottom + 4 });
          }}
          pinnedKeys={pinnedKeys}
          onFilterColumn={openFilter}
          columnWidths={columnWidths}
          onResizeEnd={(key, width, allWidths) => {
            if (!resource) return;
            const widths = allWidths ?? { [key]: width };
            const next = { ...(settings?.tableColumnWidths ?? {}) };
            for (const [columnKey, columnWidth] of Object.entries(widths)) {
              next[`${resource.apiVersion}|${resource.kind}|${columnKey}`] = columnWidth;
            }
            void updateSettings({ tableColumnWidths: next });
          }}
          onResetColumnWidth={(key) => {
            if (!resource) return;
            const next = { ...(settings?.tableColumnWidths ?? {}) };
            delete next[`${resource.apiVersion}|${resource.kind}|${key}`];
            delete next[`${resource.kind}|${key}`];
            void updateSettings({ tableColumnWidths: next });
          }}
          filterableKeys={filterableKeys}
          rowHeight={settings?.tableRowHeight ?? 36}
          tableTextSize={settings?.tableTextSize ?? 14}
          fontScale={settings?.fontScale ?? 1}
          borders={settings?.tableBorders ?? true}
          middleEllipsis={settings?.tableMiddleEllipsis ?? false}
          podMetrics={metrics.pods}
          nodeMetrics={metrics.nodes}
          onSelectNamespace={(namespace) => applyNamespaceSelection([namespace])}
          onOpenNode={(name) =>
            openDetails(clusterId, { clusterId, apiVersion: "v1", kind: "Node", name })
          }
          onOpenRef={openRef}
          claimPods={claimPods}
          serviceEndpoints={serviceEndpoints}
          warnings={warningEvents}
          nodePodCounts={nodePodCounts}
          hideRowMenu={resource?.kind === "HelmRelease"}
          selectionMode={resource?.kind !== "HelmRelease"}
          selectedKeys={selectedKeys}
          onToggleRow={toggleRowSelection}
          onSelectRows={selectRowRange}
          onToggleAll={toggleAllSelection}
          loading={list.loading}
          emptyState={
            <EmptyState
              icon={<CircleCheck />}
              title={
                problemsOnly
                  ? tr("No problem resources")
                  : kindState.search || activeFilterChips.length
                    ? tr("No matching resources")
                    : `No ${kindLabel(resource.kind, resource.plural)}`
              }
              description={
                problemsOnly
                  ? tr("No loaded resource has a warning or error status. Turn off Problems to see every resource in this scope.")
                  : kindState.search || activeFilterChips.length
                    ? tr("Adjust the search or clear the filters.")
                    : tr("Nothing exists in this scope. Create one with YAML or switch namespaces.")
              }
              action={
                problemsOnly ? (
                  <Button size="sm" variant="secondary" onClick={() => setProblemsOnly(false)}>
                    {tr("Turn off Problems")}
                  </Button>
                ) : kindState.search || activeFilterChips.length ? (
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    {tr("Clear search and filters")}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      )}


      <div className="flex h-7 shrink-0 items-center gap-3 border-t border-theme-border bg-theme-base px-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
        <span>
          {tr("{loaded} loaded", { loaded: list.items.length })}
          {list.total !== null && list.total > list.items.length
            ? ` ${tr("of {total}", { total: list.total })}`
            : ""}
        </span>
        <span className="text-theme-text-disabled">·</span>
        <span className="font-mono">{resource.apiVersion}/{resource.kind}</span>
        <span className="text-theme-text-disabled">·</span>
        <span>{resource.isCrd ? tr("Custom resource") : tr("Built-in resource")}</span>
        <Freshness
          loading={list.loading}
          watchState={list.watchState}
          lastUpdated={list.lastUpdated}
          refreshSeconds={refreshSeconds}
          lowLoad={lowApiLoad}
          onToggleLowLoad={() => void updateSettings({ reduceApiLoad: !lowApiLoad })}
          watchEnabled={watchEnabled}
          onToggleWatch={() => void updateSettings({ liveWatch: !watchEnabled })}
        />
        {list.loadingAll || list.loadingMore ? (
          <LoadProgress
            label={list.loadingAll ? tr("Fetching all pages") : tr("Loading more")}
            loaded={list.items.length}
            total={list.total}
          />
        ) : list.hasMore ? (
          <button
            type="button"
            className="ml-auto flex h-5 items-center gap-1 rounded-md border border-skyhook-500/40 bg-skyhook-500/10 px-2 font-medium text-accent-text transition-colors hover:bg-skyhook-500/20 disabled:opacity-50"
            onClick={() => void list.loadMore()}
            disabled={list.loadingAll}
            title={tr("Fetch the next 2000 resources; search loads every page automatically")}
          >
            <ChevronDown className="h-3 w-3" />
            {tr("Load 2000 more")}
            {list.total !== null
              ? ` (${tr("{count} left", { count: Math.max(0, list.total - list.items.length) })})`
              : ""}
          </button>
        ) : (
          <span className="ml-auto">{tr("{count} visible", { count: filtered.length })}</span>
        )}
      </div>

        </div>
      </div>
      {side}

      {filterPanel ? (
        <FilterPopover
          x={filterPanel.x}
          y={filterPanel.y}
          column={columns.find((column) => column.key === filterPanel.key)!}
          options={filterOptions}
          selected={kindState.filters[filterPanel.key] ?? []}
          onChange={(values) =>
            setKindPatch({ filters: { ...kindState.filters, [filterPanel.key]: values } })
          }
          onClose={() => setFilterPanel(null)}
        />
      ) : null}

      <ContextMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        onClose={() => setMenu(null)}
        width={240}
      >
        <MenuLabel>{contextObject ? `${resource.kind}/${contextObject.metadata?.name}` : ""}</MenuLabel>
        <MenuItem
          icon={<ScrollText className="h-3.5 w-3.5" />}
          onClick={() => {
            if (contextObject) openTab(contextObject);
            setMenu(null);
          }}
        >
          {tr("Open details")}
        </MenuItem>
        <MenuItem
          icon={<FileCode className="h-3.5 w-3.5" />}
          onClick={() => {
            if (contextObject) {
              const key = diffTarget(contextObject);
              if (key && (settings?.yamlInDock ?? true)) openYamlTab(clusterId, key, true);
              else openTab(contextObject, "yaml");
            }
            setMenu(null);
          }}
        >
          {tr("Edit YAML")}
        </MenuItem>
        <MenuItem
          icon={<Diff className="h-3.5 w-3.5" />}
          onClick={() => {
            if (contextTarget) {
              setCompareSelection(contextTarget);
              toast.success(
                "Selected for comparison",
                `${contextTarget.kind}/${contextTarget.name} · ${clusterName(contextTarget.clusterId)}`,
              );
            }
            setMenu(null);
          }}
        >
          {tr("Select for comparison")}
        </MenuItem>
        {compareSelection && contextTarget ? (
          contextIsPinned ? (
            <MenuItem
              icon={<X className="h-3.5 w-3.5" />}
              onClick={() => {
                setCompareSelection(null);
                setMenu(null);
              }}
            >
              {tr("Clear comparison selection")}
            </MenuItem>
          ) : (
            <MenuItem
              icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
              onClick={() => {
                setDialog({ type: "diff", diffLeft: compareSelection, diffRight: contextTarget });
                setMenu(null);
              }}
            >
              {tr("Compare with selected")}
            </MenuItem>
          )
        ) : null}
        <MenuItem
          icon={<Tags className="h-3.5 w-3.5" />}
          disabled={!canPatch}
          onClick={() => {
            setDialog({ type: "labels", object: contextObject });
            setMenu(null);
          }}
        >
          {tr("Labels / annotations…")}
        </MenuItem>        {isPod ? (
          <MenuItem
            icon={<ScrollText className="h-3.5 w-3.5" />}
            onClick={() => {
              if (contextObject) openTab(contextObject, "logs");
              setMenu(null);
            }}
          >
            {tr("Logs")}
          </MenuItem>
        ) : null}
        {isPod ? (
          <MenuItem
            icon={<SquareTerminal className="h-3.5 w-3.5" />}
            onClick={() => {
              if (contextObject) openAttachDialog(contextObject);
              setMenu(null);
            }}
          >
            {tr("Attach…")}
          </MenuItem>
        ) : null}
        {isPod ? (
          <MenuItem
            icon={<SquareTerminal className="h-3.5 w-3.5" />}
            onClick={() => {
              if (contextObject) openExec(contextObject);
              setMenu(null);
            }}
          >
            {tr("Exec shell")}
          </MenuItem>
        ) : null}
        {isNode ? (
          <MenuItem
            icon={<Ban className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              if (!contextObject) return;
              setDialog({ type: "cordon", object: contextObject });
              setMenu(null);
            }}
          >
            {contextObject?.spec?.unschedulable ? tr("Uncordon node") : tr("Cordon node")}
          </MenuItem>
        ) : null}
        {canScale ? (
          <MenuItem
            icon={<Scale className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              setDialog({ type: "scale", object: contextObject });
              setMenu(null);
            }}
          >
            {tr("Scale…")}
          </MenuItem>
        ) : null}
        {canRestart ? (
          <MenuItem
            icon={<RotateCcw className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              if (isDeploymentPaused(contextObject)) {
                toast.error("Rollout is paused", "Resume the rollout before restarting it.");
                setMenu(null);
                return;
              }
              setDialog({ type: "restart", object: contextObject });
              setMenu(null);
            }}
          >
            {tr("Restart rollout…")}
          </MenuItem>
        ) : null}
        {canPause ? (
          <MenuItem
            icon={isDeploymentPaused(contextObject) ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              if (contextObject) void togglePause(contextObject);
              setMenu(null);
            }}
          >
            {isDeploymentPaused(contextObject) ? tr("Resume rollout") : tr("Pause rollout")}
          </MenuItem>
        ) : null}
        {canSuspend ? (
          <MenuItem
            icon={isSuspended(contextObject) ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              if (contextObject) void toggleSuspend(contextObject);
              setMenu(null);
            }}
          >
            {isSuspended(contextObject) ? tr("Resume") : tr("Suspend")}
          </MenuItem>
        ) : null}
        {caps.imageEditable ? (
          <MenuItem
            icon={<Box className="h-3.5 w-3.5" />}
            disabled={!canPatch}
            onClick={() => {
              setDialog({ type: "set-image", object: contextObject });
              setMenu(null);
            }}
          >
            {tr("Set image…")}
          </MenuItem>
        ) : null}
        {caps.triggerable ? (
          <MenuItem
            icon={<Play className="h-3.5 w-3.5" />}
            onClick={() => {
              if (contextObject) void triggerObject(contextObject);
              setMenu(null);
            }}
          >
            {tr("Trigger now")}
          </MenuItem>
        ) : null}
        {isNode ? (
          <MenuItem
            icon={<Server className="h-3.5 w-3.5" />}
            onClick={() => {
              setDialog({ type: "drain", object: contextObject });
              setMenu(null);
            }}
          >
            {tr("Drain node…")}
          </MenuItem>
        ) : null}
        {isNode ? (
          <MenuItem
            icon={<SquareTerminal className="h-3.5 w-3.5" />}
            onClick={() => {
              setDialog({ type: "debug", object: contextObject });
              setMenu(null);
            }}
          >
            {tr("Debug shell…")}
          </MenuItem>
        ) : null}
        <MenuSeparator />
        <MenuItem
          icon={<Copy className="h-3.5 w-3.5" />}
          onClick={() => {
            if (contextObject) {
              const target =
                resource.isCrd && resource.group ? `${resource.plural}.${resource.group}` : resource.plural;
              const namespaceFlag = contextObject.metadata?.namespace
                ? ` -n ${shellArg(contextObject.metadata.namespace)}`
                : "";
              copyText(
                `kubectl get ${target} ${shellArg(contextObject.metadata?.name ?? "")}${namespaceFlag} --context ${shellArg(
                  sessionInfo?.context ?? "",
                )}`,
                "kubectl command copied",
              );
            }
            setMenu(null);
          }}
        >
          {tr("Copy kubectl command")}
        </MenuItem>
        <MenuSeparator />
        {contextObject
          ? deleteModesFor(contextObject, resource.kind).map((mode) => (
              <MenuItem
                key={mode}
                danger
                disabled={!canDelete}
                icon={
                  mode === "force_finalize" ? (
                    <Eraser className="h-3.5 w-3.5" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )
                }
                onClick={() => {
                  setDialog({ type: "delete", object: contextObject, deleteMode: mode });
                  setMenu(null);
                }}
              >
                {mode === "delete"
                  ? tr("Delete…")
                  : mode === "force_delete"
                    ? tr("Force delete…")
                    : tr("Force finalize…")}
              </MenuItem>
            ))
          : null}
      </ContextMenu>

      <SetImageDialog
        open={dialog?.type === "set-image"}
        onClose={() => setDialog(null)}
        clusterId={clusterId}
        object={dialog?.object ?? null}
        onSaved={() => void list.refresh(true)}
      />

      <LabelsAnnotationsDialog
        open={dialog?.type === "labels"}
        onClose={() => setDialog(null)}
        clusterId={clusterId}
        object={
          dialog?.type === "labels" && dialog.object?.metadata?.name
            ? {
                apiVersion: dialog.object.apiVersion ?? resource.apiVersion,
                kind: dialog.object.kind ?? resource.kind,
                namespace: dialog.object.metadata?.namespace,
                name: dialog.object.metadata.name,
                labels: dialog.object.metadata?.labels as Record<string, string> | undefined,
                annotations: dialog.object.metadata?.annotations as Record<string, string> | undefined,
              }
            : null
        }
        onSaved={() => void list.refresh(true)}
      />

      <ExecDialog
        open={execTarget !== null}
        onClose={() => setExecTarget(null)}
        clusterId={clusterId}
        namespace={execTarget?.namespace ?? ""}
        pod={execTarget?.pod ?? ""}
      />

      <ExecDialog
        mode="attach"
        open={attachTarget !== null}
        onClose={() => setAttachTarget(null)}
        clusterId={clusterId}
        namespace={attachTarget?.namespace ?? ""}
        pod={attachTarget?.pod ?? ""}
      />

      <ConfirmActionDialog
        open={dialog?.type === "cordon"}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          const target = dialog?.object;
          if (!target) return;
          setDialogError(null);
          setBusy(true);
          void toggleCordon(target).then((message) => {
            setBusy(false);
            if (message) setDialogError(message);
            else setDialog(null);
          });
        }}
        title={dialog?.object?.spec?.unschedulable ? tr("Uncordon this node?") : tr("Cordon this node?")}
        confirmLabel={dialog?.object?.spec?.unschedulable ? tr("Uncordon node") : tr("Cordon node")}
        danger
        busy={busy}
        error={dialogError}
        description={
          <p>
            {dialog?.object?.spec?.unschedulable
              ? tr("New pods will be allowed to schedule on")
              : tr("New pods will stop scheduling on")}{" "}
            <span className="font-medium text-theme-text-primary">{dialog?.object?.metadata?.name}</span>.{" "}
            {tr("Existing pods are not evicted.")}
          </p>
        }
      />

      <NodeDrainDialog
        open={dialog?.type === "drain"}
        onClose={() => setDialog(null)}
        clusterId={clusterId}
        node={dialog?.object?.metadata?.name ?? ""}
        onDone={() => void list.refresh(true)}
      />

      <NodeDebugDialog
        open={dialog?.type === "debug"}
        onClose={() => setDialog(null)}
        clusterId={clusterId}
        nodeName={dialog?.object?.metadata?.name ?? ""}
      />

      <ScaleDialog
        open={dialog?.type === "scale"}
        onClose={() => setDialog(null)}
        onConfirm={(replicas) => void scaleObject(replicas)}
        current={Number(dialog?.object?.spec?.replicas ?? 0)}
        title={dialog?.object?.metadata?.name ?? ""}
        busy={busy}
      />

      <ConfirmActionDialog
        open={dialog?.type === "delete"}
        onClose={() => setDialog(null)}
        onConfirm={() => void deleteObject()}
        title={
          deleteMode === "force_delete"
            ? tr("Force delete {kind}", { kind: resource.kind })
            : deleteMode === "force_finalize"
              ? tr("Force finalize {kind}", { kind: resource.kind })
              : tr("Delete {kind}", { kind: resource.kind })
        }
        confirmLabel={
          deleteMode === "force_delete"
            ? tr("Force delete")
            : deleteMode === "force_finalize"
              ? tr("Force finalize")
              : tr("Delete resource")
        }
        danger
        busy={busy}
        error={dialogError}
        acknowledgeLabel={
          deleteMode === "force_delete"
            ? tr("I understand force delete uses grace period 0 and may terminate pods abruptly. This cannot be undone.")
            : deleteMode === "force_finalize"
              ? tr("I understand clearing finalizers skips controller cleanup and cannot be undone.")
              : undefined
        }
        description={
          <>
            <p>
              {deleteMode === "force_delete"
                ? tr("Force delete ")
                : deleteMode === "force_finalize"
                  ? tr("Force finalize ")
                  : tr("Delete ")}
              <span className="font-medium text-theme-text-primary">{dialog?.object?.metadata?.name}</span>
              {dialog?.object?.metadata?.namespace
                ? ` ${tr("in {namespace}", { namespace: dialog.object.metadata.namespace })}`
                : ""}
              ?
            </p>
            <p className="mt-2 text-xs text-theme-text-tertiary">
              {deleteMode === "force_delete"
                ? tr("The API server is asked for grace period 0 (kubectl delete --force --grace-period=0). Pods may be terminated abruptly. Finalizers are not touched.")
                : deleteMode === "force_finalize"
                  ? tr("Removes metadata.finalizers from this terminating object so Kubernetes can finish the deletion. Controllers do not get a chance to clean up.")
                  : tr("Dependents use the Background propagation policy. This action cannot be undone.")}
            </p>
          </>
        }
      />

      <ConfirmActionDialog
        open={dialog?.type === "bulk-delete"}
        onClose={() => setDialog(null)}
        onConfirm={() => void deleteSelected()}
        title={tr("Delete {count} {kind} items", {
          count: selectedObjects.length,
          kind: resource.kind,
        })}
        confirmLabel={tr("Delete selected")}
        danger
        busy={busy}
        description={
          <>
            <p>
              {tr("Permanently delete")}{" "}
              <span className="font-medium text-theme-text-primary">{selectedObjects.length}</span>{" "}
              {tr("resources? This cannot be undone.")}
            </p>
            <ul className="mt-2 max-h-40 overflow-y-auto rounded border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)]">
              {selectedObjects.slice(0, 50).map((object) => (
                <li key={rowKey(object)} className="truncate">
                  {object.metadata?.namespace ? `${object.metadata.namespace}/` : ""}
                  {object.metadata?.name}
                </li>
              ))}
              {selectedObjects.length > 50 ? (
                <li>{tr("…and {count} more", { count: selectedObjects.length - 50 })}</li>
              ) : null}
            </ul>
          </>
        }
      />

      <GuidedCreateDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        clusterId={clusterId}
        defaultNamespace={selectedNamespaces.length === 1 ? selectedNamespaces[0] : "default"}
        initialKind={resource?.kind}
        onOpenYaml={(yaml) => {
          setCreateOpen(false);
          openYamlTab(clusterId, undefined, undefined, yaml);
        }}
      />

      <SnippetDialog
        open={snippetOpen}
        onClose={() => setSnippetOpen(false)}
        defaultNamespace={selectedNamespaces.length === 1 ? selectedNamespaces[0] : "default"}
        onOpenYaml={(yaml) => {
          setSnippetOpen(false);
          openYamlTab(clusterId, undefined, undefined, yaml);
        }}
      />

      <BulkMetadataDialog
        open={dialog?.type === "bulk-metadata"}
        onClose={() => setDialog(null)}
        field={dialog?.applyField ?? "annotations"}
        presets={presetEntries(dialog?.applyField ?? "annotations")}
        targetCount={selectedObjects.length}
        kind={resource.kind}
        busy={busy}
        onApply={(keys) => void applyPresets(dialog?.applyField ?? "annotations", keys)}
        onManage={() => setPresetEditor(dialog?.applyField ?? "annotations")}
      />

      <PresetDialog
        open={presetEditor !== null}
        field={presetEditor ?? "annotations"}
        onClose={() => setPresetEditor(null)}
      />

      <CopyNamesDialog
        open={dialog?.type === "copy-names"}
        onClose={() => setDialog(null)}
        items={selectedObjects.map((object) => ({
          name: object.metadata?.name ?? "",
          namespace: object.metadata?.namespace,
        }))}
      />

      <ResourceDiffDialog
        open={dialog?.type === "diff"}
        onClose={() => setDialog(null)}
        left={dialog?.diffLeft ?? null}
        right={dialog?.diffRight ?? null}
      />

      <ConfirmActionDialog
        open={dialog?.type === "restart"}
        onClose={() => setDialog(null)}
        onConfirm={() => void restartObject()}
        title={tr("Restart rollout")}
        confirmLabel={tr("Restart")}
        busy={busy}
        error={dialogError}
        description={
          <p>
            {tr("Patch")} <span className="inline-code">spec.template.metadata.annotations</span>{" "}
            {tr("on")}{" "}
            <span className="font-medium text-theme-text-primary">{dialog?.object?.metadata?.name}</span>{" "}
            {tr("to trigger a rolling restart.")}
          </p>
        }
      />
    </div>
  );
}

function LoadProgress({ label, loaded, total }: { label: string; loaded: number; total: number | null }) {
  const percent =
    total !== null && total > 0 ? Math.min(100, Math.max(0, Math.round((loaded / total) * 100))) : null;
  return (
    <span
      className="ml-auto flex h-5 min-w-[10rem] max-w-[18rem] items-center gap-2 rounded-md border border-skyhook-500/40 bg-skyhook-500/10 px-2 font-medium text-accent-text"
      role="status"
      aria-live="polite"
    >
      <span className="relative h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-skyhook-500/20">
        {percent === null ? (
          <span className="loading-sweep absolute inset-y-0 w-1/2 rounded-full bg-skyhook-400/80" />
        ) : (
          <>
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-skyhook-400 transition-[width] duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
            <span className="loading-sweep absolute inset-y-0 w-1/3 bg-white/20" />
          </>
        )}
      </span>
      <span className="truncate">
        {label}
        {percent === null ? "…" : ` ${percent}%`}
      </span>
    </span>
  );
}

function BulkToolbar({
  count,
  allVisibleSelected,
  onToggleVisible,
  onClear,
  onLabels,
  onAnnotate,
  onCopy,
  onDiff,
  onDelete,
  canDelete,
  canPatch,
  diffEnabled,
  showDiff,
  diffTitle,
}: {
  count: number;
  allVisibleSelected: boolean;
  onToggleVisible: () => void;
  onClear: () => void;
  onLabels: () => void;
  onAnnotate: () => void;
  onCopy: () => void;
  onDiff: () => void;
  onDelete: () => void;
  canDelete: boolean;
  canPatch: boolean;
  diffEnabled: boolean;
  showDiff: boolean;
  diffTitle: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 text-[length:var(--type-meta)]">
      <span className="flex items-center gap-1.5 font-medium text-accent-text" aria-live="polite">
        <Check className="h-3.5 w-3.5" />
        {count} {tr("selected")}
      </span>
      <button
        type="button"
        className="rounded px-1.5 py-0.5 text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary"
        onClick={onToggleVisible}
      >
        {allVisibleSelected ? tr("Clear visible") : tr("Select visible")}
      </button>
      <button
        type="button"
        className="rounded px-1.5 py-0.5 text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary"
        onClick={onClear}
      >
        {tr("Clear")}
      </button>
      <div className="ml-auto flex items-center gap-1.5">
        <Tooltip
          side="bottom"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">
                {canPatch ? tr("Apply saved labels") : tr("Not permitted")}
              </div>
              <div>
                {canPatch
                  ? tr("Open a picker with your saved label presets. Nothing is written until you confirm.")
                  : tr("You do not have permission to patch these resources.")}
              </div>
            </div>
          }
        >
          <Button variant="secondary" size="xs" disabled={!canPatch} onClick={onLabels}>
            <Tags className="h-3 w-3" />
            {tr("Labels")}
          </Button>
        </Tooltip>
        <Tooltip
          side="bottom"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">
                {canPatch ? tr("Apply saved annotations") : tr("Not permitted")}
              </div>
              <div>
                {canPatch
                  ? tr("Open a picker with your saved annotation presets. Nothing is written until you confirm.")
                  : tr("You do not have permission to patch these resources.")}
              </div>
            </div>
          }
        >
          <Button variant="secondary" size="xs" disabled={!canPatch} onClick={onAnnotate}>
            <Tags className="h-3 w-3" />
            {tr("Annotate")}
          </Button>
        </Tooltip>
        <Tooltip
          side="bottom"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">{tr("Copy resource names")}</div>
              <div>{tr("Copy the selected names to the clipboard. Choose line breaks, commas or semicolons in the dialog.")}</div>
            </div>
          }
        >
          <Button variant="secondary" size="xs" onClick={onCopy}>
            <Copy className="h-3 w-3" />
            {tr("Copy names")}
          </Button>
        </Tooltip>
        {showDiff ? (
          <Tooltip
            side="bottom"
            content={
              <div className="space-y-0.5">
                <div className="font-medium text-theme-text-primary">
                  {diffEnabled ? tr("Compare YAML") : tr("Select exactly two")}
                </div>
                <div>
                  {diffEnabled
                    ? tr("Open the two selected resources side by side and compare their YAML.")
                    : `${diffTitle} Currently ${count} selected.`}
                </div>
              </div>
            }
          >
            <Button
              variant="secondary"
              size="xs"
              disabled={!diffEnabled}
              onClick={onDiff}
            >
              <Diff className="h-3 w-3" />
              {tr("Diff")}
            </Button>
          </Tooltip>
        ) : null}
        <Tooltip
          side="bottom"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">
                {canDelete ? tr("Delete selected") : tr("Not permitted")}
              </div>
              <div>
                {canDelete
                  ? tr("Permanently delete the selected resources. You will be asked to confirm; this cannot be undone.")
                  : tr("You do not have permission to delete these resources.")}
              </div>
            </div>
          }
        >
          <Button variant="danger" size="xs" disabled={!canDelete} onClick={onDelete}>
            <Trash2 className="h-3 w-3" />
            {tr("Delete selected")}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

function Freshness({
  loading,
  watchState,
  lastUpdated,
  refreshSeconds,
  lowLoad,
  onToggleLowLoad,
  watchEnabled,
  onToggleWatch,
}: {
  loading: boolean;
  watchState: "connecting" | "live" | "error" | "off";
  lastUpdated: number | null;
  refreshSeconds: number;
  lowLoad: boolean;
  onToggleLowLoad: () => void;
  watchEnabled: boolean;
  onToggleWatch: () => void;
}) {
  const [, setTick] = useState(0);
  const online = useOnlineStatus();

  useEffect(() => {
    const interval = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const label = !online
    ? tr("Offline")
    : loading
      ? tr("Loading…")
      : !watchEnabled
      ? refreshSeconds
        ? tr("Polling {seconds}s", { seconds: refreshSeconds })
        : tr("Manual")
      : watchState === "live"
        ? tr("Live · watch")
        : watchState === "connecting"
          ? tr("Connecting watch…")
          : watchState === "error"
            ? refreshSeconds
              ? tr("Polling {seconds}s", { seconds: refreshSeconds })
              : tr("Paused")
            : refreshSeconds
              ? tr("Auto {seconds}s", { seconds: refreshSeconds })
              : tr("Manual");

  const age = lastUpdated ? Math.max(0, Math.round((Date.now() - lastUpdated) / 1000)) : null;
  // A live watch is not polled; its age grows without a 30s/60s boundary, so the
  // "ago" counter is only meaningful for polling/manual modes.
  const showAge = age !== null && (watchState !== "live" || !watchEnabled);

  return (
    <div className="ml-2 hidden items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary sm:flex">
      {!online ? (
        <WifiOff className="h-3 w-3 text-status-warning" />
      ) : loading ? (
        <LoaderCircle className="h-3 w-3 animate-spin" />
      ) : watchState === "error" ? (
        <Pause className="h-2.5 w-2.5 text-status-warning" />
      ) : !watchEnabled ? (
        <Pause className="h-2.5 w-2.5 text-theme-text-tertiary" />
      ) : (
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-status-success-fill opacity-60" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-status-success-fill" />
        </span>
      )}
      <span key={label} className="status-fade">{label}</span>
      {showAge ? (
        <span className="tabular">· {tr("{count}s ago", { count: age })}</span>
      ) : null}
      <Tooltip
        side="top"
        content={
          <div className="space-y-0.5">
            <div className="font-medium text-theme-text-primary">
              {watchEnabled ? tr("Live watches are on") : tr("Live watches are off")}
            </div>
            <div>
              {watchEnabled
                ? tr("Click to stop watch streams and poll at the selected interval.")
                : tr("Click to resume Kubernetes watch streams for this table.")}
            </div>
          </div>
        }
      >
        <button
          type="button"
          aria-pressed={watchEnabled}
          aria-label={watchEnabled ? tr("Disable live watches") : tr("Enable live watches")}
          onClick={onToggleWatch}
          className={cn(
            "flex h-4 w-4 items-center justify-center rounded transition-colors focus-ring",
            watchEnabled
              ? "text-status-success hover:bg-status-success-bg"
              : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
          )}
        >
          {watchEnabled ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
        </button>
      </Tooltip>
      <Tooltip
        side="top"
        content={
          <div className="space-y-0.5">
            <div className="font-medium text-theme-text-primary">
              {lowLoad ? tr("Low API load is on") : tr("Low API load is off")}
            </div>
            <div>
              {lowLoad
                ? tr("Watches stay live; details poll every 60s and counts/fallback lists every 5 minutes. Click to turn it off.")
                : tr("Click to keep watches live but poll the details drawer every 60s and counts, warnings and fallback lists every 5 minutes.")}
            </div>
          </div>
        }
      >
        <button
          type="button"
          aria-pressed={lowLoad}
          aria-label={lowLoad ? tr("Disable low API load") : tr("Enable low API load")}
          onClick={onToggleLowLoad}
          className={cn(
            "flex h-4 w-4 items-center justify-center rounded transition-colors focus-ring",
            lowLoad
              ? "text-status-success hover:bg-status-success-bg"
              : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
          )}
        >
          <Leaf className="h-3 w-3" />
        </button>
      </Tooltip>
    </div>
  );
}
