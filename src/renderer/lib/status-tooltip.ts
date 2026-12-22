import { useEffect, useState } from "react";
import type { ClusterId, KubeObject } from "@shared/types";
import { resourceStatus } from "./status";
import { TOOLTIP_TEXT_LIMIT } from "./text";

/**
 * The table's Status column used to render every condition (and its message)
 * straight from the list payload. On resources with dozens of conditions — or
 * one 150 KB Fleet message — that made the table heavy. The cell now fetches a
 * compact, capped snapshot only when the tooltip opens.
 */
export const STATUS_TOOLTIP_CONDITION_LIMIT = 10;
const DETAIL_LIMIT = TOOLTIP_TEXT_LIMIT;
const CONDITION_MESSAGE_LIMIT = TOOLTIP_TEXT_LIMIT;
const CACHE_TTL_MS = 20_000;
const CACHE_MAX = 40;

export interface StatusConditionSummary {
  type?: string;
  status?: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
  lastUpdateTime?: string;
}

export interface StatusSnapshot {
  /** `resourceStatus(...).detail`, clamped for a hover card. */
  detail?: string;
  /** Newest `STATUS_TOOLTIP_CONDITION_LIMIT` conditions, messages clamped. */
  conditions: StatusConditionSummary[];
  /** How many conditions the object actually reports. */
  conditionCount: number;
}

const cache = new Map<string, { at: number; value: StatusSnapshot }>();
const inflight = new Map<string, Promise<StatusSnapshot>>();

/** Drop cached snapshots for a closed cluster (or everything for tests). */
export function clearStatusTooltipCache(clusterId?: ClusterId): void {
  if (!clusterId) {
    cache.clear();
    inflight.clear();
    return;
  }
  const prefix = `${clusterId}|`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
  for (const key of [...inflight.keys()]) {
    if (key.startsWith(prefix)) inflight.delete(key);
  }
}

export function truncateStatusText(text: string, limit = DETAIL_LIMIT): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function conditionTime(condition: Record<string, any>): number {
  return new Date(condition.lastTransitionTime ?? condition.lastUpdateTime ?? 0).getTime() || 0;
}

/** Newest-first, capped and clamped conditions for a hover card. */
export function summarizeConditions(
  raw: Array<Record<string, any>>,
  limit = STATUS_TOOLTIP_CONDITION_LIMIT,
): { conditions: StatusConditionSummary[]; conditionCount: number } {
  const sorted = [...raw].sort((left, right) => conditionTime(right) - conditionTime(left));
  return {
    conditionCount: raw.length,
    conditions: sorted.slice(0, limit).map((condition) => ({
      type: typeof condition.type === "string" ? condition.type : undefined,
      status: typeof condition.status === "string" ? condition.status : undefined,
      reason: typeof condition.reason === "string" ? condition.reason : undefined,
      message:
        typeof condition.message === "string"
          ? truncateStatusText(condition.message, CONDITION_MESSAGE_LIMIT)
          : undefined,
      lastTransitionTime:
        typeof condition.lastTransitionTime === "string" ? condition.lastTransitionTime : undefined,
      lastUpdateTime: typeof condition.lastUpdateTime === "string" ? condition.lastUpdateTime : undefined,
    })),
  };
}

function summarize(object: KubeObject, kind: string): StatusSnapshot {
  const status = resourceStatus(object, kind);
  const { conditions, conditionCount } = summarizeConditions(
    Array.isArray(object.status?.conditions) ? (object.status.conditions as Array<Record<string, any>>) : [],
  );
  return {
    detail: status.detail ? truncateStatusText(status.detail) : undefined,
    conditions,
    conditionCount,
  };
}

/**
 * One `resources.get` per row, cached briefly and shared between concurrent
 * hovers. Only the compact snapshot is retained; the full object (Fleet bundles
 * can be megabytes) is released immediately.
 */
export function loadStatusSnapshot(
  clusterId: ClusterId,
  resource: { apiVersion: string; kind: string; namespace?: string; name: string },
): Promise<StatusSnapshot> {
  const key = `${clusterId}|${resource.apiVersion}|${resource.kind}|${resource.namespace ?? ""}|${resource.name}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    // Refresh LRU position.
    cache.delete(key);
    cache.set(key, cached);
    return Promise.resolve(cached.value);
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const full = await window.mlens.resources.get({
      clusterId,
      apiVersion: resource.apiVersion,
      kind: resource.kind,
      namespace: resource.namespace,
      name: resource.name,
    });
    const value = summarize(full, resource.kind);
    cache.set(key, { at: Date.now(), value });
    if (cache.size > CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return value;
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, promise);
  return promise;
}

export interface LazyStatusState {
  loading: boolean;
  snapshot: StatusSnapshot | null;
  error: boolean;
}

/**
 * Loads a Status snapshot when `open` flips to true. Closed rows do no work at
 * all, so scrolling a large inventory never fetches statuses in the background.
 */
export function useStatusSnapshot(
  clusterId: ClusterId | undefined,
  object: KubeObject,
  open: boolean,
): LazyStatusState {
  const [state, setState] = useState<LazyStatusState>({ loading: false, snapshot: null, error: false });
  const apiVersion = typeof object.apiVersion === "string" ? object.apiVersion : "";
  const kind = typeof object.kind === "string" ? object.kind : "";
  const name = object.metadata?.name ?? "";
  const namespace = object.metadata?.namespace;
  const identity = `${clusterId ?? ""}|${apiVersion}|${kind}|${namespace ?? ""}|${name}`;

  // A different row must never show the previous row's snapshot.
  useEffect(() => {
    setState({ loading: false, snapshot: null, error: false });
  }, [identity]);

  useEffect(() => {
    // Helm releases are synthetic rows: there is no API object to read.
    if (!open || !clusterId || !apiVersion || !kind || !name || apiVersion === "helm.sh/v1") return;
    let alive = true;
    setState((current) => ({ ...current, loading: true, error: false }));
    loadStatusSnapshot(clusterId, { apiVersion, kind, namespace, name })
      .then((snapshot) => {
        if (alive) setState({ loading: false, snapshot, error: false });
      })
      .catch(() => {
        if (alive) setState((current) => ({ ...current, loading: false, error: true }));
      });
    return () => {
      alive = false;
    };
  }, [open, clusterId, apiVersion, kind, namespace, name]);

  return state;
}
