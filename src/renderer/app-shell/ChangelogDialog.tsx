import { useMemo, type ReactNode } from "react";
import changelog from "../../../CHANGELOG.md?raw";
import { Modal } from "../design-system/components/Modal";
import { Button } from "../design-system/components/Button";

type Block =
  | { type: "version"; title: string }
  | { type: "list"; items: string[] }
  | { type: "paragraph"; text: string };

/** The changelog is deliberately simple Markdown: headings, bullets, bold/code. */
function parseChangelog(markdown: string): Block[] {
  const blocks: Block[] = [];
  let list: string[] | null = null;
  let paragraph: string | null = null;
  const flush = () => {
    if (list) {
      blocks.push({ type: "list", items: list });
      list = null;
    }
    if (paragraph) {
      blocks.push({ type: "paragraph", text: paragraph });
      paragraph = null;
    }
  };

  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line === "---" || line === "# Changelog") {
      flush();
      continue;
    }
    if (line.startsWith("## ")) {
      flush();
      blocks.push({ type: "version", title: line.slice(3) });
      continue;
    }
    if (line.startsWith("- ")) {
      if (paragraph) {
        blocks.push({ type: "paragraph", text: paragraph });
        paragraph = null;
      }
      if (!list) list = [];
      list.push(line.slice(2));
      continue;
    }
    if (list) {
      // Bullets wrap across source lines; keep the paragraph in one item.
      list[list.length - 1] = `${list[list.length - 1]} ${line}`;
      continue;
    }
    paragraph = paragraph ? `${paragraph} ${line}` : line;
  }
  flush();
  return blocks;
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-theme-text-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={index} className="rounded bg-theme-elevated px-1 py-0.5 font-mono text-[0.95em] text-theme-text-primary">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

export function ChangelogDialog({
  open,
  onClose,
  version,
}: {
  open: boolean;
  onClose: () => void;
  version?: string;
}) {
  const blocks = useMemo(() => parseChangelog(changelog), []);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={760}
      title="Changelog"
      subtitle={version ? `mLens ${version}` : "mLens release history"}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-1 text-[calc(12px*var(--font-scale))] leading-relaxed text-theme-text-secondary">
        {blocks.map((block, index) => {
          if (block.type === "version") {
            const separator = block.title.indexOf(" — ");
            const name = separator >= 0 ? block.title.slice(0, separator) : block.title;
            const date = separator >= 0 ? block.title.slice(separator + 3) : "";
            const current = Boolean(version && name === version);
            return (
              <div
                key={index}
                className="flex flex-wrap items-baseline gap-2 border-b border-theme-border pb-2 pt-5 first:pt-0"
              >
                <span className="text-[calc(13px*var(--font-scale))] font-semibold text-theme-text-primary">
                  {name}
                </span>
                {current ? <span className="badge-sm status-healthy">current</span> : null}
                {date ? (
                  <span className="font-mono text-[calc(10px*var(--font-scale))] text-theme-text-tertiary">{date}</span>
                ) : null}
              </div>
            );
          }
          if (block.type === "list") {
            return (
              <ul key={index} className="list-disc space-y-1.5 pl-5 pt-1.5 marker:text-theme-text-disabled">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{inline(item)}</li>
                ))}
              </ul>
            );
          }
          return (
            <p key={index} className="pt-1 text-theme-text-tertiary">
              {inline(block.text)}
            </p>
          );
        })}
      </div>
    </Modal>
  );
}
