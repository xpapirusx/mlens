import { Fragment, useEffect, useMemo, useState, type CSSProperties, type Ref } from "react";
import { contentFontScale } from "../../lib/font-size";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  DoorOpen,
  Download,
  GripVertical,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Star,
  TriangleExclamationPoint,
} from "lucide-react";
import type { ApiResourceInfo, ClusterSummary } from "@shared/types";
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { useSessionStore } from "../../stores/session-store";
import { applyCatalogMoves, buildResourceGroups, CATALOG_MOVE_MIME, catalogGroupKey, catalogKindKey, filterCatalogItems, filterGroups, isListable, mergeGroupOrder, type ResourceGroup } from "../../lib/catalog";
import { kindColor, kindLabel, getKindIcon } from "../../lib/icons";
import { cn } from "../../lib/cn";
import { SHORTCUTS, shortcutText } from "../../lib/shortcuts";
import { CountBadge } from "../../design-system/components/Badge";
import { SearchInput } from "../../design-system/components/SearchInput";
import { Tooltip } from "../../design-system/components/Tooltip";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../design-system/components/Menu";
import { Spinner } from "../../design-system/components/Spinner";
import { countFor, useResourceCounts } from "./useResourceCounts";
import { CatalogCustomizeDialog } from "./CatalogCustomizeDialog";
import { errorText } from "../../lib/api";
import { copyText } from "../../lib/clipboard";
import { clusterInitials } from "../../lib/short-name";
import { resolveClusterColor } from "../../lib/cluster-color";
import { contrastTextFor } from "../../lib/contrast";
import { toast } from "../../design-system/components/Toast";

// Stable fallbacks: selector results must keep their identity (React #185).
const EMPTY_RESOURCES: ApiResourceInfo[] = [];
const EMPTY_NAMESPACES: string[] = [];
const EMPTY_GROUPS: Record<string, boolean> = {};
const EMPTY_HIDDEN: string[] = [];
const EMPTY_PINNED: string[] = [];
const EMPTY_MOVES: Record<string, string> = {};
const EMPTY_KIND_ORDER: Record<string, string[]> = {};
const EMPTY_WARNINGS: string[] = [];

export function ResourceSidebar({
  cluster,
  clusterId,
  width,
  active,
  rootRef,
  side = "left",
}: {
  cluster: ClusterSummary | undefined;
  clusterId: string;
  width: number;
  active: boolean;
  /** A15: lets the workspace resize the rail directly during a drag. */
  rootRef?: Ref<HTMLElement>;
  /** Which edge of the cluster frame the catalog occupies. */
  side?: "left" | "right";
}) {
  // A14: field-level session selectors — kindState/dock/drawer writes from
  // the browser no longer re-render the sidebar tree.
  const resources = useSessionStore((state) => state.sessions[clusterId]?.resources) ?? EMPTY_RESOURCES;
  const selectedKind = useSessionStore((state) => state.sessions[clusterId]?.selectedKind) ?? null;
  const selectedNamespaces =
    useSessionStore((state) => state.sessions[clusterId]?.selectedNamespaces) ?? EMPTY_NAMESPACES;
  const expandedGroups = useSessionStore((state) => state.sessions[clusterId]?.expandedGroups) ?? EMPTY_GROUPS;
  const status = useSessionStore((state) => state.sessions[clusterId]?.status);
  const info = useSessionStore((state) => state.sessions[clusterId]?.info) ?? null;
  const discoveryError = useSessionStore((state) => state.sessions[clusterId]?.discoveryError);
  const discovering = useSessionStore((state) => state.sessions[clusterId]?.discovering ?? false);
  const discoveryWarnings =
    useSessionStore((state) => state.sessions[clusterId]?.discoveryWarnings) ?? EMPTY_WARNINGS;
  const refreshDiscovery = useSessionStore((state) => state.refreshDiscovery);
  const selectKind = useSessionStore((state) => state.selectKind);
  const toggleGroup = useSessionStore((state) => state.toggleGroup);
  const refreshNamespaces = useSessionStore((state) => state.refreshNamespaces);
  const settings = useSettingsSlice((current) => ({
    fontScale: current?.fontScale,
    tableTextSize: current?.tableTextSize,
    clusterColors: current?.clusterColors,
    clusterColorRules: current?.clusterColorRules,
    sidebarExpandedGroups: current?.sidebarExpandedGroups,
    hiddenCatalogItems: current?.hiddenCatalogItems,
    pinnedCatalogGroups: current?.pinnedCatalogGroups,
    catalogMoves: current?.catalogMoves,
    catalogKindOrder: current?.catalogKindOrder,
    refreshIntervalSeconds: current?.refreshIntervalSeconds,
    reduceApiLoad: current?.reduceApiLoad,
    sidebarGroupOrder: current?.sidebarGroupOrder,
    catalogCountsMode: current?.catalogCountsMode,
    favorites: current?.favorites,
    favoriteKinds: current?.favoriteKinds,
    sidebarCollapsed: current?.sidebarCollapsed,
    colorfulCatalogIcons: current?.colorfulCatalogIcons,
    collapseCatalogGroups: current?.collapseCatalogGroups,
  }));
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const avatarColor = cluster
    ? resolveClusterColor(
        cluster.id,
        cluster.name,
        settings?.clusterColors,
        settings?.clusterColorRules,
        cluster.context,
      )
    : undefined;
  const rememberedGroups = settings?.sidebarExpandedGroups ?? EMPTY_GROUPS;
  const hiddenItems = settings?.hiddenCatalogItems ?? EMPTY_HIDDEN;
  const pinnedGroups = settings?.pinnedCatalogGroups ?? EMPTY_PINNED;
  const catalogMoves = settings?.catalogMoves ?? EMPTY_MOVES;
  const catalogKindOrder = settings?.catalogKindOrder ?? EMPTY_KIND_ORDER;
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draggingItem, setDraggingItem] = useState<string | null>(null);
  const [dragOverFavorite, setDragOverFavorite] = useState<number | null>(null);

  /** Persist a group's state globally so a new cluster opens the same way. */
  const rememberGroup = (group: string, expanded: boolean) => {
    void updateSettings({
      sidebarExpandedGroups: { ...(settings?.sidebarExpandedGroups ?? {}), [group]: expanded },
    });
  };
  const disconnect = useCatalogStore((state) => state.disconnect);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const dispose = useSessionStore((state) => state.dispose);

  const [search, setSearch] = useState("");
  const searching = search.trim().length > 0;
  // Group collapse while a search is active is temporary: a new term expands
  // every group with a hit again, even if the user collapsed it earlier.
  const [searchCollapsed, setSearchCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    setSearchCollapsed(new Set());
  }, [search]);
  const [draggingGroup, setDraggingGroup] = useState<string | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<string | null>(null);
  const baseRefreshSeconds = settings?.refreshIntervalSeconds ?? 30;
  const refreshSeconds = settings?.reduceApiLoad && baseRefreshSeconds > 0
    ? Math.max(baseRefreshSeconds, 300)
    : baseRefreshSeconds;

  const baseGroups = useMemo(() => buildResourceGroups(resources), [resources]);
  const movedGroups = useMemo(
    () => applyCatalogMoves(baseGroups, catalogMoves, catalogKindOrder),
    [baseGroups, catalogMoves, catalogKindOrder],
  );
  const visibleGroups = useMemo(
    () => filterCatalogItems(movedGroups, hiddenItems),
    [movedGroups, hiddenItems],
  );
  const groupOrder = settings?.sidebarGroupOrder ?? [];
  const orderedIds = useMemo(
    () =>
      groupOrder.length > 0
        ? mergeGroupOrder(visibleGroups.map((group) => group.id), groupOrder)
        : [],
    [visibleGroups, groupOrder.join("|")],
  );
  const groups = useMemo(() => {
    const ordered =
      orderedIds.length === 0
        ? [...visibleGroups]
        : [...visibleGroups].sort(
            (a, b) => orderedIds.indexOf(a.id) - orderedIds.indexOf(b.id),
          );
    if (pinnedGroups.length === 0) return ordered;
    // Stable sort: pinned groups float above the rest, their relative order
    // and the user's drag order stay intact.
    return [...ordered].sort(
      (a, b) =>
        Number(!pinnedGroups.includes(a.id)) - Number(!pinnedGroups.includes(b.id)),
    );
  }, [visibleGroups, orderedIds, pinnedGroups]);
  const filteredCatalog = useMemo(() => filterGroups(groups, search), [groups, search]);
  const filtered = filteredCatalog.groups;
  const searchMatches = filteredCatalog.matches;

  const reorderGroups = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const ids = groups.map((group) => group.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, sourceId);
    void updateSettings({ sidebarGroupOrder: ids });
  };

  /** A kind or a CRD folder dropped onto a top-level group header. */
  const moveCatalogItem = (raw: string, targetId: string) => {
    try {
      const payload = JSON.parse(raw) as {
        type?: string;
        apiVersion?: string;
        kind?: string;
        groupId?: string;
      };
      const key =
        payload.type === "kind" && payload.apiVersion && payload.kind
          ? catalogKindKey({ apiVersion: payload.apiVersion, kind: payload.kind })
          : payload.type === "group" && payload.groupId
            ? catalogGroupKey(payload.groupId)
            : null;
      if (!key) return;
      void updateSettings({
        catalogMoves: { ...(settings?.catalogMoves ?? {}), [key]: targetId },
      });
    } catch {
      // Ignore malformed drag data.
    }
  };
  const countMode = settings?.catalogCountsMode ?? "active";
  // The catalog is read at the table's size, so a kind row lines up with a row
  // in the resource table at every font scale.
  const contentScale = contentFontScale(settings);
  // Only the active-mode list depends on the open kind. In `all` mode the
  // selection key is left out of the dependencies, so clicking a kind does not
  // rebuild the list and re-request every count.
  const selectionKey =
    countMode === "active" && selectedKind ? `${selectedKind.apiVersion}|${selectedKind.kind}` : "";
  const countResources = useMemo(() => {
    if (countMode === "none") return [];
    const list: typeof resources = [];
    if (countMode === "all") {
      for (const resource of resources) list.push(resource);
    } else {
      // Counts are only for the resource page that is actually open in the
      // browser — not for every expanded/collapsed sidebar dropdown. Nodes and
      // CRD definitions stay exceptions so their rows are useful before opening.
      if (selectionKey) {
        const current = resources.find((resource) => `${resource.apiVersion}|${resource.kind}` === selectionKey);
        if (current) list.push(current);
      }
      for (const resource of resources) {
        const builtinNode = resource.kind === "Node" && !resource.isCrd;
        if (builtinNode || resource.kind === "CustomResourceDefinition") {
          list.push(resource);
        }
      }
    }
    const unique = new Map<string, (typeof resources)[number]>();
    for (const resource of list) {
      // Synthetic Helm releases and metrics samples have no useful catalog
      // count (Helm has no watchable kind; metrics are per-object samples).
      if (resource.catalogGroup === "helm") continue;
      if (resource.kind === "PodMetrics" || resource.kind === "NodeMetrics") continue;
      if (isListable(resource)) unique.set(`${resource.apiVersion}|${resource.kind}`, resource);
    }
    return [...unique.values()];
  }, [resources, selectionKey, countMode]);

  const counts = useResourceCounts({
    clusterId,
    namespaces: selectedNamespaces,
    resources: countResources,
    active,
    refreshSeconds,
  });

  const selected = selectedKind;
  const isFavorite = settings?.favorites?.includes(clusterId) ?? false;

  const totalCount = (list: typeof resources): number | null => {
    let total = 0;
    let applicable = 0;
    for (const resource of list) {
      if (!isListable(resource)) continue;
      applicable += 1;
      const count = countFor(counts.counts, resource);
      // A partial sum is worse than no sum: only show a group total when every
      // listable kind in it has been counted.
      if (count === null) return null;
      total += count;
    }
    return applicable > 0 ? total : null;
  };

  const favoriteKeys = settings?.favoriteKinds ?? [];
  const keyFor = (resource: (typeof resources)[number]) => `${resource.apiVersion}|${resource.kind}`;
  const favoriteResources = favoriteKeys
    .map((key) => {
      const [apiVersion, kind] = key.split("|");
      return resources.find((resource) => resource.apiVersion === apiVersion && resource.kind === kind);
    })
    .filter((resource): resource is (typeof resources)[number] => Boolean(resource));

  /** Reorder a favorite (or pin a dragged kind) before the given favorite row. */
  const reorderFavorite = (apiVersion: string, kind: string, targetIndex: number) => {
    const key = `${apiVersion}|${kind}`;
    const targetKey = favoriteKeys[targetIndex];
    const from = favoriteKeys.indexOf(key);
    if (from === targetIndex || (from === -1 && !targetKey)) return;
    const next = [...favoriteKeys];
    if (from !== -1) next.splice(from, 1);
    const insertAt = targetKey ? next.indexOf(targetKey) : next.length;
    next.splice(insertAt < 0 ? next.length : insertAt, 0, key);
    void updateSettings({ favoriteKinds: next });
  };

  // Collapsed mode: an icon rail of the catalog's top-level groups. Groups with
  // more than one kind (and Favorites) open an icon list; the active entry is
  // highlighted, tooltips carry the names.
  if (settings?.sidebarCollapsed) {
    const selectedKey = selected ? `${selected.apiVersion}|${selected.kind}` : null;
    const railGroupItems = (group: ResourceGroup, close: () => void): React.ReactNode => (
      <>
        {group.resources.filter(isListable).map((resource) => {
          const Icon = getKindIcon(resource.kind, resource.group);
          const active =
            selected?.apiVersion === resource.apiVersion && selected?.kind === resource.kind;
          return (
            <MenuItem
              key={`${resource.apiVersion}/${resource.kind}`}
              icon={<Icon className="h-3.5 w-3.5" />}
              shortcut={active ? "✓" : undefined}
              onClick={() => {
                selectKind(clusterId, { apiVersion: resource.apiVersion, kind: resource.kind });
                close();
              }}
            >
              {resource.isCrd ? resource.kind : kindLabel(resource.kind, resource.plural)}
            </MenuItem>
          );
        })}
        {(group.children ?? []).map((child) => (
          <Fragment key={child.id}>
            <MenuLabel>{child.title}</MenuLabel>
            {railGroupItems(child, close)}
          </Fragment>
        ))}
      </>
    );
    return (
      <aside
        className="flex h-full min-h-0 w-12 shrink-0 flex-col items-center border-r border-theme-border bg-theme-sidebar py-2"
        style={{ "--font-scale": String(contentScale) } as CSSProperties}
        aria-label="Resource catalog"
      >
        <div className="mt-2 flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-1">
          <RailIconButton
            active={selected?.kind === "__overview__"}
            title="Overview"
            onClick={() => selectKind(clusterId, { apiVersion: "", kind: "__overview__" })}
          >
            <LayoutDashboard className="h-4 w-4" />
          </RailIconButton>
          {favoriteResources.length > 0 ? (
            <Menu
              width={240}
              align="start"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  title="Favorites"
                  aria-label="Favorites"
                  onClick={toggle}
                  className={railButtonClass(
                    Boolean(selectedKey && favoriteKeys.includes(selectedKey)) || open,
                  )}
                >
                  <Star className="h-4 w-4" />
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <MenuLabel>Favorites</MenuLabel>
                  {favoriteResources.map((resource) => {
                    const Icon = getKindIcon(resource.kind, resource.group);
                    const active =
                      selected?.apiVersion === resource.apiVersion &&
                      selected?.kind === resource.kind;
                    return (
                      <MenuItem
                        key={`${resource.apiVersion}/${resource.kind}`}
                        icon={<Icon className="h-3.5 w-3.5" />}
                        shortcut={active ? "✓" : undefined}
                        onClick={() => {
                          selectKind(clusterId, {
                            apiVersion: resource.apiVersion,
                            kind: resource.kind,
                          });
                          close();
                        }}
                      >
                        {resource.isCrd ? resource.kind : kindLabel(resource.kind, resource.plural)}
                      </MenuItem>
                    );
                  })}
                </>
              )}
            </Menu>
          ) : null}
          {groups.map((group) => {
            const Icon = group.icon;
            const active = Boolean(
              selected && groupHasKind(group, selected.apiVersion, selected.kind),
            );
            const first = firstGroupResource(group);
            if (countGroupResources(group) <= 1) {
              return (
                <RailIconButton
                  key={group.id}
                  active={active}
                  title={group.title}
                  onClick={() => {
                    if (first) selectKind(clusterId, { apiVersion: first.apiVersion, kind: first.kind });
                  }}
                >
                  <Icon className="h-4 w-4" />
                </RailIconButton>
              );
            }
            return (
              <Menu
                key={group.id}
                width={260}
                align="start"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    title={group.title}
                    aria-label={group.title}
                    onClick={toggle}
                    className={railButtonClass(active || open)}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                )}
              >
                {({ close }) => (
                  <>
                    <MenuLabel>{group.title}</MenuLabel>
                    {railGroupItems(group, close)}
                  </>
                )}
              </Menu>
            );
          })}
        </div>
        <button
          type="button"
          className="flex h-7 w-7 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
          title={`Expand catalog (${shortcutText(SHORTCUTS.sidebar)})`}
          aria-label="Expand catalog"
          onClick={() => void updateSettings({ sidebarCollapsed: false })}
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
      </aside>
    );
  }

  // Favorites default to expanded — they are pinned on purpose; the chevron
  // only exists to hide them when the rail gets busy.
  const favoritesExpanded = expandedGroups["__favorites"] ?? rememberedGroups["__favorites"] ?? true;

  const renderKindRow = (resource: (typeof resources)[number], depth = 0, favoriteIndex?: number) => {
    const Icon = getKindIcon(resource.kind, resource.group);
    const active = selected?.apiVersion === resource.apiVersion && selected?.kind === resource.kind;
    const count = countFor(counts.counts, resource);
    const pinned = favoriteKeys.includes(keyFor(resource));
    const searchHit = !searching || searchMatches.has(keyFor(resource));
    // One step per nesting level: a top-level header/standalone row sits at
    // pl-2, a kind inside a group at pl-6, and a CR inside a Custom Resources
    // API-group folder at pl-8 — the same 16px step as every other group.
    const indent = depth === 0 ? "pl-2" : depth === 1 ? "pl-6" : "pl-8";
    const itemKey = `${resource.apiVersion}|${resource.kind}`;
    const favoriteDrop =
      favoriteIndex === undefined
        ? {}
        : {
            onDragOver: (event: React.DragEvent) => {
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              setDragOverFavorite(favoriteIndex);
            },
            onDragLeave: () => {
              setDragOverFavorite((current) => (current === favoriteIndex ? null : current));
            },
            onDrop: (event: React.DragEvent) => {
              event.preventDefault();
              event.stopPropagation();
              setDragOverFavorite(null);
              try {
                const payload = JSON.parse(event.dataTransfer.getData(CATALOG_MOVE_MIME)) as {
                  type?: string;
                  apiVersion?: string;
                  kind?: string;
                };
                if (payload.type === "kind" && payload.apiVersion && payload.kind) {
                  reorderFavorite(payload.apiVersion, payload.kind, favoriteIndex);
                }
              } catch {
                // Ignore malformed drag data.
              }
              setDraggingItem(null);
            },
          };
    return (
      <div
        key={`${resource.apiVersion}/${resource.kind}`}
        draggable
        onDragStart={(event) => {
          event.stopPropagation();
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(
            CATALOG_MOVE_MIME,
            JSON.stringify({
              type: "kind",
              apiVersion: resource.apiVersion,
              kind: resource.kind,
            }),
          );
          setDraggingItem(itemKey);
        }}
        onDragEnd={() => {
          setDraggingItem(null);
          setDragOverFavorite(null);
        }}
        {...favoriteDrop}
        className={cn(
          "group relative flex w-full items-center rounded-md pr-1.5 text-[length:var(--type-body)] transition-colors",
          indent,
          active
            ? "selection-strong selection-text shadow-[inset_2px_0_0_var(--accent)]"
            : "text-theme-text-secondary hover:bg-theme-hover/90 hover:text-theme-text-primary",
          searching && searchHit && !active && "bg-skyhook-500/10 text-theme-text-primary",
          searching && !searchHit && "opacity-40",
          draggingItem === itemKey && "opacity-40",
          favoriteIndex !== undefined &&
            dragOverFavorite === favoriteIndex &&
            "bg-skyhook-500/10 ring-1 ring-inset ring-skyhook-500/40",
        )}
      >
        <button
          type="button"
          onClick={() => selectKind(clusterId, { apiVersion: resource.apiVersion, kind: resource.kind })}
          title={`${resource.apiVersion} ${resource.kind}${resource.isCrd ? " (CRD)" : ""}`}
          aria-current={active ? "page" : undefined}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 py-1 text-left"
        >
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              active
                ? "text-current"
                : settings?.colorfulCatalogIcons
                  ? kindColor(resource.kind)
                  : "text-theme-text-tertiary",
            )}
          />
          {resource.isCrd ? (
            <span className={cn("min-w-0 flex-1 truncate text-[length:var(--type-body)]", active && "font-medium")}>{resource.kind}</span>
          ) : (
            <span className={cn("min-w-0 flex-1 truncate", active && "font-medium")}>{kindLabel(resource.kind, resource.plural)}</span>
          )}
          {count !== null ? <CountBadge active={active}>{count}</CountBadge> : null}
        </button>
        <button
          type="button"
          title={pinned ? "Remove from sidebar favorites" : "Pin to sidebar favorites"}
          className={cn(
            "ml-1 shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
            pinned ? "opacity-100 text-theme-text-secondary" : "opacity-0 group-hover:opacity-100",
          )}
          onClick={(event) => {
            event.stopPropagation();
            const key = keyFor(resource);
            void updateSettings({
              favoriteKinds: pinned
                ? favoriteKeys.filter((entry) => entry !== key)
                : [...favoriteKeys, key],
            });
          }}
        >
          <Pin className={cn("h-3 w-3", pinned && "fill-current")} />
        </button>
      </div>
    );
  };

  const renderGroup = (group: ResourceGroup, depth = 0) => {
    const dragHandlers =
      depth === 0 && !searching
        ? {
            draggable: true,
            onDragStart: (event: React.DragEvent) => {
              setDraggingGroup(group.id);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", group.id);
            },
            onDragEnd: () => {
              setDraggingGroup(null);
              setDragOverGroup(null);
            },
          }
        : {};
    const moveHandlers =
      depth > 0 && !searching
        ? {
            draggable: true,
            onDragStart: (event: React.DragEvent) => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(
                CATALOG_MOVE_MIME,
                JSON.stringify({ type: "group", groupId: group.id }),
              );
              setDraggingItem(group.id);
            },
            onDragEnd: () => {
              setDraggingItem(null);
              setDragOverGroup(null);
            },
          }
        : {};
    // Every group is a drop target, including Custom Resources API folders. A
    // kind can move anywhere; a folder only moves to a top-level group (the
    // catalog tree has one folder level).
    const dropHandlers = !searching
      ? {
          onDragOver: (event: React.DragEvent) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "move";
            setDragOverGroup(group.id);
          },
          onDragLeave: () => {
            setDragOverGroup((current) => (current === group.id ? null : current));
          },
          onDrop: (event: React.DragEvent) => {
            event.preventDefault();
            event.stopPropagation();
            setDragOverGroup(null);
            const moveRaw = event.dataTransfer.getData(CATALOG_MOVE_MIME);
            if (moveRaw) {
              if (depth > 0) {
                try {
                  const payload = JSON.parse(moveRaw) as { type?: string };
                  if (payload.type === "group") return;
                } catch {
                  return;
                }
              }
              moveCatalogItem(moveRaw, group.id);
              setDraggingGroup(null);
              setDraggingItem(null);
              return;
            }
            if (depth === 0) {
              const source = event.dataTransfer.getData("text/plain") || draggingGroup;
              if (source) reorderGroups(source, group.id);
              setDraggingGroup(null);
              setDraggingItem(null);
            }
          },
        }
      : {};

    if (group.standalone && group.resources.length <= 1) {
      return (
        <div
          key={group.id}
          {...dragHandlers}
          {...dropHandlers}
          className={cn(
            draggingGroup === group.id && "opacity-40",
            dragOverGroup === group.id && "rounded-md bg-skyhook-500/10 ring-1 ring-inset ring-skyhook-500/40",
          )}
        >
          {group.resources[0] ? renderKindRow(group.resources[0], 0) : null}
        </div>
      );
    }
    const defaultExpanded = !(settings?.collapseCatalogGroups ?? true);
    // Search opens everything (unless the user explicitly collapsed a group
    // during the search); otherwise the session → global memory → default.
    const expanded = searching
      ? !searchCollapsed.has(group.id)
      : (expandedGroups[group.id] ?? rememberedGroups[group.id] ?? defaultExpanded);
    const GroupIcon = group.icon;
    const kindCount = group.children
      ? group.children.reduce((sum, child) => sum + child.resources.length, 0)
      : group.resources.length;
    const aggregate = group.children
      ? totalCount(group.children.flatMap((child) => child.resources))
      : totalCount(group.resources);

    return (
      <div
        key={group.id}
        {...dragHandlers}
        {...moveHandlers}
        {...dropHandlers}
        className={cn(
          "mb-0.5",
          depth > 0 && "mt-0.5",
          draggingGroup === group.id && "opacity-40",
          draggingItem === group.id && "opacity-40",
          dragOverGroup === group.id && "rounded-md bg-skyhook-500/10 ring-1 ring-inset ring-skyhook-500/40",
        )}
      >
        <button
          type="button"
          onClick={() => {
            if (searching) {
              setSearchCollapsed((current) => {
                const next = new Set(current);
                if (next.has(group.id)) next.delete(group.id);
                else next.add(group.id);
                return next;
              });
              return;
            }
            toggleGroup(clusterId, group.id, expanded);
            rememberGroup(group.id, !expanded);
          }}
          aria-expanded={expanded}
          className={cn(
            "group flex h-8 w-full items-center rounded-md pr-2 font-semibold text-theme-text-tertiary transition-colors hover:bg-overlay-hover hover:text-theme-text-secondary",
            // Level 1 mirrors a kind row exactly (pl-2 + 16px icon + gap-2), so
            // every top-level name starts at the same x; the chevron and the
            // drag grip live on the right instead of pushing the name inward.
            depth > 0
              ? "pl-4 gap-1.5 text-[length:var(--type-chrome)] normal-case tracking-normal"
              : "pl-2 gap-2 text-[length:var(--type-meta)] uppercase tracking-wider",
          )}
        >
          {depth === 0 ? <GroupIcon className="h-4 w-4 shrink-0" /> : null}
          <span className="truncate">{group.title}</span>
          <span
            className="ml-auto shrink-0 font-mono text-[length:var(--type-meta)] font-normal tabular-nums text-theme-text-disabled"
            title={
              aggregate !== null
                ? `${kindCount} kind${kindCount === 1 ? "" : "s"} · ${aggregate} resource${aggregate === 1 ? "" : "s"} counted`
                : `${kindCount} kind${kindCount === 1 ? "" : "s"}`
            }
          >
            {kindCount}
            <span className="sr-only">{kindCount === 1 ? " kind" : " kinds"}</span>
          </span>
          {expanded ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
          {depth === 0 ? (
            <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-theme-text-disabled opacity-0 group-hover:opacity-100" />
          ) : null}
        </button>
        {expanded ? (
          <div className="space-y-0.5">
            {group.resources.map((resource) => renderKindRow(resource, depth + 1))}
            {group.children?.map((child) => renderGroup(child, depth + 1))}
          </div>
        ) : null}
      </div>
    );
  };

  const onDisconnect = async () => {
    await disconnect(clusterId);
    dispose(clusterId);
    openCatalog();
    toast.info("Cluster disconnected", cluster?.name);
  };

  return (
    <aside
      ref={rootRef}
      className={cn(
        "flex h-full min-h-0 shrink-0 flex-col bg-theme-sidebar",
        side === "right" ? "border-l border-theme-border" : "border-r border-theme-border",
      )}
      style={{ width, "--font-scale": String(contentScale) } as CSSProperties}
      aria-label="Resource catalog"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-theme-border px-2.5 py-2.5">
        <div className="relative">
          <div
            className="cluster-avatar cluster-avatar-32 shadow-theme-sm"
            style={{
              background: avatarColor ?? "var(--color-brand)",
              color: avatarColor ? contrastTextFor(avatarColor) : "var(--brand-contrast)",
            }}
          >
            {clusterInitials(cluster?.name, 32)}
          </div>
          <span
            className={cn(
              "status-led absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full",
              status === "connected" ? "bg-status-success-fill" : status === "error" ? "bg-status-error-fill" : "bg-status-warning-fill",
            )}
          />
        </div>
        <div
          className="min-w-0 flex-1"
          title={`${info?.namespaces.length ?? 0} namespaces${info?.server ? `\n${info.server}` : ""}`}
        >
          <div className="truncate text-[length:var(--type-ui)] font-semibold text-theme-text-primary" title={cluster?.name}>
            {cluster?.name ?? "Cluster"}
          </div>
          <div className="flex items-center gap-1.5 truncate text-[length:var(--type-meta)] text-theme-text-tertiary">
            <span>{info?.version ? `v${info.version}` : "connecting…"}</span>
            {/* <span className="text-theme-text-disabled">·</span>
            <span className="truncate">{session?.info?.user ?? cluster?.context}</span> */}
          </div>
        </div>
        <Tooltip
          side="bottom"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">Customize catalog</div>
              <div>Show, hide, reorder and pin resource kinds and CRD groups in the sidebar.</div>
            </div>
          }
        >
          <button
            type="button"
            className="shell-icon-button h-6 w-6"
            aria-label="Customize catalog"
            onClick={() => setCustomizeOpen(true)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Menu
          width={230}
          align="end"
          trigger={({ open, toggle }) => (
            <Tooltip
              side="bottom"
              disabled={open}
              content={
                <div className="space-y-0.5">
                  <div className="font-medium text-theme-text-primary">Cluster actions</div>
                  <div>Favorite, copy the context, refresh namespaces, open settings or disconnect.</div>
                </div>
              }
            >
              <button
                type="button"
                onClick={toggle}
                className={cn("shell-icon-button h-6 w-6", open && "bg-theme-hover text-theme-text-primary")}
                aria-label="Cluster actions"
                aria-haspopup="menu"
                aria-expanded={open}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        >
          {({ close }) => (
            <>
              <MenuItem
                icon={<Star className={cn("h-3.5 w-3.5", isFavorite && "fill-current")} />}
                onClick={() => {
                  void updateSettings({
                    favorites: isFavorite
                      ? (settings?.favorites ?? []).filter((entry) => entry !== clusterId)
                      : [...(settings?.favorites ?? []), clusterId],
                  });
                  close();
                }}
              >
                {isFavorite ? "Remove from favorites" : "Add to favorites"}
              </MenuItem>
              <MenuItem
                icon={<Copy className="h-3.5 w-3.5" />}
                onClick={() => {
                  copyText(cluster?.context ?? cluster?.name ?? "", "Context copied");
                  close();
                }}
              >
                Copy context name
              </MenuItem>
              <MenuItem
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={() => {
                  void refreshNamespaces(clusterId)
                    .then(() => toast.success("Namespaces refreshed"))
                    .catch((error) => toast.error("Could not refresh namespaces", errorText(error)));
                  close();
                }}
              >
                Refresh namespaces
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<Settings className="h-3.5 w-3.5" />} onClick={() => { openSettings(true); close(); }}>
                Settings
              </MenuItem>
              <MenuItem
                icon={<DoorOpen className="h-3.5 w-3.5" />}
                onClick={() => { openCatalog(); close(); }}
              >
                Back to catalog
              </MenuItem>
              <MenuSeparator />
              <MenuItem danger icon={<LogOut className="h-3.5 w-3.5" />} onClick={() => { void onDisconnect(); close(); }}>
                Disconnect cluster
              </MenuItem>
            </>
          )}
        </Menu>

      </div>

      <div className="shrink-0 px-2 py-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          size="sm"
          shortcut=""
          placeholder="Filter resources…"
          aria-label="Filter resources"
          autoFocus={false}
        />
      </div>

      <DiscoveryNotice
        discovering={discovering}
        error={discoveryError}
        warnings={discoveryWarnings}
        onRetry={() => void refreshDiscovery(clusterId)}
      />

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-1.5 pb-3">
        {!searching ? (
          <button
            type="button"
            onClick={() => selectKind(clusterId, { apiVersion: "", kind: "__overview__" })}
            className={cn(
              "mb-1 flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-[length:var(--type-ui)] transition-colors",
              selected?.kind === "__overview__"
                ? "selection-strong selection-text"
                : "text-theme-text-secondary hover:bg-overlay-hover hover:text-theme-text-primary",
            )}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">Overview</span>
          </button>
        ) : null}

        {!searching && favoriteResources.length > 0 ? (
          <div className="mb-1">
            <button
              type="button"
              onClick={() => {
                toggleGroup(clusterId, "__favorites", favoritesExpanded);
                rememberGroup("__favorites", !favoritesExpanded);
              }}
              aria-expanded={favoritesExpanded}
              className="group flex h-8 w-full items-center gap-2 rounded-md pl-2 pr-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary transition-colors hover:bg-overlay-hover hover:text-theme-text-secondary"
              title={
                favoritesExpanded
                  ? "Collapse favorites · drag a favorite onto another to reorder"
                  : "Expand favorites"
              }
            >
              <Star className="h-4 w-4 shrink-0 fill-current" />
              <span className="truncate">Favorites</span>
              <span className="ml-auto shrink-0 font-mono text-[length:var(--type-meta)] font-normal tabular-nums text-theme-text-disabled">
                {favoriteResources.length}
              </span>
              {favoritesExpanded ? (
                <ChevronDown className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" />
              )}
            </button>
            {favoritesExpanded ? (
              <div className="space-y-0.5">
                {favoriteResources.map((resource) =>
                  renderKindRow(resource, 1, favoriteKeys.indexOf(keyFor(resource))),
                )}
              </div>
            ) : null}
            {/* Separates the pinned kinds from the ordered menu below. The
                blend-mode hairline adapts to any themed sidebar background. */}
            <div className="hairline-blend mx-1.5 mb-1 mt-1" />
          </div>
        ) : null}

        {filtered.map((group) => renderGroup(group))}

        {counts.error ? (
          <button
            type="button"
            title={counts.error}
            aria-label={`Counts unavailable: ${counts.error}. Retry`}
            onClick={() => counts.refresh()}
            className="mx-1 mt-2 flex w-[calc(100%-0.5rem)] items-center gap-1.5 rounded-md border border-theme-border bg-theme-elevated px-2 py-1 text-left text-[length:var(--type-meta)] text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
          >
            <RefreshCw className={cn("h-2.5 w-2.5 shrink-0", counts.loading && "animate-spin")} />
            <span className="min-w-0 flex-1 truncate">
              {counts.partial ? "Some counts unavailable — retry" : "Counts unavailable — retry"}
            </span>
          </button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center justify-end px-1 pb-1.5 pr-2">
        <button
          type="button"
          className="flex h-7 w-7 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
          title={`Collapse catalog (${shortcutText(SHORTCUTS.sidebar)})`}
          aria-label="Collapse catalog"
          onClick={() => void updateSettings({ sidebarCollapsed: true })}
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>
      <CatalogCustomizeDialog
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        groups={movedGroups}
      />
    </aside>
  );
}

function DiscoveryNotice({
  discovering,
  error,
  warnings,
  onRetry,
}: {
  discovering: boolean;
  error?: string | null;
  warnings: string[];
  onRetry: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (discovering) {
    return (
      <div className="mx-2 mb-2 flex items-center gap-2 rounded-md border border-theme-border bg-theme-elevated px-2 py-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
        <Spinner label="Discovering API resources…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-2 mb-2 rounded-md border border-status-error-border bg-status-error-bg px-2 py-1.5 text-[length:var(--type-meta)] text-status-error">
        <div className="flex items-center gap-1.5 font-medium">
          <TriangleExclamationPoint className="h-3 w-3 shrink-0" />
          API discovery failed
        </div>
        <div className="mt-1 max-h-24 overflow-y-auto break-words font-mono text-[length:var(--type-meta)] leading-relaxed opacity-80">
          {error}
        </div>
        <button type="button" className="mt-1.5 font-medium underline hover:no-underline" onClick={onRetry}>
          Retry discovery
        </button>
      </div>
    );
  }

  if (warnings.length === 0) return null;

  return (
    <div className="mx-2 mb-2 rounded-md border border-status-warning-border bg-status-warning-bg px-2 py-1.5 text-[length:var(--type-meta)] text-status-warning">
      <div className="flex items-center gap-1.5 font-medium">
        <TriangleExclamationPoint className="h-3 w-3 shrink-0" />
        API discovery is partial
      </div>
      <div className="mt-0.5 leading-relaxed">
        {warnings.length} API discovery request{warnings.length === 1 ? "" : "s"} failed; some kinds may be missing.
      </div>
      <div className="mt-1.5 flex items-center gap-3">
        <button type="button" className="font-medium underline hover:no-underline" onClick={onRetry}>
          Retry discovery
        </button>
        <button
          type="button"
          className="text-theme-text-secondary underline hover:no-underline"
          onClick={() => setDetailsOpen((value) => !value)}
        >
          {detailsOpen ? "Hide details" : "Show details"}
        </button>
      </div>
      {detailsOpen ? (
        <ul className="mt-1.5 max-h-28 space-y-1 overflow-y-auto border-t border-status-warning-border pt-1.5 font-mono text-[length:var(--type-meta)] leading-relaxed opacity-80">
          {warnings.map((warning, index) => (
            <li key={`${index}-${warning}`} className="break-words">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function railButtonClass(active: boolean): string {
  return cn(
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors",
    active
      ? "selection-strong selection-text"
      : "text-theme-text-tertiary hover:bg-overlay-hover hover:text-theme-text-primary",
  );
}

function countGroupResources(group: ResourceGroup): number {
  return (
    group.resources.filter(isListable).length +
    (group.children ?? []).reduce((sum, child) => sum + countGroupResources(child), 0)
  );
}

function groupHasKind(group: ResourceGroup, apiVersion: string, kind: string): boolean {
  return (
    group.resources.some((resource) => resource.apiVersion === apiVersion && resource.kind === kind) ||
    (group.children ?? []).some((child) => groupHasKind(child, apiVersion, kind))
  );
}

function firstGroupResource(group: ResourceGroup): ApiResourceInfo | undefined {
  return (
    group.resources.find(isListable) ??
    group.children?.flatMap((child) => child.resources).find(isListable)
  );
}

function RailIconButton({
  active,
  title,
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={railButtonClass(active)}
    >
      {children}
    </button>
  );
}
