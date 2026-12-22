import { useEffect, useMemo, useState } from "react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { useCatalogStore } from "../../stores/catalog-store";
import { toast } from "../../design-system/components/Toast";
import { formatPresetText, parsePresetText } from "../../lib/preset-parse";
import { tr } from "../../lib/i18n";

/**
 * Editor for one saved preset list behind the selection bar's Labels/Annotate
 * actions. Accepts the compact `key=value` form and pasted YAML blocks, then
 * persists the parsed entries in settings.
 */
export function PresetDialog({
  open,
  onClose,
  field,
}: {
  open: boolean;
  onClose: () => void;
  field: "labels" | "annotations";
}) {
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const settingKey = field === "labels" ? "labelPresets" : "annotationPresets";
  const noun = field === "labels" ? tr("label") : tr("annotation");
  const parsed = useMemo(() => parsePresetText(text, field), [text, field]);
  const canSave = parsed.entries.length > 0 || text.trim().length === 0;

  useEffect(() => {
    if (!open) return;
    const presets = (settings?.[settingKey] ?? {}) as Record<string, string>;
    setText(formatPresetText(presets));
    // Deliberately keyed on `open`: the list is a snapshot, so typing is not
    // clobbered by a settings refresh arriving while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = async () => {
    const presets = Object.fromEntries(parsed.entries);
    setBusy(true);
    try {
      await updateSettings({ [settingKey]: presets } as never);
      const count = Object.keys(presets).length;
      toast.success(`${field === "labels" ? "Labels" : "Annotations"} saved`, `${count} ${noun}${count === 1 ? "" : "s"}`);
      onClose();
    } catch {
      // updateSettings already toasts the failure.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={760}
      title={field === "labels" ? tr("Saved labels") : tr("Saved annotations")}
      subtitle={
        field === "labels"
          ? tr("Offered by the Labels action. Paste key=value lines or a YAML block with labels: — both are accepted.")
          : tr("Offered by the Annotate action. Paste key=value lines or a YAML block with annotations: — both are accepted.")
      }
      footer={
        <>
          <span className="mr-auto text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("{count} {kind} parsed", { count: parsed.entries.length, kind: noun })}
            {parsed.ignored > 0
              ? ` · ${tr("{count} lines ignored", { count: parsed.ignored })}`
              : ""}
          </span>
          <Button variant="ghost" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy || !canSave}>
            {busy
              ? tr("Saving…")
              : parsed.entries.length === 0
                ? tr("Save (clear list)")
                : tr("Save {count}", { count: parsed.entries.length })}
          </Button>
        </>
      }
    >
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        spellCheck={false}
        placeholder={
          field === "labels"
            ? tr("team=platform env=staging # or paste YAML: labels: team: platform env: staging")
            : tr("iReallyWantDeleteThis=true # or paste YAML: annotations: iReallyWantDeleteThis: 'true' cluster.x-k8s.io/delete-machine: 'true'")
        }
        className="h-72 w-full resize-y rounded-lg border border-theme-border bg-theme-elevated p-2 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary outline-none focus:border-skyhook-500/60"
      />
      <p className="mt-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
        {tr("Saved in mLens settings, not on the cluster. Applying writes a merge patch to each selected resource.")}
      </p>
      {!canSave ? (
        <p className="mt-1 text-[length:var(--type-meta)] text-status-warning">
          {tr("No valid entries found. Use")}{" "}
          <span className="font-mono">{tr("key=value")}</span> {tr("or a YAML")}{" "}
          <span className="font-mono">{field}:</span> {tr("block.")}
        </p>
      ) : parsed.entries.length > 0 ? (
        <div className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-theme-border bg-theme-base">
          {parsed.entries.map(([key, value]) => (
            <div
              key={key}
              className="flex items-baseline gap-2 border-b border-theme-border px-2.5 py-1.5 last:border-b-0"
            >
              <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                {key}
              </span>
              <span className="max-w-[45%] shrink-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {value || '""'}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Modal>
  );
}
