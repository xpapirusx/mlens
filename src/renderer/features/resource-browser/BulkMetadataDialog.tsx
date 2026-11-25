import { useEffect, useMemo, useState } from "react";
import { Check, Search, Tags } from "lucide-react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";

/**
 * Apply several saved labels/annotations to selected resources. Checkboxes
 * choose the keys; every chosen key goes into a single merge patch per
 * resource, so unrelated metadata stays untouched.
 */
export function BulkMetadataDialog({
  open,
  onClose,
  field,
  presets,
  targetCount,
  kind,
  busy,
  onApply,
  onManage,
}: {
  open: boolean;
  onClose: () => void;
  field: "labels" | "annotations";
  presets: Array<[string, string]>;
  targetCount: number;
  kind: string;
  busy: boolean;
  onApply: (keys: string[]) => void;
  onManage: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const noun = field === "labels" ? "label" : "annotation";
  const plural = field === "labels" ? "labels" : "annotations";

  // Every opening starts with nothing ticked; presets may have changed since
  // the previous dialog (the editor lives behind "Manage …").
  useEffect(() => {
    if (open) {
      setPicked(new Set());
      setSearch("");
    }
  }, [open]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return presets;
    return presets.filter(
      ([key, value]) => key.toLowerCase().includes(term) || value.toLowerCase().includes(term),
    );
  }, [presets, search]);

  const allVisiblePicked = filtered.length > 0 && filtered.every(([key]) => picked.has(key));
  const chosenKeys = useMemo(
    () => presets.filter(([key]) => picked.has(key)).map(([key]) => key),
    [presets, picked],
  );

  const toggle = (key: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (allVisiblePicked) {
      setPicked((current) => {
        const next = new Set(current);
        for (const [key] of filtered) next.delete(key);
        return next;
      });
    } else {
      setPicked((current) => {
        const next = new Set(current);
        for (const [key] of filtered) next.add(key);
        return next;
      });
    }
  };

  const targetNoun = targetCount === 1 ? kind : `${kind}s`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={560}
      title={field === "labels" ? `Label ${targetCount} ${targetNoun}` : `Annotate ${targetCount} ${targetNoun}`}
      subtitle={`Tick the saved ${plural} to apply. A merge patch adds these keys and leaves every other ${noun} alone.`}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={onManage}>
            Manage {plural}…
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || chosenKeys.length === 0 || targetCount === 0}
            onClick={() => onApply(chosenKeys)}
          >
            <Tags className="h-3.5 w-3.5" />
            {busy
              ? "Applying…"
              : `${field === "labels" ? "Label" : "Annotate"} ${targetCount} · ${chosenKeys.length} key${chosenKeys.length === 1 ? "" : "s"}`}
          </Button>
        </>
      }
    >
      {presets.length === 0 ? (
        <div className="rounded-lg border border-dashed border-theme-border px-4 py-6 text-center">
          <div className="text-sm font-medium text-theme-text-primary">No saved {plural}</div>
          <div className="mt-1 text-xs text-theme-text-tertiary">
            Add <span className="font-mono">key=value</span> entries in{" "}
            <button type="button" className="text-accent-text hover:underline" onClick={onManage}>
              Manage {plural}…
            </button>{" "}
            to reuse them here.
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[calc(11px*var(--font-scale))] uppercase tracking-wide text-theme-text-tertiary">
              {chosenKeys.length} of {presets.length} selected
            </span>
            <button
              type="button"
              onClick={toggleAll}
              className="text-[calc(11px*var(--font-scale))] text-accent-text hover:underline"
            >
              {allVisiblePicked ? "Clear visible" : "Select visible"}
            </button>
          </div>
          {presets.length > 0 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-theme-text-tertiary" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={`Filter ${plural}…`}
                spellCheck={false}
                className="h-7 w-full rounded-md border border-theme-border bg-theme-elevated pl-8 pr-2 text-[calc(11px*var(--font-scale))] text-theme-text-primary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
              />
            </div>
          ) : null}
          <div className="max-h-64 overflow-y-auto rounded-lg border border-theme-border">
            {filtered.map(([key, value]) => {
              const active = picked.has(key);
              return (
                <label
                  key={key}
                  className="flex cursor-pointer items-start gap-2 border-b border-theme-border px-2.5 py-2 last:border-b-0 hover:bg-theme-hover"
                  title={`${key}=${value}`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggle(key)}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[calc(11px*var(--font-scale))] text-theme-text-primary">{key}</span>
                      {active ? <Check className="h-3 w-3 shrink-0 text-status-success" /> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
                      {value || "—"}
                    </span>
                  </span>
                </label>
              );
            })}
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
                No {plural} match “{search.trim()}”.
              </div>
            ) : null}
          </div>
          <p className="text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
            {chosenKeys.length === 0
              ? `Pick at least one ${noun}.`
              : `${chosenKeys.length} key${chosenKeys.length === 1 ? "" : "s"} will be written to ${targetCount} resource${targetCount === 1 ? "" : "s"}. Selection stays after apply.`}
          </p>
        </div>
      )}
    </Modal>
  );
}
