import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, LoaderCircle } from "lucide-react";
import type { ClusterId, KubeObject, ResourceKey } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { InlineError } from "../../design-system/components/EmptyState";
import { YamlDiffEditor } from "../../design-system/components/YamlDiffEditor";
import { api, call, errorText } from "../../lib/api";
import { objectYaml } from "../../lib/object-yaml";
import { useCatalogStore } from "../../stores/catalog-store";
import { tr } from "../../lib/i18n";

function qualified(target: ResourceKey): string {
  return `${target.kind}/${target.namespace ? `${target.namespace}/` : ""}${target.name}`;
}

/** Cluster name for a target; the context half of the id is a decent fallback. */
function useClusterName(): (clusterId: ClusterId) => string {
  const allClusters = useCatalogStore((state) => state.allClusters);
  return (clusterId) =>
    allClusters.find((cluster) => cluster.id === clusterId)?.name ??
    clusterId.split("::").pop() ??
    clusterId;
}

/**
 * Side-by-side YAML diff of exactly two resources (selection bar → Diff, or the
 * row menu's "Select for comparison" / "Compare with selected"). The two sides
 * are full `ResourceKey`s, so they may live in different clusters and be of
 * different kinds; both are re-read from the API rather than taken from a table.
 */
export function ResourceDiffDialog({
  open,
  onClose,
  left,
  right,
}: {
  open: boolean;
  onClose: () => void;
  left: ResourceKey | null;
  right: ResourceKey | null;
}) {
  const [leftObject, setLeftObject] = useState<KubeObject | null>(null);
  const [rightObject, setRightObject] = useState<KubeObject | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ignoreMetadata, setIgnoreMetadata] = useState(true);
  const [swapped, setSwapped] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [width, setWidth] = useState(() => Math.min(1180, window.innerWidth - 48));
  const [height, setHeight] = useState(() => Math.max(320, window.innerHeight - 272));
  const clusterName = useClusterName();

  useEffect(() => {
    if (!open) return;
    setWidth((value) => Math.min(value, window.innerWidth - 48));
    setHeight((value) => Math.min(value, window.innerHeight - 176));
  }, [open]);

  useEffect(() => {
    if (!open || !left || !right) return;
    let disposed = false;
    setLoading(true);
    setError(null);
    setSwapped(false);
    Promise.all([call(api.resources.get(left)), call(api.resources.get(right))])
      .then(([nextLeft, nextRight]) => {
        if (disposed) return;
        setLeftObject(nextLeft);
        setRightObject(nextRight);
      })
      .catch((fetchError: unknown) => {
        if (!disposed) setError(errorText(fetchError));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [open, left, right, reloadKey]);

  const leftYaml = useMemo(
    () => objectYaml(leftObject, { ignoreServerMetadata: ignoreMetadata }),
    [leftObject, ignoreMetadata],
  );
  const rightYaml = useMemo(
    () => objectYaml(rightObject, { ignoreServerMetadata: ignoreMetadata }),
    [rightObject, ignoreMetadata],
  );

  const first = swapped ? right : left;
  const second = swapped ? left : right;
  const crossCluster = Boolean(left && right && left.clusterId !== right.clusterId);

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = width;
    const startHeight = height;
    const onMove = (moveEvent: PointerEvent) => {
      setWidth(Math.min(Math.max(640, startWidth + moveEvent.clientX - startX), window.innerWidth - 48));
      setHeight(Math.min(Math.max(320, startHeight + moveEvent.clientY - startY), window.innerHeight - 176));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={width}
      title={tr("Diff resources")}
      subtitle={`YAML of two resources. A is the left side and B the right side.${
        crossCluster ? " The sides come from different clusters." : ""
      }`}
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="relative flex min-h-[320px] min-w-0 flex-col gap-2" style={{ height }}>
        <div className="flex shrink-0 flex-wrap items-center gap-2 text-[length:var(--type-meta)]">
          <SideTag label="A" target={first} clusterName={first ? clusterName(first.clusterId) : ""} />
          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
          <SideTag label="B" target={second} clusterName={second ? clusterName(second.clusterId) : ""} />
          <div className="ml-auto flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-theme-text-secondary">
              <input
                type="checkbox"
                checked={ignoreMetadata}
                onChange={(event) => setIgnoreMetadata(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-theme-border accent-skyhook-500"
              />
              {tr("Ignore server-managed metadata")}
            </label>
            <Button
              size="xs"
              variant="ghost"
              title={tr("Swap the left and right sides")}
              onClick={() => setSwapped((value) => !value)}
              disabled={!left || !right}
            >
              <ArrowLeftRight className="h-3 w-3" />
              {tr("Swap")}
            </Button>
          </div>
        </div>

        {error ? (
          <InlineError
            title={tr("Could not load the resources for comparison")}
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
            {tr("Reading both resources…")}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-theme-border">
            <YamlDiffEditor
              original={swapped ? rightYaml : leftYaml}
              modified={swapped ? leftYaml : rightYaml}
            />
          </div>
        )}

        <div
          role="separator"
          aria-label={tr("Resize diff")}
          title={tr("Drag to resize")}
          onPointerDown={startResize}
          className="absolute bottom-1 right-1 z-10 h-4 w-4 cursor-nwse-resize touch-none rounded-sm border-b-2 border-r-2 border-theme-text-disabled/70"
        />
      </div>
    </Modal>
  );
}

function SideTag({
  label,
  target,
  clusterName,
}: {
  label: string;
  target: ResourceKey | null;
  clusterName: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 rounded-md border border-theme-border bg-theme-elevated px-1.5 py-1">
      <span className="font-semibold text-theme-text-tertiary">{label}</span>
      <span className="min-w-0">
        <span className="block truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
          {target ? qualified(target) : "—"}
        </span>
        {target ? (
          <span className="block truncate text-[length:var(--type-meta)] text-theme-text-tertiary">{clusterName}</span>
        ) : null}
      </span>
    </span>
  );
}
