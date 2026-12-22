import { useRef, useState, type CSSProperties } from "react";
import { Blocks, ChevronLeft, ChevronRight, Columns2, Eye, EyeOff, Home, Plus, Rows2, X } from "lucide-react";
import { useCatalogStore, useSettingsSlice } from "../stores/catalog-store";
import { useChromeSessions, useSessionStore, type ClusterSession } from "../stores/session-store";
import { closeClusterTab } from "../lib/cluster-actions";
import { kindLabel } from "../lib/icons";
import { resolveClusterColor } from "../lib/cluster-color";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../design-system/components/Menu";
import { Tooltip } from "../design-system/components/Tooltip";
import { cn } from "../lib/cn";
import { SHORTCUTS, shortcutText } from "../lib/shortcuts";
import { tr } from "../lib/i18n";

const DETAIL_TAB_LABELS: Record<string, string> = {
  overview: "Overview",
  details: "Details",
  yaml: "YAML",
  events: "Events",
  related: "Related",
  logs: "Logs",
  metrics: "Metrics",
};

function sessionActiveResourceKey(sessions: Record<string, ClusterSession>): string {
  return Object.entries(sessions)
    .map(([id, session]) => {
      const panes = session.editor?.panes ?? [];
      const pane = panes.find((entry) => entry.id === session.editor?.activePaneId) ?? panes[0];
      return `${id}:${pane?.active ? `${pane.active.kind}/${pane.active.name}/${pane.active.namespace ?? ""}` : ""}:${pane?.tab ?? ""}:${session.selectedKind?.kind ?? ""}`;
    })
    .join("\n");
}

/** What an inactive cluster tab would open: the active pane's resource. */
function activeResourceLabel(session: ClusterSession | undefined): string {
  const panes = session?.editor?.panes ?? [];
  const pane = panes.find((entry) => entry.id === session?.editor?.activePaneId) ?? panes[0];
  if (!pane?.active) {
    const selected = session?.selectedKind;
    if (selected) {
      if (selected.kind === "__overview__") return "Overview";
      const resource = session?.resources.find(
        (entry) => entry.apiVersion === selected.apiVersion && entry.kind === selected.kind,
      );
      return kindLabel(selected.kind, resource?.plural);
    }
    return "Overview";
  }
  // "Overview" is the default inner tab, so repeating it next to every open
  // resource is noise. Other tabs (YAML, Details, Logs, …) stay useful.
  const tab = pane.tab === "overview" ? "" : (DETAIL_TAB_LABELS[pane.tab] ?? pane.tab);
  const resource = `${pane.active.kind} / ${pane.active.name}${
    pane.active.namespace ? ` · ${pane.active.namespace}` : ""
  }`;
  const others = panes.filter((entry) => entry.id !== pane.id && entry.active).length;
  return `${resource}${tab ? ` · ${tab}` : ""}${others > 0 ? ` · +${others} pane${others === 1 ? "" : "s"}` : ""}`;
}

export function ClusterTabs({ position = "top" }: { position?: "top" | "bottom" }) {
  // A14: cluster chrome re-renders on status/info changes only — keystroke
  // session writes (search, dock, drawer) no longer touch the tab strip.
  const sessions = useChromeSessions();
  // `useChromeSessions` only tracks status/info; the tab tooltip also names the
  // open resource, so subscribe to that slice separately (a string selector,
  // not a derived object — React #185).
  useSessionStore((state) => sessionActiveResourceKey(state.sessions));
  const activeClusterId = useCatalogStore((state) => state.activeClusterId);
  const setActiveCluster = useCatalogStore((state) => state.setActiveCluster);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  const clusters = useCatalogStore((state) => state.clusters);
  const settings = useSettingsSlice((current) => ({
    clusterTabOrder: current?.clusterTabOrder,
    clusterColors: current?.clusterColors,
    clusterColorRules: current?.clusterColorRules,
    hotbarPosition: current?.hotbarPosition,
    hotbarVisible: current?.hotbarVisible,
  }));
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const splitClusterId = useCatalogStore((state) => state.splitClusterId);
  const splitDirection = useCatalogStore((state) => state.splitDirection);
  const setSplitDirection = useCatalogStore((state) => state.setSplitDirection);
  const setSplitCluster = useCatalogStore((state) => state.setSplitCluster);

  const openIds = Object.keys(sessions);
  const savedOrder = settings?.clusterTabOrder ?? [];
  // Stable sort: ids from the saved drag order first, unsaved open clusters
  // keep their session insertion order at the end.
  const rank = new Map(savedOrder.map((id, index) => [id, index]));
  const ids = [...openIds].sort((left, right) => {
    const leftRank = rank.get(left);
    const rightRank = rank.get(right);
    if (leftRank === undefined && rightRank === undefined) return 0;
    if (leftRank === undefined) return 1;
    if (rightRank === undefined) return -1;
    return leftRank - rightRank;
  });
  const hotbarVisible = settings?.hotbarVisible !== false;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const suppressClick = useRef(false);

  /** Drop before the target tab; closed tabs keep their saved tail position. */
  const reorderTabs = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = ids.filter((id) => id !== sourceId);
    const targetIndex = next.indexOf(targetId);
    // Moving right lands after the target, moving left lands before it — the
    // same asymmetric insertion browser tabs use.
    next.splice(targetIndex + (from < to ? 1 : 0), 0, sourceId);
    const tail = savedOrder.filter((id) => !next.includes(id));
    void updateSettings({ clusterTabOrder: [...next, ...tail] });
  };
  const secondaryId =
    splitClusterId && splitClusterId !== activeClusterId && ids.includes(splitClusterId)
      ? splitClusterId
      : null;

  const closeTab = async (id: string) => {
    await closeClusterTab(id);
  };

  /** Cycle open cluster tabs (the strip order), wrapping at the ends. */
  const switchCluster = (delta: number) => {
    if (ids.length < 2) return;
    const at = activeClusterId ? ids.indexOf(activeClusterId) : -1;
    const next = ids[(at + delta + ids.length) % ids.length];
    if (next) setActiveCluster(next);
  };

  return (
    <div
      data-cluster-switcher="true"
      className={cn(
        "flex h-[var(--shell-tabstrip-height)] min-w-0 shrink-0 items-center gap-1 overflow-x-auto border-theme-border bg-theme-sidebar px-2",
        position === "bottom" ? "border-t" : "border-b",
      )}
    >
      <div
        className="flex shrink-0 items-center gap-0.5 border-r border-theme-border pr-1"
        // The divider closes exactly on the hotbar rail's right edge, so the
        // home/arrows block stays above the rail when the rail is resized.
        style={
          (settings?.hotbarPosition ?? "left") === "left" && settings?.hotbarVisible !== false
            ? { width: "calc(var(--shell-hotbar-width) - 8px)", minWidth: "max-content" }
            : undefined
        }
      >
        <Tooltip content="Catalog (home)">
          <button
            type="button"
            className="shell-icon-button h-6 w-6"
            title={tr("Catalog (home)")}
            aria-label={tr("Catalog")}
            onClick={() => openCatalog("welcome")}
          >
            <Home className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <Tooltip content={hotbarVisible ? tr("Hide hotbar") : tr("Show hotbar")}>
          <button
            type="button"
            className="shell-icon-button h-6 w-6"
            title={hotbarVisible ? tr("Hide hotbar") : tr("Show hotbar")}
            aria-label={hotbarVisible ? tr("Hide hotbar") : tr("Show hotbar")}
            aria-pressed={hotbarVisible}
            onClick={() => void updateSettings({ hotbarVisible: !hotbarVisible })}
          >
            {hotbarVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
        </Tooltip>

        <Tooltip
          content={tr("Previous cluster tab ({shortcut})", {
            shortcut: shortcutText(SHORTCUTS.previousCluster),
          })}
        >
          <button
            type="button"
            className="shell-icon-button h-6 w-6 disabled:opacity-30"
            title={tr("Previous cluster tab ({shortcut})", {
              shortcut: shortcutText(SHORTCUTS.previousCluster),
            })}
            aria-label={tr("Previous cluster tab")}
            disabled={ids.length < 2}
            onClick={() => switchCluster(-1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip
          content={tr("Next cluster tab ({shortcut})", {
            shortcut: shortcutText(SHORTCUTS.nextCluster),
          })}
        >
          <button
            type="button"
            className="shell-icon-button h-6 w-6 disabled:opacity-30"
            title={tr("Next cluster tab ({shortcut})", {
              shortcut: shortcutText(SHORTCUTS.nextCluster),
            })}
            aria-label={tr("Next cluster tab")}
            disabled={ids.length < 2}
            onClick={() => switchCluster(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </div>
      {ids.length === 0 ? (
        <span className="px-2 text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("Catalog")}</span>
      ) : null}
      <div
        role="tablist"
        aria-label={tr("Open clusters")}
        className="flex min-w-0 items-center gap-1 overflow-x-auto"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "Home" && event.key !== "End") {
            return;
          }
          const tabs = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
          );
          if (tabs.length === 0) return;
          const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
          let next = at;
          if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          else if (event.key === "ArrowRight") next = (at + 1 + tabs.length) % tabs.length;
          else next = (at - 1 + tabs.length) % tabs.length;
          event.preventDefault();
          tabs[next]?.focus();
          tabs[next]?.click();
        }}
      >
      {ids.map((id) => {
        const session = sessions[id];
        const cluster = clusters.find((entry) => entry.id === id);
        const active = id === activeClusterId;
        return (
          <Tooltip
            key={id}
            side="bottom"
            disabled={active}
            wrapperClassName="flex min-w-[7rem] max-w-[max-content] flex-auto"
            content={
              <div className="max-w-[280px] space-y-1">
                <div className="font-medium text-theme-text-primary">{cluster?.name ?? id}</div>
                <div className="text-theme-text-secondary">{tr("Open:")} {activeResourceLabel(session)}</div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      "status-led h-1.5 w-1.5 shrink-0 rounded-full",
                      session.status === "connected"
                        ? "bg-status-success-fill"
                        : session.status === "error"
                          ? "bg-status-error-fill"
                          : "animate-pulse bg-status-warning-fill",
                    )}
                    // The dot floats on the tooltip surface, not the sidebar.
                    style={{ "--led-ring": "var(--bg-surface)" } as CSSProperties}
                  />
                  <span
                    className={
                      session.status === "connected"
                        ? "text-status-success"
                        : session.status === "error"
                          ? "text-status-error"
                          : "text-status-warning"
                    }
                  >
                    {session.status === "connected"
                      ? tr("Connected")
                      : session.status === "error"
                        ? tr("Connection error")
                        : tr("Connecting…")}
                  </span>
                </div>
              </div>
            }
          >
          <div
            role="presentation"
            draggable
            onDragStart={(event) => {
              suppressClick.current = true;
              setDraggingId(id);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", id);
            }}
            onDragEnd={() => {
              setDraggingId(null);
              setDragOverId(null);
              window.setTimeout(() => {
                suppressClick.current = false;
              }, 0);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              if (draggingId !== id) setDragOverId(id);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDragOverId((current) => (current === id ? null : current));
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              const sourceId = draggingId ?? event.dataTransfer.getData("text/plain");
              if (sourceId) reorderTabs(sourceId, id);
              setDraggingId(null);
              setDragOverId(null);
              suppressClick.current = false;
            }}
            className={cn(
              "group/tab relative flex h-6 w-full items-center gap-1 border px-2 text-[length:var(--type-meta)] transition-colors",
              position === "bottom" ? "rounded-b border-t-0" : "rounded-t border-b-0",
              active
                ? "border-theme-border bg-theme-surface text-theme-text-primary"
                : "border-transparent bg-transparent text-theme-text-tertiary hover:bg-overlay-hover hover:text-theme-text-secondary",
              draggingId === id && "opacity-40",
              dragOverId === id && draggingId !== id && "ring-1 ring-inset ring-skyhook-500/60",
            )}
          >
            <span
              className={cn(
                "pointer-events-none absolute inset-x-0 h-0.5",
                position === "bottom" ? "bottom-0 rounded-b" : "top-0 rounded-t",
                active ? "bg-skyhook-500" : "bg-transparent",
              )}
            />
            <button
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm focus-ring"
              onClick={() => {
                if (suppressClick.current) return;
                // Clicking the right-pane cluster focuses it and swaps the panes.
                const previous = activeClusterId;
                setActiveCluster(id);
                if (secondaryId === id && previous) setSplitCluster(previous);
              }}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-2.5 w-2.5 shrink-0 rounded-[3px] ring-1 ring-inset ring-black/20 dark:ring-white/15",
                  session.status === "connected"
                    ? ""
                    : session.status === "error"
                      ? "opacity-60 ring-status-error/70"
                      : "animate-pulse opacity-80",
                )}
                style={{
                  background: resolveClusterColor(
                    cluster?.id ?? id,
                    cluster?.name ?? id.split("::").pop() ?? id,
                    settings?.clusterColors,
                    settings?.clusterColorRules,
                    cluster?.context,
                  ),
                }}
              />
              <span className="truncate">{cluster?.name ?? session.info?.name ?? id.split("::").pop()}</span>
            </button>
            <button
              type="button"
              className={cn(
                "shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error focus-ring",
                active ? "opacity-70" : "opacity-0 group-hover/tab:opacity-70 focus-visible:opacity-100",
              )}
              title={tr("Disconnect and close cluster tab ({shortcut})", {
                shortcut: shortcutText(SHORTCUTS.closeTab),
              })}
              aria-label={`Close ${cluster?.name ?? session.info?.name ?? id}`}
              onClick={() => void closeTab(id)}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          </Tooltip>
        );
      })}
      </div>
      <Tooltip
        content={tr("New cluster tab ({shortcut})", {
          shortcut: shortcutText(SHORTCUTS.newCluster),
        })}
      >
        <button
          type="button"
          className="shell-icon-button h-6 w-6 shrink-0"
          title={tr("New cluster tab ({shortcut})", {
            shortcut: shortcutText(SHORTCUTS.newCluster),
          })}
          aria-label={tr("Open another cluster")}
          onClick={() => openCatalog()}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
      <Menu
        width={260}
        align="start"
        trigger={({ open, toggle }) => (
          <Tooltip
            content={
              secondaryId
                ? tr("Split screen: switch clusters, change direction or close the second pane")
                : tr("Split screen: show another open cluster side by side or stacked")
            }
          >
            <button
              type="button"
              className={cn(
                "shell-icon-button h-6 w-6 shrink-0",
                (open || secondaryId) && "is-active",
              )}
              title={
                secondaryId
                  ? tr("Split screen: switch, direction or close the second cluster")
                  : tr("Split screen with another cluster")
              }
              aria-label={tr("Split screen")}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={toggle}
            >
              {splitDirection === "right" ? <Columns2 className="h-3.5 w-3.5" /> : <Rows2 className="h-3.5 w-3.5" />}
            </button>
          </Tooltip>
        )}
      >
        {({ close }) => (
          <>
            <MenuLabel>{tr("Split screen")}</MenuLabel>
            <MenuItem
              icon={<Columns2 className="h-3 w-3" />}
              shortcut={splitDirection === "right" ? "✓" : undefined}
              onClick={() => setSplitDirection("right")}
            >
              {tr("Split right")}
            </MenuItem>
            <MenuItem
              icon={<Rows2 className="h-3 w-3" />}
              shortcut={splitDirection === "down" ? "✓" : undefined}
              onClick={() => setSplitDirection("down")}
            >
              {tr("Split down")}
            </MenuItem>
            <MenuSeparator />
            <MenuLabel>{tr("Second cluster")}</MenuLabel>
            {ids.filter((id) => id !== activeClusterId).length === 0 ? (
              <MenuItem disabled>{tr("Open another cluster first")}</MenuItem>
            ) : null}
            {ids
              .filter((id) => id !== activeClusterId)
              .map((id) => {
                const cluster = clusters.find((entry) => entry.id === id);
                const session = sessions[id];
                return (
                  <MenuItem
                    key={id}
                    icon={
                      <span
                        className={cn(
                          "status-led h-1.5 w-1.5 rounded-full",
                          session?.status === "connected"
                            ? "bg-status-success-fill"
                            : session?.status === "error"
                              ? "bg-status-error-fill"
                              : "bg-theme-text-disabled",
                        )}
                        style={{ "--led-ring": "var(--bg-surface)" } as CSSProperties}
                      />
                    }
                    shortcut={secondaryId === id ? "✓" : undefined}
                    onClick={() => {
                      setSplitCluster(secondaryId === id ? null : id);
                      close();
                    }}
                  >
                    {cluster?.name ?? id.split("::").pop()}
                  </MenuItem>
                );
              })}
            {secondaryId ? (
              <>
                <MenuSeparator />
                <MenuItem
                  icon={<X className="h-3 w-3" />}
                  danger
                  onClick={() => {
                    setSplitCluster(null);
                    close();
                  }}
                >
                  {tr("Close split")}
                </MenuItem>
              </>
            ) : null}
          </>
        )}
      </Menu>
      {secondaryId ? (
        <span className="flex h-6 max-w-[12rem] shrink-0 items-center gap-1 rounded border border-theme-border bg-theme-surface px-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {splitDirection === "right" ? <Columns2 className="h-3 w-3 shrink-0" /> : <Rows2 className="h-3 w-3 shrink-0" />}
          <span className="truncate">
            {clusters.find((entry) => entry.id === secondaryId)?.name ??
              secondaryId.split("::").pop()}
          </span>
          <button
            type="button"
            className="shrink-0 rounded p-0.5 hover:bg-theme-hover hover:text-theme-text-primary"
            title={tr("Close split")}
            aria-label={tr("Close split screen")}
            onClick={() => setSplitCluster(null)}
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      ) : null}
      <div className="ml-auto flex items-center gap-1 pl-2 text-[length:var(--type-meta)] text-theme-text-disabled">
        <Blocks className="h-3 w-3" />
        {ids.length} {tr("open")}
      </div>
    </div>
  );
}
