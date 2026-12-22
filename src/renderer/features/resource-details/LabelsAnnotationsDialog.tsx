import { useEffect, useState } from "react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { api, call, errorText } from "../../lib/api";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

interface Delta {
  set: Record<string, string>;
  remove: string[];
}

interface ParsedDelta extends Delta {
  invalid: string[];
}

/** `key=value` per line; `-key` removes it; `#` comments and blanks are ignored. */
function parseLines(text: string): ParsedDelta {
  const set: Record<string, string> = {};
  const remove: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("-")) {
      const key = line.slice(1).trim();
      if (key) remove.push(key);
      else invalid.push(line);
      continue;
    }
    const separator = line.indexOf("=");
    if (separator <= 0) {
      invalid.push(line);
      continue;
    }
    set[line.slice(0, separator).trim()] = line.slice(separator + 1);
  }
  return { set, remove, invalid };
}

function toLines(value: Record<string, string> | undefined): string {
  return Object.entries(value ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${key}=${entry}`)
    .join("\n");
}

/**
 * The editor starts with every current key. Removing a line is the natural way
 * to delete an entry, so anything that existed before and is no longer in the
 * text becomes a JSON-null merge-patch removal. The explicit `-key` form still
 * works too.
 */
function inferDelta(original: Record<string, string> | undefined, parsed: Delta): Delta {
  const remove = new Set(parsed.remove);
  for (const key of Object.keys(original ?? {})) {
    if (!(key in parsed.set)) remove.add(key);
  }
  return { set: parsed.set, remove: [...remove] };
}

function buildPatch(labels: Delta, annotations: Delta): Record<string, unknown> | null {
  const metadata: Record<string, unknown> = {};
  const labelPatch: Record<string, string | null> = { ...labels.set };
  for (const key of labels.remove) labelPatch[key] = null;
  const annotationPatch: Record<string, string | null> = { ...annotations.set };
  for (const key of annotations.remove) annotationPatch[key] = null;
  if (Object.keys(labelPatch).length > 0) metadata.labels = labelPatch;
  if (Object.keys(annotationPatch).length > 0) metadata.annotations = annotationPatch;
  return Object.keys(metadata).length > 0 ? { metadata } : null;
}

function describe(delta: Delta): string {
  const parts: string[] = [];
  const setCount = Object.keys(delta.set).length;
  if (setCount > 0) parts.push(`+${setCount} set`);
  if (delta.remove.length > 0) parts.push(`−${delta.remove.length} removed`);
  return parts.join(", ");
}

interface DialogObject {
  apiVersion: string;
  kind: string;
  namespace?: string;
  name: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

/**
 * Manual labels/annotations editor. Merge-patch semantics: `key=value` sets or
 * overwrites, `-key` removes the key (the patch sends JSON null), and the
 * confirm step spells out exactly what will change before anything is written.
 */
export function LabelsAnnotationsDialog({
  open,
  onClose,
  clusterId,
  object,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  object: DialogObject | null;
  onSaved?: () => void;
}) {
  const [labels, setLabels] = useState("");
  const [annotations, setAnnotations] = useState("");
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !object) return;
    setLabels(toLines(object.labels));
    setAnnotations(toLines(object.annotations));
    setStep("edit");
    setBusy(false);
  }, [open, object]);

  if (!object) return null;

  const labelsParsed = parseLines(labels);
  const annotationsParsed = parseLines(annotations);
  const labelDelta = inferDelta(object.labels, labelsParsed);
  const annotationDelta = inferDelta(object.annotations, annotationsParsed);
  const patch = buildPatch(labelDelta, annotationDelta);
  const invalidLines = [
    ...labelsParsed.invalid.map((line) => `Labels: ${line}`),
    ...annotationsParsed.invalid.map((line) => `Annotations: ${line}`),
  ];
  const target = `${object.kind}/${object.name}`;

  const apply = async () => {
    if (!patch || invalidLines.length > 0) return;
    setBusy(true);
    try {
      await call(
        api.resources.patch({
          clusterId,
          apiVersion: object.apiVersion,
          kind: object.kind,
          namespace: object.namespace,
          name: object.name,
          patch,
        }),
      );
      toast.success("Labels and annotations updated", target);
      onSaved?.();
      onClose();
    } catch (error) {
      toast.error("Update failed", errorText(error));
      setStep("edit");
    } finally {
      setBusy(false);
    }
  };

  const rows: string[] = [];
  const labelSummary = describe(labelDelta);
  const annotationSummary = describe(annotationDelta);
  if (labelSummary) rows.push(`Labels: ${labelSummary}`);
  if (annotationSummary) rows.push(`Annotations: ${annotationSummary}`);
  for (const key of [...labelDelta.remove, ...annotationDelta.remove]) rows.push(`remove ${key}`);

  return (
    <Modal
      open={open}
      onClose={step === "confirm" ? () => setStep("edit") : onClose}
      width={640}
      title={step === "confirm" ? `Apply changes to ${target}?` : `Edit labels & annotations`}
      subtitle={
        step === "confirm"
          ? "A merge patch is sent to the API server."
          : "One entry per line as key=value. Deleting a line removes that key, or prefix a key with - explicitly. Lines starting with # are ignored."
      }
      footer={
        step === "edit" ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!patch || invalidLines.length > 0} onClick={() => setStep("confirm")}>
              Apply…
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep("edit")} disabled={busy}>
              Back
            </Button>
            <Button variant="primary" onClick={() => void apply()} disabled={busy}>
              {busy ? "Applying…" : "Yes, apply"}
            </Button>
          </>
        )
      }
    >
      {step === "edit" ? (
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary" htmlFor="labels-editor">
              {tr("Labels")}
            </label>
            <textarea
              id="labels-editor"
              value={labels}
              onChange={(event) => setLabels(event.target.value)}
              spellCheck={false}
              aria-invalid={labelsParsed.invalid.length > 0}
              placeholder={tr("app=web -tier=frontend # -legacy-key removes it")}
              className="h-40 w-full resize-y rounded-lg border border-theme-border bg-theme-elevated p-2 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary outline-none focus:border-skyhook-500/60"
            />
          </div>
          <div>
            <label className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary" htmlFor="annotations-editor">
              {tr("Annotations")}
            </label>
            <textarea
              id="annotations-editor"
              value={annotations}
              onChange={(event) => setAnnotations(event.target.value)}
              spellCheck={false}
              aria-invalid={annotationsParsed.invalid.length > 0}
              placeholder={tr("cluster.x-k8s.io/delete-machine=true iReallyWantDeleteThis=true")}
              className="h-40 w-full resize-y rounded-lg border border-theme-border bg-theme-elevated p-2 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary outline-none focus:border-skyhook-500/60"
            />
          </div>
          {invalidLines.length > 0 ? (
            <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-meta)] text-status-warning">
              <div className="font-medium">{tr("These lines are not valid — fix or remove them before applying:")}</div>
              <ul className="mt-1 space-y-0.5 font-mono">
                {invalidLines.map((line, index) => (
                  <li key={`${index}-${line}`} className="break-all">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!patch ? <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("Nothing to change yet.")}</div> : null}
        </div>
      ) : (
        <div className="space-y-2 text-sm text-theme-text-secondary">
          <p>
            {tr("Update")} <span className="font-medium text-theme-text-primary">{target}</span>
            {object.namespace ? ` in ${object.namespace}` : ""}?
          </p>
          <ul className="space-y-1 rounded-lg border border-theme-border bg-theme-elevated p-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary">
            {rows.map((row) => (
              <li key={row}>{row}</li>
            ))}
          </ul>
          <p className="text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Existing keys not listed above stay untouched. Removed keys disappear from the object.")}
          </p>
        </div>
      )}
    </Modal>
  );
}
