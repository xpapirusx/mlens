import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, Languages, Sparkles } from "lucide-react";
import changelog from "../../../CHANGELOG.md?raw";
import changelogEn from "../../../CHANGELOG.en.md?raw";
import faq from "../../../FAQ.md?raw";
import faqEn from "../../../FAQ.en.md?raw";
import { Modal } from "../design-system/components/Modal";
import { Tabs } from "../design-system/components/Tabs";
import { Button } from "../design-system/components/Button";
import { tr } from "../lib/i18n";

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
    if (!line || line === "---" || line.startsWith("# ")) {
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
  const [tab, setTab] = useState<"changelog" | "english" | "faq" | "faq-en">("changelog");
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Switching tabs must start at the top, not at the old changelog's scroll.
    contentRef.current?.scrollTo({ top: 0 });
  }, [tab]);
  const blocks = useMemo(
    () =>
      parseChangelog(
        tab === "changelog"
          ? changelog
          : tab === "english"
            ? changelogEn
            : tab === "faq"
              ? faq
              : faqEn,
      ),
    [tab],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={820}
      title={tr("mLens")}
      subtitle={
        version
          ? tr("mLens {version} · release notes and FAQ", { version })
          : tr("Release notes and FAQ")
      }
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden! p-0"
      footer={
        <Button variant="secondary" onClick={onClose}>
          {tr("Close")}
        </Button>
      }
    >
      <div className="shrink-0 border-b border-theme-border bg-theme-surface px-5 pt-2">
        <Tabs<"changelog" | "english" | "faq" | "faq-en">
          variant="underline"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "changelog", label: tr("Changelog"), icon: <BookOpen />, title: tr("Release notes (Russian)") },
            { id: "english", label: tr("Changelog (EN)"), icon: <Languages />, title: tr("Recent release notes in English") },
            { id: "faq", label: tr("FAQ"), icon: <Sparkles />, title: tr("Что умеет mLens — частые вопросы для новичков") },
            { id: "faq-en", label: tr("FAQ (EN)"), icon: <Sparkles />, title: tr("What mLens can do — a newcomer FAQ") },
          ]}
        />
      </div>
      <div
        ref={contentRef}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto px-5 py-4 text-[length:var(--type-chrome)] leading-relaxed text-theme-text-secondary"
      >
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
                <span className="text-[length:var(--type-ui)] font-semibold text-theme-text-primary">
                  {name}
                </span>
                {current ? <span className="badge-sm status-healthy">{tr("current")}</span> : null}
                {date ? (
                  <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{date}</span>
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
