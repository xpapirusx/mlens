import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { contentFontScale } from "../../lib/font-size";
import {
  ArrowUpDown,
  ChevronDown,
  Clock,
  Copy,
  FolderOpen,
  Globe2,
  Home,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Server,
  Settings,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import type { ClusterSummary } from "@shared/types";
import { useCatalogStore } from "../../stores/catalog-store";
import { useChromeSessions } from "../../stores/session-store";
import { useAppInfo } from "../../lib/use-app-info";
import { MlensLogo } from "../../design-system/components/MlensLogo";
import { Tooltip } from "../../design-system/components/Tooltip";
import { cn } from "../../lib/cn";
import { SHORTCUTS, matchesShortcut, shortcutText } from "../../lib/shortcuts";
import { formatRelativeTime, basename } from "../../lib/format";
import { openCluster, disconnectCluster } from "../../lib/cluster-actions";
import { clusterInitials } from "../../lib/short-name";
import { resolveClusterColor } from "../../lib/cluster-color";
import { contrastTextFor } from "../../lib/contrast";
import { Button } from "../../design-system/components/Button";
import { SearchInput } from "../../design-system/components/SearchInput";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../design-system/components/Menu";
import { Modal } from "../../design-system/components/Modal";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { ClusterProxyDialog } from "./ClusterProxyDialog";
import { WelcomePage } from "./WelcomePage";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Spinner } from "../../design-system/components/Spinner";
import { toast } from "../../design-system/components/Toast";
import { api, call, errorText } from "../../lib/api";
import { copyText } from "../../lib/clipboard";
import { hasOverlay } from "../../lib/overlay";
import { tr } from "../../lib/i18n";

/**
 * Cluster table columns. Every track can be dragged from its header edge; the
 * widths are persisted in settings.catalogColumnWidths (keyed by column id) and
 * the first drag pins all tracks to pixels so the flexible Cluster/Kubeconfig
 * columns stop absorbing the change — the same model as the resource table.
 */
const CATALOG_COLUMNS = [
  { key: "cluster", label: "Cluster", width: "minmax(220px,1.4fr)" },
  { key: "status", label: "Status", width: 110 },
  { key: "version", label: "Version", width: 90 },
  { key: "kubeconfig", label: "Kubeconfig", width: "minmax(160px,1fr)" },
  { key: "lastOpened", label: "Last opened", width: 130 },
  { key: "actions", label: "Actions", width: 88 },
] as const;

const CATALOG_MIN_COLUMN = 72;
const CATALOG_MAX_COLUMN = 600;

const EMPTY_CATALOG_WIDTHS: Record<string, number> = {};

export function CatalogPage() {
  const clusters = useCatalogStore((state) => state.clusters);
  const allClusters = useCatalogStore((state) => state.allClusters);
  const setHiddenClusters = useCatalogStore((state) => state.setHiddenClusters);
  const sources = useCatalogStore((state) => state.sources);
  const settings = useCatalogStore((state) => state.settings);
  const health = useCatalogStore((state) => state.health);
  const loading = useCatalogStore((state) => state.loadingCatalog);
  const catalogError = useCatalogStore((state) => state.catalogError);
  const loadCatalog = useCatalogStore((state) => state.loadCatalog);
  const importViaDialog = useCatalogStore((state) => state.importViaDialog);
  const removeKubeconfig = useCatalogStore((state) => state.removeKubeconfig);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const sessions = useChromeSessions();
  const info = useAppInfo();

  // Welcome is the catalog's home view; the store resets it whenever the shell
  // returns home (plus/home buttons), so it is not a first-run-only screen.
  const view = useCatalogStore((state) => state.catalogView);
  const setView = useCatalogStore((state) => state.setCatalogView);
  const [search, setSearch] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteYaml, setPasteYaml] = useState("");
  const [pasteName, setPasteName] = useState("pasted-kubeconfig");
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [proxyCluster, setProxyCluster] = useState<ClusterSummary | null>(null);
  // Persisted in settings so the catalog reopens with the same order.
  const sortBy = settings?.catalogSort ?? "status";
  const searchRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [columnPreview, setColumnPreview] = useState<Record<string, number>>({});
  const savedColumnWidths = settings?.catalogColumnWidths ?? EMPTY_CATALOG_WIDTHS;
  const catalogGrid = useMemo(
    () =>
      CATALOG_COLUMNS.map((column) => {
        // A width the user chose always wins, even over a flexible default:
        // after one drag every track is a pixel value, like the resource table.
        const chosen = columnPreview[column.key] ?? savedColumnWidths[column.key];
        if (chosen !== undefined) return `${chosen}px`;
        return typeof column.width === "number" ? `${column.width}px` : column.width;
      }).join(" "),
    [columnPreview, savedColumnWidths],
  );

  // Mod+F focuses the catalog search (the cluster search is the page's primary
  // filter; there is no browser find inside the app).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, SHORTCUTS.search)) return;
      if (hasOverlay()) return;
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      event.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const favorites = settings?.favorites ?? [];
  const sidebarCollapsed = settings?.sidebarCollapsed ?? false;

  const hiddenIds = settings?.hiddenClusters ?? [];
  const hiddenSet = new Set(hiddenIds);
  const removedClusters = allClusters.filter((cluster) => hiddenSet.has(cluster.id));

  const filtered = useMemo(() => {
    let list = view === "removed" ? removedClusters : clusters;
    if (view === "favorites") list = list.filter((cluster) => favorites.includes(cluster.id));
    else if (typeof view === "object") list = list.filter((cluster) => cluster.kubeconfigPath === view.source);
    else if (view === "recent") {
      // Recent is a filtered view; its order is applied below and always
      // follows `recentClusters`, even when another sort was remembered.
      const recentIds = new Set((settings?.recentClusters ?? []).map((entry) => entry.id));
      list = list.filter((cluster) => recentIds.has(cluster.id));
    }
    const term = search.trim().toLowerCase();
    if (term) {
      list = list.filter((cluster) =>
        [cluster.name, cluster.context, cluster.server, cluster.kubeconfigPath]
          .join(" ")
          .toLowerCase()
          .includes(term),
      );
    }
    if (view !== "removed") {
      const recentOrder = new Map((settings?.recentClusters ?? []).map((entry, index) => [entry.id, index]));
      if (view === "recent" || sortBy === "recent") {
        // "Recent" (view or sort) always lists the most recently opened first.
        list = [...list].sort(
          (left, right) => (recentOrder.get(left.id) ?? 9999) - (recentOrder.get(right.id) ?? 9999),
        );
      } else if (sortBy === "name") {
        list = [...list].sort((left, right) => left.name.localeCompare(right.name));
      } else if (sortBy === "source") {
        list = [...list].sort(
          (left, right) =>
            left.kubeconfigPath.localeCompare(right.kubeconfigPath) || left.name.localeCompare(right.name),
        );
      } else {
        // Open clusters (a live session exists) float to the top; connected
        // first, then connecting/error, then everything else by name.
        const rank = (id: string) => {
          const status = sessions[id]?.status;
          if (status === "connected") return 0;
          if (status === "connecting") return 1;
          if (sessions[id]) return 2;
          return 3;
        };
        list = [...list].sort(
          (left, right) => rank(left.id) - rank(right.id) || left.name.localeCompare(right.name),
        );
      }
    }
    return list;
  }, [clusters, removedClusters, favorites, view, search, settings?.recentClusters, sessions, sortBy]);

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((cluster) => selectedIds.has(cluster.id));
  const someFilteredSelected =
    !allFilteredSelected && filtered.some((cluster) => selectedIds.has(cluster.id));

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someFilteredSelected;
  }, [someFilteredSelected]);

  const connectedCount = clusters.filter((cluster) => sessions[cluster.id]?.status === "connected").length;

  /**
   * Drag a catalog column edge. The first move snapshots every track in pixels
   * (measured from the header), so widening Status does not squeeze the
   * flexible Cluster/Kubeconfig tracks and the edge follows the cursor 1:1.
   * One settings write on pointerup, like the resource table.
   */
  const startColumnResize = (key: string, event: React.PointerEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const header = event.currentTarget.closest<HTMLElement>("[data-catalog-header]");
    const measured: Record<string, number> = {};
    if (header) {
      Array.from(header.children).forEach((cell, index) => {
        const column = CATALOG_COLUMNS[index];
        if (!column) return;
        const width = Math.round((cell as HTMLElement).getBoundingClientRect().width);
        if (width > 0) measured[column.key] = width;
      });
    }
    const snapshot: Record<string, number> = {};
    for (const column of CATALOG_COLUMNS) {
      const saved = columnPreview[column.key] ?? savedColumnWidths[column.key];
      const fallback = typeof column.width === "number" ? column.width : 200;
      snapshot[column.key] = measured[column.key] ?? saved ?? fallback;
    }
    const startX = event.clientX;
    const startWidth = snapshot[key];
    let finalWidths = snapshot;
    let moved = false;
    let frame: number | null = null;
    const preview = () => {
      frame = null;
      setColumnPreview(finalWidths);
    };
    const onMove = (moveEvent: PointerEvent) => {
      const width = Math.max(
        CATALOG_MIN_COLUMN,
        Math.min(CATALOG_MAX_COLUMN, Math.round(startWidth + moveEvent.clientX - startX)),
      );
      if (width === finalWidths[key]) return;
      moved = true;
      finalWidths = { ...finalWidths, [key]: width };
      if (frame === null) frame = window.requestAnimationFrame(preview);
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
        frame = null;
      }
      setColumnPreview({});
      if (!moved) return;
      // Persist the whole snapshot: the flex tracks are now explicit pixels,
      // so the layout the user just saw is exactly what is stored.
      void updateSettings({
        catalogColumnWidths: { ...(settings?.catalogColumnWidths ?? {}), ...finalWidths },
      });
    };
    setColumnPreview(snapshot);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  /** Double-clicking an edge forgets the chosen width for that column. */
  const resetColumnWidth = (key: string) => {
    if (settings?.catalogColumnWidths?.[key] === undefined) return;
    const next = { ...settings.catalogColumnWidths };
    delete next[key];
    void updateSettings({ catalogColumnWidths: next });
  };

  const toggleFavorite = (id: string) => {
    void updateSettings({
      favorites: favorites.includes(id) ? favorites.filter((entry) => entry !== id) : [...favorites, id],
    });
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const paste = async () => {
    setBusy(true);
    try {
      const source = await call(api.clusters.addKubeconfigContent(pasteYaml, pasteName));
      await loadCatalog();
      setPasteOpen(false);
      setPasteYaml("");
      toast.success("Kubeconfig imported", `${source.contextCount} cluster${source.contextCount === 1 ? "" : "s"} added`);
    } catch (error) {
      toast.error("Import failed", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const statusOf = (cluster: ClusterSummary) => {
    if (hiddenSet.has(cluster.id)) return { text: tr("Removed"), tone: "idle" as const };
    const session = sessions[cluster.id];
    if (session?.status === "connected") return { text: tr("Connected"), tone: "connected" as const };
    if (session?.status === "connecting") return { text: tr("Connecting…"), tone: "connecting" as const };
    if (session?.status === "error" || health[cluster.id]?.status === "error") return { text: tr("Error"), tone: "error" as const };
    if (health[cluster.id]?.status === "disconnected") return { text: tr("Disconnected"), tone: "idle" as const };
    return { text: tr("Not connected"), tone: "idle" as const };
  };

  return (
    <div
      className="flex min-h-0 flex-1 overflow-hidden"
      // Cluster names are read at the table's size, so the catalog lines up
      // with a resource table row at every font scale.
      style={{ "--font-scale": String(contentFontScale(settings)) } as CSSProperties}
    >
      {sidebarCollapsed ? (
        <aside className="flex w-12 shrink-0 flex-col items-center border-r border-theme-border bg-theme-sidebar py-2">

          <div className="mt-2 flex flex-col items-center gap-1">
            {[
              { title: "Welcome", icon: Home, active: view === "welcome", onClick: () => setView("welcome") },
              { title: "All clusters", icon: Server, active: view === "all", onClick: () => setView("all") },
              {
                title: "Favorites",
                icon: Star,
                active: view === "favorites",
                onClick: () => setView("favorites"),
              },
              { title: "Recent", icon: Clock, active: view === "recent", onClick: () => setView("recent") },
              ...(hiddenIds.length > 0
                ? [
                    {
                      title: "Removed",
                      icon: Trash2,
                      active: view === "removed",
                      onClick: () => setView("removed"),
                    },
                  ]
                : []),
            ].map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.title}
                  type="button"
                  title={entry.title}
                  aria-label={entry.title}
                  onClick={entry.onClick}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-md transition-colors",
                    entry.active
                      ? "selection-strong selection-text"
                      : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
            {sources.length > 0 ? (
              <Menu
                width={240}
                align="start"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    title={tr("Kubeconfig sources")}
                    aria-label={tr("Kubeconfig sources")}
                    onClick={toggle}
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-md transition-colors",
                      (typeof view === "object" || open)
                        ? "selection-strong selection-text"
                        : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                    )}
                  >
                    <FolderOpen className="h-4 w-4" />
                  </button>
                )}
              >
                {({ close }) => (
                  <>
                    <MenuLabel>{tr("Kubeconfig sources")}</MenuLabel>
                    {sources.map((source) => (
                      <MenuItem
                        key={source.path}
                        icon={<FolderOpen className="h-3.5 w-3.5" />}
                        shortcut={
                          typeof view === "object" && view.source === source.path ? "✓" : undefined
                        }
                        onClick={() => {
                          setView({ source: source.path });
                          close();
                        }}
                      >
                        {basename(source.path)}
                      </MenuItem>
                    ))}
                  </>
                )}
              </Menu>
            ) : null}
          </div>
          <div className="mt-auto flex flex-col items-center pb-1">
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
              title={tr("Expand catalog ({shortcut})", { shortcut: shortcutText(SHORTCUTS.sidebar) })}
              aria-label={tr("Expand catalog")}
              onClick={() => void updateSettings({ sidebarCollapsed: false })}
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        </aside>
      ) : (
      <aside className="flex w-52 shrink-0 flex-col border-r border-theme-border bg-theme-sidebar">
        <div className="flex h-10 items-center gap-2 border-b border-theme-border px-3">
          <MlensLogo className="h-4 w-4 shrink-0" />
          <span className="text-[length:var(--type-chrome)] font-semibold text-theme-text-primary">{tr("Catalog")}</span>
        </div>
        <div className="space-y-0.5 p-1.5">
          <NavRow
            icon={<Home className="h-3.5 w-3.5" />}
            label={tr("Welcome")}
            active={view === "welcome"}
            onClick={() => setView("welcome")}
          />
          <NavRow
            icon={<Server className="h-3.5 w-3.5" />}
            label={tr("All clusters")}
            count={clusters.length}
            active={view === "all"}
            onClick={() => setView("all")}
          />
          <NavRow
            icon={<Star className="h-3.5 w-3.5" />}
            label={tr("Favorites")}
            count={favorites.length}
            active={view === "favorites"}
            onClick={() => setView("favorites")}
          />
          <NavRow
            icon={<Clock className="h-3.5 w-3.5" />}
            label={tr("Recent")}
            count={settings?.recentClusters.length ?? 0}
            active={view === "recent"}
            onClick={() => setView("recent")}
          />
          {hiddenIds.length > 0 ? (
            <NavRow
              icon={<Trash2 className="h-3.5 w-3.5" />}
              label={tr("Removed")}
              count={hiddenIds.length}
              active={view === "removed"}
              onClick={() => setView("removed")}
            />
          ) : null}
        </div>

        <div className="mt-2 flex items-center justify-between px-3 py-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
          <span>{tr("Kubeconfig sources")}</span>
          <button
            type="button"
            className="rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
            title={tr("Import kubeconfig")}
            onClick={() => void importViaDialog()}
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
          {sources.map((source) => (
            <button
              key={source.path}
              type="button"
              onClick={() => setView({ source: source.path })}
              className={cn(
                "group flex w-full items-start gap-1.5 rounded-md px-1.5 py-1.5 text-left transition-colors",
                typeof view === "object" && view.source === source.path
                  ? "selection-strong selection-text"
                  : "text-theme-text-secondary hover:bg-theme-hover/90",
              )}
              title={source.path}
            >
              <FolderOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[length:var(--type-meta)]">{basename(source.path)}</span>
                <span className="block truncate text-[length:var(--type-meta)] text-theme-text-disabled">
                  {source.error
                    ? tr("invalid")
                    : `${source.contextCount} ${tr(source.contextCount === 1 ? "cluster" : "clusters")}`}
                  {source.isDefault ? ` · ${tr("default")}` : ""}
                </span>
              </span>
              <button
                type="button"
                title={tr("Remove kubeconfig source")}
                className="mt-0.5 hidden rounded p-0.5 text-theme-text-tertiary hover:text-status-error group-hover:block"
                onClick={(event) => {
                  event.stopPropagation();
                  void removeKubeconfig(source.path);
                }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </button>
          ))}
          {sources.length === 0 ? (
            <div className="px-2 py-2 text-[length:var(--type-meta)] text-theme-text-disabled">{tr("No kubeconfig sources.")}</div>
          ) : null}
        </div>

        <div className="border-t border-theme-border p-2">
          <Button size="sm" variant="secondary" className="w-full justify-center" onClick={() => setPasteOpen(true)}>
            <Upload className="h-3.5 w-3.5" />
            {tr("Paste kubeconfig")}
          </Button>
          <button
            type="button"
            className="mt-1 flex h-7 w-full items-center justify-end rounded-md pr-1 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
            title={tr("Collapse catalog ({shortcut})", { shortcut: shortcutText(SHORTCUTS.sidebar) })}
            aria-label={tr("Collapse catalog")}
            onClick={() => void updateSettings({ sidebarCollapsed: true })}
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
      </aside>
      )}

      {view === "welcome" ? (
        <WelcomePage onBrowseClusters={() => setView("all")} />
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto bg-theme-base">
        <div className="border-b border-theme-border bg-theme-surface px-6 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <MlensLogo className="h-8 w-8 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="text-[length:var(--type-title-lg)] font-semibold tracking-tight text-theme-text-primary">
                {tr("mLens")}
              </h1>
              {allClusters.length === 0 ? (
                <p className="mt-0.5 max-w-2xl text-[length:var(--type-chrome)] leading-relaxed text-theme-text-secondary">
                  {tr("mLens is a desktop Kubernetes IDE. Clusters come from your kubeconfig files; every cluster keeps its own session, tabs and navigation. Import one to start.")}
                </p>
              ) : (
                <p className="mt-0.5 max-w-2xl text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                  {tr("A desktop Kubernetes IDE. Clusters come from your kubeconfig files, and every cluster keeps its own session, tabs and navigation.")}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
              <span className="flex items-baseline gap-1">
                <span className="font-mono font-semibold text-theme-text-primary">{clusters.length}</span>
                {tr("clusters")}
              </span>
              <span className="text-theme-text-disabled">·</span>
              <span className="flex items-baseline gap-1">
                <span className="font-mono font-semibold text-status-success">{connectedCount}</span>
                {tr("connected")}
              </span>
              <span className="text-theme-text-disabled">·</span>
              <span className="flex items-baseline gap-1">
                <span className="font-mono font-semibold text-theme-text-primary">{sources.length}</span>
                {tr("kubeconfigs")}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="primary" onClick={() => void importViaDialog()}>
                <Upload className="h-3.5 w-3.5" />
                {tr("Import kubeconfig")}
              </Button>
              <Menu
                width={230}
                align="end"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    aria-label={tr("Import options")}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    className={cn(
                      "shell-icon-button h-7 w-7",
                      open && "bg-theme-hover text-theme-text-primary",
                    )}
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                )}
              >
                {({ close }) => (
                  <>
                    <MenuItem
                      icon={<Upload className="h-3.5 w-3.5" />}
                      onClick={() => {
                        void importViaDialog();
                        close();
                      }}
                    >
                      {tr("Import kubeconfig file…")}
                    </MenuItem>
                    <MenuItem
                      icon={<Upload className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setPasteOpen(true);
                        close();
                      }}
                    >
                      {tr("Paste kubeconfig…")}
                    </MenuItem>
                  </>
                )}
              </Menu>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-b border-theme-border px-6 py-2.5">
          <h2 className="text-[length:var(--type-body)] font-semibold text-theme-text-primary">
            {view === "all"
              ? tr("All clusters")
              : view === "favorites"
                ? tr("Favorite clusters")
                : view === "recent"
                  ? tr("Recent clusters")
                  : view === "removed"
                    ? tr("Removed from catalog")
                    : basename(view.source)}
          </h2>
          <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{filtered.length}</span>
          <label className="ml-1 flex cursor-pointer items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allFilteredSelected}
              onChange={() => {
                setSelectedIds((current) => {
                  const all = filtered.every((cluster) => current.has(cluster.id));
                  const next = new Set(current);
                  for (const cluster of filtered) {
                    if (all) next.delete(cluster.id);
                    else next.add(cluster.id);
                  }
                  return next;
                });
              }}
              className="h-3 w-3 rounded border-theme-border accent-skyhook-500"
            />
            {tr("Select all")}
          </label>
          {typeof view === "object" ? (
            <button
              type="button"
              className="text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
              onClick={() => setView("all")}
            >
              {tr("clear")}
            </button>
          ) : null}
          <div className="ml-auto flex w-auto items-center gap-2">
            <Menu
              width={200}
              align="end"
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-lg border border-theme-border bg-theme-surface px-2 text-[length:var(--type-meta)] text-theme-text-secondary hover:bg-theme-hover",
                    open && "bg-theme-hover text-theme-text-primary",
                  )}
                  title={tr("Sort clusters")}
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tr("Sort:")} {tr(sortBy === "status" ? "Status" : sortBy === "name" ? "Name" : sortBy === "recent" ? "Recent" : "Source")}</span>
                </button>
              )}
            >
              {({ close }) => (
                <>
                  <MenuLabel>{tr("Sort clusters")}</MenuLabel>
                  {(
                    [
                      ["status", "Open / status first"],
                      ["name", "Name A–Z"],
                      ["recent", "Recently opened"],
                      ["source", "Kubeconfig source"],
                    ] as const
                  ).map(([value, label]) => (
                    <MenuItem
                      key={value}
                      onClick={() => {
                        void updateSettings({ catalogSort: value });
                        close();
                      }}
                      icon={<ArrowUpDown className="h-3 w-3" />}
                      shortcut={sortBy === value ? "✓" : undefined}
                    >
                      {tr(label)}
                    </MenuItem>
                  ))}
                </>
              )}
            </Menu>
            <div className="w-64">
              <SearchInput
                ref={searchRef}
                value={search}
                onChange={setSearch}
                placeholder={tr("Search clusters…")}
                shortcut={shortcutText(SHORTCUTS.search)}
              />
            </div>
            <button
              type="button"
              className="shell-icon-button"
              title={tr("Refresh catalog")}
              onClick={() => void loadCatalog()}
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
            <button
              type="button"
              className="shell-icon-button"
              title={tr("Settings")}
              onClick={() => openSettings(true)}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {catalogError ? (
          <div className="m-6">
            <InlineError
              title={tr("Could not read the cluster catalog")}
              message={catalogError}
              action={
                <Button size="sm" variant="secondary" onClick={() => void loadCatalog()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {tr("Retry")}
                </Button>
              }
            />
          </div>
        ) : null}

        {selectedIds.size > 0 ? (
          <div className="mx-4 mt-3 flex h-9 items-center gap-2 rounded-lg border border-skyhook-500/30 bg-skyhook-500/10 px-3 text-[length:var(--type-meta)]">
            <span className="font-medium text-accent-text">{selectedIds.size} {tr("selected")}</span>
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-theme-text-secondary hover:bg-theme-hover"
              onClick={() => setSelectedIds(new Set())}
            >
              {tr("Clear")}
            </button>
            <button
              type="button"
              className="rounded px-1.5 py-0.5 text-theme-text-secondary hover:bg-theme-hover"
              onClick={() => {
                void updateSettings({
                  favorites: [...new Set([...favorites, ...selectedIds])],
                });
                toast.success("Added to favorites");
                setSelectedIds(new Set());
              }}
            >
              {tr("Add to favorites")}
            </button>
            <div className="ml-auto flex items-center gap-1.5">
              {view === "removed" ? (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => {
                    void setHiddenClusters(hiddenIds.filter((id) => !selectedIds.has(id))).then(() => {
                      toast.success("Restored to catalog");
                      setSelectedIds(new Set());
                    });
                  }}
                >
                  {tr("Restore")}
                </Button>
              ) : (
                <Button size="xs" variant="danger" onClick={() => setConfirmRemove(true)}>
                  <Trash2 className="h-3 w-3" />
                  {tr("Remove from catalog")}
                </Button>
              )}
            </div>
          </div>
        ) : null}

        {clusters.length === 0 && !loading && view !== "removed" ? (
          <EmptyState
            icon={<Server />}
            title={allClusters.length > 0 ? tr("All clusters are removed from the catalog") : tr("No clusters found")}
            description={
              allClusters.length > 0
                ? "Your kubeconfig files are untouched. Open the Removed view to restore clusters."
                : "mLens reads kubeconfig files from ~/.kube/config and the KUBECONFIG environment variable. Import a file or paste a kubeconfig to get started — kubectl and Node.js are not required."
            }
            action={
              <div className="flex gap-2">
                {allClusters.length > 0 ? (
                  <Button variant="primary" onClick={() => setView("removed")}>
                    {tr("Open Removed view")}
                  </Button>
                ) : (
                  <>
                    <Button variant="primary" onClick={() => void importViaDialog()}>
                      <Upload className="h-3.5 w-3.5" />
                      {tr("Import kubeconfig")}
                    </Button>
                    <Button variant="secondary" onClick={() => setPasteOpen(true)}>
                      {tr("Paste kubeconfig")}
                    </Button>
                  </>
                )}
              </div>
            }
          />
        ) : (
          <div className="px-4 py-3">
            <div className="overflow-x-auto overflow-y-hidden rounded-lg border border-theme-border bg-theme-surface">
              <div
                data-catalog-header
                className="grid items-center gap-2 border-b border-theme-border bg-theme-base px-3 py-2 text-[length:var(--type-meta)] font-medium uppercase tracking-wide text-theme-text-tertiary"
                style={{ gridTemplateColumns: catalogGrid }}
              >
                {CATALOG_COLUMNS.map((column) => (
                  <div
                    key={column.key}
                    className={cn(
                      "relative flex min-w-0 items-center",
                      column.key === "actions" && "justify-end",
                    )}
                  >
                    {column.key === "actions" ? (
                      <Tooltip content="Cluster actions" side="bottom" delay={140}>
                        <MoreHorizontal className="h-3.5 w-3.5" aria-label={tr("Actions")} />
                      </Tooltip>
                    ) : (
                      <span className="truncate">{tr(column.label)}</span>
                    )}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={tr("Resize {column} column", { column: tr(column.label) })}
                      title={tr("Drag to resize · double-click to reset")}
                      className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize"
                      onClick={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        resetColumnWidth(column.key);
                      }}
                      onPointerDown={(event) => startColumnResize(column.key, event)}
                    />
                  </div>
                ))}
              </div>
              {filtered.map((cluster) => {
                const status = statusOf(cluster);
                const session = sessions[cluster.id];
                const isFavorite = favorites.includes(cluster.id);
                const avatarColor = resolveClusterColor(
                  cluster.id,
                  cluster.name,
                  settings?.clusterColors,
                  settings?.clusterColorRules,
                  cluster.context,
                );
                const recent = settings?.recentClusters.find((entry) => entry.id === cluster.id);
                const connected = session?.status === "connected";
                return (
                  <div
                    key={cluster.id}
                    data-catalog-row="true"
                    data-selected={selectedIds.has(cluster.id) ? "true" : undefined}
                    data-favorite={isFavorite ? "true" : undefined}
                    className={cn(
                      "group relative grid cursor-pointer items-center gap-2 border-b-subtle px-3 py-2 transition-colors duration-150 last:border-0",
                      // List readability: the hovered row takes a clearly
                      // visible tint (not a whisper-thin alpha), and a
                      // ticked row keeps a stronger brand tint so a multi-select
                      // stays unmistakable under the cursor.
                      selectedIds.has(cluster.id)
                        ? "selection-strong"
                        : "hover:bg-theme-hover",
                      hiddenSet.has(cluster.id) && "opacity-70",
                    )}
                    style={{ gridTemplateColumns: catalogGrid }}
                    title={hiddenSet.has(cluster.id) ? tr("Select for restore") : undefined}
                    onClick={() => {
                      if (hiddenSet.has(cluster.id)) {
                        toggleSelected(cluster.id);
                        return;
                      }
                      void openCluster(cluster.id);
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Tooltip content="Select cluster" side="bottom" delay={140}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(cluster.id)}
                          aria-label={`Select ${cluster.name}`}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() => toggleSelected(cluster.id)}
                          className="h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
                        />
                      </Tooltip>
                      <div
                        className="cluster-avatar cluster-avatar-24"
                        style={{
                          background: avatarColor,
                          color: contrastTextFor(avatarColor),
                        }}
                      >
                        {clusterInitials(cluster.name, 24)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 truncate text-[length:var(--type-body)] font-medium leading-tight text-theme-text-primary">
                          {cluster.name}
                          {cluster.isCurrentContext ? (
                            <span className="badge-sm status-neutral">{tr("current")}</span>
                          ) : null}
                        </div>
                        <Tooltip
                          content={cluster.server || cluster.context}
                          side="bottom"
                          delay={140}
                          wrapperClassName="flex w-full min-w-0"
                        >
                          <span className="truncate font-mono text-[length:var(--type-meta)] leading-tight text-theme-text-tertiary">
                            {cluster.server || cluster.context}
                          </span>
                        </Tooltip>
                      </div>
                      {cluster.error ? (
                        <span className="badge-sm status-unhealthy">{tr("invalid")}</span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          status.tone === "connected"
                            ? "bg-status-success-fill"
                            : status.tone === "error"
                              ? "bg-status-error-fill"
                              : status.tone === "connecting"
                                ? "animate-pulse bg-status-warning-fill"
                                : "bg-theme-text-disabled",
                        )}
                      />
                      <span className="truncate text-[length:var(--type-chrome)] text-theme-text-secondary">{status.text}</span>
                    </div>

                    <span className="truncate font-mono text-[length:var(--type-chrome)] text-theme-text-tertiary">
                      {session?.info?.version
                        ? `v${session.info.version}`
                        : settings?.clusterVersions?.[cluster.id]
                          ? `v${settings.clusterVersions[cluster.id]}`
                          : "—"}
                    </span>

                    <Tooltip
                      content={cluster.kubeconfigPath}
                      side="bottom"
                      delay={140}
                      wrapperClassName="flex w-full min-w-0"
                    >
                      <span className="truncate text-[length:var(--type-chrome)] text-theme-text-secondary">
                        {cluster.kubeconfigPath}
                      </span>
                    </Tooltip>

                    <span className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
                      {recent ? formatRelativeTime(new Date(recent.openedAt).toISOString()) : "—"}
                    </span>

                    <div
                      className="row-hover-action flex items-center justify-end gap-0.5"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Tooltip
                        content={isFavorite ? tr("Remove from favorites") : tr("Add to favorites")}
                        side="bottom"
                        delay={140}
                      >
                        <button
                          type="button"
                          aria-label={isFavorite ? tr("Remove from favorites") : tr("Add to favorites")}
                          className={cn(
                            "rounded p-1 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-favorite",
                            isFavorite && "text-favorite",
                          )}
                          onClick={() => toggleFavorite(cluster.id)}
                        >
                          <Star className={cn("h-3.5 w-3.5", isFavorite && "fill-current")} />
                        </button>
                      </Tooltip>
                      <Menu
                        width={220}
                        align="end"
                        trigger={({ toggle }) => (
                          <Tooltip content="More actions" side="bottom" delay={140}>
                            <button
                              type="button"
                              className="rounded p-1 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
                              onClick={toggle}
                              aria-label={`More actions for ${cluster.name}`}
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </Tooltip>
                        )}
                      >
                        {({ close }) => (
                          <>
                            <MenuLabel>{cluster.name}</MenuLabel>
                            {hiddenSet.has(cluster.id) ? (
                              <MenuItem
                                icon={<RefreshCw className="h-3.5 w-3.5" />}
                                onClick={() => {
                                  void setHiddenClusters(hiddenIds.filter((id) => id !== cluster.id)).then(() => {
                                    toast.success("Restored to catalog");
                                    close();
                                  });
                                }}
                              >
                                {tr("Restore to catalog")}
                              </MenuItem>
                            ) : (
                              <MenuItem
                                icon={<Server className="h-3.5 w-3.5" />}
                                onClick={() => {
                                  void openCluster(cluster.id);
                                  close();
                                }}
                              >
                                {connected ? "Open cluster" : "Connect and open"}
                              </MenuItem>
                            )}
                            <MenuItem
                              icon={<Copy className="h-3.5 w-3.5" />}
                              onClick={() => {
                                copyText(cluster.context, "Context copied");
                                close();
                              }}
                            >
                              {tr("Copy context")}
                            </MenuItem>
                            <MenuItem
                              icon={<Globe2 className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setProxyCluster(cluster);
                                close();
                              }}
                            >
                              {tr("Proxy settings…")}
                            </MenuItem>
                            <MenuSeparator />
                            {connected ? (
                              <MenuItem
                                icon={<LogOut className="h-3.5 w-3.5" />}
                                danger
                                onClick={() => {
                                  void disconnectCluster(cluster.id);
                                  close();
                                }}
                              >
                                {tr("Disconnect")}
                              </MenuItem>
                            ) : null}
                            {hiddenSet.has(cluster.id) ? null : (
                              <MenuItem
                                icon={<Trash2 className="h-3.5 w-3.5" />}
                                danger
                                onClick={() => {
                                  void setHiddenClusters([...hiddenIds, cluster.id]).then(() => {
                                    toast.success("Removed from catalog", cluster.name);
                                    close();
                                  });
                                }}
                              >
                                {tr("Remove from catalog")}
                              </MenuItem>
                            )}
                          </>
                        )}
                      </Menu>
                      {loading ? <Spinner className="ml-1" /> : null}
                    </div>
                  </div>
                );
              })}
              {filtered.length === 0 && clusters.length > 0 ? (
                <div className="px-3 py-10 text-center text-xs text-theme-text-tertiary">
                  {tr("No clusters match this view.")}
                </div>
              ) : null}
            </div>
            <p className="mt-3 text-[length:var(--type-meta)] leading-relaxed text-theme-text-disabled">
              {tr("mLens")} {info?.version ?? "—"} {tr("· Clusters are read directly from kubeconfig; credentials never leave this machine.")}
            </p>
          </div>
        )}
      </div>
      )}

      <ConfirmActionDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => {
          void setHiddenClusters([...hiddenIds, ...selectedIds]).then(() => {
            toast.success(`${selectedIds.size} cluster${selectedIds.size === 1 ? "" : "s"} removed from catalog`);
            setSelectedIds(new Set());
            setConfirmRemove(false);
          });
        }}
        title={`Remove ${selectedIds.size} cluster${selectedIds.size === 1 ? "" : tr("s")} from catalog?`}
        confirmLabel={tr("Remove from catalog")}
        danger
        description={
          <>
            <p>
              {tr("Removed clusters disappear from the hotbar, tabs and command palette. Their kubeconfig files are")} <span className="font-medium text-theme-text-primary">{tr("not modified")}</span>{tr("; you can restore them from the Removed view.")}
            </p>
            <ul className="mt-2 max-h-40 overflow-y-auto rounded border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)]">
              {allClusters
                .filter((cluster) => selectedIds.has(cluster.id))
                .map((cluster) => (
                  <li key={cluster.id} className="truncate">
                    {cluster.name}
                  </li>
                ))}
            </ul>
          </>
        }
      />

      <ClusterProxyDialog
        cluster={proxyCluster}
        open={proxyCluster !== null}
        onClose={() => setProxyCluster(null)}
      />

      <Modal
        open={pasteOpen}
        onClose={() => setPasteOpen(false)}
        width={760}
        title={tr("Paste a kubeconfig")}
        subtitle={tr("The content is validated, written with 0600 permissions under the mLens data directory, and added to the catalog.")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPasteOpen(false)}>
              {tr("Cancel")}
            </Button>
            <Button variant="primary" disabled={!pasteYaml.trim() || busy} onClick={() => void paste()}>
              {busy ? "Importing…" : "Import kubeconfig"}
            </Button>
          </>
        }
      >
        <label className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary" htmlFor="paste-name">
          {tr("File name")}
        </label>
        <input
          id="paste-name"
          value={pasteName}
          onChange={(event) => setPasteName(event.target.value)}
          className="mt-1 mb-3 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-chrome)] text-theme-text-primary focus:outline-none focus-ring"
        />
        <label className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary" htmlFor="paste-yaml">
          {tr("Kubeconfig YAML")}
        </label>
        <textarea
          id="paste-yaml"
          value={pasteYaml}
          onChange={(event) => setPasteYaml(event.target.value)}
          placeholder={tr("apiVersion: v1 kind: Config clusters: - cluster: ...")}
          spellCheck={false}
          className="mt-1 h-64 w-full resize-none rounded-md border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-chrome)] leading-relaxed text-theme-text-primary placeholder:text-theme-text-disabled focus:outline-none focus-ring"
        />
      </Modal>
    </div>
  );
}

function NavRow({
  icon,
  label,
  count,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  count?: number;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[length:var(--type-chrome)] transition-colors",
        active
          ? "selection-strong selection-text"
          : "text-theme-text-secondary hover:bg-theme-hover/90 hover:text-theme-text-primary",
      )}
    >
      <span className="flex h-4 w-4 items-center justify-center [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined ? (
        <span className="rounded bg-theme-elevated px-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{count}</span>
      ) : null}
    </button>
  );
}
