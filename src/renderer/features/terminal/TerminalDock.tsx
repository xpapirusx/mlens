import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ChevronDown,
  ChevronUp,
  Container,
  FileCode,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Plus,
  ScrollText,
  SquareTerminal,
  X,
} from "lucide-react";
import { useSessionStore, type DockTab } from "../../stores/session-store";
import { useCatalogStore, useSettingsSlice } from "../../stores/catalog-store";
import { cn } from "../../lib/cn";
import { hasOverlay } from "../../lib/overlay";
import { SHORTCUTS, matchesShortcut, shortcutText } from "../../lib/shortcuts";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../../design-system/components/Menu";
import { Tooltip } from "../../design-system/components/Tooltip";
// xterm.js and its addons are only needed once a terminal tab exists, so they
// are split out of the renderer entry chunk.
const TerminalView = lazy(() =>
  import("./TerminalView").then((module) => ({ default: module.TerminalView })),
);
import { YamlDockTab } from "./YamlDockTab";
import { LogsDockTab } from "./LogsDockTab";
import { TerminalLauncher, type TerminalMode } from "./TerminalLauncher";
import { dockYamlDraftKey } from "../../lib/yaml-drafts";
import { tr } from "../../lib/i18n";

export function TerminalDock({ clusterId, active }: { clusterId: string; active: boolean }) {
  // A14: the dock reads only its own slice — kindState/search writes above
  // no longer re-render every terminal.
  const dock = useSessionStore((state) => state.sessions[clusterId]?.dock);
  const settings = useSettingsSlice((current) => ({
    dockFontSize: current?.dockFontSize,
    dockLauncherPosition: current?.dockLauncherPosition,
    fontScale: current?.fontScale,
  }));
  const openTerminal = useSessionStore((state) => state.openTerminal);
  const openYamlTab = useSessionStore((state) => state.openYamlTab);
  const closeTerminal = useSessionStore((state) => state.closeTerminal);
  const reorderDockTab = useSessionStore((state) => state.reorderDockTab);
  const selectTerminal = useSessionStore((state) => state.selectTerminal);
  const setDock = useSessionStore((state) => state.setDock);
  const updateSettings = useCatalogStore((state) => state.updateSettings);

  const [resizing, setResizing] = useState(false);
  const [launcher, setLauncher] = useState<{ open: boolean; mode: TerminalMode }>({
    open: false,
    mode: "local",
  });
  const [dirtyTabs, setDirtyTabs] = useState<Set<string>>(() => new Set());
  const [pendingClose, setPendingClose] = useState<{ id: string; title: string } | null>(null);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const [dragOverTab, setDragOverTab] = useState<string | null>(null);
  const suppressTabClick = useRef(false);
  const previousHeight = useRef<number | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const resizeHandleRef = useRef<HTMLDivElement | null>(null);
  const resizePointerId = useRef<number | null>(null);
  const pendingHeight = useRef<number | null>(null);
  /** Viewport y of the dock's bottom edge (it sits above the status bar). */
  const dockBottom = useRef<number | null>(null);

  const openLauncher = (mode: TerminalMode) => setLauncher({ open: true, mode });

  /** YAML tabs with unsaved content ask before the X discards them. */
  const requestClose = (tab: DockTab) => {
    if (dirtyTabs.has(tab.id)) setPendingClose({ id: tab.id, title: tab.title });
    else closeTerminal(clusterId, tab.id);
  };

  useEffect(() => {
    if (!resizing) return;
    const section = sectionRef.current;
    const bottom = dockBottom.current ?? section?.getBoundingClientRect().bottom ?? window.innerHeight;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";

    const clamp = (value: number) => Math.min(Math.max(140, value), Math.max(240, bottom - 120));

    const onMove = (event: PointerEvent) => {
      const next = clamp(bottom - event.clientY);
      pendingHeight.current = next;
      if (section) section.style.height = `${next}px`;
    };
    const onUp = () => {
      setResizing(false);
      const final = pendingHeight.current ?? useSessionStore.getState().sessions[clusterId]?.dock.height;
      if (final) {
        setDock(clusterId, { height: final, open: true });
        void updateSettings({ dockHeight: final });
      }
      pendingHeight.current = null;
      if (resizePointerId.current !== null && resizeHandleRef.current) {
        try {
          resizeHandleRef.current.releasePointerCapture(resizePointerId.current);
        } catch {
          // Pointer may already be released.
        }
        resizePointerId.current = null;
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
    };
  }, [resizing, clusterId, setDock, updateSettings]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (!matchesShortcut(event, SHORTCUTS.newTerminalContext)) return;
      if (hasOverlay()) return;
      event.preventDefault();
      openLauncher("local");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  if (!dock) return null;

  const activeTab = dock.tabs.find((tab) => tab.id === dock.activeTabId) ?? dock.tabs[0];
  /** Once a dock tab exists, the launcher collapses to a compact + / ▾ split control. */
  const hasTabs = dock.tabs.length > 0;
  /** left = fixed before tabs; tabs-end = right after the last tab; right = pinned right. */
  const launcherPosition = settings?.dockLauncherPosition ?? "left";
  const dockFontSize = settings?.dockFontSize ?? 13;
  const dockFontScale = (settings?.fontScale ?? 1) * (dockFontSize / 13);
  const dockHeaderHeight = Math.max(
    38,
    Math.round(dockFontSize * (settings?.fontScale ?? 1) + 22),
  );
  const height = dock.open ? dock.height : dockHeaderHeight;

  const maximize = () => {
    if (dock.open && dock.height > window.innerHeight - 260) {
      setDock(clusterId, { height: previousHeight.current ?? 340 });
      previousHeight.current = null;
    } else {
      previousHeight.current = dock.height;
      setDock(clusterId, { height: window.innerHeight - 220, open: true });
    }
  };

  const launcherControl = (
    <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-theme-border bg-theme-base/70 p-0.5">
      <Tooltip
        side="top"
        content={
          <div className="space-y-0.5">
            <div className="font-medium text-theme-text-primary">{tr("New local terminal (")}{shortcutText(SHORTCUTS.newTerminal)})</div>
            <div>{tr("Open a local shell in the bottom dock, using the current cluster's kubeconfig context.")}</div>
          </div>
        }
      >
        <button
          type="button"
          className={cn(
            "flex h-6 shrink-0 items-center justify-center gap-1 rounded text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary",
            hasTabs ? "w-6 px-0" : "px-1.5",
          )}
          aria-label={tr("New local terminal")}
          onClick={() => openTerminal(clusterId, { type: "local" })}
        >
          {hasTabs ? (
            <Plus className="h-3.5 w-3.5" />
          ) : (
            <>
              <SquareTerminal className="h-3.5 w-3.5" />
              <span>{tr("Terminal")}</span>
              <Plus className="h-3 w-3" />
            </>
          )}
        </button>
      </Tooltip>
      <Menu
        width={250}
        align="start"
        trigger={({ toggle }) => (
          <button
            type="button"
            className="shell-icon-button h-6 w-5"
            title={tr("New terminal or YAML tab")}
            aria-label={tr("New terminal or YAML tab")}
            onClick={toggle}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        )}
      >
        {({ close }) => (
          <>
            <MenuLabel>{tr("New tab")}</MenuLabel>
            <MenuItem
              icon={<SquareTerminal className="h-3.5 w-3.5" />}
              onClick={() => {
                openTerminal(clusterId, { type: "local" });
                close();
              }}
            >
              {tr("Local terminal")}
            </MenuItem>
            <MenuItem
              icon={<Container className="h-3.5 w-3.5" />}
              onClick={() => {
                openLauncher("pod");
                close();
              }}
            >
              {tr("Pod exec…")}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={<FileCode className="h-3.5 w-3.5" />}
              onClick={() => {
                openYamlTab(clusterId);
                close();
              }}
            >
              {tr("Create from YAML…")}
            </MenuItem>
          </>
        )}
      </Menu>
    </div>
  );

  return (
    <section
      ref={sectionRef}
      data-terminal-dock="true"
      className="relative z-20 flex shrink-0 flex-col border-t border-theme-border bg-theme-base"
      style={{ height }}
      aria-label={tr("Terminal dock")}
    >
      {dock.open ? (
        // The grab band straddles the top border (4px outside, 4px inside) so
        // the dock resizes in both directions and stays clear of the 24px
        // header buttons that start 5px below the border.
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={tr("Resize terminal dock")}
          title={tr("Drag to resize the dock")}
          data-resizing={resizing}
          className="group absolute -top-1 left-0 right-0 z-10 flex h-2 cursor-row-resize items-center"
          ref={resizeHandleRef}
          onPointerDown={(event) => {
            event.preventDefault();
            dockBottom.current = sectionRef.current?.getBoundingClientRect().bottom ?? null;
            resizePointerId.current = event.pointerId;
            event.currentTarget.setPointerCapture(event.pointerId);
            setResizing(true);
          }}
        >
          <span
            className={cn(
              "h-[2px] w-full transition-colors",
              resizing ? "bg-skyhook-500" : "bg-theme-border group-hover:bg-skyhook-500/70",
            )}
          />
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute left-1/2 top-1/2 flex h-3.5 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border bg-theme-surface shadow-theme-sm transition-colors",
              resizing ? "border-skyhook-500/60" : "border-theme-border group-hover:border-skyhook-500/50",
            )}
          >
            <GripHorizontal className="h-3 w-4 text-theme-text-tertiary" />
          </div>
        </div>
      ) : null}

      <div
        className="flex shrink-0 items-center gap-1 border-b border-theme-border bg-theme-surface px-2"
        style={{ height: dockHeaderHeight, "--font-scale": String(dockFontScale) } as CSSProperties}
        onDoubleClick={() => setDock(clusterId, { open: !dock.open })}
      >
        {launcherPosition === "left" ? launcherControl : null}

        <div
          className={cn(
            "flex min-w-0 items-center gap-0.5 overflow-x-auto",
            // tabs-end lets the strip size to its tabs so the launcher follows
            // the last tab; left/right let it fill the header as before.
            launcherPosition === "tabs-end" ? "flex-initial" : "flex-1",
          )}
          role="tablist"
          aria-label={tr("Dock tabs")}
        >
          {dock.tabs.length === 0 ? null : (
            dock.tabs.map((tab) => {
              const active = tab.id === activeTab?.id;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  aria-label={tab.title}
                  tabIndex={0}
                  draggable
                  onDragStart={(event) => {
                    suppressTabClick.current = true;
                    setDraggingTab(tab.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", tab.id);
                  }}
                  onDragEnd={() => {
                    setDraggingTab(null);
                    setDragOverTab(null);
                    window.setTimeout(() => {
                      suppressTabClick.current = false;
                    }, 0);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (draggingTab !== tab.id) setDragOverTab(tab.id);
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragOverTab((current) => (current === tab.id ? null : current));
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const sourceId = draggingTab ?? event.dataTransfer.getData("text/plain");
                    if (sourceId) reorderDockTab(clusterId, sourceId, tab.id);
                    setDraggingTab(null);
                    setDragOverTab(null);
                    suppressTabClick.current = false;
                  }}
                  className={cn(
                    "dock-tab group cursor-pointer outline-none focus-ring-inset",
                    draggingTab === tab.id && "opacity-40",
                    dragOverTab === tab.id && draggingTab !== tab.id && "ring-1 ring-inset ring-skyhook-500/60",
                  )}
                  data-active={active}
                  onClick={() => {
                    if (suppressTabClick.current) return;
                    selectTerminal(clusterId, tab.id);
                    setDock(clusterId, { open: true });
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    setDock(clusterId, { open: !dock.open });
                  }}
                  onAuxClick={(event) => {
                    if (event.button !== 1) return;
                    event.preventDefault();
                    event.stopPropagation();
                    requestClose(tab);
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    selectTerminal(clusterId, tab.id);
                    setDock(clusterId, { open: true });
                  }}
                  title={tab.title}
                >
                  {tab.kind === "yaml" ? (
                    <FileCode className="h-3 w-3 shrink-0 text-theme-text-tertiary" />
                  ) : tab.kind === "logs" ? (
                    <ScrollText className="h-3 w-3 shrink-0 text-theme-text-tertiary" />
                  ) : (
                    <SquareTerminal className="h-3 w-3 shrink-0 text-theme-text-tertiary" />
                  )}
                  <span className="truncate">{tab.title}</span>
                  <button
                    type="button"
                    className={cn(
                      "ml-1 shrink-0 rounded p-0.5 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-visible:opacity-100",
                      active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      requestClose(tab);
                    }}
                    aria-label={`Close ${tab.title}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {launcherPosition !== "left" ? launcherControl : null}
        {launcherPosition === "tabs-end" ? <div aria-hidden="true" className="min-w-0 flex-1" /> : null}

        {hasTabs ? (
          <>
            <Tooltip
              side="top"
              content={
                <div className="space-y-0.5">
                  <div className="font-medium text-theme-text-primary">{tr("Maximize dock")}</div>
                  <div>{tr("Expand the dock to nearly the full window. Click again to restore the previous height.")}</div>
                </div>
              }
            >
              <button
                type="button"
                className="shell-icon-button h-6 w-6"
                title={tr("Maximize dock")}
                aria-label={tr("Maximize dock")}
                onClick={maximize}
              >
                {dock.height > window.innerHeight - 260 ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            </Tooltip>
            <Tooltip
              side="top"
              content={
                <div className="space-y-0.5">
                  <div className="font-medium text-theme-text-primary">
                    {dock.open ? tr("Collapse dock") : tr("Expand dock")}
                  </div>
                  <div>
                    {dock.open
                      ? tr("Hide the dock body and keep the tab strip visible.")
                      : tr("Show the dock body again at its previous height.")}
                  </div>
                </div>
              }
            >
              <button
                type="button"
                className="shell-icon-button h-6 w-6"
                title={dock.open ? tr("Collapse dock") : tr("Expand dock")}
                aria-label={dock.open ? tr("Collapse dock") : tr("Expand dock")}
                onClick={() => setDock(clusterId, { open: !dock.open })}
              >
                {dock.open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              </button>
            </Tooltip>
          </>
        ) : null}
      </div>

      {dock.open ? (
        <div className="relative min-h-0 flex-1 bg-theme-base">
          {dock.tabs.length === 0 ? (
            <div className="flex h-full items-center justify-center p-4">
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-theme-border bg-theme-surface px-8 py-6">
                <SquareTerminal className="h-5 w-5 text-theme-text-tertiary" />
                <div className="text-xs text-theme-text-secondary">{tr("No terminal sessions")}</div>
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    className="flex w-28 flex-col items-center gap-1.5 rounded-lg border border-theme-border bg-theme-elevated px-2 py-2.5 text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:border-theme-border-light hover:bg-theme-hover hover:text-theme-text-primary"
                    onClick={() => openTerminal(clusterId, { type: "local" })}
                  >
                    <SquareTerminal className="h-4 w-4" />
                    <span>{tr("Local terminal")}</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-28 flex-col items-center gap-1.5 rounded-lg border border-theme-border bg-theme-elevated px-2 py-2.5 text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:border-theme-border-light hover:bg-theme-hover hover:text-theme-text-primary"
                    onClick={() => openLauncher("pod")}
                  >
                    <Container className="h-4 w-4" />
                    <span>{tr("Pod exec")}</span>
                  </button>
                  <button
                    type="button"
                    className="flex w-28 flex-col items-center gap-1.5 rounded-lg border border-theme-border bg-theme-elevated px-2 py-2.5 text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:border-theme-border-light hover:bg-theme-hover hover:text-theme-text-primary"
                    onClick={() => openYamlTab(clusterId)}
                  >
                    <FileCode className="h-4 w-4" />
                    <span>{tr("Resources from YAML")}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            dock.tabs.map((tab) =>
              tab.kind === "yaml" ? (
                <YamlDockTab
                  key={tab.id}
                  clusterId={clusterId}
                  active={active && tab.id === activeTab?.id}
                  target={tab.target}
                  startEditing={tab.startEditing}
                  editRequest={tab.editRequest}
                  draftKey={dockYamlDraftKey(clusterId, tab.id)}
                  initialYaml={tab.initialYaml}
                  seed={tab.seed}
                  onDirtyChange={(dirty) =>
                    setDirtyTabs((current) => {
                      const has = current.has(tab.id);
                      if (dirty === has) return current;
                      const next = new Set(current);
                      if (dirty) next.add(tab.id);
                      else next.delete(tab.id);
                      return next;
                    })
                  }
                />
              ) : tab.kind === "logs" ? (
                <LogsDockTab
                  key={tab.id}
                  clusterId={clusterId}
                  target={tab.target}
                  active={active && tab.id === activeTab?.id}
                  container={tab.container}
                />
              ) : (
                <Suspense key={tab.id} fallback={<div className="flex-1 bg-theme-base" />}>
                  <TerminalView target={tab.target} active={active && tab.id === activeTab?.id} />
                </Suspense>
              ),
            )
          )}
        </div>
      ) : null}

      <TerminalLauncher
        open={launcher.open}
        initialMode={launcher.mode}
        clusterId={clusterId}
        onClose={() => setLauncher((current) => ({ ...current, open: false }))}
        onLaunch={(target) => openTerminal(clusterId, target)}
      />

      <ConfirmActionDialog
        open={pendingClose !== null}
        onClose={() => setPendingClose(null)}
        onConfirm={() => {
          if (!pendingClose) return;
          const id = pendingClose.id;
          setPendingClose(null);
          setDirtyTabs((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          closeTerminal(clusterId, id);
        }}
        title={tr("Discard unsaved YAML?")}
        confirmLabel={tr("Discard and close")}
        danger
        description={
          <p>
            <span className="font-medium text-theme-text-primary">{pendingClose?.title}</span> has unsaved
            changes. Closing the tab discards them.
          </p>
        }
      />
    </section>
  );
}
