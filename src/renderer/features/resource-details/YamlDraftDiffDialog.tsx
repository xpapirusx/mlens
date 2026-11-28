import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw, Undo2 } from "lucide-react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { YamlDiffEditor } from "../../design-system/components/YamlDiffEditor";

/**
 * Draft-vs-baseline diff for the YAML editor. The baseline is the object as it
 * was loaded when editing started; "Reload baseline" fetches the current server
 * object and diffs the draft against that. Revert replaces the draft with the
 * baseline (the editor keeps its own undo history while it stays mounted).
 */
export function YamlDraftDiffDialog({
  open,
  onClose,
  baseline,
  draft,
  onReloadBaseline,
  onRevert,
}: {
  open: boolean;
  onClose: () => void;
  baseline: string;
  draft: string;
  onReloadBaseline: () => Promise<void> | void;
  onRevert: () => void;
}) {
  const [stats, setStats] = useState<{ added: number; removed: number } | null>(null);
  const [reloading, setReloading] = useState(false);
  const [width, setWidth] = useState(() => Math.min(1180, window.innerWidth - 48));
  const [height, setHeight] = useState(() => Math.max(360, window.innerHeight - 240));

  useEffect(() => {
    if (!open) return;
    setWidth((value) => Math.min(value, window.innerWidth - 48));
    setHeight((value) => Math.min(value, window.innerHeight - 176));
    setStats(null);
  }, [open]);

  const reload = async () => {
    setReloading(true);
    try {
      await onReloadBaseline();
    } finally {
      setReloading(false);
    }
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = width;
    const startHeight = height;
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(Math.min(Math.max(640, startWidth + moveEvent.clientX - startX), window.innerWidth - 48));
      setHeight(Math.min(Math.max(320, startHeight + moveEvent.clientY - startY), window.innerHeight - 176));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const changed = stats ? stats.added + stats.removed : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={width}
      title="Diff draft vs baseline"
      subtitle={
        stats
          ? changed === 0
            ? "No changes against the baseline."
            : `${stats.added} line${stats.added === 1 ? "" : "s"} added, ${stats.removed} removed (${changed} changed).`
          : "The baseline is the object as it was loaded when editing started."
      }
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="relative flex min-h-[320px] min-w-0 flex-col gap-2" style={{ height }}>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
            Left: baseline · Right: draft
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              size="xs"
              variant="ghost"
              title="Fetch the current server object and compare the draft against it"
              onClick={() => void reload()}
              disabled={reloading}
            >
              {reloading ? (
                <LoaderCircle className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              Compare with server
            </Button>
            <Button
              size="xs"
              variant="ghost"
              title="Replace the draft with the baseline"
              onClick={onRevert}
              disabled={changed === 0}
            >
              <Undo2 className="h-3 w-3" />
              Revert
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-theme-border">
          <YamlDiffEditor
            original={baseline}
            modified={draft}
            onStats={setStats}
          />
        </div>

        <div
          role="separator"
          aria-label="Resize YAML diff"
          title="Drag to resize"
          onPointerDown={startResize}
          className="absolute bottom-1 right-1 z-10 h-4 w-4 cursor-nwse-resize touch-none rounded-sm border-b-2 border-r-2 border-theme-text-disabled/70"
        />
      </div>
    </Modal>
  );
}
