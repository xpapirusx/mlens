import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Blocks,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Plug,
  Settings,
  StarOff,
  Unplug,
} from "lucide-react";
import { useCatalogStore } from "../stores/catalog-store";
import { useChromeSessions } from "../stores/session-store";
import { cn } from "../lib/cn";
import { Tooltip } from "../design-system/components/Tooltip";
import { ContextMenu } from "../design-system/components/ContextMenu";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "../design-system/components/Menu";
import { disconnectCluster, openCluster } from "../lib/cluster-actions";
import { clusterShortName } from "../lib/short-name";
import { CLUSTER_COLOR_PALETTE, resolveClusterColor } from "../lib/cluster-color";
import type { ClusterSummary } from "@shared/types";

/** Upper bound on hotbar pages; slots per page are configurable. */
const MAX_PAGES = 12;
const DEFAULT_SLOTS_PER_PAGE = 10;

function padPage(
  page: Array<ClusterSummary | null>,
  slotCount: number,
): Array<ClusterSummary | null> {
  const padded = [...page.slice(0, slotCount)];
  while (padded.length < slotCount) padded.push(null);
  return padded;
}

/** How many initials of the short name still fit on a tile. */
function lettersForTile(tile: number): number {
  if (tile >= 34) return 3;
  if (tile >= 24) return 2;
  if (tile >= 14) return 1;
  return 0;
}

/**
 * Тултип для хотбара — как в Freelens: рендерится через портал в document.body,
 * поэтому `overflow-y-auto` / `overflow-x-hidden` у `.hotbar-scroll` его не режет,
 * а `flip` из floating-ui не может увести его наверх.
 *
 * Реф висит на обычном inline-flex контейнере (а НЕ на `display: contents` —
 * у такого элемента нет бокса, и `getBoundingClientRect()` возвращает нули).
 */
function HotbarTooltip({
  children,
  content,
  side = "right",
}: {
  children: React.ReactNode;
  content: React.ReactNode;
  side?: "right" | "bottom";
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ x: 0, y: 0 });
  const anchorRef = useRef<HTMLDivElement>(null);

  const show = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const offset = 8;
    if (side === "right") {
      // Справа от кнопки, по центру её вертикали.
      setCoords({ x: rect.right + offset, y: rect.top + rect.height / 2 });
    } else {
      // Снизу от кнопки, выровнено по левому краю.
      setCoords({ x: rect.left, y: rect.bottom + offset });
    }
    setOpen(true);
  };

  return (
    <>
      <div
        ref={anchorRef}
        onPointerEnter={show}
        onPointerLeave={() => setOpen(false)}
        onPointerDown={() => setOpen(false)}
        className="inline-flex"
      >
        {children}
      </div>

      {open &&
        createPortal(
          <div
            className="pointer-events-none fixed z-50 max-w-[240px] rounded-md border border-theme-border bg-theme-surface px-3 py-2 text-[calc(11px*var(--font-scale))] shadow-lg"
            style={{
              left: coords.x,
              top: coords.y,
              transform: side === "right" ? "translateY(-50%)" : undefined,
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Hotbar({ activeClusterId }: { activeClusterId: string | null }) {
  const clusters = useCatalogStore((state) => state.clusters);
  const settings = useCatalogStore((state) => state.settings);
  const health = useCatalogStore((state) => state.health);
  const setActiveCluster = useCatalogStore((state) => state.setActiveCluster);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const importViaDialog = useCatalogStore((state) => state.importViaDialog);
  const toggleFavorite = useCatalogStore((state) => state.toggleFavorite);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const sessions = useChromeSessions();
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // ── Rail resize ─────────────────────────────────────────────────
  // Same model as the sidebar drag: write the CSS var straight to the DOM on
  // every pointermove and persist once on pointerup, so the workspace does not
  // re-render at pointer frequency. The cluster-tab strip reads the same var,
  // so the "Catalog (home)" block moves with the rail.
  const navRef = useRef<HTMLElement | null>(null);
  const railDrag = useRef<{ startX: number; startWidth: number } | null>(null);
  const railWidth = useRef(settings?.hotbarWidth ?? 75);
  const [railResizing, setRailResizing] = useState(false);
  // Below 60px the ‹ index › picker stops fitting: the pages move behind one
  // compact button with a tooltip and the same menu (the collapsed-catalog
  // pattern). Only the threshold crossing re-renders during a drag.
  const [narrowRail, setNarrowRail] = useState((settings?.hotbarWidth ?? 75) < 60);
  const narrowRef = useRef(narrowRail);
  const slotCount = Math.min(20, Math.max(4, settings?.hotbarSlotsPerPage ?? DEFAULT_SLOTS_PER_PAGE));
  const showEmptySlots = settings?.hotbarShowEmptySlots ?? true;
  const iconSize = settings?.hotbarIconSize ?? 40;
  const [letterCount, setLetterCount] = useState(
    lettersForTile(Math.min(iconSize, (settings?.hotbarWidth ?? 75) - 12)),
  );
  const lettersRef = useRef(letterCount);

  useEffect(() => {
    railWidth.current = settings?.hotbarWidth ?? 75;
    const narrow = (settings?.hotbarWidth ?? 75) < 60;
    narrowRef.current = narrow;
    setNarrowRail(narrow);
    const letters = lettersForTile(Math.min(settings?.hotbarIconSize ?? 40, (settings?.hotbarWidth ?? 75) - 12));
    lettersRef.current = letters;
    setLetterCount(letters);
  }, [settings?.hotbarWidth, settings?.hotbarIconSize]);

  useEffect(() => {
    if (!railResizing) return;
    const onMove = (event: PointerEvent) => {
      const drag = railDrag.current;
      if (!drag) return;
      const next = Math.min(160, Math.max(30, Math.round(drag.startWidth + event.clientX - drag.startX)));
      railWidth.current = next;
      document.documentElement.style.setProperty("--shell-hotbar-width", `${next}px`);
      if ((next < 60) !== narrowRef.current) {
        narrowRef.current = next < 60;
        setNarrowRail(next < 60);
      }
      const letters = lettersForTile(Math.min(settings?.hotbarIconSize ?? 40, next - 12));
      if (letters !== lettersRef.current) {
        lettersRef.current = letters;
        setLetterCount(letters);
      }
    };
    const onUp = () => {
      setRailResizing(false);
      railDrag.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      void updateSettings({ hotbarWidth: railWidth.current });
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [railResizing, updateSettings]);

  // ── Pages ──────────────────────────────────────────────────────
  const storedPages = useMemo(() => {
    const raw = settings?.hotbarPages;
    const source = Array.isArray(raw) && raw.length > 0 ? raw : [settings?.hotbarSlots ?? []];
    return source.slice(0, MAX_PAGES).map((page) => (Array.isArray(page) ? page.slice(0, slotCount) : []));
  }, [settings?.hotbarPages, settings?.hotbarSlots, slotCount]);

  const pageCount = storedPages.length;
  const pageIndex = Math.min(Math.max(0, settings?.hotbarPageIndex ?? 0), pageCount - 1);

  const resolvedPages = useMemo(() => {
    const byId = new Map(clusters.map((cluster) => [cluster.id, cluster]));
    const favorites = settings?.favorites ?? [];
    const placed = new Set<string>();

    const result = storedPages.map((page) =>
      padPage(
        page.map((id) => {
          if (!id || !favorites.includes(id) || placed.has(id)) return null;
          const cluster = byId.get(id);
          if (!cluster) return null;
          placed.add(id);
          return cluster;
        }),
        slotCount,
      ),
    );

    // No favourite is ever lost: anything not explicitly placed fills the
    // first free slot, starting from the page the user is currently on.
    const pageOrder = result.map((_, index) => (pageIndex + index) % result.length);
    for (const id of favorites) {
      if (placed.has(id)) continue;
      const cluster = byId.get(id);
      if (!cluster) continue;
      let target: { page: number; slot: number } | null = null;
      for (const page of pageOrder) {
        const slot = result[page].findIndex((entry) => entry === null);
        if (slot >= 0) {
          target = { page, slot };
          break;
        }
      }
      if (!target) break;
      result[target.page][target.slot] = cluster;
      placed.add(id);
    }

    return result;
  }, [storedPages, clusters, settings?.favorites, pageIndex, slotCount]);

  // A favourite added while another page is active belongs on that page:
  // persist the placement instead of deriving it, so it does not jump pages.
  useEffect(() => {
    if (!settings) return;
    // Trim to the current page capacity first, then pad, so favourites that
    // no longer fit stay "unplaced" and are re-slotted instead of vanishing.
    const pages = settings.hotbarPages.map((page) => {
      const ids: Array<string | null> = page.slice(0, slotCount);
      while (ids.length < slotCount) ids.push(null);
      return ids;
    });
    if (pages.length === 0) return;
    const visible = new Set(clusters.map((cluster) => cluster.id));
    const placed = new Set<string>();
    for (const page of pages) {
      for (const id of page) if (id) placed.add(id);
    }
    const unplaced = settings.favorites.filter((id) => visible.has(id) && !placed.has(id));
    if (unplaced.length === 0) return;
    const active = Math.min(Math.max(0, settings.hotbarPageIndex ?? 0), pages.length - 1);
    const order = pages.map((_, index) => (active + index) % pages.length);
    let changed = false;
    for (const id of unplaced) {
      let placedId = false;
      for (const index of order) {
        const slot = pages[index].findIndex((entry) => entry === null);
        if (slot >= 0) {
          pages[index][slot] = id;
          changed = true;
          placedId = true;
          break;
        }
      }
      if (!placedId) {
        // Every existing page is full: add another page instead of hiding the
        // favourite. The cap still applies; the surplus is reported in the rail.
        if (pages.length >= MAX_PAGES) break;
        const page = Array<string | null>(slotCount).fill(null);
        page[0] = id;
        pages.push(page);
        order.push(pages.length - 1);
        changed = true;
      }
    }
    if (!changed) return;
    void updateSettings({
      hotbarPages: pages,
      hotbarSlots: [...pages[active]],
      hotbarOrder: pages[active].filter((id): id is string => Boolean(id)),
    });
  }, [settings, clusters, updateSettings, slotCount]);

  const slots = resolvedPages[pageIndex] ?? padPage([], slotCount);
  const placedFavorites = new Set(
    resolvedPages.flatMap((page) => page.map((entry) => entry?.id).filter((id): id is string => Boolean(id))),
  );
  const overflowFavorites =
    resolvedPages.length >= MAX_PAGES && settings
      ? settings.favorites.filter(
          (id) => clusters.some((cluster) => cluster.id === id) && !placedFavorites.has(id),
        ).length
      : 0;

  const writePages = (next: Array<Array<string | null>>, activeIndex = pageIndex) => {
    const index = Math.min(Math.max(0, activeIndex), next.length - 1);
    const page = (next[index] ?? []).slice(0, slotCount);
    const ids = page.map((entry) => entry ?? null);
    void updateSettings({
      hotbarPages: next.map((entry) => entry.slice(0, slotCount).map((id) => id ?? null)),
      hotbarPageIndex: index,
      hotbarSlots: ids,
      hotbarOrder: ids.filter((id): id is string => Boolean(id)),
    });
  };

  const moveToPage = (sourceId: string, targetPage: number) => {
    if (targetPage < 0 || targetPage >= resolvedPages.length) return;
    const pages = resolvedPages.map((page) => page.map((entry) => entry?.id ?? null));
    const sourcePage = pages.findIndex((page) => page.includes(sourceId));
    if (sourcePage < 0 || sourcePage === targetPage) return;
    const sourceSlot = pages[sourcePage].indexOf(sourceId);
    let targetSlot = pages[targetPage].findIndex((id) => id === null);
    if (targetSlot < 0) {
      // The target page is full: swap with its first tile so both favourites
      // stay reachable.
      targetSlot = 0;
      pages[sourcePage][sourceSlot] = pages[targetPage][targetSlot];
    } else {
      pages[sourcePage][sourceSlot] = null;
    }
    pages[targetPage][targetSlot] = sourceId;
    writePages(pages);
  };

  const switchPage = (index: number) => {
    const next = Math.min(Math.max(0, index), resolvedPages.length - 1);
    if (next === pageIndex) return;
    void updateSettings({ hotbarPageIndex: next });
  };

  const addPage = () => {
    if (resolvedPages.length >= MAX_PAGES) return;
    const next = [...resolvedPages.map((page) => page.map((entry) => entry?.id ?? null)), Array(slotCount).fill(null)];
    writePages(next, next.length - 1);
  };

  const removePage = (index: number) => {
    if (resolvedPages.length <= 1) return;
    const next = resolvedPages.filter((_, position) => position !== index).map((page) => page.map((entry) => entry?.id ?? null));
    writePages(next, Math.min(index, next.length - 1));
  };

  const moveToSlot = (sourceId: string, targetIndex: number) => {
    const ids = slots.map((cluster) => cluster?.id ?? null);
    const from = ids.indexOf(sourceId);
    if (from < 0 || from === targetIndex) return;
    const displaced = ids[targetIndex];
    ids[targetIndex] = sourceId;
    ids[from] = displaced;
    const next = resolvedPages.map((page, position) =>
      position === pageIndex ? ids : page.map((entry) => entry?.id ?? null),
    );
    writePages(next);
  };

  const slotUnderPointer = (x: number, y: number): number | null => {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    const slot = element?.closest<HTMLElement>("[data-hotbar-slot]");
    if (!slot) return null;
    const value = Number(slot.dataset.hotbarSlot);
    return Number.isFinite(value) ? value : null;
  };

  const flash = (id: string) => {
    setPressed(id);
    window.setTimeout(() => setPressed((current) => (current === id ? null : current)), 260);
  };

  const beginPointerDrag = (event: React.PointerEvent, clusterId: string) => {
    if (event.button !== 0) return;
    dragRef.current = { id: clusterId, startX: event.clientX, startY: event.clientY, active: false };

    const onMove = (moveEvent: PointerEvent) => {
      const state = dragRef.current;
      if (!state) return;
      const distance = Math.hypot(moveEvent.clientX - state.startX, moveEvent.clientY - state.startY);
      if (!state.active && distance < 6) return;
      if (!state.active) {
        state.active = true;
        setDragging(state.id);
      }
      moveEvent.preventDefault();
      setDropSlot(slotUnderPointer(moveEvent.clientX, moveEvent.clientY));
    };

    const onUp = (upEvent: PointerEvent) => {
      const state = dragRef.current;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (state?.active) {
        const target = slotUnderPointer(upEvent.clientX, upEvent.clientY);
        if (target !== null) moveToSlot(state.id, target);
        suppressClick.current = true;
        window.setTimeout(() => {
          suppressClick.current = false;
        }, 0);
      }
      dragRef.current = null;
      setDragging(null);
      setDropSlot(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pageMenuItems = (close: () => void) => (
    <>
      <MenuLabel>Hotbar pages</MenuLabel>
      {resolvedPages.map((_, index) => (
        <MenuItem
          key={index}
          icon={index === pageIndex ? <Check className="h-3 w-3 text-accent-text" /> : undefined}
          onClick={() => {
            switchPage(index);
            close();
          }}
        >
          Page {index + 1}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem
        icon={<Plus className="h-3 w-3" />}
        disabled={resolvedPages.length >= MAX_PAGES}
        onClick={() => {
          addPage();
          close();
        }}
      >
        New page
      </MenuItem>
      <MenuItem
        danger
        disabled={resolvedPages.length <= 1}
        onClick={() => {
          removePage(pageIndex);
          close();
        }}
      >
        Remove this page
      </MenuItem>
    </>
  );

  return (
    <nav
      ref={navRef}
      className="relative flex w-16 shrink-0 flex-col items-center gap-2 border-r border-theme-border bg-theme-sidebar py-2"
      aria-label="Clusters"
      style={{ width: "var(--shell-hotbar-width)" }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the hotbar"
        title="Drag to resize the hotbar · double-click to reset"
        className={cn(
          "app-no-drag absolute inset-y-0 -right-[3px] z-20 w-[6px] cursor-col-resize transition-colors hover:bg-skyhook-500/30",
          railResizing && "bg-skyhook-500/40",
        )}
        onPointerDown={(event) => {
          event.preventDefault();
          const width = navRef.current?.getBoundingClientRect().width;
          if (!width) return;
          railDrag.current = { startX: event.clientX, startWidth: width };
          setRailResizing(true);
        }}
        onDoubleClick={() => void updateSettings({ hotbarWidth: 75 })}
      />
      <Tooltip content="Cluster catalog" side="top">
        <button
          type="button"
          className={cn(
            "flex h-[calc(var(--shell-hotbar-tile)*0.875)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] border border-theme-border bg-theme-surface text-theme-text-secondary transition-shadow hover:shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--border-default)] hover:text-theme-text-primary",
            activeClusterId === null && "shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--accent)]",
          )}
          onClick={() => setActiveCluster(null)}
        >
          <Blocks className="h-[calc(var(--shell-hotbar-tile)*0.4)] w-[calc(var(--shell-hotbar-tile)*0.4)]" />
        </button>
      </Tooltip>
      <div className="my-1 h-px w-90 bg-theme-border" />

      <div className="hotbar-scroll flex min-h-0 flex-1 flex-col items-center gap-[12px] overflow-y-auto overflow-x-hidden px-[12px] pt-2">
        {slots.map((cluster, slotIndex) => {
          const active = cluster?.id === activeClusterId;
          const session = cluster ? sessions[cluster.id] : undefined;
          const state: string | undefined = cluster
            ? (session?.status ?? health[cluster.id]?.status)
            : undefined;
          const stateLabel =
            state === "connected"
              ? "connected"
              : state === "connecting"
                ? "connecting"
                : state === "error"
                  ? "connection error"
                  : "not connected";
          const dot =
            state === "connected"
              ? "bg-status-success-fill shadow-[0_0_5px_rgba(16,185,129,0.9)]"
              : state === "error"
                ? "bg-status-error-fill shadow-[0_0_5px_rgba(239,68,68,0.8)]"
                : state === "disconnected"
                  ? "bg-slate-500"
                  : "bg-theme-text-disabled";

          return (
            <div
              key={cluster?.id ?? `slot-${pageIndex}-${slotIndex}`}
              data-hotbar-slot={slotIndex}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropSlot(slotIndex);
              }}
              onDragLeave={() => setDropSlot((current) => (current === slotIndex ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const source = event.dataTransfer.getData("text/plain") || dragging;
                if (source) moveToSlot(source, slotIndex);
                setDragging(null);
                setDropSlot(null);
              }}
              className={cn(
                "relative rounded-md",
                dropSlot === slotIndex && "ring-2 ring-skyhook-400 ring-offset-1 ring-offset-theme-sidebar",
              )}
            >
              {cluster ? (
                <HotbarTooltip
                  side="right"
                  content={
                    <div>
                      <div className="font-medium text-theme-text-primary">{cluster.name}</div>
                      {/* <div className="mt-0.5 text-[calc(10px*var(--font-scale))] text-theme-text-tertiary">{cluster.context}</div> */}
                      <div className="mt-0.5 flex items-center gap-1.5 text-[calc(10px*var(--font-scale))] text-theme-text-disabled">
                        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
                        <span>
                          {state === "connected"
                            ? "Connected"
                            : state === "connecting"
                              ? "Connecting…"
                              : state === "error"
                                ? "Connection error"
                                : "Not connected"}
                        </span>
                        <span>· drag to reposition</span>
                      </div>
                    </div>
                  }
                >
                  <button
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      dragRef.current = null;
                      setDragging(cluster.id);
                      suppressClick.current = true;
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", cluster.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropSlot(null);
                      window.setTimeout(() => {
                        suppressClick.current = false;
                      }, 0);
                    }}
                    onPointerDown={(event) => beginPointerDrag(event, cluster.id)}
                    onClick={() => {
                      if (suppressClick.current) return;
                      flash(cluster.id);
                      void openCluster(cluster.id);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setMenu({ id: cluster.id, x: event.clientX, y: event.clientY });
                    }}
                    className={cn(
                      "relative flex h-[var(--shell-hotbar-tile)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] font-semibold uppercase tracking-wide text-white transition-shadow duration-100",
                      active
                        ? "shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--accent)]"
                        : "hover:shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--border-default)]",
                      dragging === cluster.id && "opacity-40",
                      pressed === cluster.id && "hotbar-press",
                    )}
                    style={{
                      background: resolveClusterColor(
                        cluster.id,
                        cluster.name,
                        settings?.clusterColors,
                        settings?.clusterColorRules,
                        cluster.context,
                      ),
                      // One or two initials get a slightly larger glyph so the
                      // narrow rail stays readable.
                      fontSize: `calc(var(--shell-hotbar-tile) * ${letterCount > 2 ? 0.3 : 0.38} * var(--font-scale))`,
                    }}
                    aria-label={`${cluster.name}, ${stateLabel}`}
                  >
                    {clusterShortName(cluster.name).slice(0, letterCount)}
                    <span
                      className={cn(
                        "absolute left-[3px] top-[3px] h-[calc(var(--shell-hotbar-tile)*0.2)] w-[calc(var(--shell-hotbar-tile)*0.2)] rounded-full border border-theme-sidebar",
                        dot,
                      )}
                    />
                  </button>
                </HotbarTooltip>
              ) : (
                <HotbarTooltip
                  side="right"
                  content={`Empty hotbar slot ${pageIndex + 1}:${slotIndex + 1} — star a cluster in the catalog to pin it here`}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    onClick={() => {
                      flash(`empty-${pageIndex}-${slotIndex}`);
                      setActiveCluster(null);
                    }}
                    className={cn(
                      "flex h-[var(--shell-hotbar-tile)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] border transition-colors",
                      showEmptySlots
                        ? "border-dashed border-theme-border/60 text-theme-text-disabled hover:border-theme-border hover:text-theme-text-secondary"
                        : "border-transparent text-transparent hover:border-dashed hover:border-theme-border/70 hover:text-theme-text-disabled",
                      pressed === `empty-${pageIndex}-${slotIndex}` && "hotbar-shake",
                    )}
                  >
                    <Plus className="h-[calc(var(--shell-hotbar-tile)*0.4)] w-[calc(var(--shell-hotbar-tile)*0.4)]" />
                  </button>
                </HotbarTooltip>
              )}
            </div>
          );
        })}
      </div>

      {overflowFavorites > 0 ? (
        <Tooltip
          content={`${overflowFavorites} favourite${overflowFavorites === 1 ? "" : "s"} ${
            overflowFavorites === 1 ? "does" : "do"
          } not fit in ${MAX_PAGES} pages; open the catalog to reach them.`}
          side="top"
        >
          <button
            type="button"
            className="mt-1 flex h-6 items-center justify-center rounded border border-amber-500/40 bg-status-warning-fill/10 px-1.5 font-mono text-[calc(10px*var(--font-scale))] text-status-warning"
            onClick={() => setActiveCluster(null)}
          >
            +{overflowFavorites}
          </button>
        </Tooltip>
      ) : null}

      {/* Freelens-style page selector: ‹ index ›. Below 60px the three controls
          no longer fit; the pages move behind one button with a tooltip and the
          same menu, like the collapsed catalog's icon rail. */}
      {narrowRail ? (
        <div className="mt-1 flex items-center justify-center border-t border-theme-border pt-2">
          <Menu
            align="start"
            side="top"
            width={200}
            trigger={({ toggle }) => (
              <Tooltip content={`Hotbar pages · ${pageIndex + 1} of ${pageCount}`} side="top">
                <button
                  type="button"
                  onClick={toggle}
                  aria-label="Hotbar pages"
                  className="flex h-6 w-6 items-center justify-center rounded border border-theme-border bg-theme-surface font-mono text-[calc(11px*var(--font-scale))] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
                >
                  {pageIndex + 1}
                </button>
              </Tooltip>
            )}
          >
            {({ close }) => pageMenuItems(close)}
          </Menu>
        </div>
      ) : (
        <div className="mt-1 flex items-center justify-center gap-0.5 border-t border-theme-border pt-2">
          <Tooltip content="Previous hotbar page" side="top">
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30 disabled:hover:bg-transparent"
              disabled={pageIndex <= 0}
              onClick={() => switchPage(pageIndex - 1)}
              aria-label="Previous hotbar page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </Tooltip>

          <Menu
            align="start"
            side="top"
            width={200}
            trigger={({ toggle }) => (
              <button
                type="button"
                onClick={toggle}
                title={`Hotbar page ${pageIndex + 1} of ${pageCount} — click to switch or add a page`}
                className="min-w-[3ch] rounded border border-theme-border bg-theme-surface px-1.5 py-0.5 font-mono text-[calc(11px*var(--font-scale))] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
              >
                {pageIndex + 1}
              </button>
            )}
          >
            {({ close }) => pageMenuItems(close)}
          </Menu>

          <Tooltip content="Next hotbar page" side="top">
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30 disabled:hover:bg-transparent"
              disabled={pageIndex >= pageCount - 1}
              onClick={() => switchPage(pageIndex + 1)}
              aria-label="Next hotbar page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      )}

      <div className="mt-1 flex flex-col items-center gap-1.5 pt-1">
        <Tooltip content="Import kubeconfig" side="right">
          <button type="button" className="shell-icon-button h-[calc(var(--shell-hotbar-tile)*0.9)] w-[calc(var(--shell-hotbar-tile)*0.9)]" onClick={() => void importViaDialog()}>
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip content="Settings" side="right">
          <button type="button" className="shell-icon-button h-[calc(var(--shell-hotbar-tile)*0.9)] w-[calc(var(--shell-hotbar-tile)*0.9)]" onClick={() => openSettings(true)}>
            <Settings className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>

      <ContextMenu
        open={Boolean(menu)}
        x={menu?.x ?? 0}
        y={menu?.y ?? 0}
        onClose={() => setMenu(null)}
        width={220}
      >
        {(() => {
          if (!menu) return null;
          const from = slots.findIndex((cluster) => cluster?.id === menu.id);
          const cluster = clusters.find((entry) => entry.id === menu.id);
          const connected = sessions[menu.id]?.status === "connected";
          return (
            <>
              <MenuLabel>{cluster?.name ?? "Cluster"}</MenuLabel>
              <MenuItem
                icon={<ChevronUp className="h-3.5 w-3.5" />}
                disabled={from <= 0}
                onClick={() => {
                  moveToSlot(menu.id, from - 1);
                  setMenu(null);
                }}
              >
                Move up
              </MenuItem>
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5" />}
                disabled={from < 0 || from >= slotCount - 1}
                onClick={() => {
                  moveToSlot(menu.id, from + 1);
                  setMenu(null);
                }}
              >
                Move down
              </MenuItem>
              <MenuSeparator />
              <MenuLabel>Move to page</MenuLabel>
              {resolvedPages.map((_, index) => (
                <MenuItem
                  key={index}
                  disabled={index === pageIndex}
                  onClick={() => {
                    moveToPage(menu.id, index);
                    setMenu(null);
                  }}
                >
                  Page {index + 1}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuLabel>Color</MenuLabel>
              <div className="flex flex-wrap gap-1.5 px-1.5 pb-1">
                {CLUSTER_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={color}
                    aria-label={`Set color ${color}`}
                    onClick={() => {
                      void updateSettings({
                        clusterColors: { ...(settings?.clusterColors ?? {}), [menu.id]: color },
                      });
                      setMenu(null);
                    }}
                    className={cn(
                      "h-6 w-6 rounded-full border border-black/20 transition-transform hover:scale-110",
                      settings?.clusterColors?.[menu.id] === color &&
                        "ring-2 ring-skyhook-400 ring-offset-1 ring-offset-theme-surface",
                    )}
                    style={{ background: color }}
                  />
                ))}
              </div>
              <MenuItem
                disabled={!settings?.clusterColors?.[menu.id]}
                onClick={() => {
                  const next = { ...(settings?.clusterColors ?? {}) };
                  delete next[menu.id];
                  void updateSettings({ clusterColors: next });
                  setMenu(null);
                }}
              >
                Use automatic color
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={<Plug className="h-3.5 w-3.5" />}
                tone="success"
                disabled={connected}
                onClick={() => {
                  setMenu(null);
                  void openCluster(menu.id);
                }}
              >
                Connect
              </MenuItem>
              <MenuItem
                icon={<Unplug className="h-3.5 w-3.5" />}
                danger
                disabled={!connected}
                onClick={() => {
                  setMenu(null);
                  void disconnectCluster(menu.id);
                }}
              >
                Disconnect
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={<StarOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setMenu(null);
                  void toggleFavorite(menu.id);
                }}
              >
                Remove from hotbar
              </MenuItem>
            </>
          );
        })()}
      </ContextMenu>
    </nav>
  );
}