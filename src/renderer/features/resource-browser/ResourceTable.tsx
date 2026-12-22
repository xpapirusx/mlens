import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowUpDown, ChevronDown, ChevronUp, ListFilter, MoreHorizontal } from "lucide-react";
import type { KubeObject } from "@shared/types";
import type { NodeUsage, PodUsage } from "./useResourceMetrics";
import type { ColumnDef } from "../../lib/columns";
import { formatColumnWidth } from "../../lib/columns";
import { cn } from "../../lib/cn";
import { SHORTCUTS, matchesShortcut } from "../../lib/shortcuts";
import { Spinner } from "../../design-system/components/Spinner";
import { MiddleEllipsisContext } from "../../design-system/components/MiddleEllipsis";
import { tr } from "../../lib/i18n";

const EMPTY_PINNED = new Set<string>();
const EMPTY_SELECTED_KEYS = new Set<string>();

/**
 * Empty-table loading state. The list call has no progress events, so the
 * counter is an indeterminate ease toward 99% — it never claims a finished
 * load, and the row/refresh indicator still says "Live" once data arrives.
 */
function LoadingResources() {
  const [percent, setPercent] = useState(8);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPercent(50);
      return;
    }
    const timer = window.setInterval(() => {
      setPercent((current) => (current >= 99 ? 99 : current + Math.max(1, (99 - current) * 0.08)));
    }, 120);
    return () => window.clearInterval(timer);
  }, []);
  const rounded = Math.min(99, Math.round(percent));

  return (
    <div className="flex h-64 w-full flex-col items-center justify-center gap-2">
      <div className="flex items-center gap-2">
        <Spinner />
        <div
          role="status"
          aria-label={tr("Loading resources")}
          className="flex items-baseline gap-2 text-[length:var(--type-chrome)] text-theme-text-tertiary"
        >
          <span>Loading resources…</span>
          <span className="font-mono tabular-nums text-theme-text-tertiary" aria-hidden="true">
            {rounded}%
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * The narrowest column width that shows the full header label together with
 * its sort arrow and filter affordance. The label is measured through
 * `scrollWidth` because `truncate` hides the overflowing text.
 */
function headerFitWidth(header: HTMLElement): number {
  const style = window.getComputedStyle(header);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const parts = Array.from(header.children).filter(
    (child) => child.getAttribute("role") !== "separator",
  ) as HTMLElement[];
  let width =
    (Number.parseFloat(style.paddingLeft) || 0) +
    (Number.parseFloat(style.paddingRight) || 0) +
    (Number.parseFloat(style.borderLeftWidth) || 0) +
    (Number.parseFloat(style.borderRightWidth) || 0);
  for (const part of parts) {
    width +=
      part.dataset.columnLabel === "true"
        ? Math.max(part.scrollWidth, part.getBoundingClientRect().width)
        : part.getBoundingClientRect().width;
  }
  width += gap * Math.max(0, parts.length - 1);
  return Math.ceil(width);
}

/**
 * Natural width of one rendered cell. `MiddleEllipsis` renders an
 * already-truncated string in the DOM, so its full value is restored from
 * `data-full-text` inside a hidden clone; clamped spans are unclamped there.
 * Works on a copy: the live table is never reflowed.
 */
function naturalCellWidth(cell: HTMLElement): number {
  const clone = cell.cloneNode(true) as HTMLElement;
  const unclamp = (element: HTMLElement) => {
    const full = element.dataset.fullText;
    if (full !== undefined) element.textContent = full;
    element.style.width = "auto";
    element.style.minWidth = "0";
    element.style.overflow = "visible";
    element.style.textOverflow = "clip";
    element.style.whiteSpace = "nowrap";
  };
  for (const element of Array.from(
    clone.querySelectorAll<HTMLElement>("[data-full-text], .truncate"),
  )) {
    unclamp(element);
  }
  for (const element of Array.from(clone.querySelectorAll<HTMLElement>(".w-full"))) {
    element.style.width = "auto";
    element.style.flex = "1 1 auto";
  }
  clone.style.width = "max-content";
  clone.style.minWidth = "0";
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;left:-100000px;top:0;visibility:hidden;pointer-events:none;width:max-content;";
  probe.appendChild(clone);
  document.body.appendChild(probe);
  const width = clone.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/** Table columns never exceed this even when a resource name is enormous. */
const MAX_FIT_WIDTH = 600;

/**
 * Clicking a header sorts, double-clicking fits the column. The single click is
 * delayed just enough to see whether a second one arrives; the dedicated sort
 * arrow (and Enter/Space) still sort immediately.
 */
const HEADER_SORT_DELAY_MS = 200;

interface ResourceTableProps {
  rows: KubeObject[];
  columns: ColumnDef[];
  /** Cluster the rows come from; cells use it for on-demand status tooltips. */
  clusterId?: string;
  showNamespace: boolean;
  sort: { key: string; direction: "asc" | "desc" } | null;
  onSort: (key: string) => void;
  selectedRef?: { namespace?: string; name: string } | null;
  onOpen: (object: KubeObject) => void;
  onContextMenu: (object: KubeObject, event: React.MouseEvent) => void;
  /** Opens the same row menu from the leading "…" button. */
  onRowMenu?: (object: KubeObject, event: React.MouseEvent) => void;
  /** Columns frozen to the left edge while the table scrolls horizontally. */
  pinnedKeys?: Set<string>;
  onFilterColumn: (column: ColumnDef, event: React.MouseEvent) => void;
  columnWidths: Record<string, number>;
  onResizeEnd: (key: string, width: number, allWidths?: Record<string, number>) => void;
  onResetColumnWidth: (key: string) => void;
  filterableKeys: Set<string>;
  loading: boolean;
  emptyState?: React.ReactNode;
  selectionMode?: boolean;
  selectedKeys?: Set<string>;
  onToggleRow?: (object: KubeObject, shiftKey?: boolean) => void;
  onSelectRows?: (objects: KubeObject[], selected: boolean) => void;
  onToggleAll?: () => void;
  rowHeight?: number;
  /** Row/header font size in px; the global font scale multiplies it. */
  tableTextSize?: number;
  /** Current global font scale, so the table override keeps the user's setting. */
  fontScale?: number;
  /** Horizontal row/header separators; off = borderless table. */
  borders?: boolean;
  /** Keep both ends of narrow cells (middle ellipsis); off = right-side ellipsis. */
  middleEllipsis?: boolean;
  podMetrics?: Map<string, PodUsage>;
  nodeMetrics?: Map<string, NodeUsage>;
  onSelectNamespace?: (namespace: string) => void;
  onOpenNode?: (name: string) => void;
  onOpenRef?: (target: { kind: string; name: string; namespace?: string; apiVersion?: string }) => void;
  claimPods?: Map<string, string[]>;
  serviceEndpoints?: Map<string, number>;
  warnings?: Map<string, import("./useWarningEvents").WarningEntry>;
  /** Node name → scheduled pod count (Nodes table). */
  nodePodCounts?: Map<string, number>;
  /** Hides the sticky row-actions button (kinds with no applicable actions). */
  hideRowMenu?: boolean;
}

interface TableRowProps {
  object: KubeObject;
  columns: ColumnDef[];
  index: number;
  top: number;
  gridTemplate: string;
  stickyOffsets: Map<string, number>;
  rowHeight: number;
  borders: boolean;
  /** Animate `top` while the list is inserting/removing rows. */
  animateTop?: boolean;
  /** The details drawer points at this row. */
  selected: boolean;
  /** This row's checkbox is ticked. */
  checked: boolean;
  highlighted: boolean;
  /** The object changed on a watch tick; play a short background flash. */
  updated: boolean;
  selectionMode: boolean;
  hideRowMenu?: boolean;
  showNamespace: boolean;
  clusterId?: string;
  podMetrics?: Map<string, PodUsage>;
  nodeMetrics?: Map<string, NodeUsage>;
  claimPods?: Map<string, string[]>;
  serviceEndpoints?: Map<string, number>;
  warnings?: Map<string, import("./useWarningEvents").WarningEntry>;
  nodePodCounts?: Map<string, number>;
  onSelectNamespace?: (namespace: string) => void;
  onOpenNode?: (name: string) => void;
  onOpenRef?: (target: { kind: string; name: string; namespace?: string; apiVersion?: string }) => void;
  onOpen: (object: KubeObject) => void;
  onContextMenu: (object: KubeObject, event: React.MouseEvent) => void;
  onRowMenu?: (object: KubeObject, event: React.MouseEvent) => void;
  onToggleRow?: (object: KubeObject, shiftKey?: boolean) => void;
  setHighlight: (index: number) => void;
}

/**
 * A16: one memoized row. The parent table re-renders on scroll, hover and
 * store writes; without this every re-render re-invoked every visible cell.
 * All callback props handed to rows are stable wrappers (see the `latest`
 * refs inside ResourceTable), so only real data changes re-render a row.
 */
const TableRow = memo(function TableRow({
  object,
  columns,
  index,
  top,
  gridTemplate,
  stickyOffsets,
  rowHeight,
  borders,
  animateTop,
  selected,
  checked,
  highlighted,
  updated,
  selectionMode,
  hideRowMenu,
  showNamespace,
  clusterId,
  podMetrics,
  nodeMetrics,
  claimPods,
  serviceEndpoints,
  warnings,
  nodePodCounts,
  onSelectNamespace,
  onOpenNode,
  onOpenRef,
  onOpen,
  onContextMenu,
  onRowMenu,
  onToggleRow,
  setHighlight,
}: TableRowProps) {
  return (
    <div
      role="row"
      aria-selected={selectionMode ? checked : selected}
      aria-rowindex={index + 2}
      data-index={index}
      data-resource-row="true"
      data-selected={selected || checked ? "true" : undefined}
      data-updated={updated ? "true" : undefined}
      className={cn(
        "group/row absolute left-0 top-0 grid w-full cursor-pointer transition-colors",
        borders && "border-b-subtle",
        animateTop && "transition-[top] duration-150 ease-out motion-reduce:transition-none",
        selected
          ? "selection-strong"
          : checked
            ? "selection"
            : highlighted
              ? "selection selection-ring"
              : "hover:bg-theme-hover/100",
      )}
      style={{
        top,
        height: rowHeight,
        gridTemplateColumns: gridTemplate,
      }}
      onClick={(event) => {
        if (selectionMode && event.shiftKey) {
          event.preventDefault();
          setHighlight(index);
          onToggleRow?.(object, true);
          return;
        }
        setHighlight(index);
        onOpen(object);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setHighlight(index);
        onContextMenu(object, event);
      }}
    >
      {selectionMode ? (
        <div
          role="gridcell"
          className={cn("flex items-center justify-center", borders && "border-r-subtle")}
          onClick={(event) => {
            event.stopPropagation();
            onToggleRow?.(object, event.shiftKey);
          }}
        >
          <input
            type="checkbox"
            checked={checked}
            readOnly
            aria-label={`Select ${object.metadata?.name ?? tr("resource")}`}
            onKeyDown={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              onToggleRow?.(object, event.shiftKey);
            }}
            className="h-3.5 w-3.5 rounded border-theme-border accent-skyhook-500"
          />
        </div>
      ) : null}

      {columns.map((column, cellIndex) => (
        <div
          key={column.key}
          role="gridcell"
          aria-colindex={cellIndex + (selectionMode ? 2 : 1)}
          data-column={column.key}
          style={
            stickyOffsets.has(column.key)
              ? { position: "sticky", left: stickyOffsets.get(column.key), zIndex: 5 }
              : undefined
          }
          className={cn(
            "flex min-w-0 items-center overflow-hidden",
            column.compact ? "px-2" : "px-4",
            cellIndex !== columns.length - 1 && borders && "border-r-subtle",
            column.align === "right" && "justify-end",
            stickyOffsets.has(column.key) && "row-sticky-cell",
          )}
          data-selected={stickyOffsets.has(column.key) && selected ? "true" : undefined}
        >
          <div className="min-w-0 w-full">
            {column.cell(object, {
              clusterId,
              showNamespace,
              podMetrics,
              nodeMetrics,
              onSelectNamespace,
              onOpenNode,
              onOpenRef,
              claimPods,
              serviceEndpoints,
              warnings,
              nodePodCounts,
            })}
          </div>
        </div>
      ))}
      <div
        role="gridcell"
        aria-colindex={columns.length + (selectionMode ? 2 : 1)}
        style={{ position: "sticky", right: 0, zIndex: 6 }}
        className={cn(
          "row-sticky-cell flex items-center justify-center border-l-subtle",
        )}
        data-selected={selected ? "true" : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        {hideRowMenu ? null : (
          <button
            type="button"
            data-row-menu="true"
            aria-label={`Actions for ${object.metadata?.name ?? tr("resource")}`}
            title={tr("Actions")}
            className="row-hover-action rounded p-1 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
            onClick={(event) => {
              event.stopPropagation();
              onRowMenu?.(object, event);
            }}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
});

/**
 * Header select-all. `indeterminate` is a DOM property, not an attribute, so a
 * controlled checkbox needs an effect to reflect a partial selection.
 */
const SelectAllCheckbox = memo(function SelectAllCheckbox({
  checked,
  indeterminate,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={tr("Select all visible rows")}
      title={tr("Select all visible rows")}
      className="h-3.5 w-3.5 rounded border-theme-border accent-skyhook-500"
    />
  );
});

export function ResourceTable({
  rows,
  columns,
  clusterId,
  showNamespace,
  sort,
  onSort,
  selectedRef,
  onOpen,
  onContextMenu,
  onFilterColumn,
  columnWidths,
  onResizeEnd,
  onResetColumnWidth,
  filterableKeys,
  loading,
  emptyState,
  selectionMode = true,
  selectedKeys = EMPTY_SELECTED_KEYS,
  onToggleRow,
  onSelectRows,
  onToggleAll,
  rowHeight = 36,
  borders = true,
  middleEllipsis = false,
  tableTextSize = 14,
  fontScale = 1,
  podMetrics,
  nodeMetrics,
  onSelectNamespace,
  onOpenNode,
  onOpenRef,
  claimPods,
  serviceEndpoints,
  warnings,
  nodePodCounts,
  hideRowMenu,
  onRowMenu,
  pinnedKeys = EMPTY_PINNED,
}: ResourceTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Pending single-click sort; cancelled by a second click/double-click. */
  const headerSortTimer = useRef<number | undefined>(undefined);
  const cancelHeaderSort = useCallback(() => {
    if (headerSortTimer.current !== undefined) {
      window.clearTimeout(headerSortTimer.current);
      headerSortTimer.current = undefined;
    }
  }, []);
  useEffect(() => () => cancelHeaderSort(), [cancelHeaderSort]);
  const scheduleHeaderSort = (key: string) => {
    cancelHeaderSort();
    headerSortTimer.current = window.setTimeout(() => {
      headerSortTimer.current = undefined;
      onSort(key);
    }, HEADER_SORT_DELAY_MS);
  };
  // A local font scale lets the table follow `tableTextSize` without touching
  // the toolbar or other screens. `text-sm`/`text-xs` utilities are declared in
  // terms of `--font-scale`, so they scale along with every cell.
  const tableFontScale = Math.max(0.5, fontScale) * (tableTextSize / 14);
  // The height setting is a minimum, not a hard clip: at a large font scale
  // 14px text in a 36px row would overlap the next line. Grow the row just
  // enough for the current text ramp while keeping the user's density choice.
  const effectiveRowHeight = Math.max(rowHeight, Math.round(tableTextSize * fontScale * 1.45 + 10));
  const [highlight, setHighlight] = useState(-1);
  const [previewWidths, setPreviewWidths] = useState<Record<string, number>>({});
  /** A committed drag preview waiting for `columnWidths` to catch up. */
  const previewCommit = useRef(false);
  // A header double-click fits the column to its header and values; a second
  // one restores the width that was there before (or the column default when
  // it had no saved width).
  const fittedColumns = useRef(new Map<string, { previous: number | null; fitted: number }>());
  // A short `top` transition when the list gains/loses rows, so an inserted
  // resource pushes the others down smoothly instead of teleporting them.
  const [shiftRows, setShiftRows] = useState(false);
  const previousRows = useRef<{ length: number; first: string } | null>(null);

  useEffect(() => {
    const first =
      rows.length > 0
        ? `${rows[0].metadata?.uid ?? `${rows[0].metadata?.namespace ?? ""}/${rows[0].metadata?.name ?? ""}`}`
        : "";
    const previous = previousRows.current;
    previousRows.current = { length: rows.length, first };
    if (!previous) return;
    if (previous.length === rows.length && previous.first === first) return;
    setShiftRows(true);
    const timer = window.setTimeout(() => setShiftRows(false), 200);
    return () => window.clearTimeout(timer);
  }, [rows]);

  // Watch updates change `metadata.resourceVersion`; flash that row briefly so
  // an in-place status change is noticed in a large table. The first render of
  // a row never flashes, and sorting/filtering keeps the same version.
  const [updatedRows, setUpdatedRows] = useState<Map<string, number>>(() => new Map());
  const rowVersions = useRef(new Map<string, string>());
  useEffect(() => {
    const next = new Map<string, string>();
    const changed: string[] = [];
    for (const row of rows) {
      const key = row.metadata?.uid ?? `${row.metadata?.namespace}/${row.metadata?.name}`;
      const version = String(row.metadata?.resourceVersion ?? "");
      next.set(key, version);
      const previous = rowVersions.current.get(key);
      if (previous !== undefined && version && previous !== version) changed.push(key);
    }
    rowVersions.current = next;
    if (changed.length === 0) return;
    const expiresAt = Date.now() + 1200;
    setUpdatedRows((current) => {
      const map = new Map(current);
      for (const key of changed) map.set(key, expiresAt);
      return map;
    });
  }, [rows]);
  useEffect(() => {
    if (updatedRows.size === 0) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setUpdatedRows((current) => {
        const next = new Map([...current].filter(([, at]) => at > now));
        return next.size === current.size ? current : next;
      });
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [updatedRows]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => effectiveRowHeight,
    overscan: 16,
  });

  useEffect(() => {
    setHighlight((value) => (value >= rows.length ? -1 : value));
  }, [rows.length]);

  useEffect(() => {
    setHighlight(-1);
    fittedColumns.current.clear();
  }, [columns]);

  // Keep the drag preview after pointerup until the persisted widths arrive.
  // Clearing it immediately snaps every track back to the old sizes for one
  // settings round-trip, which reads as a stray jump in the wrong direction.
  useEffect(() => {
    const entries = Object.entries(previewWidths);
    if (entries.length === 0) {
      previewCommit.current = false;
      return;
    }
    if (entries.every(([key, width]) => columnWidths[key] === width)) {
      previewCommit.current = false;
      setPreviewWidths({});
      return;
    }
    // The settings write failed or never arrived: do not leave the table
    // pinned to an uncommitted width.
    if (!previewCommit.current) return;
    const timer = window.setTimeout(() => {
      previewCommit.current = false;
      setPreviewWidths({});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [previewWidths, columnWidths]);

  // Closing details (header X, Escape, background click) removes the focused
  // button from the DOM. Return focus to the table instead of letting it fall
  // back to <body>, which would lose the user's place in the grid.
  const detailsOpen = Boolean(selectedRef);
  const previousDetailsOpen = useRef(detailsOpen);
  useEffect(() => {
    if (previousDetailsOpen.current && !detailsOpen) {
      const dialogOpen = document.querySelector('[role="dialog"]');
      if (!dialogOpen) scrollRef.current?.focus();
    }
    previousDetailsOpen.current = detailsOpen;
  }, [detailsOpen]);

  // Layout values are memoized: the row memo compares `gridTemplate` and
  // `stickyOffsets` by identity, so rebuilding them per render would defeat it.
  // Widths are read directly from the two stable maps instead of merging them
  // into a new object every render.
  const resolveWidth = (key: string) => previewWidths[key] ?? columnWidths[key];

  /** Minimal width that fits the column's header and its values. */
  const fitWidth = (column: ColumnDef, header: HTMLElement): number => {
    let width = headerFitWidth(header);
    const cells = scrollRef.current?.querySelectorAll<HTMLElement>(
      `[data-column="${CSS.escape(column.key)}"]`,
    );
    if (cells && cells.length > 0) {
      // Rendered rows carry badges, icons and the copy affordance, so their
      // cloned content is the exact width. Virtualization means off-screen
      // rows are measured through the column's text value instead.
      for (const cell of Array.from(cells)) {
        width = Math.max(width, naturalCellWidth(cell));
      }
      const sample = cells[0];
      const textElement = sample.querySelector<HTMLElement>("[data-full-text], .truncate") ?? sample;
      const textStyle = window.getComputedStyle(textElement);
      const cellStyle = window.getComputedStyle(sample);
      const chrome =
        (Number.parseFloat(cellStyle.paddingLeft) || 0) +
        (Number.parseFloat(cellStyle.paddingRight) || 0) +
        (Number.parseFloat(cellStyle.borderLeftWidth) || 0) +
        (Number.parseFloat(cellStyle.borderRightWidth) || 0) +
        24;
      const context = document.createElement("canvas").getContext("2d");
      if (context && column.value) {
        context.font = `${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize} ${textStyle.fontFamily}`;
        for (const row of rows) {
          const value = column.value(row);
          if (typeof value !== "string" || !value) continue;
          width = Math.max(width, Math.ceil(context.measureText(value).width) + chrome);
        }
      }
    }
    return Math.min(MAX_FIT_WIDTH, Math.max(72, Math.ceil(width)));
  };

  const stickyOffsets = useMemo(() => {
    const offsets = new Map<string, number>();
    let stickyLeft = selectionMode ? 40 : 0;
    for (const column of columns) {
      if (!pinnedKeys.has(column.key)) continue;
      offsets.set(column.key, stickyLeft);
      stickyLeft += (resolveWidth(column.key) ?? (column.flex ? 240 : (column.width ?? 140)));
    }
    return offsets;
  }, [columns, pinnedKeys, selectionMode, columnWidths, previewWidths]);
  const gridTemplate = useMemo(
    () =>
      `${selectionMode ? "40px " : ""}${columns
        .map((column) => formatColumnWidth(column, resolveWidth(column.key)))
        .join(" ")} 36px`,
    [columns, columnWidths, previewWidths, selectionMode],
  );
  const minWidth = useMemo(
    () =>
      (selectionMode ? 40 : 0) +
      36 +
      columns.reduce(
        (sum, column) => sum + ((resolveWidth(column.key) ?? (column.flex ? 240 : (column.width ?? 140)))),
        0,
      ),
    [columns, columnWidths, previewWidths, selectionMode],
  );
  const allSelected = useMemo(
    () =>
      selectedKeys.size > 0 &&
      rows.length > 0 &&
      rows.every((row) => selectedKeys.has(row.metadata?.uid ?? `${row.metadata?.namespace}/${row.metadata?.name}`)),
    [rows, selectedKeys],
  );
  const someSelected = useMemo(
    () =>
      !allSelected &&
      selectedKeys.size > 0 &&
      rows.some((row) => selectedKeys.has(row.metadata?.uid ?? `${row.metadata?.namespace}/${row.metadata?.name}`)),
    [allSelected, rows, selectedKeys],
  );

  // A16: stable wrappers for the inline closures the browser passes in — the
  // row memo would otherwise see new function identities on every render.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const selectedKeysRef = useRef(selectedKeys);
  selectedKeysRef.current = selectedKeys;
  const selectionAnchor = useRef<number | null>(null);
  const tableRowKey = (object: KubeObject) =>
    object.metadata?.uid ?? `${object.metadata?.namespace}/${object.metadata?.name}`;
  useEffect(() => {
    selectionAnchor.current = null;
  }, [columns]);

  const latest = useRef({
    onOpen,
    onContextMenu,
    onRowMenu,
    onToggleRow,
    onSelectRows,
    onSelectNamespace,
    onOpenNode,
    onOpenRef,
  });
  latest.current = {
    onOpen,
    onContextMenu,
    onRowMenu,
    onToggleRow,
    onSelectRows,
    onSelectNamespace,
    onOpenNode,
    onOpenRef,
  };
  const openRow = useCallback((object: KubeObject) => latest.current.onOpen(object), []);
  const contextRow = useCallback(
    (object: KubeObject, event: React.MouseEvent) => latest.current.onContextMenu(object, event),
    [],
  );
  const menuRow = useCallback(
    (object: KubeObject, event: React.MouseEvent) => latest.current.onRowMenu?.(object, event),
    [],
  );
  const toggleRow = useCallback((object: KubeObject, shiftKey = false) => {
    const currentRows = rowsRef.current;
    const key = tableRowKey(object);
    const index = currentRows.findIndex((row) => tableRowKey(row) === key);
    if (shiftKey && selectionAnchor.current !== null && index >= 0) {
      const start = Math.min(selectionAnchor.current, index);
      const end = Math.max(selectionAnchor.current, index);
      const range = currentRows.slice(start, end + 1);
      const select = !selectedKeysRef.current.has(key);
      if (latest.current.onSelectRows) {
        latest.current.onSelectRows(range, select);
      } else {
        for (const row of range) {
          const rowKey = tableRowKey(row);
          if (select !== selectedKeysRef.current.has(rowKey)) latest.current.onToggleRow?.(row);
        }
      }
      return;
    }
    latest.current.onToggleRow?.(object);
    selectionAnchor.current = index;
  }, []);
  const selectNamespace = useCallback(
    (namespace: string) => latest.current.onSelectNamespace?.(namespace),
    [],
  );
  const openNode = useCallback((name: string) => latest.current.onOpenNode?.(name), []);
  const openRef = useCallback(
    (target: { kind: string; name: string; namespace?: string; apiVersion?: string }) =>
      latest.current.onOpenRef?.(target),
    [],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, input, a, [role='columnheader']")) return;
      if (rows.length === 0) return;
      const moveTo = (next: number) => {
        const clamped = Math.max(0, Math.min(rows.length - 1, next));
        setHighlight(clamped);
        virtualizer.scrollToIndex(clamped, { align: "auto" });
        if (event.shiftKey && selectionAnchor.current !== null) {
          const start = Math.min(selectionAnchor.current, clamped);
          const end = Math.max(selectionAnchor.current, clamped);
          latest.current.onSelectRows?.(rows.slice(start, end + 1), true);
        } else {
          selectionAnchor.current = clamped;
        }
      };
      const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? 400) / effectiveRowHeight));
      if (matchesShortcut(event, SHORTCUTS.selectAll)) {
        event.preventDefault();
        onToggleAll?.();
      } else if (event.key === "Home") {
        event.preventDefault();
        moveTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        moveTo(rows.length - 1);
      } else if (event.key === "PageDown") {
        event.preventDefault();
        moveTo((highlight < 0 ? 0 : highlight) + page);
      } else if (event.key === "PageUp") {
        event.preventDefault();
        moveTo((highlight < 0 ? 0 : highlight) - page);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        moveTo((highlight < 0 ? -1 : highlight) + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        moveTo((highlight < 0 ? 1 : highlight) - 1);
      } else if (event.key === " " && highlight >= 0) {
        event.preventDefault();
        const row = rows[highlight];
        if (row) toggleRow(row, event.shiftKey);
      } else if (event.key === "Enter" && highlight >= 0) {
        const row = rows[highlight];
        if (row) onOpen(row);
      } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        if (highlight < 0) return;
        event.preventDefault();
        const row = scrollRef.current?.querySelector<HTMLElement>(`[data-index="${highlight}"]`);
        const menu = row?.querySelector<HTMLButtonElement>("[data-row-menu='true']");
        menu?.click();
      } else if (event.key === "Escape") {
        setHighlight(-1);
      }
    },
    [rows, highlight, onOpen, onToggleAll, effectiveRowHeight, virtualizer, toggleRow],
  );

  return (
    <MiddleEllipsisContext.Provider value={middleEllipsis}>
    <div
      ref={scrollRef}
      data-resource-table="true"
      role="grid"
      aria-label={tr("Resource table")}
      aria-rowcount={rows.length + 1}
      aria-colcount={columns.length + (selectionMode ? 2 : 1)}
      aria-multiselectable={selectionMode || undefined}
      style={{ "--font-scale": String(tableFontScale) } as CSSProperties}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className="relative min-h-0 flex-1 overflow-auto outline-none focus-ring-inset"
    >
      <div style={{ minWidth }}>
        <div
          role="row"
          aria-rowindex={1}
          className={cn(
            "sticky top-0 z-10 grid bg-theme-base",
            borders && "border-b border-theme-border",
          )}
          style={{ gridTemplateColumns: gridTemplate, height: "var(--shell-table-header-height)" }}
        >
          {selectionMode ? (
            <div role="columnheader" aria-colindex={1} className={cn("flex items-center justify-center", borders && "border-r-subtle")}>
              <SelectAllCheckbox
                checked={allSelected}
                indeterminate={someSelected}
                onChange={() => onToggleAll?.()}
              />
            </div>
          ) : null}
          {columns.map((column, index) => {
            const active = sort?.key === column.key;
            const filterable = filterableKeys.has(column.key);
            return (
              <div
                key={column.key}
                role="columnheader"
                data-column-key={column.key}
                aria-sort={
                  column.sortable === false
                    ? undefined
                    : active
                      ? sort?.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                }
                aria-colindex={index + (selectionMode ? 2 : 1)}
                tabIndex={column.sortable === false ? undefined : 0}
                style={
                  stickyOffsets.has(column.key)
                    ? { position: "sticky", left: stickyOffsets.get(column.key), zIndex: 30 }
                    : undefined
                }
                className={cn(
                  "group/th relative flex min-w-0 items-center gap-1 text-[length:var(--type-chrome)] font-medium uppercase tracking-wide text-theme-text-secondary focus-ring-inset",
                  column.compact ? "px-2" : "px-4",
                  stickyOffsets.has(column.key) && "bg-theme-base",
                  index !== columns.length - 1 && borders && "border-r-subtle",
                  column.align === "right" && "justify-end",
                  "select-none",
                )}
                onClick={(event) => {
                  const target = event.target as HTMLElement;
                  // The resize handle, the sort arrow and the filter button own
                  // their own clicks.
                  if (target.closest('[role="separator"], button')) {
                    cancelHeaderSort();
                    return;
                  }
                  if (column.sortable === false) return;
                  // Two clicks = double-click (fit); never sort for the second.
                  if (event.detail > 1) {
                    cancelHeaderSort();
                    return;
                  }
                  scheduleHeaderSort(column.key);
                }}
                onDoubleClick={(event) => {
                  cancelHeaderSort();
                  const header = event.currentTarget;
                  const target = event.target as HTMLElement;
                  // The resize handle, the sort arrow and the filter button own
                  // their double-clicks and clicks.
                  if (target.closest('[role="separator"], button')) return;
                  const previous = fittedColumns.current.get(column.key);
                  // Prefer the persisted width: after the first fit the DOM
                  // width can differ by sub-pixels or when the table is
                  // narrower than the sum of its tracks, which made the
                  // "second double-click restores" check miss for CRDs.
                  const current = columnWidths[column.key] ?? header.getBoundingClientRect().width;
                  // Second double-click on an unchanged fitted column: give
                  // the previous width back (the default when it had none).
                  if (previous && Math.abs(current - previous.fitted) <= 2) {
                    fittedColumns.current.delete(column.key);
                    if (previous.previous === null) onResetColumnWidth(column.key);
                    else onResizeEnd(column.key, previous.previous);
                    return;
                  }
                  const fitted = fitWidth(column, header);
                  fittedColumns.current.set(column.key, {
                    previous: columnWidths[column.key] ?? null,
                    fitted,
                  });
                  onResizeEnd(column.key, fitted);
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget || column.sortable === false) return;
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onSort(column.key);
                }}
                title={tr(column.tooltip ?? column.label)}
              >
                <span data-column-label="true" className="truncate">{tr(column.label)}</span>
                {column.sortable !== false ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={tr("Sort by {column}", { column: tr(column.label) })}
                    title={tr("Sort by {column}", { column: tr(column.label) })}
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded transition-[color,opacity] duration-150 hover:bg-theme-hover hover:text-theme-text-primary focus-ring-inset",
                      active ? "text-accent-text opacity-100" : "text-theme-text-tertiary opacity-0 group-hover/th:opacity-100",
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      cancelHeaderSort();
                      onSort(column.key);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                  >
                    {active ? (
                      sort?.direction === "asc" ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3" />
                    )}
                  </button>
                ) : null}
                {filterable ? (
                  <button
                    type="button"
                    title={tr("Filter by {column}", { column: tr(column.label) })}
                    aria-label={tr("Filter by {column}", { column: tr(column.label) })}
                    className="ml-auto shrink-0 rounded p-0.5 text-theme-text-tertiary opacity-0 transition-opacity hover:bg-theme-hover hover:text-theme-text-primary focus-visible:opacity-100 group-hover/th:opacity-100"
                    onClick={(event) => {
                      event.stopPropagation();
                      cancelHeaderSort();
                      onFilterColumn(column, event);
                    }}
                  >
                    <ListFilter className="h-3 w-3" />
                  </button>
                ) : null}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={tr("Resize {column} column", { column: tr(column.label) })}
                  className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize"
                  title={tr("Drag to resize · double-click to reset")}
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    cancelHeaderSort();
                    fittedColumns.current.delete(column.key);
                    setPreviewWidths((current) => {
                      const next = { ...current };
                      delete next[column.key];
                      return next;
                    });
                    onResetColumnWidth(column.key);
                  }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    cancelHeaderSort();
                    // A manual resize ends the previous "fitted" state: the
                    // next double-click fits again instead of restoring a stale
                    // width from before the drag.
                    fittedColumns.current.delete(column.key);
                    const startX = event.clientX;
                    // Snapshot the *rendered* widths: default tracks such as
                    // the flexible Name column (`minmax(220px, 50%)`) otherwise
                    // snap to 240px on the first drag, which reads as the whole
                    // table jumping — most visible on CRDs with printer columns.
                    const headerRow = (event.currentTarget as HTMLElement).closest('[role="row"]');
                    const snapshot: Record<string, number> = {};
                    for (const element of headerRow?.querySelectorAll<HTMLElement>('[data-column-key]') ?? []) {
                      const key = element.dataset.columnKey;
                      if (key) snapshot[key] = Math.round(element.getBoundingClientRect().width);
                    }
                    for (const entry of columns) {
                      if (snapshot[entry.key] === undefined) {
                        snapshot[entry.key] =
                          columnWidths[entry.key] ?? (entry.flex ? 240 : (entry.width ?? 140));
                      }
                    }
                    const startWidth = snapshot[column.key];
                    let finalWidth = startWidth;
                    let finalWidths = { ...snapshot };
                    let moved = false;
                    let frame: number | null = null;
                    const preview = () => {
                      frame = null;
                      setPreviewWidths(finalWidths);
                    };
                    const onMove = (moveEvent: PointerEvent) => {
                      finalWidth = Math.max(72, Math.round(startWidth + moveEvent.clientX - startX));
                      if (finalWidth === startWidth) return;
                      moved = true;
                      finalWidths = { ...snapshot, [column.key]: finalWidth };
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
                      if (moved) {
                        previewCommit.current = true;
                        onResizeEnd(column.key, finalWidth, finalWidths);
                      } else {
                        setPreviewWidths({});
                      }
                    };
                    setPreviewWidths(snapshot);
                    window.addEventListener("pointermove", onMove);
                    window.addEventListener("pointerup", finish);
                    window.addEventListener("pointercancel", finish);
                  }}
                >
                  <div className="mx-auto h-4 w-px bg-theme-border opacity-0 transition-opacity group-hover/th:opacity-100" />
                </div>
              </div>
            );
          })}
          <div
            role="columnheader"
            aria-colindex={columns.length + (selectionMode ? 2 : 1)}
            className="sticky right-0 z-30 border-l-subtle bg-theme-base"
          >
            <span className="sr-only">Actions</span>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="flex h-64 items-center justify-center">
            {loading ? <LoadingResources /> : emptyState}
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const object = rows[virtualRow.index];
              const key = `${object.metadata?.uid ?? `${object.metadata?.namespace}/${object.metadata?.name}`}`;
              const selected =
                Boolean(selectedRef) &&
                selectedRef?.name === object.metadata?.name &&
                (selectedRef?.namespace ?? object.metadata?.namespace) === object.metadata?.namespace;
              return (
                <TableRow
                  key={key}
                  object={object}
                  columns={columns}
                  index={virtualRow.index}
                  top={virtualRow.start}
                  gridTemplate={gridTemplate}
                  stickyOffsets={stickyOffsets}
                  rowHeight={effectiveRowHeight}
                  borders={borders}
                  // A smooth top transition is a small-list nicety. On a 10k
                  // inventory the watch inserts rows continuously; animating
                  // every absolute row makes neighbouring rows cross while
                  // they move and can look like duplicated names.
                  animateTop={shiftRows && rows.length <= 1000}
                  selected={selected}
                  checked={selectedKeys.has(key)}
                  highlighted={virtualRow.index === highlight}
                  updated={updatedRows.has(key)}
                  selectionMode={selectionMode}
                  hideRowMenu={hideRowMenu}
                  showNamespace={showNamespace}
                  clusterId={clusterId}
                  podMetrics={podMetrics}
                  nodeMetrics={nodeMetrics}
                  claimPods={claimPods}
                  serviceEndpoints={serviceEndpoints}
                  warnings={warnings}
                  nodePodCounts={nodePodCounts}
                  onSelectNamespace={selectNamespace}
                  onOpenNode={openNode}
                  onOpenRef={openRef}
                  onOpen={openRow}
                  onContextMenu={contextRow}
                  onRowMenu={menuRow}
                  onToggleRow={toggleRow}
                  setHighlight={setHighlight}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
    </MiddleEllipsisContext.Provider>
  );
}

