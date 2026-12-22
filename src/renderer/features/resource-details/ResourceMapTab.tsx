import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Focus, Minus, Network, Plus } from "lucide-react";
import type { KubeObject } from "@shared/types";
import type { RelatedGroup, OwnerChainEntry } from "./useDetailsData";
import { ownerChainKey } from "./useDetailsData";
import { getKindIcon } from "../../lib/icons";
import { resourceStatus, toneDotClass, toneTextClass, type Tone } from "../../lib/status";
import { cn } from "../../lib/cn";
import { Spinner } from "../../design-system/components/Spinner";
import { InlineError } from "../../design-system/components/EmptyState";
import { tr } from "../../lib/i18n";

const NODE_W = 200;
const NODE_H = 54;
const NODE_GAP = 12;
const HEADER_H = 24;
const COL_GAP = 46;
const MAX_PER_GROUP = 30;

interface MapNode {
  id: string;
  kind: string;
  apiVersion: string;
  name: string;
  namespace?: string;
  relationship: string;
  status?: { text: string; tone: string };
  root?: boolean;
  x: number;
  y: number;
}

interface MapColumn {
  title: string;
  nodes: MapNode[];
  x: number;
  y: number;
  height: number;
}

interface MapEdge {
  id: string;
  d: string;
}

interface MapModel {
  columns: MapColumn[];
  nodes: MapNode[];
  edges: MapEdge[];
  width: number;
  height: number;
  capped: boolean;
}

interface MapSource {
  levels: OwnerChainEntry[][];
  links: Array<{ child: string; owner: string }>;
}

/** Root-centric graph: owner-chain columns, the selected resource, then RelatedTab groups. */
function buildMap(
  root: KubeObject,
  groups: RelatedGroup[],
  hidden: Set<string>,
  ownerChain: MapSource,
): MapModel {
  const rootStatus = resourceStatus(root, root.kind);
  const rootKey = ownerChainKey({
    apiVersion: root.apiVersion,
    kind: root.kind,
    namespace: root.metadata?.namespace,
    name: root.metadata?.name,
  });
  const rootNode: MapNode = {
    id: "root",
    kind: root.kind,
    apiVersion: root.apiVersion,
    name: root.metadata?.name ?? "",
    namespace: root.metadata?.namespace,
    relationship: "Selected",
    status: { text: rootStatus.text, tone: rootStatus.tone },
    root: true,
    x: 0,
    y: 0,
  };

  const seen = new Set<string>([rootKey]);
  const chainNodes = new Map<string, MapNode>();
  const chainIds = new Set<string>();
  const chainLevels = ownerChain.levels.filter((level) => level.length > 0);
  const hasChain = chainLevels.length > 0;

  const columns: MapColumn[] = [];
  let cursorX = 0;
  const addColumn = (title: string, nodes: MapNode[]) => {
    const height = HEADER_H + 8 + nodes.length * NODE_H + Math.max(0, nodes.length - 1) * NODE_GAP;
    columns.push({ title, nodes, x: cursorX, y: 0, height });
    cursorX += NODE_W + COL_GAP;
  };

  if (hasChain) {
    [...chainLevels].reverse().forEach((level, index) => {
      const nodes: MapNode[] = [];
      for (const entry of level) {
        const id = ownerChainKey(entry);
        if (seen.has(id)) continue;
        seen.add(id);
        const node: MapNode = {
          id,
          kind: entry.kind,
          apiVersion: entry.apiVersion,
          name: entry.name,
          namespace: entry.namespace,
          relationship: "owner",
          status:
            entry.status ??
            (entry.note
              ? {
                  text: entry.note === "Owner no longer exists" ? "gone" : "unreadable",
                  tone: "warning",
                }
              : undefined),
          x: 0,
          y: 0,
        };
        nodes.push(node);
        chainNodes.set(id, node);
        chainIds.add(id);
      }
      if (nodes.length > 0) {
        addColumn(index === chainLevels.length - 1 ? "Owners" : "Ancestors", nodes);
      }
    });
  }

  const groupNodes = groups
    .filter((group) => !(hasChain && /^owners?$|^owner chain$/i.test(group.title)))
    .map((group) => {
      const nodes: MapNode[] = [];
      if (!hidden.has(group.title)) {
        for (const item of group.items.slice(0, MAX_PER_GROUP)) {
          const id = ownerChainKey(item);
          if (seen.has(id)) continue;
          seen.add(id);
          nodes.push({
            id,
            kind: item.kind,
            apiVersion: item.apiVersion,
            name: item.name,
            namespace: item.namespace,
            relationship: item.relationship || group.title,
            status: item.status,
            x: 0,
            y: 0,
          });
        }
      }
      return { title: group.title, nodes, total: group.items.length };
    });

  const owners = hasChain ? undefined : groupNodes.find((group) => /^owners?$/i.test(group.title));
  const dependents = groupNodes.filter((group) => group !== owners);

  if (!hasChain && owners && owners.nodes.length > 0) addColumn("Owners", owners.nodes);
  addColumn("Selected", [rootNode]);
  for (const group of dependents) {
    if (group.nodes.length > 0) addColumn(group.title, group.nodes);
  }

  const contentHeight = Math.max(...columns.map((column) => column.height), NODE_H + HEADER_H);
  for (const column of columns) {
    column.y = (contentHeight - column.height) / 2;
    column.nodes.forEach((node, index) => {
      node.x = column.x;
      node.y = column.y + HEADER_H + 8 + index * (NODE_H + NODE_GAP);
    });
  }

  const edges: MapEdge[] = [];
  const link = (from: MapNode, to: MapNode, id: string) => {
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x;
    const y2 = to.y + NODE_H / 2;
    const bend = Math.max(40, (x2 - x1) / 2);
    edges.push({ id, d: `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}` });
  };

  if (hasChain) {
    const nodeByKey = new Map<string, MapNode>([[rootKey, rootNode], ...chainNodes]);
    for (const relation of ownerChain.links) {
      const owner = nodeByKey.get(relation.owner);
      const child = relation.child === rootKey ? rootNode : nodeByKey.get(relation.child);
      if (owner && child) link(owner, child, `${owner.id}->${child.id}`);
    }
  } else if (owners) {
    for (const node of owners.nodes) link(node, rootNode, `${node.id}->root`);
  }

  for (const column of columns) {
    if (column === columns.find((entry) => entry.title === "Selected")) continue;
    for (const node of column.nodes) {
      if (chainIds.has(node.id)) continue;
      if (owners?.nodes.includes(node)) continue;
      link(rootNode, node, `root->${node.id}`);
    }
  }

  return {
    columns,
    nodes: columns.flatMap((column) => column.nodes),
    edges,
    width: Math.max(0, cursorX - COL_GAP),
    height: contentHeight,
    capped: groups.some((group) => group.items.length > MAX_PER_GROUP),
  };
}

/**
 * Resource map for the selected object: a pannable/zoomable canvas with the
 * object at its centre and every relationship RelatedTab knows about around it.
 * Opening a node navigates the pane to that resource, whose own map then shows
 * the next hop; this keeps the graph honest without fetching the whole cluster.
 */
export function ResourceMapTab({
  object,
  groups,
  ownerLevels,
  ownerLinks,
  loading,
  error,
  warnings,
  onNavigate,
  onRetry,
}: {
  object: KubeObject;
  groups: RelatedGroup[];
  ownerLevels: OwnerChainEntry[][];
  ownerLinks: Array<{ child: string; owner: string }>;
  loading: boolean;
  error: string | null;
  warnings: string[];
  onNavigate: (kind: string, name: string, namespace?: string, apiVersion?: string) => void;
  onRetry: () => void;
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const containerRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);

  const model = useMemo(
    () => buildMap(object, groups, hidden, { levels: ownerLevels, links: ownerLinks }),
    [object, groups, hidden, ownerLevels, ownerLinks],
  );
  // Refit only when the resource itself changes, not on every status poll.
  const rootKey = object.metadata?.uid ?? `${object.metadata?.namespace ?? ""}/${object.metadata?.name ?? ""}`;

  const fit = useCallback(() => {
    const element = containerRef.current;
    if (!element || model.width <= 0 || model.height <= 0) return;
    const rect = element.getBoundingClientRect();
    const pad = 56;
    const k = Math.min(
      1.25,
      Math.max(0.12, Math.min((rect.width - pad * 2) / model.width, (rect.height - pad * 2) / model.height)),
    );
    setView({
      k,
      x: (rect.width - model.width * k) / 2,
      y: (rect.height - model.height * k) / 2,
    });
  }, [model.width, model.height]);

  useLayoutEffect(() => {
    fit();
  }, [fit, rootKey]);

  // Wheel zoom needs preventDefault; React's synthetic wheel listener is
  // passive in this setup, so bind it directly and keep the cursor anchored.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0012);
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      setView((current) => {
        const k = Math.min(2.5, Math.max(0.12, current.k * factor));
        const ratio = k / current.k;
        return {
          k,
          x: pointerX - (pointerX - current.x) * ratio,
          y: pointerY - (pointerY - current.y) * ratio,
        };
      });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const element = containerRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    setView((current) => {
      const k = Math.min(2.5, Math.max(0.12, current.k * factor));
      const ratio = k / current.k;
      return {
        k,
        x: centerX - (centerX - current.x) * ratio,
        y: centerY - (centerY - current.y) * ratio,
      };
    });
  };

  const toggleGroup = (title: string) => {
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

  const relatedCount = Math.max(0, model.nodes.length - 1);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-theme-border bg-theme-base px-2 py-1">
        <Network className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
        <span className="text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
          {tr("Map")}
        </span>
        {groups.map((group) => {
          const isHidden = hidden.has(group.title);
          return (
            <button
              key={group.title}
              type="button"
              aria-pressed={!isHidden}
              onClick={() => toggleGroup(group.title)}
              className={cn(
                "flex h-5 items-center gap-1 rounded border px-1.5 text-[length:var(--type-meta)] transition-colors",
                isHidden
                  ? "border-theme-border text-theme-text-disabled hover:text-theme-text-secondary"
                  : "border-skyhook-500/40 bg-skyhook-500/10 text-theme-text-primary hover:bg-skyhook-500/15",
              )}
              title={isHidden ? `Show ${group.title}` : `Hide ${group.title}`}
            >
              {group.title}
              <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {group.items.length}
              </span>
            </button>
          );
        })}
        <span className="ml-auto shrink-0 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {relatedCount} {tr("related ·")} {model.edges.length} {tr("links")}
        </span>
      </div>

      {error ? (
        <div className="p-3">
          <InlineError
            title={tr("Could not build the resource map")}
            message={error}
            action={
              <button
                type="button"
                className="rounded border border-theme-border px-2 py-0.5 text-[length:var(--type-meta)] text-theme-text-secondary hover:bg-theme-hover"
                onClick={onRetry}
              >
                Retry
              </button>
            }
          />
        </div>
      ) : null}

      {!error && (model.capped || warnings.length > 0) ? (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-theme-border bg-theme-base px-2 py-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {model.capped ? (
            <span>{tr("Map shows the first")} {MAX_PER_GROUP} {tr("entries per group; open Related for the full list.")}</span>
          ) : null}
          {warnings.length > 0 ? (
            <span className="text-status-warning" title={warnings.join("\n")}>
              {warnings.length} {tr("relation")}{warnings.length === 1 ? "" : "s"} {tr("could not be read")}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        ref={containerRef}
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-theme-base active:cursor-grabbing"
        style={{
          backgroundImage: "radial-gradient(circle, var(--border-subtle) 1px, transparent 1px)",
          backgroundSize: "16px 16px",
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          panRef.current = { sx: event.clientX, sy: event.clientY, x: view.x, y: view.y };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const pan = panRef.current;
          if (!pan) return;
          setView((current) => ({
            ...current,
            x: pan.x + event.clientX - pan.sx,
            y: pan.y + event.clientY - pan.sy,
          }));
        }}
        onPointerUp={(event) => {
          panRef.current = null;
          try {
            event.currentTarget.releasePointerCapture(event.pointerId);
          } catch {
            // capture may already be gone
          }
        }}
        onPointerCancel={() => {
          panRef.current = null;
        }}
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            width: model.width,
            height: model.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
            transformOrigin: "0 0",
          }}
        >
          <svg
            width={model.width}
            height={model.height}
            className="pointer-events-none absolute left-0 top-0 overflow-visible"
            aria-hidden="true"
          >
            {model.edges.map((edge) => (
              <path
                key={edge.id}
                d={edge.d}
                fill="none"
                stroke="var(--border-emphasis)"
                strokeWidth={1.1}
                opacity={0.7}
              />
            ))}
          </svg>

          {model.columns.map((column) => (
            <div
              key={column.title}
              className="absolute flex items-center justify-between gap-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary"
              style={{ left: column.x, top: column.y, width: NODE_W }}
            >
              <span className="truncate">{column.title}</span>
              <span className="font-mono">{column.nodes.length}</span>
            </div>
          ))}

          {model.nodes.map((node) => {
            const group = node.apiVersion.includes("/") ? node.apiVersion.split("/")[0] : "";
            const Icon = getKindIcon(node.kind, group);
            const tone = (node.status?.tone ?? "neutral") as Tone;
            return (
              <button
                key={node.id}
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  if (node.root) {
                    fit();
                    return;
                  }
                  onNavigate(node.kind, node.name, node.namespace, node.apiVersion);
                }}
                className={cn(
                  "absolute flex flex-col justify-center gap-0.5 rounded-lg border bg-theme-surface px-2.5 text-left shadow-theme-sm transition-colors focus-ring",
                  node.root
                    ? "border-skyhook-500/70 ring-1 ring-skyhook-500/25"
                    : "border-theme-border hover:border-theme-border-emphasis hover:bg-theme-hover/40",
                )}
                style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                title={`${node.kind}/${node.name}${node.namespace ? ` · ${node.namespace}` : ""}\n${node.relationship}`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      node.root ? "text-skyhook-400" : "text-theme-text-tertiary",
                    )}
                  />
                  <span className="shrink-0 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                    {node.kind}
                  </span>
                  {node.namespace ? (
                    <span className="min-w-0 truncate text-[length:var(--type-meta)] text-theme-text-disabled">
                      {node.namespace}
                    </span>
                  ) : null}
                  <span className="ml-auto flex shrink-0 items-center gap-1">
                    <span className={cn("h-1.5 w-1.5 rounded-full", toneDotClass(tone))} />
                    <span className={cn("text-[length:var(--type-meta)]", toneTextClass(tone))}>
                      {node.status?.text ?? ""}
                    </span>
                  </span>
                </div>
                <div className="truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                  {node.name}
                </div>
              </button>
            );
          })}
        </div>

        <div className="absolute right-2 top-2 flex flex-col gap-1 rounded-md border border-theme-border bg-theme-surface/95 p-0.5 shadow-theme-sm">
          <ZoomButton label="Zoom in" onClick={() => zoomBy(1.2)}>
            <Plus className="h-3.5 w-3.5" />
          </ZoomButton>
          <ZoomButton label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
            <Minus className="h-3.5 w-3.5" />
          </ZoomButton>
          <ZoomButton label="Fit to view" onClick={fit}>
            <Focus className="h-3.5 w-3.5" />
          </ZoomButton>
        </div>

        {loading && groups.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center bg-theme-base/70">
            <Spinner label="Building the resource map…" />
          </div>
        ) : null}
        {!loading && !error && groups.length === 0 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
            <div className="rounded-md border border-theme-border bg-theme-surface/95 px-3 py-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary shadow-theme-sm">
              {tr("No related resources were found for this object.")}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ZoomButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
    >
      {children}
    </button>
  );
}
