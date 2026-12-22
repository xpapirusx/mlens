import { useMemo } from "react";
import { ListTree } from "lucide-react";
import { isMap, isScalar, isSeq, parseDocument, type Node } from "yaml";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

interface OutlineItem {
  id: string;
  label: string;
  line: number;
  depth: number;
}

const MAX_ITEMS = 600;
const MAX_DEPTH = 6;

function lineIndex(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(1, high + 1);
}

function scalarLabel(value: unknown): string | number | boolean | null {
  if (isScalar(value)) {
    const scalar = value.value;
    if (typeof scalar === "string" || typeof scalar === "number" || typeof scalar === "boolean") {
      return scalar;
    }
  }
  return null;
}

function nodeStart(node: unknown): number | undefined {
  const range = (node as { range?: [number, number, number] } | null)?.range;
  return range?.[0];
}

function outlineOf(value: string): OutlineItem[] {
  if (!value.trim()) return [];
  let doc;
  try {
    doc = parseDocument(value, { keepSourceTokens: true });
  } catch {
    return [];
  }
  if (!doc.contents) return [];

  const starts = lineIndex(value);
  const items: OutlineItem[] = [];

  const add = (label: string, offset: number | undefined, depth: number) => {
    if (offset === undefined || items.length >= MAX_ITEMS) return;
    items.push({
      id: `${offset}-${items.length}`,
      label,
      line: lineAt(starts, offset),
      depth,
    });
  };

  const walk = (node: Node | null | undefined, depth: number): void => {
    if (!node || depth > MAX_DEPTH || items.length >= MAX_ITEMS) return;
    if (isMap(node)) {
      for (const pair of node.items) {
        const key = scalarLabel(pair.key);
        if (key !== null) add(String(key), nodeStart(pair.key), depth);
        walk(pair.value as Node | null, depth + 1);
      }
      return;
    }
    if (isSeq(node)) {
      for (const entry of node.items) {
        if (isMap(entry)) {
          // A sequence of objects: show the identifying field when it has one,
          // then its nested keys. This keeps containers/ports readable.
          const namePair = entry.items.find((pair) => scalarLabel(pair.key) === "name");
          const nameValue = namePair ? scalarLabel(namePair.value) : null;
          if (nameValue !== null) add(`- ${String(nameValue)}`, nodeStart(namePair?.value), depth);
          walk(entry as Node, depth + (nameValue !== null ? 1 : 0));
        } else {
          const label = scalarLabel(entry);
          if (label !== null) add(`- ${String(label)}`, nodeStart(entry), depth);
        }
      }
    }
  };

  walk(doc.contents as Node, 0);
  return items;
}

/**
 * A compact YAML outline. It is intentionally key-based (metadata, spec,
 * containers, …) rather than a full symbol tree: the click target is the line
 * in the editor, so the panel stays useful while the document is being edited.
 */
export function YamlOutline({
  value,
  onSelect,
  className,
}: {
  value: string;
  onSelect: (line: number) => void;
  className?: string;
}) {
  const items = useMemo(() => outlineOf(value), [value]);

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 w-44 shrink-0 flex-col border-r border-theme-border bg-theme-base/40",
        className,
      )}
      aria-label={tr("YAML outline")}
    >
      <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-theme-border px-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
        <ListTree className="h-3 w-3" />
        {tr("Outline")}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {items.length === 0 ? (
          <div className="px-2 py-1 text-[length:var(--type-meta)] text-theme-text-disabled">
            {tr("No YAML keys.")}
          </div>
        ) : (
          items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="block w-full truncate py-0.5 pr-2 text-left font-mono text-[length:var(--type-meta)] text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring-inset"
              style={{ paddingLeft: 8 + item.depth * 12 }}
              title={`Line ${item.line}: ${item.label}`}
              onClick={() => onSelect(item.line)}
            >
              {item.label}
            </button>
          ))
        )}
      </div>
    </aside>
  );
}
