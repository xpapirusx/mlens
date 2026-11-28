import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Download,
  Eye,
  File,
  Folder,
  FolderOpen,
  Link2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { KubeObject, PodContainerInfo, PodFileEntry } from "@shared/types";
import { normalizePodPath, podChildPath } from "@shared/pod-path";
import { api, call, errorText } from "../../lib/api";
import { formatBytes, formatRelativeTime, formatTimestamp } from "../../lib/format";
import { cn } from "../../lib/cn";
import { Spinner } from "../../design-system/components/Spinner";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Button } from "../../design-system/components/Button";
import { toast } from "../../design-system/components/Toast";
import { Tooltip } from "../../design-system/components/Tooltip";
import { PodFilePreviewDialog } from "./PodFilePreviewDialog";

const ROW_GRID = "grid-cols-[minmax(0,1fr)_70px_92px_52px_56px]";

// Last directory/container per pod, so peeking at another tab and coming back
// does not dump the user at `/` again. Small bounded cache; no store churn.
const LAST_PATH = new Map<string, string>();
const LAST_CONTAINER = new Map<string, string>();

function remember(map: Map<string, string>, key: string, value: string): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > 200) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function podKey(clusterId: string, namespace: string, pod: string): string {
  return `${clusterId}|${namespace}|${pod}`;
}

function containerKey(clusterId: string, namespace: string, pod: string, container: string): string {
  return `${podKey(clusterId, namespace, pod)}|${container}`;
}

/**
 * Pod file browser (Radar density): browse the container filesystem over
 * `pods/exec` and download a file (or a folder as .tar.gz) through the native
 * save dialog. Main does the streaming; the renderer only sees the listing.
 */
export function FilesTab({
  clusterId,
  object,
}: {
  clusterId: string;
  object: KubeObject;
}) {
  const namespace = object.metadata?.namespace ?? "";
  const pod = object.metadata?.name ?? "";
  const key = podKey(clusterId, namespace, pod);
  // Init containers are terminated once the pod starts: pods/exec cannot open
  // a shell in them, so they must not appear in the file-browser picker.
  const initNames = useMemo(() => {
    const spec = object.spec as { initContainers?: Array<{ name?: string }> } | undefined;
    return new Set((spec?.initContainers ?? []).flatMap((entry) => (entry.name ? [entry.name] : [])));
  }, [object.spec]);
  // The Set identity changes with every refreshed spec object; the effect must
  // only re-run when the actual names change.
  const initSignature = useMemo(() => [...initNames].sort().join("\u0000"), [initNames]);

  const [allContainers, setAllContainers] = useState<PodContainerInfo[]>([]);
  const containers = useMemo(
    () => allContainers.filter((entry) => !initNames.has(entry.name)),
    [allContainers, initNames],
  );
  const [containersLoading, setContainersLoading] = useState(true);
  const [containersNonce, setContainersNonce] = useState(0);
  const [container, setContainer] = useState("");
  const [containersError, setContainersError] = useState<string | null>(null);
  const [path, setPath] = useState("/");
  const [pathInput, setPathInput] = useState("/");
  const [entries, setEntries] = useState<PodFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [nonce, setNonce] = useState(0);
  const [download, setDownload] = useState<{ name: string; requestId: string } | null>(null);
  const [preview, setPreview] = useState<{ entry: PodFileEntry; path: string } | null>(null);
  const crumbsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let disposed = false;
    setAllContainers([]);
    setContainer("");
    setContainersError(null);
    setContainersLoading(true);
    call(api.pods.containers(clusterId, namespace, pod))
      .then((list) => {
        if (disposed) return;
        setAllContainers(list);
        const available = list.filter((entry) => !initNames.has(entry.name));
        const saved = LAST_CONTAINER.get(key);
        const chosen =
          saved && available.some((entry) => entry.name === saved)
            ? saved
            : (available.find((entry) => entry.state === "running" && entry.ready) ??
                available.find((entry) => entry.state === "running") ??
                available[0])?.name ?? "";
        // Container and path are set together: the listing effect must not run
        // once with the new container and the previous container's path.
        const restored = chosen
          ? LAST_PATH.get(containerKey(clusterId, namespace, pod, chosen)) ?? "/"
          : "/";
        setContainer(chosen);
        setPath(restored);
        setPathInput(restored);
        setEntries([]);
        setError(null);
      })
      .catch((loadError) => {
        if (!disposed) setContainersError(errorText(loadError));
      })
      .finally(() => {
        if (!disposed) setContainersLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [clusterId, namespace, pod, key, containersNonce, initSignature]);

  // A container switch is a different filesystem: move to its last directory.
  const chooseContainer = (next: string) => {
    if (next === container) return;
    const restored = LAST_PATH.get(containerKey(clusterId, namespace, pod, next)) ?? "/";
    setContainer(next);
    setPath(restored);
    setPathInput(restored);
    setEntries([]);
    setError(null);
    setQuery("");
    remember(LAST_CONTAINER, key, next);
  };

  useEffect(() => {
    if (!namespace || !pod || !container) return;
    let disposed = false;
    setLoading(true);
    call(api.podFiles.list({ clusterId, namespace, pod, container, path }))
      .then((result) => {
        if (disposed) return;
        setEntries(result.entries);
        setError(null);
      })
      .catch((loadError) => {
        if (disposed) return;
        setError(errorText(loadError));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [clusterId, namespace, pod, container, path, nonce]);

  useEffect(() => {
    setPathInput(path);
    // Deep paths must show their leaf: keep the breadcrumb scrolled right.
    const crumbs = crumbsRef.current;
    if (crumbs) crumbs.scrollLeft = crumbs.scrollWidth;
  }, [path]);

  const navigate = (next: string) => {
    const normalized = normalizePodPath(next);
    setPath(normalized);
    setPathInput(normalized);
    setEntries([]);
    setError(null);
    setQuery("");
    remember(LAST_PATH, containerKey(clusterId, namespace, pod, container), normalized);
  };

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return entries;
    return entries.filter((entry) => entry.name.toLowerCase().includes(term));
  }, [entries, query]);

  const segments = path === "/" ? [] : path.slice(1).split("/");
  const crumbs = [
    { label: "/", path: "/" },
    ...segments.map((segment, index) => ({
      label: segment,
      path: `/${segments.slice(0, index + 1).join("/")}`,
    })),
  ];

  const startDownload = async (entry: PodFileEntry) => {
    if (download) return;
    const requestId = crypto.randomUUID();
    setDownload({ name: entry.name, requestId });
    try {
      const result = await call(
        api.podFiles.download({
          clusterId,
          namespace,
          pod,
          container,
          path: podChildPath(path, entry.name),
          isDirectory: entry.isDirectory,
          requestId,
        }),
      );
      if (!result.canceled) {
        toast.success(
          "Downloaded",
          result.revealed ? `${entry.name} · shown in Finder` : `${entry.name} → ${result.path}`,
        );
      }
    } catch (downloadError) {
      const message = errorText(downloadError);
      if (!/canceled/i.test(message)) toast.error("Download failed", message);
    } finally {
      setDownload(null);
    }
  };

  const cancelDownload = async () => {
    if (!download) return;
    const { requestId } = download;
    await api.podFiles.cancel(requestId).catch(() => undefined);
  };

  const currentContainer = containers.find((entry) => entry.name === container);
  const canGoUp = path !== "/";
  const emptyListing = !loading && !error && visible.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-theme-border bg-theme-base px-2">
        {containers.length > 1 ? (
          <select
            value={container}
            onChange={(event) => chooseContainer(event.target.value)}
            title="Container"
            className="h-6 max-w-[12rem] shrink rounded border border-theme-border bg-theme-elevated px-1.5 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
          >
            {containers.map((entry) => (
              <option key={entry.name} value={entry.name}>
                {entry.name}
                {entry.ephemeral ? " (debug)" : ""}
                {entry.state !== "running" ? ` · ${entry.state}` : ""}
              </option>
            ))}
          </select>
        ) : currentContainer ? (
          <span
            className="max-w-[10rem] shrink truncate rounded bg-theme-elevated px-1.5 py-0.5 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
            title={currentContainer.image}
          >
            {currentContainer.name}
          </span>
        ) : null}

        <button
          type="button"
          disabled={!canGoUp}
          onClick={() => navigate(path === "/" ? "/" : path.replace(/\/[^/]+$/, "") || "/")}
          title="Parent folder"
          aria-label="Parent folder"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30 disabled:hover:bg-transparent focus-ring"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>

        <div
          ref={crumbsRef}
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
        >
          {crumbs.map((crumb, index) => (
            <span key={crumb.path} className="flex shrink-0 items-center gap-0.5">
              {index > 0 ? <span className="text-theme-text-disabled">/</span> : null}
              <button
                type="button"
                onClick={() => navigate(crumb.path)}
                title={crumb.path}
                className={cn(
                  "max-w-[12rem] truncate rounded px-1 py-0.5 text-[calc(11px*var(--font-scale))] transition-colors hover:bg-theme-hover focus-ring",
                  index === crumbs.length - 1
                    ? "font-medium text-theme-text-primary"
                    : "text-theme-text-secondary",
                )}
              >
                {crumb.label}
              </button>
            </span>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setNonce((value) => value + 1)}
          title="Reload folder"
          aria-label="Reload folder"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </button>
        <span className="shrink-0 font-mono text-[length:var(--type-meta)] tabular-nums text-theme-text-tertiary">
          {visible.length}
          {visible.length !== entries.length ? `/${entries.length}` : ""}
        </span>
      </div>

      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-theme-border bg-theme-base px-2">
        <input
          value={pathInput}
          onChange={(event) => setPathInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              navigate(pathInput.trim() || "/");
            }
            if (event.key === "Escape") setPathInput(path);
          }}
          onBlur={() => setPathInput(path)}
          spellCheck={false}
          placeholder="/path/in/container"
          aria-label="Container path"
          title={pathInput}
          className="h-6 min-w-0 flex-1 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
        />
        <div className="relative w-40 shrink-0">
          <Search className="pointer-events-none absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-theme-text-tertiary" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter files…"
            aria-label="Filter files"
            className="h-6 w-full rounded border border-theme-border bg-theme-elevated pl-6 pr-1.5 text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
          />
        </div>
      </div>

      {download ? (
        <div className="flex h-6 shrink-0 items-center gap-1.5 border-b border-theme-border bg-status-info-bg px-2 text-[length:var(--type-meta)] text-status-info">
          <RefreshCw className="h-3 w-3 animate-spin" />
          <span className="min-w-0 truncate">Downloading {download.name}…</span>
          <button
            type="button"
            onClick={() => void cancelDownload()}
            className="ml-auto flex items-center gap-1 rounded px-1 py-0.5 font-medium transition-colors hover:bg-theme-hover focus-ring"
          >
            <X className="h-3 w-3" />
            Cancel
          </button>
        </div>
      ) : null}

      {containersError ? (
        <div className="p-3">
          <InlineError
            title="Cannot read containers"
            message={containersError}
            action={
              <Button size="sm" variant="secondary" onClick={() => setContainersNonce((value) => value + 1)}>
                Retry
              </Button>
            }
          />
        </div>
      ) : error ? (
        <div className="p-3">
          <InlineError
            title="Cannot list files"
            message={error}
            action={
              <Button size="sm" variant="secondary" onClick={() => setNonce((value) => value + 1)}>
                Retry
              </Button>
            }
          />
        </div>
      ) : loading && entries.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner label="Listing files…" />
        </div>
      ) : containersLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner label="Reading containers…" />
        </div>
      ) : containers.length === 0 ? (
        <EmptyState
          icon={<FolderOpen />}
          title="No containers"
          description="This pod has no containers to browse."
        />
      ) : emptyListing ? (
        <EmptyState
          icon={<FolderOpen />}
          title={query.trim() ? "No matching files" : "Empty folder"}
          description={
            query.trim()
              ? "Clear the filter to see every entry in this directory."
              : "This directory has no entries."
          }
          action={
            query.trim() ? (
              <Button size="sm" variant="secondary" onClick={() => setQuery("")}>
                Clear filter
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setNonce((value) => value + 1)}>
                Reload
              </Button>
            )
          }
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="min-w-[380px]">
            <div
              className={cn(
                "sticky top-0 z-10 grid h-7 items-center gap-2 border-b border-theme-border bg-theme-base px-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary",
                ROW_GRID,
              )}
            >
              <span>Name</span>
              <span className="text-right">Size</span>
              <span>Modified</span>
              <span>Mode</span>
              <span />
            </div>
            {visible.map((entry) => {
              const Icon = entry.type === "symlink" ? Link2 : entry.isDirectory ? Folder : File;
              return (
                <div
                  key={entry.name}
                  className={cn(
                    "group/row grid h-8 items-center gap-2 border-b border-theme-border/60 px-2 text-[calc(12px*var(--font-scale))] text-theme-text-secondary hover:bg-theme-hover/60",
                    ROW_GRID,
                  )}
                  title={entry.linkTarget ? `${entry.name} → ${entry.linkTarget}` : entry.name}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        entry.isDirectory ? "text-status-info" : "text-theme-text-tertiary",
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (entry.isDirectory) navigate(podChildPath(path, entry.name));
                        else setPreview({ entry, path: podChildPath(path, entry.name) });
                      }}
                      title={
                        entry.isDirectory
                          ? `Open ${entry.name}`
                          : `Preview ${entry.name} in the editor`
                      }
                      className="min-w-0 truncate text-left text-theme-text-primary hover:underline focus-ring"
                    >
                      {entry.name}
                    </button>
                    {entry.linkTarget ? (
                      <span className="shrink-0 truncate text-[length:var(--type-meta)] text-theme-text-disabled">
                        → {entry.linkTarget}
                      </span>
                    ) : null}
                  </div>
                  <span className="text-right font-mono text-[length:var(--type-meta)] tabular-nums text-theme-text-tertiary">
                    {entry.isDirectory ? "–" : formatBytes(entry.size)}
                  </span>
                  <span
                    className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary"
                    title={
                      entry.modifiedAt
                        ? formatTimestamp(entry.modifiedAt)
                        : "The container did not report a modification time."
                    }
                  >
                    {entry.modifiedAt ? formatRelativeTime(entry.modifiedAt) : "–"}
                  </span>
                  <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                    {entry.mode ?? "–"}
                  </span>
                  <div className="flex items-center justify-end gap-0.5">
                    <Tooltip
                      side="left"
                      content={
                        entry.isDirectory
                          ? `Open ${entry.name}`
                          : `Preview ${entry.name} in the editor`
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.isDirectory) navigate(podChildPath(path, entry.name));
                          else setPreview({ entry, path: podChildPath(path, entry.name) });
                        }}
                        aria-label={
                          entry.isDirectory ? `Open ${entry.name}` : `Preview ${entry.name}`
                        }
                        className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                      >
                        {entry.isDirectory ? (
                          <FolderOpen className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </Tooltip>
                    <Tooltip
                      side="left"
                      content={
                        entry.isDirectory
                          ? `Download ${entry.name} as .tar.gz`
                          : `Download ${entry.name}`
                      }
                    >
                      <button
                        type="button"
                        disabled={download !== null}
                        onClick={() => void startDownload(entry)}
                        aria-label={`Download ${entry.name}`}
                        className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30 focus-ring"
                      >
                        {download?.name === entry.name ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <PodFilePreviewDialog
        open={preview !== null}
        onClose={() => setPreview(null)}
        clusterId={clusterId}
        namespace={namespace}
        pod={pod}
        container={container}
        entry={preview?.entry ?? null}
        path={preview?.path ?? ""}
        onDownload={() => {
          if (preview) void startDownload(preview.entry);
        }}
      />
    </div>
  );
}
