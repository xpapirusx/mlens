import type { KubeObject, PrinterColumn } from "@shared/types";

/**
 * CR list payloads can carry huge fields that no table cell ever shows
 * (cloud-init scripts, rendered manifests, …). The renderer only needs
 * metadata, status and the values behind the CRD's printer columns; Details,
 * YAML, Diff and Related fetch the full object through `resources.get`.
 *
 * Returns the top-level `spec` key(s) a printer column path needs, or `*` when
 * the whole spec must stay (a path directly on `spec` or an unusual bracketed
 * first segment). `null` means the path is not under `spec`.
 */
export function printerSpecKey(jsonPath: string | undefined): string | "*" | null {
  if (!jsonPath) return null;
  const clean = jsonPath
    .trim()
    .replace(/^\{/, "")
    .replace(/\}$/, "")
    .replace(/^\$\.?/, "")
    .replace(/^\./, "");
  if (clean === "spec") return "*";
  if (!clean.startsWith("spec.") && !clean.startsWith("spec[")) return null;
  const rest = clean.slice("spec".length).replace(/^\./, "");
  if (!rest || rest.startsWith("[")) return "*";
  const key = rest.split(/[.\[]/)[0];
  return key || "*";
}

/**
 * Drop the heavy `spec` of a CRD list row while preserving printer-column
 * fields and every top-level field outside `spec` (metadata, status, report,
 * …). Mutates the row in place, like `stripServerMetadata`/`boundListPayload`.
 */
export function pruneCrdListObject<T extends KubeObject>(
  object: T,
  printerColumns: PrinterColumn[] | undefined,
): T {
  const record = object as unknown as Record<string, unknown>;
  const spec = record.spec;
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return object;
  const keep = new Set<string>();
  for (const column of printerColumns ?? []) {
    const key = printerSpecKey(column.jsonPath);
    if (key === "*") return object;
    if (key) keep.add(key);
  }
  if (keep.size === 0) {
    delete record.spec;
    return object;
  }
  const picked: Record<string, unknown> = {};
  for (const key of keep) {
    if (key in spec) picked[key] = (spec as Record<string, unknown>)[key];
  }
  if (Object.keys(picked).length === 0) delete record.spec;
  else record.spec = picked;
  return object;
}
