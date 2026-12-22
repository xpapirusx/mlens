import { useDeferredValue, useEffect, useRef, useState } from "react";
import { FileCode, ListTree } from "lucide-react";
import type { ResourceKey } from "@shared/types";
import type { ApiResourceInfo } from "@shared/types";
import { YamlEditor, type YamlEditorHandle } from "../../design-system/components/YamlEditor";
import { InlineError } from "../../design-system/components/EmptyState";
import { Spinner } from "../../design-system/components/Spinner";
import { YamlTab } from "../resource-details/YamlTab";
import { YamlOutline } from "../resource-details/YamlOutline";
import { useCatalogStore } from "../../stores/catalog-store";
import { useSessionStore } from "../../stores/session-store";
import { useResourceObject } from "../resource-details/useDetailsData";
import { api, call, errorText } from "../../lib/api";
import { toast } from "../../design-system/components/Toast";
import { ApplyErrorDialog, type ApplyErrorDetails } from "../../design-system/components/ApplyErrorDialog";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

const BUTTON =
  "rounded-md border border-theme-border bg-theme-elevated px-2 py-0.5 text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-40";
const BUTTON_PRIMARY =
  "rounded-md border border-skyhook-500/50 bg-skyhook-500/15 px-2 py-0.5 text-[length:var(--type-meta)] text-accent-text transition-colors hover:bg-skyhook-500/25 disabled:opacity-40";

// Stable fallback: a selector must not allocate a new array per notification.
const EMPTY_RESOURCES: ApiResourceInfo[] = [];

function documentCount(yaml: string): number {
  if (!yaml.trim()) return 0;
  return yaml
    .split(/^\s*---\s*$/m)
    .filter((chunk) => chunk.trim() && !chunk.trim().startsWith("#"))
    .length;
}

/**
 * The dock's "create resource" surface: a multi-document YAML editor that
 * applies through the same server-side-checked path as the Create dialog, but
 * lives at the bottom next to the terminals so a pasted manifest never blocks
 * the table. Accepts one document or several separated by `---`; an existing
 * kind/name is replaced (PUT) with the pasted document.
 */
export function YamlDockTab({
  clusterId,
  active,
  target,
  startEditing,
  editRequest,
  draftKey,
  initialYaml,
  seed,
  onDirtyChange,
}: {
  clusterId: string;
  active: boolean;
  target?: ResourceKey;
  startEditing?: boolean;
  /** Bumped by the header pencil; enters edit mode without losing the buffer. */
  editRequest?: number;
  /** Unsaved-draft identity for this dock tab (stable while it is open). */
  draftKey?: string;
  /** Guided create → YAML: seed the empty create tab with this manifest. */
  initialYaml?: string;
  /** Bumped when a new seed must replace the current buffer. */
  seed?: number;
  /** Reports unsaved YAML so the dock can confirm before closing the tab. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const data = useResourceObject(clusterId, target ?? null, 0, active);
  const catalogResources = useSessionStore((state) => state.sessions[clusterId]?.resources) ?? EMPTY_RESOURCES;
  const openDetails = useSessionStore((state) => state.openDetails);
  const [yaml, setYaml] = useState(initialYaml ?? "");
  const outlineDefault = useCatalogStore((state) => state.settings?.yamlOutlineOpen ?? false);
  const [outlineOpen, setOutlineOpen] = useState(outlineDefault);
  useEffect(() => {
    setOutlineOpen(outlineDefault);
  }, [outlineDefault]);
  const outlineValue = useDeferredValue(yaml);
  const editorRef = useRef<YamlEditorHandle>(null);
  const [applied, setApplied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<ApplyErrorDetails | null>(null);

  useEffect(() => {
    if (target) return;
    onDirtyChange?.(yaml.trim().length > 0 && !applied);
  }, [target, yaml, applied, onDirtyChange]);

  // Guided create hands its generated manifest to the YAML tab. The seed
  // changes when the same text is sent again, so the buffer is replaced even
  // if the user had edited an earlier attempt.
  useEffect(() => {
    if (target || initialYaml === undefined) return;
    setYaml(initialYaml);
    setApplied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, target]);

  const clearDraft = () => {
    setYaml("");
    setApplied(false);
    setLastRun(null);
    setApplyError(null);
  };

  if (target) {
    if (data.loading && !data.object) {
      return (
        <div className={cn("flex h-full items-center justify-center", !active && "hidden")}>
          <Spinner label="Reading resource YAML…" />
        </div>
      );
    }
    if (data.error) {
      return (
        <div className={cn("p-3", !active && "hidden")}>
          <InlineError
            title={data.notFound ? tr("This resource no longer exists") : tr("Could not load this resource")}
            message={data.notFound ? "It was deleted or replaced while the tab was open." : data.error}
          />
        </div>
      );
    }
    if (!data.object) {
      return (
        <div className={cn("flex h-full items-center justify-center text-xs text-theme-text-tertiary", !active && "hidden")}>
          No object.
        </div>
      );
    }
    return (
      <div className={cn("h-full min-h-0", !active && "hidden")}>
        <YamlTab
          clusterId={clusterId}
          object={data.object}
          startEditing={startEditing}
          editRequest={editRequest}
          draftKey={draftKey}
          onDirtyChange={onDirtyChange}
          onApplied={() => {
            void data.refresh();
            window.dispatchEvent(new CustomEvent("mlens:resources-applied"));
          }}
        />
      </div>
    );
  }

  const apply = async (dryRun: boolean) => {
    if (!yaml.trim()) {
      toast.error("Nothing to apply", "Paste a YAML manifest first.");
      return;
    }
    setApplyError(null);
    setBusy(true);
    try {
      const results = await call(api.resources.apply({ clusterId, yaml, dryRun }));
      if (dryRun) {
        const summary = results.map((entry) => `${entry.kind}/${entry.name}`).join(", ");
        setLastRun(`Dry run OK — ${summary || "documents are valid"}`);
        toast.success("Server dry run succeeded", summary || undefined);
      } else {
        const summary = results.map((entry) => `${entry.kind}/${entry.name} ${entry.action}`).join("\n");
        setLastRun(`Applied ${results.length} object${results.length === 1 ? "" : "s"} — manifest kept`);
        const first = results[0];
        // Open the applied object without hunting for it: resolve its
        // apiVersion through the session's discovery catalog.
        const action = first
          ? {
              label: "Open",
              onClick: () => {
                const match = catalogResources.find((candidate) => candidate.kind === first.kind);
                if (!match) return;
                openDetails(clusterId, {
                  clusterId,
                  apiVersion: match.apiVersion,
                  kind: match.kind,
                  namespace: first.namespace,
                  name: first.name,
                });
              },
            }
          : undefined;
        toast.success(summary || "Applied", undefined, action);
        setApplied(true);
        // Tell any mounted resource tables to refetch — the dock does not know
        // which browser is open, so the list listens for this instead.
        window.dispatchEvent(new CustomEvent("mlens:resources-applied"));
      }
    } catch (error) {
      setLastRun(`${dryRun ? "Dry run" : "Apply"} failed`);
      setApplyError({
        title: dryRun ? "Dry run failed" : "Apply failed",
        message: errorText(error),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("flex h-full min-h-0 flex-col", !active && "hidden")}>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-theme-border bg-theme-base px-2">
        <FileCode className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
        <span className="text-[length:var(--type-meta)] text-theme-text-secondary">Create from YAML</span>
        <span className="hidden truncate text-[length:var(--type-meta)] text-theme-text-tertiary sm:inline">
          one document, or several separated by ---
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className={outlineOpen ? BUTTON_PRIMARY : BUTTON}
            aria-pressed={outlineOpen}
            title={tr("Toggle the YAML outline")}
            onClick={() => setOutlineOpen((current) => !current)}
          >
            <ListTree className="mr-1 inline h-3 w-3" />
            Outline
          </button>
          <button
            type="button"
            className={BUTTON}
            disabled={busy || !yaml}
            onClick={() => {
              if (yaml.trim()) setConfirmClear(true);
              else clearDraft();
            }}
          >
            Clear
          </button>
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void apply(true)}>
            Dry run
          </button>
          <button type="button" className={BUTTON_PRIMARY} disabled={busy} onClick={() => void apply(false)}>
            {busy ? "Applying…" : "Apply"}
          </button>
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
          <YamlEditor
            ref={editorRef}
            value={yaml}
            onChange={(next) => {
              setYaml(next);
              setApplied(false);
            }}
            readOnly={false}
          />
        </div>
      </div>

      <div className="flex h-6 shrink-0 items-center gap-3 border-t border-theme-border bg-theme-base px-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
        <span className="shrink-0">
          {documentCount(yaml)} document{documentCount(yaml) === 1 ? "" : "s"}
        </span>
        <span className="truncate text-theme-text-secondary">
          {lastRun ??
            "Apply creates missing objects and overwrites existing ones after a server-side check."}
        </span>
      </div>

      <ConfirmActionDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          clearDraft();
          setConfirmClear(false);
        }}
        title={tr("Clear the YAML editor?")}
        confirmLabel={tr("Clear")}
        danger
        description={<p>The current manifest will be removed. This cannot be undone.</p>}
      />

      <ApplyErrorDialog error={applyError} onClose={() => setApplyError(null)} />
    </div>
  );
}
