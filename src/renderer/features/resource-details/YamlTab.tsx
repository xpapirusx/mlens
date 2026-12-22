import { useEffect, useDeferredValue, useMemo, useRef, useState } from "react";
import { Check, Copy, FileDiff, ListTree, Pencil, RefreshCw, Replace, Save, Search, Undo2, X } from "lucide-react";
import type { KubeObject } from "@shared/types";
import { YamlEditor, type YamlEditorHandle } from "../../design-system/components/YamlEditor";
import { Button } from "../../design-system/components/Button";
import { api, call, errorText } from "../../lib/api";
import { useCatalogStore } from "../../stores/catalog-store";
import { toast } from "../../design-system/components/Toast";
import { objectYaml } from "../../lib/object-yaml";
import { copyText } from "../../lib/clipboard";
import { ApplyErrorDialog, type ApplyErrorDetails } from "../../design-system/components/ApplyErrorDialog";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { YamlDraftDiffDialog } from "./YamlDraftDiffDialog";
import { YamlOutline } from "./YamlOutline";
import { clearYamlDraft, readYamlDraft, writeYamlDraft } from "../../lib/yaml-drafts";
import { cn } from "../../lib/cn";
import { SHORTCUTS, shortcutText } from "../../lib/shortcuts";
import { tr } from "../../lib/i18n";

export function YamlTab({
  clusterId,
  object,
  onApplied,
  startEditing,
  onEditingStarted,
  editRequest,
  draftKey,
  onDirtyChange,
}: {
  clusterId: string;
  object: KubeObject;
  onApplied: () => void;
  /** Header pencil: open the YAML tab already in edit mode. */
  startEditing?: boolean;
  onEditingStarted?: () => void;
  /** Incremented by the dock pencil; re-enters edit mode without a remount. */
  editRequest?: number;
  /**
   * Surface identity for the unsaved draft. A remount (inner tab switch,
   * resource switch, dock tab reopen) restores the buffer from here instead of
   * starting from the freshly fetched object.
   */
  draftKey?: string;
  /** Reports unsaved edits so the dock can ask before closing the tab. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // The YAML tab hides the fields the API server owns by default: they are
  // never worth reading and make every other field harder to find. Applying a
  // stripped document is safe — main re-reads the live object and reuses its
  // resourceVersion.
  const [ignoreServerMetadata, setIgnoreServerMetadata] = useState(() =>
    draftKey ? (readYamlDraft(draftKey)?.ignoreServerMetadata ?? true) : true,
  );
  const source = useMemo(
    () => objectYaml(object, { ignoreServerMetadata }),
    [object, ignoreServerMetadata],
  );
  const [initialDraft] = useState(() => (draftKey ? readYamlDraft(draftKey) : undefined));
  const [value, setValue] = useState(initialDraft?.value ?? source);
  const [baseline, setBaseline] = useState(initialDraft?.baseline ?? source);
  const [editing, setEditing] = useState(initialDraft?.editing ?? Boolean(startEditing));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [applyError, setApplyError] = useState<ApplyErrorDetails | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const outlineDefault = useCatalogStore((state) => state.settings?.yamlOutlineOpen ?? false);
  const [outlineOpen, setOutlineOpen] = useState(outlineDefault);
  useEffect(() => {
    setOutlineOpen(outlineDefault);
  }, [outlineDefault]);
  const editorRef = useRef<YamlEditorHandle>(null);
  const outlineValue = useDeferredValue(value);
  const draftState = useRef({ value, baseline, editing, ignoreServerMetadata });
  draftState.current = { value, baseline, editing, ignoreServerMetadata };
  const dirty = editing && value.trimEnd() !== baseline.trimEnd();

  useEffect(() => {
    if (!editing) setValue(source);
  }, [source, editing]);

  // While the tab is read-only, the baseline follows the live object. Once the
  // user enters edit mode it stays put, so a 15s poll cannot make the buffer
  // look dirty (or the close guard prompt) without an actual edit.
  useEffect(() => {
    if (!editing) setBaseline(source);
  }, [source, editing]);

  useEffect(() => {
    if (!startEditing) return;
    setEditing(true);
    onEditingStarted?.();
  }, [startEditing, onEditingStarted]);

  useEffect(() => {
    if (!editRequest) return;
    setEditing(true);
  }, [editRequest]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Keep the unsaved buffer outside the component. Switching the inner details
  // tab or another resource unmounts this editor; without the draft the next
  // mount starts from the freshly fetched object and the edits disappear.
  // Writing is debounced so a large manifest does not hit storage on every
  // keystroke; the cleanup below flushes the latest buffer on unmount.
  useEffect(() => {
    if (!draftKey) return;
    const timer = window.setTimeout(() => {
      writeYamlDraft(draftKey, draftState.current);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, value, baseline, editing, ignoreServerMetadata]);

  useEffect(() => {
    if (!draftKey) return;
    return () => writeYamlDraft(draftKey, draftState.current);
  }, [draftKey]);

  /** Leaving edit mode for good: the next open starts from the live object. */
  const dropDraft = () => {
    if (draftKey) clearYamlDraft(draftKey);
  };

  const apply = async (dryRun: boolean) => {
    setApplyError(null);
    setBusy(true);
    try {
      const result = await call(api.resources.apply({ clusterId, yaml: value, dryRun }));
      toast.success(
        dryRun ? "Server dry run succeeded" : `Applied ${result.map((entry) => `${entry.kind}/${entry.name}`).join(", ")}`,
      );
      if (!dryRun) {
        setEditing(false);
        setDiffOpen(false);
        dropDraft();
        onApplied();
      }
    } catch (error) {
      setApplyError({
        title: dryRun ? "Dry run failed" : "Apply failed",
        message: errorText(error),
      });
    } finally {
      setBusy(false);
    }
  };

  const reloadBaseline = async () => {
    try {
      const live = await call(
        api.resources.get({
          clusterId,
          apiVersion: object.apiVersion,
          kind: object.kind,
          namespace: object.metadata.namespace,
          name: object.metadata.name,
        }),
      );
      setBaseline(objectYaml(live, { ignoreServerMetadata }));
      toast.success("Baseline reloaded", "The draft is compared against the current server object.");
    } catch (error) {
      toast.error("Could not reload the baseline", errorText(error));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-theme-border bg-theme-base px-2 py-1">
        <span className="max-w-[45%] truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {object.apiVersion}/{object.kind}
        </span>
        <label
          className={cn(
            "flex min-w-0 items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary",
            editing ? "cursor-not-allowed opacity-50" : "cursor-pointer",
          )}
          title={
            editing
              ? tr("Finish editing to change the YAML view")
              : tr("Hide server-managed metadata: uid, resourceVersion, generation, creationTimestamp, managedFields, selfLink")
          }
        >
          <input
            type="checkbox"
            checked={ignoreServerMetadata}
            disabled={editing}
            onChange={(event) => setIgnoreServerMetadata(event.target.checked)}
            className="h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
          />
          <span className="truncate">{tr("Ignore server metadata")}</span>
        </label>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <Button
            size="xs"
            variant="ghost"
            title={`Find in YAML (${shortcutText(SHORTCUTS.search)} · regex toggle inside)`}
            onClick={() => editorRef.current?.openFind()}
          >
            <Search className="h-3 w-3" />
            {tr("Find")}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            title={editing ? tr("Find and replace in YAML") : tr("Switch to Edit to replace text")}
            onClick={() => {
              if (!editing) {
                setEditing(true);
                // Monaco mounts the editor for the new value first; open the
                // widget on the next frame so it belongs to the editable buffer.
                window.setTimeout(() => editorRef.current?.openReplace(), 120);
                return;
              }
              editorRef.current?.openReplace();
            }}
          >
            <Replace className="h-3 w-3" />
            {tr("Replace")}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            title={tr("Toggle the YAML outline")}
            aria-pressed={outlineOpen}
            className={outlineOpen ? "text-accent-text" : undefined}
            onClick={() => setOutlineOpen((current) => !current)}
          >
            <ListTree className="h-3 w-3" />
            {tr("Outline")}
          </Button>

          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              copyText(value);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="h-3 w-3 text-status-success" /> : <Copy className="h-3 w-3" />}
            {tr("Copy")}
          </Button>
          {editing ? (
            <>
              <Button
                size="xs"
                variant="ghost"
                title={tr("Diff the draft against the baseline (and compare with the server inside)")}
                onClick={() => setDiffOpen(true)}
              >
                <FileDiff className="h-3 w-3" />
                {tr("Diff")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                title={tr("Replace the draft with the baseline")}
                disabled={!dirty}
                onClick={() => setValue(baseline)}
              >
                <Undo2 className="h-3 w-3" />
                {tr("Revert")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                title={tr("Reload the baseline from the server (the draft is kept)")}
                onClick={() => void reloadBaseline()}
              >
                <RefreshCw className="h-3 w-3" />
                {tr("Reload baseline")}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => void apply(true)} disabled={busy}>
                <RefreshCw className="h-3 w-3" />
                {tr("Dry run")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (dirty) {
                    setConfirmCancel(true);
                    return;
                  }
                  setValue(source);
                  setEditing(false);
                  setDiffOpen(false);
                  dropDraft();
                }}
              >
                <X className="h-3 w-3" />
                {tr("Cancel")}
              </Button>
              <Button size="xs" variant="primary" onClick={() => void apply(false)} disabled={busy}>
                <Save className="h-3 w-3" />
                {busy ? "Applying…" : "Apply"}
              </Button>
            </>
          ) : (
            <Button
              size="xs"
              variant="secondary"
              onClick={() => setEditing(true)}
            >
              <Pencil className="h-3 w-3" />
              {tr("Edit")}
            </Button>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {outlineOpen ? (
          <YamlOutline
            value={outlineValue}
            onSelect={(line) => editorRef.current?.revealLine(line)}
          />
        ) : null}
        <div className="min-h-0 min-w-0 flex-1">
          <YamlEditor ref={editorRef} value={value} onChange={setValue} readOnly={!editing} />
        </div>
      </div>

      <YamlDraftDiffDialog
        open={diffOpen}
        onClose={() => setDiffOpen(false)}
        baseline={baseline}
        draft={value}
        onReloadBaseline={reloadBaseline}
        onRevert={() => setValue(baseline)}
      />

      <ConfirmActionDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => {
          setValue(source);
          setEditing(false);
          setConfirmCancel(false);
          setDiffOpen(false);
          dropDraft();
        }}
        title={tr("Discard YAML changes?")}
        confirmLabel={tr("Discard changes")}
        danger
        description={<p>Your unsaved edits will be discarded and the editor returns to the live object.</p>}
      />

      <ApplyErrorDialog error={applyError} onClose={() => setApplyError(null)} />
    </div>
  );
}
