import { useEffect, useState } from "react";
import { Download, File as FileIcon, LoaderCircle } from "lucide-react";
import type { PodFileEntry } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { YamlEditor } from "../../design-system/components/YamlEditor";
import { api, call, errorText } from "../../lib/api";
import { formatBytes } from "../../lib/format";
import { tr } from "../../lib/i18n";

/** Monaco language ids for the container files people open most often. */
const LANGUAGES: Record<string, string> = {
  yaml: "yaml",
  yml: "yaml",
  json: "json",
  toml: "ini",
  ini: "ini",
  conf: "ini",
  cfg: "ini",
  properties: "ini",
  env: "ini",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  bashrc: "shell",
  profile: "shell",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  rb: "ruby",
  php: "php",
  sql: "sql",
  xml: "xml",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  less: "less",
  md: "markdown",
  markdown: "markdown",
  log: "plaintext",
  txt: "plaintext",
  csv: "plaintext",
};

function languageForFile(name: string): string {
  const lower = name.toLowerCase();
  if (lower === "dockerfile" || lower === "containerfile") return "dockerfile";
  if (lower === "makefile" || lower === "gnumakefile") return "plaintext";
  const extension = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : "";
  return LANGUAGES[lower] ?? LANGUAGES[extension] ?? "plaintext";
}

/**
 * Read-only Monaco preview of one container file (P2a). Main streams at most
 * 2 MiB, so a huge log is not pulled over the exec socket just to look at it.
 * Binary files get an explicit placeholder instead of a corrupted editor.
 */
export function PodFilePreviewDialog({
  open,
  onClose,
  clusterId,
  namespace,
  pod,
  container,
  entry,
  path,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  namespace: string;
  pod: string;
  container: string;
  entry: PodFileEntry | null;
  path: string;
  onDownload: () => void;
}) {
  const [text, setText] = useState("");
  const [binary, setBinary] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [bytes, setBytes] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [width, setWidth] = useState(() => Math.min(1120, window.innerWidth - 64));
  const [height, setHeight] = useState(() => Math.max(360, window.innerHeight - 260));

  useEffect(() => {
    if (!open) return;
    setWidth((value) => Math.min(value, window.innerWidth - 48));
    setHeight((value) => Math.min(value, window.innerHeight - 176));
  }, [open]);

  useEffect(() => {
    if (!open || !entry || !path) return;
    let disposed = false;
    setLoading(true);
    setError(null);
    setText("");
    setBinary(false);
    setTruncated(false);
    setBytes(0);
    call(api.podFiles.read({ clusterId, namespace, pod, container, path }))
      .then((result) => {
        if (disposed) return;
        setText(result.text ?? "");
        setBinary(result.binary);
        setTruncated(result.truncated);
        setBytes(result.bytes);
      })
      .catch((readError) => {
        if (!disposed) setError(errorText(readError));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [open, entry, path, clusterId, namespace, pod, container, reloadKey]);

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = width;
    const startHeight = height;
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(Math.min(Math.max(560, startWidth + moveEvent.clientX - startX), window.innerWidth - 48));
      setHeight(Math.min(Math.max(320, startHeight + moveEvent.clientY - startY), window.innerHeight - 176));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const language = entry ? languageForFile(entry.name) : "plaintext";
  const sizeLabel = entry?.size !== undefined ? formatBytes(entry.size) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={width}
      title={entry?.name ?? tr("File preview")}
      subtitle={`${container} · ${path || "/"}${sizeLabel ? ` · ${sizeLabel}` : ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="secondary" onClick={onDownload} disabled={!entry}>
            <Download className="h-3.5 w-3.5" />
            Download…
          </Button>
        </>
      }
    >
      <div className="relative flex min-h-[320px] min-w-0 flex-col gap-2" style={{ height }}>
        {error ? (
          <InlineError
            title={tr("Could not read the file")}
            message={error}
            action={
              <Button size="sm" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
                Retry
              </Button>
            }
          />
        ) : loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-xs text-theme-text-tertiary">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {tr("Reading from the container…")}
          </div>
        ) : binary ? (
          <EmptyState
            icon={<FileIcon />}
            title={tr("Binary file")}
            description="This file cannot be shown as text. Download it to open it with the right application."
          />
        ) : (
          <>
            {truncated ? (
              <div className="shrink-0 rounded-md border border-status-warning-border bg-status-warning-bg px-2.5 py-1.5 text-[length:var(--type-meta)] text-status-warning">
                {tr("Preview limited to the first")} {formatBytes(bytes)}
                {sizeLabel ? ` of ${sizeLabel}` : ""}{tr(". Download the file for the full content.")}
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-theme-border">
              <YamlEditor
                key={`${path}|${language}`}
                value={text}
                readOnly
                language={language}
              />
            </div>
          </>
        )}

        <div
          role="separator"
          aria-label={tr("Resize file preview")}
          title={tr("Drag to resize")}
          onPointerDown={startResize}
          className="absolute bottom-1 right-1 z-10 h-4 w-4 cursor-nwse-resize touch-none rounded-sm border-b-2 border-r-2 border-theme-text-disabled/70"
        />
      </div>
    </Modal>
  );
}
