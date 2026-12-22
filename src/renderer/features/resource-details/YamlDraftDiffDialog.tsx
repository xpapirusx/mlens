import { useEffect, useMemo, useState } from "react";
import { List, LoaderCircle, RefreshCw, Rows3, Undo2 } from "lucide-react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { YamlDiffEditor } from "../../design-system/components/YamlDiffEditor";
import { splitYamlDocuments, yamlDocumentLabel } from "../../lib/yaml-documents";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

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

  // Progressive rendering for large multi-document manifests: render a
  // document list and only mount Monaco for the selected document. Small or
  // single-document YAML keeps the familiar full diff.
  const baselineDocs = useMemo(() => splitYamlDocuments(baseline), [baseline]);
  const draftDocs = useMemo(() => splitYamlDocuments(draft), [draft]);
  const documentCount = Math.max(baselineDocs.length, draftDocs.length);
  const progressive =
    documentCount > 2 && baseline.length + draft.length > 80_000;
  const changedDocs = useMemo(
    () =>
      Array.from({ length: documentCount }, (_, index) => baselineDocs[index]?.text !== draftDocs[index]?.text),
    [baselineDocs, draftDocs, documentCount],
  );
  const [selectedDoc, setSelectedDoc] = useState(0);
  const [fullDiff, setFullDiff] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWidth((value) => Math.min(value, window.innerWidth - 48));
    setHeight((value) => Math.min(value, window.innerHeight - 176));
    setStats(null);
    setFullDiff(false);
    const firstChanged = changedDocs.findIndex(Boolean);
    setSelectedDoc(firstChanged >= 0 ? firstChanged : 0);
  }, [open, changedDocs]);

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
  const changedCount = changedDocs.filter(Boolean).length;
  const selectedBaseline = baselineDocs[selectedDoc]?.text ?? "";
  const selectedDraft = draftDocs[selectedDoc]?.text ?? "";
  const selectedMeta = baselineDocs[selectedDoc] ?? draftDocs[selectedDoc];

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={width}
      title={tr("Diff draft vs baseline")}
      subtitle={
        progressive && !fullDiff
          ? `${changedCount} of ${documentCount} document${documentCount === 1 ? "" : "s"} changed · showing ${
              selectedMeta ? yamlDocumentLabel(selectedMeta, selectedDoc) : `document ${selectedDoc + 1}`
            }.`
          : stats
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
          <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Left: baseline · Right: draft")}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            {progressive ? (
              <Button
                size="xs"
                variant="ghost"
                title={fullDiff ? tr("Show one document at a time") : tr("Render the complete diff")}
                onClick={() => {
                  setFullDiff((current) => !current);
                  setStats(null);
                }}
              >
                {fullDiff ? <List className="h-3 w-3" /> : <Rows3 className="h-3 w-3" />}
                {fullDiff ? "Documents" : "Full diff"}
              </Button>
            ) : null}
            <Button
              size="xs"
              variant="ghost"
              title={tr("Fetch the current server object and compare the draft against it")}
              onClick={() => void reload()}
              disabled={reloading}
            >
              {reloading ? (
                <LoaderCircle className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              {tr("Compare with server")}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              title={tr("Replace the draft with the baseline")}
              onClick={onRevert}
              disabled={changed === 0}
            >
              <Undo2 className="h-3 w-3" />
              {tr("Revert")}
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-theme-border">
          {progressive && !fullDiff ? (
            <div className="flex h-full min-h-0">
              <aside className="flex w-56 shrink-0 flex-col border-r border-theme-border bg-theme-base">
                <div className="border-b border-theme-border px-2 py-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
                  {tr("Documents ·")} {documentCount}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-1">
                  {Array.from({ length: documentCount }, (_, index) => {
                    const meta = baselineDocs[index] ?? draftDocs[index];
                    const differs = changedDocs[index];
                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => {
                          setSelectedDoc(index);
                          setStats(null);
                        }}
                        className={cn(
                          "flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[length:var(--type-meta)] transition-colors",
                          selectedDoc === index
                            ? "selection selection-text"
                            : "text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            differs ? "bg-status-warning" : "bg-theme-text-disabled/50",
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {meta ? yamlDocumentLabel(meta, index) : `Document ${index + 1}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </aside>
              <div className="min-w-0 flex-1">
                <YamlDiffEditor
                  key={selectedDoc}
                  original={selectedBaseline}
                  modified={selectedDraft}
                  onStats={setStats}
                />
              </div>
            </div>
          ) : (
            <YamlDiffEditor original={baseline} modified={draft} onStats={setStats} />
          )}
        </div>

        <div
          role="separator"
          aria-label={tr("Resize YAML diff")}
          title={tr("Drag to resize")}
          onPointerDown={startResize}
          className="absolute bottom-1 right-1 z-10 h-4 w-4 cursor-nwse-resize touch-none rounded-sm border-b-2 border-r-2 border-theme-text-disabled/70"
        />
      </div>
    </Modal>
  );
}
