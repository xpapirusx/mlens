export type PresetField = "labels" | "annotations";

export interface ParsedPresets {
  entries: Array<[string, string]>;
  /** Non-empty lines that did not contribute an entry. */
  ignored: number;
}

const OBJECT_KEYS = new Set([
  "apiVersion",
  "kind",
  "metadata",
  "spec",
  "status",
  "name",
  "namespace",
  "uid",
  "resourceVersion",
  "creationTimestamp",
  "managedFields",
  "labels",
  "annotations",
]);

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 2) return trimmed;
  const quote = trimmed[0];
  if ((quote === "'" || quote === '"') && trimmed.endsWith(quote)) {
    const inner = trimmed.slice(1, -1);
    return quote === "'" ? inner.replace(/''/g, "'") : inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return trimmed;
}

/**
 * Saved labels/annotations accept both the compact `key=value` form and YAML
 * snippets copied from a manifest:
 *
 *   annotations:
 *     cluster.x-k8s.io/delete-machine: 'true'
 *   labels:
 *     team: platform
 *
 * `metadata:` wrappers, multiple blocks, blank lines and `#` comments are fine;
 * for a `labels` editor only `labels:`/bare entries are kept and vice versa.
 */
export function parsePresetText(text: string, field: PresetField): ParsedPresets {
  const entries = new Map<string, string>();
  let ignored = 0;
  let section: PresetField | "other" | null = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line === "---") continue;

    const sectionMatch = /^(labels|annotations)\s*:\s*(\{\s*\})?$/i.exec(line);
    if (sectionMatch) {
      section = sectionMatch[1].toLowerCase() as PresetField;
      continue;
    }
    // A different top-level YAML key (`metadata:`, `spec:` …) — skip its block.
    if (/^[A-Za-z0-9_.-]+\s*:\s*$/.test(line)) {
      section = "other";
      continue;
    }
    if (line.startsWith("- ")) {
      ignored += 1;
      continue;
    }

    const equals = line.indexOf("=");
    const colon = line.indexOf(":");
    const useEquals = equals > 0 && (colon < 0 || equals < colon);
    const separator = useEquals ? equals : colon;
    if (separator <= 0) {
      ignored += 1;
      continue;
    }

    const key = unquote(line.slice(0, separator));
    if (!key) {
      ignored += 1;
      continue;
    }
    if (section === "other" || (section === null && OBJECT_KEYS.has(key))) continue;
    if (section !== null && section !== field) continue;

    entries.set(key, unquote(line.slice(separator + 1)));
  }

  return { entries: [...entries.entries()], ignored };
}

export function formatPresetText(presets: Record<string, string>): string {
  return Object.entries(presets)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}
