import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  Blocks,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Folder,
  Plus,
  Pencil,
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
import { Modal } from "../design-system/components/Modal";
import { Button } from "../design-system/components/Button";
import { disconnectCluster, openCluster } from "../lib/cluster-actions";
import { clusterShortName } from "../lib/short-name";
import { CLUSTER_COLOR_PALETTE, resolveClusterColor } from "../lib/cluster-color";
import { contrastTextFor } from "../lib/contrast";
import type { AppSettings, ClusterSummary, HotbarFolder } from "@shared/types";
import { tr } from "../lib/i18n";

/** Upper bound on hotbar pages; slots per page are configurable. */
const MAX_PAGES = 12;
const DEFAULT_SLOTS_PER_PAGE = 10;

type HotbarEntry =
  | { kind: "cluster"; id: string; cluster: ClusterSummary }
  | { kind: "folder"; id: string; folder: HotbarFolder; clusters: ClusterSummary[] };

function padPage(
  page: Array<HotbarEntry | null>,
  slotCount: number,
): Array<HotbarEntry | null> {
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
  side?: "right" | "left" | "top" | "bottom";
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
    } else if (side === "left") {
      setCoords({ x: rect.left - offset, y: rect.top + rect.height / 2 });
    } else if (side === "top") {
      setCoords({ x: rect.left + rect.width / 2, y: rect.top - offset });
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
            className="pointer-events-none fixed z-50 max-w-[240px] rounded-md border border-theme-border bg-theme-surface px-3 py-2 text-[length:var(--type-meta)] shadow-lg"
            style={{
              left: coords.x,
              top: coords.y,
              transform:
                side === "right"
                  ? "translateY(-50%)"
                  : side === "left"
                    ? "translate(-100%, -50%)"
                    : side === "top"
                      ? "translate(-50%, -100%)"
                      : undefined,
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

export function Hotbar({
  activeClusterId,
  position = "left",
}: {
  activeClusterId: string | null;
  /** Side rail (left/right) or the horizontal bottom bar. */
  position?: "left" | "right" | "bottom";
}) {
  const sideRail = position !== "bottom";
  const tooltipSide: "left" | "right" | "top" =
    position === "bottom" ? "top" : position === "right" ? "left" : "right";
  const clusters = useCatalogStore((state) => state.clusters);
  const settings = useCatalogStore((state) => state.settings);
  const health = useCatalogStore((state) => state.health);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const importViaDialog = useCatalogStore((state) => state.importViaDialog);
  const toggleFavorite = useCatalogStore((state) => state.toggleFavorite);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const sessions = useChromeSessions();
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const dragRef = useRef<{ id: string; startX: number; startY: number; active: boolean } | null>(null);
  // Floating drag ghost (Dock-style): follows the pointer with a small lag.
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const ghostPointer = useRef({ x: 0, y: 0 });
  const ghostPos = useRef({ x: 0, y: 0 });
  const suppressClick = useRef(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [folderMenu, setFolderMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // Empty-slot click opens a picker of open cluster tabs (or the catalog when
  // none are open).
  const [slotMenu, setSlotMenu] = useState<{ slotIndex: number; x: number; y: number } | null>(null);
  const [nameDialog, setNameDialog] = useState<
    | { kind: "cluster"; id: string; value: string }
    | { kind: "folder-new"; clusterId: string; value: string }
    | { kind: "folder-rename"; id: string; value: string }
    | null
  >(null);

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
  // The bottom bar's tiles scale with its height (height − 16px padding), so
  // shrinking the bar shrinks the icons instead of clipping them; they never
  // outgrow the configured icon size.
  const bottomHeight = settings?.hotbarHeight ?? 56;
  const bottomTile = Math.max(16, Math.min(iconSize, bottomHeight - 16));
  const bottomHeightRef = useRef(settings?.hotbarHeight ?? 56);
  const bottomDrag = useRef<{ startY: number; startHeight: number } | null>(null);
  const [bottomResizing, setBottomResizing] = useState(false);
  const [letterCount, setLetterCount] = useState(
    lettersForTile(
      sideRail
        ? Math.min(iconSize, (settings?.hotbarWidth ?? 75) - 12)
        : bottomTile,
    ),
  );
  const lettersRef = useRef(letterCount);

  useEffect(() => {
    bottomHeightRef.current = settings?.hotbarHeight ?? 56;
  }, [settings?.hotbarHeight]);

  useEffect(() => {
    if (!bottomResizing) return;
    const onMove = (event: PointerEvent) => {
      const drag = bottomDrag.current;
      if (!drag) return;
      const next = Math.min(200, Math.max(40, Math.round(drag.startHeight - (event.clientY - drag.startY))));
      bottomHeightRef.current = next;
      const tile = Math.max(16, Math.min(settings?.hotbarIconSize ?? 40, next - 16));
      if (navRef.current) {
        navRef.current.style.height = `${next}px`;
        navRef.current.style.setProperty("--shell-hotbar-tile", `${tile}px`);
      }
      const letters = lettersForTile(tile);
      if (letters !== lettersRef.current) {
        lettersRef.current = letters;
        setLetterCount(letters);
      }
    };
    const onUp = () => {
      setBottomResizing(false);
      bottomDrag.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      void updateSettings({ hotbarHeight: bottomHeightRef.current });
    };
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [bottomResizing, updateSettings, settings?.hotbarIconSize]);

  useEffect(() => {
    railWidth.current = settings?.hotbarWidth ?? 75;
    const narrow = sideRail && (settings?.hotbarWidth ?? 75) < 60;
    narrowRef.current = narrow;
    setNarrowRail(narrow);
    const letters = lettersForTile(
      sideRail
        ? Math.min(settings?.hotbarIconSize ?? 40, (settings?.hotbarWidth ?? 75) - 12)
        : bottomTile,
    );
    lettersRef.current = letters;
    setLetterCount(letters);
  }, [settings?.hotbarWidth, settings?.hotbarIconSize, sideRail, bottomTile]);

  useEffect(() => {
    if (!railResizing) return;
    const onMove = (event: PointerEvent) => {
      const drag = railDrag.current;
      if (!drag) return;
      const delta = position === "right" ? drag.startX - event.clientX : event.clientX - drag.startX;
      const next = Math.min(160, Math.max(30, Math.round(drag.startWidth + delta)));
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
  }, [railResizing, updateSettings, position]);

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
    const folderById = new Map((settings?.hotbarFolders ?? []).map((folder) => [folder.id, folder]));
    const placed = new Set<string>();

    const result = storedPages.map((page) =>
      padPage(
        page.map((id): HotbarEntry | null => {
          if (!id) return null;
          if (id.startsWith("folder:")) {
            const folder = folderById.get(id.slice("folder:".length));
            if (!folder) return null;
            const members = folder.clusters
              .filter(
                (clusterId) =>
                  !placed.has(clusterId) && favorites.includes(clusterId) && byId.has(clusterId),
              )
              .map((clusterId) => byId.get(clusterId)!);
            if (members.length === 0) return null;
            for (const member of members) placed.add(member.id);
            return { kind: "folder", id, folder, clusters: members };
          }
          if (!favorites.includes(id) || placed.has(id)) return null;
          const cluster = byId.get(id);
          if (!cluster) return null;
          placed.add(id);
          return { kind: "cluster", id, cluster };
        }),
        slotCount,
      ),
    );

    // No favourite is ever lost: anything not explicitly placed (and not in a
    // folder) fills the first free slot, starting from the current page.
    const inFolders = new Set((settings?.hotbarFolders ?? []).flatMap((folder) => folder.clusters));
    const pageOrder = result.map((_, index) => (pageIndex + index) % result.length);
    for (const id of favorites) {
      if (placed.has(id) || inFolders.has(id)) continue;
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
      result[target.page][target.slot] = { kind: "cluster", id, cluster };
      placed.add(id);
    }

    return result;
  }, [storedPages, clusters, settings?.favorites, settings?.hotbarFolders, pageIndex, slotCount]);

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
    const inFolders = new Set((settings.hotbarFolders ?? []).flatMap((folder) => folder.clusters));
    const placed = new Set<string>();
    for (const page of pages) {
      for (const id of page) if (id) placed.add(id);
    }
    const unplaced = settings.favorites.filter(
      (id) => visible.has(id) && !placed.has(id) && !inFolders.has(id),
    );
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
    resolvedPages.flatMap((page) =>
      page.flatMap((entry) =>
        entry
          ? entry.kind === "cluster"
            ? [entry.cluster.id]
            : entry.clusters.map((cluster) => cluster.id)
          : [],
      ),
    ),
  );
  const overflowFavorites =
    resolvedPages.length >= MAX_PAGES && settings
      ? settings.favorites.filter(
          (id) => clusters.some((cluster) => cluster.id === id) && !placedFavorites.has(id),
        ).length
      : 0;

  const writePages = (
    next: Array<Array<string | null>>,
    activeIndex = pageIndex,
    extra?: Partial<AppSettings>,
  ) => {
    const index = Math.min(Math.max(0, activeIndex), next.length - 1);
    const page = (next[index] ?? []).slice(0, slotCount);
    const ids = page.map((entry) => entry ?? null);
    void updateSettings({
      hotbarPages: next.map((entry) => entry.slice(0, slotCount).map((id) => id ?? null)),
      hotbarPageIndex: index,
      hotbarSlots: ids,
      hotbarOrder: ids.filter((id): id is string => typeof id === "string" && !id.startsWith("folder:")),
      ...extra,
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
    const removed = resolvedPages[index] ?? [];
    const removedFolders = new Set(
      removed.flatMap((entry) => (entry?.kind === "folder" ? [entry.folder.id] : [])),
    );
    const next = resolvedPages
      .filter((_, position) => position !== index)
      .map((page) => page.map((entry) => entry?.id ?? null));
    writePages(next, Math.min(index, next.length - 1), {
      hotbarFolders: (settings?.hotbarFolders ?? []).filter((folder) => !removedFolders.has(folder.id)),
    });
  };

  const createFolder = (clusterId: string, name: string) => {
    const folder: HotbarFolder = {
      id: `f-${crypto.randomUUID()}`,
      name: name.trim().slice(0, 32) || "Folder",
      clusters: [clusterId],
    };
    const pages = resolvedPages.map((page) => page.map((entry) => entry?.id ?? null));
    const slot = pages[pageIndex].indexOf(clusterId);
    if (slot < 0) return;
    pages[pageIndex][slot] = `folder:${folder.id}`;
    writePages(pages, pageIndex, {
      hotbarFolders: [...(settings?.hotbarFolders ?? []), folder],
    });
  };

  const renameFolder = (id: string, name: string) => {
    const next = (settings?.hotbarFolders ?? []).map((folder) =>
      folder.id === id ? { ...folder, name: name.trim().slice(0, 32) || "Folder" } : folder,
    );
    void updateSettings({ hotbarFolders: next });
  };

  const addClusterToFolder = (folderId: string, clusterId: string) => {
    const folders = (settings?.hotbarFolders ?? [])
      .map((folder) =>
        folder.id === folderId
          ? { ...folder, clusters: [...new Set([...folder.clusters, clusterId])] }
          : { ...folder, clusters: folder.clusters.filter((id) => id !== clusterId) },
      )
      .filter((folder) => folder.clusters.length > 0);
    const validFolders = new Set(folders.map((folder) => `folder:${folder.id}`));
    const pages = resolvedPages.map((page) => page.map((entry) => entry?.id ?? null));
    for (const page of pages) {
      for (let index = 0; index < page.length; index += 1) {
        const entry = page[index];
        if (!entry) continue;
        if (entry === clusterId || (entry.startsWith("folder:") && !validFolders.has(entry))) {
          page[index] = null;
        }
      }
    }
    writePages(pages, pageIndex, { hotbarFolders: folders });
  };

  const ungroupFolder = (id: string) => {
    const slotId = `folder:${id}`;
    const pages = resolvedPages.map((page) => page.map((entry) => entry?.id ?? null));
    for (const page of pages) {
      const at = page.indexOf(slotId);
      if (at >= 0) page[at] = null;
    }
    writePages(pages, pageIndex, {
      hotbarFolders: (settings?.hotbarFolders ?? []).filter((folder) => folder.id !== id),
    });
  };

  const moveToSlot = (sourceId: string, targetIndex: number) => {
    const ids = slots.map((entry) => entry?.id ?? null);
    const from = ids.indexOf(sourceId);
    if (from < 0 || from === targetIndex) return;
    const target = slots[targetIndex];
    if (target?.kind === "folder" && !sourceId.startsWith("folder:")) {
      addClusterToFolder(target.folder.id, sourceId);
      return;
    }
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
    const sourceSlot = slots.findIndex((entry) => entry?.id === clusterId);
    dragRef.current = { id: clusterId, startX: event.clientX, startY: event.clientY, active: false };
    ghostPointer.current = { x: event.clientX, y: event.clientY };

    const onMove = (moveEvent: PointerEvent) => {
      const state = dragRef.current;
      if (!state) return;
      const distance = Math.hypot(moveEvent.clientX - state.startX, moveEvent.clientY - state.startY);
      if (!state.active && distance < 6) return;
      if (!state.active) {
        state.active = true;
        // The ghost starts exactly under the pointer, then trails it.
        ghostPos.current = { x: moveEvent.clientX, y: moveEvent.clientY };
        ghostPointer.current = { x: moveEvent.clientX, y: moveEvent.clientY };
        setDragging(state.id);
      }
      ghostPointer.current = { x: moveEvent.clientX, y: moveEvent.clientY };
      moveEvent.preventDefault();
      setDropSlot(slotUnderPointer(moveEvent.clientX, moveEvent.clientY));
    };

    const onUp = (upEvent: PointerEvent) => {
      const state = dragRef.current;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (state?.active) {
        const target = slotUnderPointer(upEvent.clientX, upEvent.clientY);
        const moved = target !== null && target !== sourceSlot;
        if (moved) moveToSlot(state.id, target);
        // A small pointer wobble on a folder/cluster tile must still count as a
        // click: only a drop on another slot is a drag. Previously any active
        // pointer movement suppressed the folder's left-click menu.
        if (moved || target === null) {
          suppressClick.current = true;
          window.setTimeout(() => {
            suppressClick.current = false;
          }, 0);
        }
      }
      dragRef.current = null;
      setDragging(null);
      setDropSlot(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // The drag ghost trails the pointer with a soft lag (skipped when motion is
  // reduced) and keeps a lifted scale, like dragging an icon in a Dock.
  useEffect(() => {
    if (!dragging) return;
    const reduced =
      document.documentElement.dataset.motion === "reduced" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const factor = reduced ? 1 : 0.32;
    const scale = reduced ? 1 : 1.06;
    let frame = 0;
    const apply = () => {
      const node = ghostRef.current;
      if (!node) return;
      const { x, y } = ghostPos.current;
      node.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${scale})`;
    };
    const step = () => {
      ghostPos.current.x += (ghostPointer.current.x - ghostPos.current.x) * factor;
      ghostPos.current.y += (ghostPointer.current.y - ghostPos.current.y) * factor;
      apply();
      frame = window.requestAnimationFrame(step);
    };
    apply();
    frame = window.requestAnimationFrame(step);
    document.body.classList.add("hotbar-dragging");
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.classList.remove("hotbar-dragging");
    };
  }, [dragging]);

  const openClusterIds = Object.keys(sessions).filter((id) =>
    clusters.some((cluster) => cluster.id === id),
  );

  const addClusterToSlot = (clusterId: string, slotIndex: number) => {
    const pages = resolvedPages.map((page) => page.map((entry) => entry?.id ?? null));
    if (pages.length === 0) return;
    const active = Math.min(Math.max(0, pageIndex), pages.length - 1);
    if (pages[active][slotIndex]) return;
    // A cluster lives in one hotbar slot only: clear any previous placement.
    for (const page of pages) {
      for (let index = 0; index < page.length; index += 1) {
        if (page[index] === clusterId) page[index] = null;
      }
    }
    pages[active][slotIndex] = clusterId;
    const favorites = settings?.favorites ?? [];
    const nextFavorites = favorites.includes(clusterId) ? favorites : [...favorites, clusterId];
    writePages(pages, active, { favorites: nextFavorites });
  };

  const openSlotPicker = (slotIndex: number, event: React.MouseEvent<HTMLButtonElement>) => {
    if (openClusterIds.length === 0) {
      flash(`empty-${pageIndex}-${slotIndex}`);
      openCatalog();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setSlotMenu({
      slotIndex,
      x: sideRail ? (position === "right" ? Math.max(8, rect.left - 232) : rect.right + 6) : rect.left,
      y: sideRail ? rect.top : rect.bottom,
    });
  };

  const pageMenuItems = (close: () => void) => (    <>
      <MenuLabel>{tr("Hotbar pages")}</MenuLabel>
      {resolvedPages.map((_, index) => (
        <MenuItem
          key={index}
          icon={index === pageIndex ? <Check className="h-3 w-3 text-accent-text" /> : undefined}
          onClick={() => {
            switchPage(index);
            close();
          }}
        >
          {tr("Page")} {index + 1}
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
        {tr("New page")}
      </MenuItem>
      <MenuItem
        danger
        disabled={resolvedPages.length <= 1}
        onClick={() => {
          removePage(pageIndex);
          close();
        }}
      >
        {tr("Remove this page")}
      </MenuItem>
    </>
  );

  const saveName = () => {
    if (!nameDialog) return;
    const value = nameDialog.value.trim().slice(0, 32);
    if (nameDialog.kind === "cluster") {
      const next = { ...(settings?.hotbarNames ?? {}) };
      if (value) next[nameDialog.id] = value;
      else delete next[nameDialog.id];
      void updateSettings({ hotbarNames: next });
    } else if (nameDialog.kind === "folder-new") {
      createFolder(nameDialog.clusterId, value || "Folder");
    } else {
      renameFolder(nameDialog.id, value || "Folder");
    }
    setNameDialog(null);
  };

  return (
    <>
    <nav
      ref={navRef}
      data-cluster-switcher="true"
      className={cn(
        "relative flex shrink-0 items-center gap-2 bg-theme-sidebar",
        sideRail
          ? "flex-col py-2"
          : "w-full flex-row overflow-hidden border-t border-theme-border px-2 py-1",
        sideRail && position === "right" && "border-l border-theme-border",
        sideRail && position !== "right" && "border-r border-theme-border",
      )}
      aria-label={tr("Clusters")}
      style={
        sideRail
          ? { width: "var(--shell-hotbar-width)" }
          : ({
              height: `${bottomHeight}px`,
              "--shell-hotbar-tile": `${bottomTile}px`,
            } as CSSProperties)
      }
    >
      {sideRail ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={tr("Resize the hotbar")}
          title={tr("Drag to resize the hotbar · double-click to reset")}
          className={cn(
            "app-no-drag absolute inset-y-0 z-20 w-[6px] cursor-col-resize transition-colors hover:bg-skyhook-500/30",
            position === "right" ? "-left-[3px]" : "-right-[3px]",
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
      ) : (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={tr("Resize the hotbar")}
          title={tr("Drag to resize the hotbar · double-click to reset")}
          className={cn(
            "app-no-drag absolute inset-x-0 -top-[3px] z-20 h-[6px] cursor-row-resize transition-colors hover:bg-skyhook-500/30",
            bottomResizing && "bg-skyhook-500/40",
          )}
          onPointerDown={(event) => {
            event.preventDefault();
            const height = navRef.current?.getBoundingClientRect().height;
            if (!height) return;
            bottomDrag.current = { startY: event.clientY, startHeight: height };
            setBottomResizing(true);
          }}
          onDoubleClick={() => void updateSettings({ hotbarHeight: 56 })}
        />
      )}
      <Tooltip content="Cluster catalog" side="top">
        <button
          type="button"
          className={cn(
            "flex h-[calc(var(--shell-hotbar-tile)*0.875)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] border border-theme-border bg-theme-surface text-theme-text-secondary transition-shadow hover:shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--border-default)] hover:text-theme-text-primary",
            activeClusterId === null && "shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--accent)]",
          )}
          onClick={() => openCatalog()}
        >
          <Blocks className="h-[calc(var(--shell-hotbar-tile)*0.4)] w-[calc(var(--shell-hotbar-tile)*0.4)]" />
        </button>
      </Tooltip>
      <div
        className={cn(
          "shrink-0 bg-theme-border",
          sideRail ? "my-1 h-px w-90" : "mx-1 h-[calc(var(--shell-hotbar-tile)*0.7)] w-px",
        )}
      />

      <div
        className={cn(
          "hotbar-slots flex min-h-0 flex-1 items-center",
          sideRail
            ? "hotbar-scroll flex-col overflow-y-auto overflow-x-hidden px-[12px] pt-2"
            : "hotbar-scroll-x flex-row overflow-x-auto overflow-y-hidden px-2 py-1",
        )}
        data-dragging={dragging ? "true" : undefined}
      >
        {slots.map((entry, slotIndex) => {
          const cluster = entry?.kind === "cluster" ? entry.cluster : undefined;
          const folder = entry?.kind === "folder" ? entry : undefined;
          const active = cluster?.id === activeClusterId;
          const customName = cluster ? settings?.hotbarNames?.[cluster.id]?.trim() : undefined;
          const tileName = customName || cluster?.name || "";
          const tileColor = cluster
            ? resolveClusterColor(
                cluster.id,
                cluster.name,
                settings?.clusterColors,
                settings?.clusterColorRules,
                cluster.context,
              )
            : undefined;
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
                : "bg-theme-text-disabled";
          const draggingIndex = dragging ? slots.findIndex((item) => item?.id === dragging) : -1;
          const showDropLine =
            dragging !== null &&
            draggingIndex !== -1 &&
            dropSlot === slotIndex &&
            draggingIndex !== slotIndex;

          return (
            <div
              key={entry?.id ?? `slot-${pageIndex}-${slotIndex}`}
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
                dropSlot === slotIndex &&
                  entry?.kind === "folder" &&
                  "ring-2 ring-skyhook-400 ring-offset-1 ring-offset-theme-sidebar",
              )}
            >
              {showDropLine ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "hotbar-drop-line",
                    sideRail ? "hotbar-drop-line-v" : "hotbar-drop-line-h",
                  )}
                  style={
                    sideRail
                      ? draggingIndex > slotIndex
                        ? { top: "-9px" }
                        : { bottom: "-9px" }
                      : draggingIndex > slotIndex
                        ? { left: "-9px" }
                        : { right: "-9px" }
                  }
                />
              ) : null}
              {folder ? (
                <HotbarTooltip
                  side={tooltipSide}
                  content={
                    <div>
                      <div className="font-medium text-theme-text-primary">{folder.folder.name}</div>
                      <div className="mt-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
                        {folder.clusters.slice(0, 4).map((member) => member.name).join(", ")}
                        {folder.clusters.length > 4 ? ` +${folder.clusters.length - 4}` : ""}
                      </div>
                      <div className="mt-0.5 text-[length:var(--type-meta)] text-theme-text-disabled">
                        {folder.clusters.length} {tr("cluster")}{folder.clusters.length === 1 ? "" : tr("s")} {tr("· click to open")}
                      </div>
                    </div>
                  }
                >
                  <button
                    type="button"
                    onPointerDown={(event) => beginPointerDrag(event, folder.id)}
                    onClick={(event) => {
                      if (suppressClick.current) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      setFolderMenu({ id: folder.folder.id, x: rect.right + 6, y: rect.top });
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setFolderMenu({ id: folder.folder.id, x: event.clientX, y: event.clientY });
                    }}
                    className={cn(
                      "relative flex h-[var(--shell-hotbar-tile)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] border border-theme-border bg-theme-elevated text-theme-text-secondary transition-shadow duration-100 hover:text-theme-text-primary",
                      dragging === folder.id && "opacity-40",
                      pressed === folder.id && "hotbar-press",
                    )}
                    aria-label={`${folder.folder.name}, ${folder.clusters.length} clusters`}
                  >
                    {folder.clusters.length === 1 ? (
                      <span
                        className="flex h-[calc(var(--shell-hotbar-tile)*0.62)] w-[calc(var(--shell-hotbar-tile)*0.62)] items-center justify-center rounded-[4px] font-semibold uppercase"
                        style={{
                          background: resolveClusterColor(
                            folder.clusters[0].id,
                            folder.clusters[0].name,
                            settings?.clusterColors,
                            settings?.clusterColorRules,
                            folder.clusters[0].context,
                          ),
                          color: contrastTextFor(
                            resolveClusterColor(
                              folder.clusters[0].id,
                              folder.clusters[0].name,
                              settings?.clusterColors,
                              settings?.clusterColorRules,
                              folder.clusters[0].context,
                            ),
                          ),
                          fontSize: "calc(var(--shell-hotbar-tile) * 0.22 * var(--font-scale))",
                        }}
                      >
                        {clusterShortName(folder.clusters[0].name).slice(0, 2)}
                      </span>
                    ) : (
                      /* Fluxer's folder tile: a 2×2 grid of member colours reads
                         faster than a generic folder glyph. */
                      <span
                        className="grid h-[calc(var(--shell-hotbar-tile)*0.66)] w-[calc(var(--shell-hotbar-tile)*0.66)] grid-cols-2 gap-[2px]"
                        aria-hidden="true"
                      >
                        {folder.clusters.slice(0, 4).map((member) => {
                          const color = resolveClusterColor(
                            member.id,
                            member.name,
                            settings?.clusterColors,
                            settings?.clusterColorRules,
                            member.context,
                          );
                          return (
                            <span
                              key={member.id}
                              className="rounded-[3px] border border-black/10"
                              style={{ background: color }}
                            />
                          );
                        })}
                      </span>
                    )}
                    <span className="hotbar-badge absolute bottom-[1px] right-[1px] rounded bg-theme-surface px-0.5 font-mono text-[length:var(--type-meta)] leading-tight text-theme-text-tertiary">
                      {folder.clusters.length}
                    </span>
                  </button>
                </HotbarTooltip>
              ) : cluster ? (
                <HotbarTooltip
                  side={tooltipSide}
                  content={
                    <div>
                      <div className="font-medium text-theme-text-primary">{tileName}</div>
                      {customName ? (
                        <div className="mt-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
                          {cluster.name}
                        </div>
                      ) : null}
                      {/* <div className="mt-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary">{cluster.context}</div> */}
                      <div className="mt-0.5 flex items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-disabled">
                        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
                        <span>
                          {state === "connected"
                            ? tr("Connected")
                            : state === "connecting"
                              ? tr("Connecting…")
                              : state === "error"
                                ? tr("Connection error")
                                : tr("Not connected")}
                        </span>
                        <span>{tr("· drag to reposition")}</span>
                      </div>
                    </div>
                  }
                >
                  <button
                    type="button"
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
                      "relative flex h-[var(--shell-hotbar-tile)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] font-semibold uppercase tracking-wide transition-shadow duration-100",
                      active
                        ? "shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--accent)]"
                        : "hover:shadow-[0_0_0_3px_var(--bg-sidebar),0_0_0_6px_var(--border-default)]",
                      dragging === cluster.id && "opacity-40",
                      pressed === cluster.id && "hotbar-press",
                    )}
                    style={{
                      background: tileColor,
                      color: contrastTextFor(tileColor ?? "#000000"),
                      // One or two initials get a slightly larger glyph so the
                      // narrow rail stays readable.
                      fontSize: `calc(var(--shell-hotbar-tile) * ${letterCount > 2 ? 0.3 : 0.38} * var(--font-scale))`,
                    }}
                    aria-label={`${tileName}, ${stateLabel}`}
                  >
                    {clusterShortName(tileName).slice(0, letterCount)}
                    <span
                      className={cn(
                        // Status LED with a cut-from-surface ring: it carries
                        // the rail surface so it floats on the coloured tile.
                        "status-led absolute left-[3px] top-[3px] h-[calc(var(--shell-hotbar-tile)*0.2)] w-[calc(var(--shell-hotbar-tile)*0.2)] rounded-full",
                        dot,
                      )}
                    />
                  </button>
                </HotbarTooltip>
              ) : (
                <HotbarTooltip
                  side={tooltipSide}
                  content={
                    openClusterIds.length
                      ? `Add an open cluster to slot ${pageIndex + 1}:${slotIndex + 1}`
                      : `Empty hotbar slot ${pageIndex + 1}:${slotIndex + 1} — open the catalog to add a cluster`
                  }
                >
                  <button
                    type="button"
                    aria-label={
                      openClusterIds.length
                        ? `Add an open cluster to hotbar slot ${pageIndex + 1}:${slotIndex + 1}`
                        : `Open catalog to add a cluster to slot ${pageIndex + 1}:${slotIndex + 1}`
                    }
                    aria-haspopup={openClusterIds.length ? "menu" : undefined}
                    aria-expanded={slotMenu?.slotIndex === slotIndex}
                    onClick={(event) => openSlotPicker(slotIndex, event)}
                    className={cn(
                      "flex h-[var(--shell-hotbar-tile)] w-[var(--shell-hotbar-tile)] items-center justify-center rounded-[6px] border transition-colors",
                      showEmptySlots
                        ? "border-dashed border-theme-border/60 text-theme-text-disabled hover:border-theme-border hover:text-theme-text-secondary"
                        : "border-transparent text-transparent hover:border-dashed hover:border-theme-border/70 hover:text-theme-text-disabled",
                      slotMenu?.slotIndex === slotIndex && "border-theme-border text-theme-text-secondary",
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
          content={tr(
            "{count} favourites do not fit in {pages} pages; open the catalog to reach them.",
            { count: overflowFavorites, pages: MAX_PAGES },
          )}
          side="top"
        >
          <button
            type="button"
            className={cn(
              "flex h-6 shrink-0 items-center justify-center rounded border border-status-warning-border bg-status-warning-bg px-1.5 font-mono text-[length:var(--type-meta)] text-status-warning",
              sideRail && "mt-1",
            )}
            onClick={() => openCatalog()}
          >
            +{overflowFavorites}
          </button>
        </Tooltip>
      ) : null}

      {/* Freelens-style page selector: ‹ index ›. Below 60px the three controls
          no longer fit; the pages move behind one button with a tooltip and the
          same menu, like the collapsed catalog's icon rail. */}
      {narrowRail ? (
        <div
          className={cn(
            "flex shrink-0 items-center justify-center",
            sideRail
              ? "mt-1 border-t border-theme-border pt-2"
              : "ml-1 border-l border-theme-border pl-2",
          )}
        >
          <Menu
            align="start"
            side="top"
            width={200}
            trigger={({ toggle }) => (
              <Tooltip
                content={tr("Hotbar pages · {page} of {count}", {
                  page: pageIndex + 1,
                  count: pageCount,
                })}
                side="top"
              >
                <button
                  type="button"
                  onClick={toggle}
                  aria-label={tr("Hotbar pages")}
                  className="flex h-6 w-6 items-center justify-center rounded border border-theme-border bg-theme-surface font-mono text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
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
        <div
          className={cn(
            "flex shrink-0 items-center justify-center gap-0.5",
            sideRail
              ? "mt-1 border-t border-theme-border pt-2"
              : "ml-1 border-l border-theme-border pl-2",
          )}
        >
          <Tooltip content="Previous hotbar page" side="top">
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30 disabled:hover:bg-transparent"
              disabled={pageIndex <= 0}
              onClick={() => switchPage(pageIndex - 1)}
              aria-label={tr("Previous hotbar page")}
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
                title={tr("Hotbar page {page} of {count} — click to switch or add a page", {
                  page: pageIndex + 1,
                  count: pageCount,
                })}
                className="min-w-[3ch] rounded border border-theme-border bg-theme-surface px-1.5 py-0.5 font-mono text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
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
              aria-label={tr("Next hotbar page")}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        </div>
      )}

      <div
        className={cn(
          "flex shrink-0 items-center gap-1.5",
          sideRail ? "mt-1 flex-col pt-1" : "ml-1 border-l border-theme-border pl-2",
        )}
      >
        <Tooltip content="Import kubeconfig" side={tooltipSide}>
          <button type="button" className="shell-icon-button h-[calc(var(--shell-hotbar-tile)*0.9)] w-[calc(var(--shell-hotbar-tile)*0.9)]" onClick={() => void importViaDialog()}>
            <Plus className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip content="Settings" side={tooltipSide}>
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
                {tr("Move up")}
              </MenuItem>
              <MenuItem
                icon={<ChevronDown className="h-3.5 w-3.5" />}
                disabled={from < 0 || from >= slotCount - 1}
                onClick={() => {
                  moveToSlot(menu.id, from + 1);
                  setMenu(null);
                }}
              >
                {tr("Move down")}
              </MenuItem>
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => {
                  setMenu(null);
                  setNameDialog({
                    kind: "cluster",
                    id: menu.id,
                    value: settings?.hotbarNames?.[menu.id] ?? "",
                  });
                }}
              >
                {tr("Rename hotbar name…")}
              </MenuItem>
              <MenuItem
                icon={<StarOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setMenu(null);
                  void toggleFavorite(menu.id);
                }}
              >
                {tr("Remove from hotbar")}
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={<Folder className="h-3.5 w-3.5" />}
                onClick={() => {
                  setMenu(null);
                  setNameDialog({ kind: "folder-new", clusterId: menu.id, value: "" });
                }}
              >
                {tr("Create hotbar folder…")}
              </MenuItem>
              {(settings?.hotbarFolders ?? []).length > 0 ? (
                <>
                  <MenuSeparator />
                  <MenuLabel>{tr("Move into folder")}</MenuLabel>
                  {(settings?.hotbarFolders ?? []).map((folder) => (
                    <MenuItem
                      key={folder.id}
                      icon={<Folder className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setMenu(null);
                        addClusterToFolder(folder.id, menu.id);
                      }}
                    >
                      {folder.name}
                    </MenuItem>
                  ))}
                </>
              ) : null}
              <MenuSeparator />
              <MenuLabel>{tr("Move to page")}</MenuLabel>
              {resolvedPages.map((_, index) => (
                <MenuItem
                  key={index}
                  disabled={index === pageIndex}
                  onClick={() => {
                    moveToPage(menu.id, index);
                    setMenu(null);
                  }}
                >
                  {tr("Page")} {index + 1}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuLabel>{tr("Color")}</MenuLabel>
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
                {tr("Use automatic color")}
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
                {tr("Connect")}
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
                {tr("Disconnect")}
              </MenuItem>
            </>
          );
        })()}
      </ContextMenu>

      <ContextMenu
        open={Boolean(folderMenu)}
        x={folderMenu?.x ?? 0}
        y={folderMenu?.y ?? 0}
        onClose={() => setFolderMenu(null)}
        width={240}
      >
        {(() => {
          if (!folderMenu) return null;
          const folder = (settings?.hotbarFolders ?? []).find((entry) => entry.id === folderMenu.id);
          if (!folder) return null;
          const members = folder.clusters
            .filter((id) => (settings?.favorites ?? []).includes(id))
            .map((id) => clusters.find((cluster) => cluster.id === id))
            .filter((cluster): cluster is ClusterSummary => Boolean(cluster));
          return (
            <>
              <MenuLabel>{folder.name}</MenuLabel>
              {members.map((member) => (
                <MenuItem
                  key={member.id}
                  icon={
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        sessions[member.id]?.status === "connected"
                          ? "bg-status-success-fill"
                          : "bg-theme-text-disabled/50",
                      )}
                    />
                  }
                  onClick={() => {
                    setFolderMenu(null);
                    void openCluster(member.id);
                  }}
                >
                  {member.name}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem
                icon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => {
                  setFolderMenu(null);
                  setNameDialog({ kind: "folder-rename", id: folder.id, value: folder.name });
                }}
              >
                {tr("Rename folder…")}
              </MenuItem>
              <MenuItem
                icon={<Folder className="h-3.5 w-3.5" />}
                onClick={() => {
                  setFolderMenu(null);
                  ungroupFolder(folder.id);
                }}
              >
                {tr("Ungroup folder")}
              </MenuItem>
            </>
          );
        })()}
      </ContextMenu>

      <Modal
        open={nameDialog !== null}
        onClose={() => setNameDialog(null)}
        title={
          nameDialog?.kind === "cluster"
            ? tr("Hotbar name")
            : nameDialog?.kind === "folder-new"
              ? tr("New hotbar folder")
              : tr("Rename folder")
        }
        subtitle={
          nameDialog?.kind === "cluster"
            ? clusters.find((cluster) => cluster.id === nameDialog.id)?.name
            : nameDialog?.kind === "folder-new"
              ? clusters.find((cluster) => cluster.id === nameDialog.clusterId)?.name
              : (settings?.hotbarFolders ?? []).find((folder) => folder.id === nameDialog?.id)?.name
        }
        width={420}
        footer={
          <>
            <Button variant="ghost" onClick={() => setNameDialog(null)}>
              {tr("Cancel")}
            </Button>
            <Button variant="primary" onClick={saveName}>
              {tr("Save")}
            </Button>
          </>
        }
      >
        <label className="block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
          {nameDialog?.kind === "cluster" ? "Tile name" : "Folder name"}
          <input
            autoFocus
            value={nameDialog?.value ?? ""}
            onChange={(event) =>
              setNameDialog((current) => (current ? { ...current, value: event.target.value } : current))
            }
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                saveName();
              }
            }}
            maxLength={32}
            placeholder={nameDialog?.kind === "cluster" ? tr("3-letter name") : tr("Folder name")}
            className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
          />
        </label>
        <p className="mt-2 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
          {nameDialog?.kind === "cluster"
            ? "Shown as the tile initials and in the tooltip. Leave it empty to use the cluster name."
            : "Clusters stay favorites. Drag another cluster onto the folder tile to add it."}
        </p>
      </Modal>
      <ContextMenu
        open={Boolean(slotMenu)}
        x={slotMenu?.x ?? 0}
        y={slotMenu?.y ?? 0}
        onClose={() => setSlotMenu(null)}
        width={248}
      >
        {slotMenu ? (
          <>
            <MenuLabel>{tr("Open cluster tabs")}</MenuLabel>
            {openClusterIds.map((id) => {
              const cluster = clusters.find((entry) => entry.id === id);
              if (!cluster) return null;
              const color = resolveClusterColor(
                cluster.id,
                cluster.name,
                settings?.clusterColors,
                settings?.clusterColorRules,
                cluster.context,
              );
              const already = slots.some((entry) => entry?.id === id);
              return (
                <MenuItem
                  key={id}
                  icon={
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-[3px]"
                      style={{ background: color }}
                    />
                  }
                  onClick={() => {
                    addClusterToSlot(id, slotMenu.slotIndex);
                    setSlotMenu(null);
                  }}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="truncate">{cluster.name}</span>
                    {already ? <span className="ml-auto text-theme-text-tertiary">{tr("move")}</span> : null}
                  </span>
                </MenuItem>
              );
            })}
            <MenuSeparator />
            <MenuItem
              icon={<Blocks className="h-3.5 w-3.5" />}
              onClick={() => {
                setSlotMenu(null);
                openCatalog();
              }}
            >
              {tr("Open cluster catalog")}
            </MenuItem>
          </>
        ) : null}
      </ContextMenu>
      {dragging
        ? (() => {
            const draggedEntry = slots.find((entry) => entry?.id === dragging);
            if (!draggedEntry) return null;
            const ghostSize = sideRail
              ? Math.max(16, Math.min(iconSize, (settings?.hotbarWidth ?? 75) - 12))
              : bottomTile;
            return createPortal(
              <div
                ref={ghostRef}
                aria-hidden="true"
                className="hotbar-drag-ghost pointer-events-none fixed left-0 top-0 z-[100]"
                style={{ width: ghostSize, height: ghostSize }}
              >
                {draggedEntry.kind === "cluster" ? (
                  <span
                    className="flex h-full w-full items-center justify-center rounded-[6px] font-semibold uppercase tracking-wide"
                    style={{
                      background: resolveClusterColor(
                        draggedEntry.cluster.id,
                        draggedEntry.cluster.name,
                        settings?.clusterColors,
                        settings?.clusterColorRules,
                        draggedEntry.cluster.context,
                      ),
                      color: contrastTextFor(
                        resolveClusterColor(
                          draggedEntry.cluster.id,
                          draggedEntry.cluster.name,
                          settings?.clusterColors,
                          settings?.clusterColorRules,
                          draggedEntry.cluster.context,
                        ),
                      ),
                      fontSize: `calc(${ghostSize}px * ${letterCount > 2 ? 0.3 : 0.38})`,
                    }}
                  >
                    {clusterShortName(
                      settings?.hotbarNames?.[draggedEntry.cluster.id]?.trim() ||
                        draggedEntry.cluster.name,
                    ).slice(0, letterCount)}
                  </span>
                ) : (
                  <span className="flex h-full w-full items-center justify-center rounded-[6px] border border-theme-border bg-theme-elevated">
                    {draggedEntry.clusters.length === 1 ? (
                      <span
                        className="flex h-[62%] w-[62%] items-center justify-center rounded-[4px] font-semibold uppercase"
                        style={{
                          background: resolveClusterColor(
                            draggedEntry.clusters[0].id,
                            draggedEntry.clusters[0].name,
                            settings?.clusterColors,
                            settings?.clusterColorRules,
                            draggedEntry.clusters[0].context,
                          ),
                          color: contrastTextFor(
                            resolveClusterColor(
                              draggedEntry.clusters[0].id,
                              draggedEntry.clusters[0].name,
                              settings?.clusterColors,
                              settings?.clusterColorRules,
                              draggedEntry.clusters[0].context,
                            ),
                          ),
                          fontSize: `calc(${ghostSize}px * 0.22)`,
                        }}
                      >
                        {clusterShortName(draggedEntry.clusters[0].name).slice(0, 2)}
                      </span>
                    ) : (
                      <span className="grid h-[66%] w-[66%] grid-cols-2 gap-[2px]">
                        {draggedEntry.clusters.slice(0, 4).map((member) => (
                          <span
                            key={member.id}
                            className="rounded-[3px] border border-black/10"
                            style={{
                              background: resolveClusterColor(
                                member.id,
                                member.name,
                                settings?.clusterColors,
                                settings?.clusterColorRules,
                                member.context,
                              ),
                            }}
                          />
                        ))}
                      </span>
                    )}
                  </span>
                )}
              </div>,
              document.body,
            );
          })()
        : null}
    </nav>
    </>
  );
}