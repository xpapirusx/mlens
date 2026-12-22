import { memo, useEffect, useRef, useState } from "react";
import { editorLayout, useSessionStore, type EditorPaneState, type EditorState } from "../../stores/session-store";
import { cn } from "../../lib/cn";
import { EditorPane } from "./EditorPane";
import { tr } from "../../lib/i18n";

const DEFAULT_WIDTH = 560;
/** Keep at least this much of the resource table visible while resizing. */
const MIN_TABLE_WIDTH = 240;
/** Radar's drawer enters from the right in 200ms; dismissing slides down. */
const EDITOR_ENTER_MS = 150;
const EDITOR_LEAVE_DOWN_MS = 150;

/**
 * VS Code-like editor area: a resizable card OVER the resource table, starting
 * under the table toolbar (Create / Search / live status). It overlays the
 * table rather than shrinking it, so resizing never reflows the table/toolbar/
 * footer. It hosts one to four panes (2×2 grid); each pane keeps its own tabs,
 * active resource and history. The area can be expanded over the table,
 * minimized to the details pill and split right/down.
 */
export const EditorArea = memo(function EditorArea({
  clusterId,
  active,
  expanded,
  classic,
  onToggleExpanded,
}: {
  clusterId: string;
  active: boolean;
  expanded: boolean;
  /** Classic mode puts the resource tabs in a top strip; hide pane tabs and fold upward. */
  classic: boolean;
  onToggleExpanded: () => void;
}) {
  const editor = useSessionStore((state) => state.sessions[clusterId]?.editor ?? null);
  const setEditorWidth = useSessionStore((state) => state.setEditorWidth);
  const setEditorSplit = useSessionStore((state) => state.setEditorSplit);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidthState] = useState(editor?.width ?? DEFAULT_WIDTH);
  const widthRef = useRef(width);
  const [resizing, setResizing] = useState(false);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  // Freelens' drawer uses a 100ms slide-right. The area is mounted beside the
  // table, so opening the first tab slides it in from the right and closing
  // the last one slides it back out instead of popping.
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [folding, setFolding] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [fall, setFall] = useState<"right" | "down">("right");
  const wasMinimized = useRef(false);
  const lastContent = useRef<{ editor: EditorState; panes: EditorPaneState[] } | null>(null);

  const [columnSplit, setColumnSplitState] = useState(editor?.columnSplit ?? 0.5);
  const [rowSplit, setRowSplitState] = useState(editor?.rowSplit ?? 0.5);
  const columnRef = useRef(columnSplit);
  const rowRef = useRef(rowSplit);
  const [splitDrag, setSplitDrag] = useState<"column" | "row" | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);

  const applyWidth = (value: number) => {
    // The row is the editor's flex parent; grow until the table keeps a
    // readable strip, and never past the row itself.
    const rowWidth = rootRef.current?.parentElement?.clientWidth ?? window.innerWidth;
    const max = Math.max(420, rowWidth - MIN_TABLE_WIDTH);
    const next = Math.min(Math.max(320, Math.round(value)), max);
    widthRef.current = next;
    setWidthState(next);
  };

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      if (!drag.current) return;
      applyWidth(drag.current.startWidth + (drag.current.startX - event.clientX));
    };
    const onUp = () => {
      setResizing(false);
      drag.current = null;
      setEditorWidth(clusterId, widthRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [resizing, clusterId, setEditorWidth]);

  useEffect(() => {
    if (!splitDrag) return;
    const onMove = (event: PointerEvent) => {
      const rect = gridRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (splitDrag === "column") {
        const next = Math.min(0.8, Math.max(0.2, (event.clientX - rect.left) / rect.width));
        columnRef.current = next;
        setColumnSplitState(next);
      } else {
        const next = Math.min(0.8, Math.max(0.2, (event.clientY - rect.top) / rect.height));
        rowRef.current = next;
        setRowSplitState(next);
      }
    };
    const onUp = () => {
      setSplitDrag(null);
      setEditorSplit(clusterId, { columnSplit: columnRef.current, rowSplit: rowRef.current });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [splitDrag, clusterId, setEditorSplit]);

  const panes = editor?.panes.filter((pane) => pane.tabs.length > 0) ?? [];
  const hasContent = Boolean(editor) && !editor.minimized && panes.length > 0;
  if (editor && hasContent) lastContent.current = { editor, panes };
  const displayed = hasContent && editor ? { editor, panes } : lastContent.current;

  useEffect(() => {
    // Classic has the tabs in a top strip; switching resources must not replay
    // the drawer/fold animation. Mount/unmount the details instantly and leave
    // the animation to Modern only.
    if (classic) {
      setFolding(false);
      setRestoring(false);
      wasMinimized.current = Boolean(editor?.minimized);
      setMounted(hasContent);
      setShown(hasContent);
      return;
    }
    if (hasContent) {
      const restoredFromTray = wasMinimized.current;
      wasMinimized.current = false;
      setFolding(false);
      setRestoring(restoredFromTray);
      setMounted(true);
      if (restoredFromTray) {
        // The tray is below; unfold upward from its bottom edge. No slide from
        // the right and no fade — the blind reveals the existing tabs.
        setShown(true);
        return;
      }
      // First tab: Radar's slide from the right.
      setFall("right");
      const frame = window.requestAnimationFrame(() => setShown(true));
      const fallback = window.setTimeout(() => setShown(true), 30);
      return () => {
        window.cancelAnimationFrame(frame);
        window.clearTimeout(fallback);
      };
    }
    const minimized = Boolean(editor?.minimized);
    wasMinimized.current = minimized;
    setRestoring(false);
    if (minimized) {
      // Fold the panel top-to-bottom into the minimized tray.
      setFolding(true);
      setShown(true);
    } else {
      // Closing the last tab has no tray to fold into: dismiss downward.
      setFolding(false);
      setFall("down");
      setShown(false);
    }
    const timer = window.setTimeout(() => setMounted(false), EDITOR_LEAVE_DOWN_MS);
    return () => window.clearTimeout(timer);
  }, [hasContent, editor?.minimized, classic]);

  if (!editor || !mounted || !displayed) return null;

  const layout = editorLayout(displayed.panes);
  // Freeze the whole pane (including the active resource) during the leave.
  // The EditorPane/ResourceDetails tree is keyed by pane id and stays mounted,
  // so the same ref does not remount or refetch while it folds/slides away.
  const renderPanes = displayed.panes;

  return (
    <div
      ref={rootRef}
      data-editor-area="true"
      aria-hidden={!hasContent || undefined}
      className={cn(
        "flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden border-l border-theme-border bg-theme-surface shadow-drawer",
        // Classic switches instantly; only Modern keeps the drawer/fold motion.
        !classic && "transition-[transform,opacity] will-change-transform motion-reduce:transition-none",
        !classic && folding && "editor-fold-down",
        !classic && restoring && "editor-fold-up",
        shown
          ? "translate-x-0 translate-y-0 opacity-100"
          : fall === "down"
            ? "translate-y-full opacity-0"
            : "translate-x-full opacity-0",
        (!shown || folding) && "pointer-events-none",
        // Always overlay the resource table instead of shrinking it: resizing
        // the card must never reflow the table toolbar or footer ("loaded … /
        // live watch") underneath.
        "absolute inset-y-0 right-0 z-30",
        resizing && "select-none",
      )}
      style={{
        width: expanded ? "100%" : width,
        transitionDuration: classic
          ? "0ms"
          : resizing
            ? "0ms"
            : shown
              ? `${EDITOR_ENTER_MS}ms`
              : `${EDITOR_LEAVE_DOWN_MS}ms`,
        transitionTimingFunction: shown ? "ease-out" : "ease-in",
      }}
      aria-label={tr("Resource editor")}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        title={tr("Resize the editor area")}
        className={cn(
          "absolute inset-y-0 left-0 z-30 w-1.5 cursor-col-resize hover:bg-skyhook-500/50",
          resizing && "bg-skyhook-500/50",
          expanded && "hidden",
        )}
        onPointerDown={(event) => {
          event.preventDefault();
          drag.current = { startX: event.clientX, startWidth: widthRef.current };
          setResizing(true);
        }}
      />
      <div
        ref={gridRef}
        className="relative grid min-h-0 flex-1 gap-px overflow-hidden bg-theme-border"
        style={{
          gridTemplateColumns:
            layout.columns === 2
              ? `minmax(0, ${columnSplit}fr) minmax(0, ${1 - columnSplit}fr)`
              : "minmax(0, 1fr)",
          gridTemplateRows:
            layout.rows === 2
              ? `minmax(0, ${rowSplit}fr) minmax(0, ${1 - rowSplit}fr)`
              : "minmax(0, 1fr)",
        }}
      >
        {renderPanes.map((pane) => (
          <div
            key={pane.id}
            className="flex min-h-0 min-w-0"
            style={{
              gridColumn: (pane.slot % 2) + 1,
              gridRow: Math.floor(pane.slot / 2) + 1,
            }}
          >
            <EditorPane
              clusterId={clusterId}
              pane={pane}
              active={active}
              focused={editor.activePaneId === pane.id && panes.length > 1}
              expanded={expanded}
              showTabs={!classic}
              foldUp={classic}
              onToggleExpanded={onToggleExpanded}
            />
          </div>
        ))}
        {layout.columns === 2 ? (
          <div
            role="separator"
            aria-orientation="vertical"
            className={cn(
              "absolute inset-y-0 z-20 w-1.5 -translate-x-1/2 cursor-col-resize hover:bg-skyhook-500/40",
              splitDrag === "column" && "bg-skyhook-500/40",
            )}
            style={{ left: `${columnSplit * 100}%` }}
            onPointerDown={(event) => {
              event.preventDefault();
              setSplitDrag("column");
            }}
          />
        ) : null}
        {layout.rows === 2 ? (
          <div
            role="separator"
            aria-orientation="horizontal"
            className={cn(
              "absolute inset-x-0 z-20 h-1.5 -translate-y-1/2 cursor-row-resize hover:bg-skyhook-500/40",
              splitDrag === "row" && "bg-skyhook-500/40",
            )}
            style={{ top: `${rowSplit * 100}%` }}
            onPointerDown={(event) => {
              event.preventDefault();
              setSplitDrag("row");
            }}
          />
        ) : null}
      </div>
    </div>
  );
});

