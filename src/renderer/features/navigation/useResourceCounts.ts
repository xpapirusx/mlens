import { useEffect, useRef, useState } from "react";
import type { ApiResourceInfo } from "@shared/types";
import { api, errorText } from "../../lib/api";

export type CountMap = Record<string, number | null>;

export interface ResourceCounts {
  counts: CountMap;
  loading: boolean;
  error: string | null;
  /** Some counts were read, others failed (the footer says "some"). */
  partial: boolean;
  refresh: () => void;
}

const countKey = (apiVersion: string, kind: string): string => `${apiVersion}|${kind}`;

/**
 * Sidebar counts use limit=1 + metadata.remainingItemCount, so a cluster with
 * 200 kinds costs 200 tiny calls instead of full lists. With several selected
 * namespaces each kind is counted per namespace and summed.
 */
export function useResourceCounts(options: {
  clusterId: string;
  namespaces: string[];
  resources: ApiResourceInfo[];
  active: boolean;
  refreshSeconds: number;
}): ResourceCounts {
  const { clusterId, namespaces, resources, active, refreshSeconds } = options;
  const [counts, setCounts] = useState<CountMap>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const [nonce, setNonce] = useState(0);
  const generation = useRef(0);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const scopeKey = [...namespaces].sort().join(",");

  useEffect(() => {
    if (resources.length === 0) {
      setCounts((current) => (Object.keys(current).length === 0 ? current : {}));
      setLoading(false);
      setError(null);
      setPartial(false);
      return;
    }
    const current = ++generation.current;
    setLoading(true);

    const requests: Array<{ apiVersion: string; kind: string; namespace?: string }> = [];
    for (const resource of resources) {
      if (!resource.namespaced || namespaces.length === 0) {
        requests.push({ apiVersion: resource.apiVersion, kind: resource.kind });
      } else {
        for (const namespace of namespaces) {
          requests.push({ apiVersion: resource.apiVersion, kind: resource.kind, namespace });
        }
      }
    }

    void api.resources
      .counts({ clusterId, resources: requests })
      .then((results) => {
        if (current !== generation.current) return;
        const sums = new Map<string, { value: number; failed: boolean }>();
        let failures = 0;
        let firstError: string | null = null;
        for (const result of results) {
          const [clusterIdPart, apiVersion, kind, namespace] = result.key.split("|");
          if (clusterIdPart !== clusterId) continue;
          void namespace;
          const key = countKey(apiVersion, kind);
          const entry = sums.get(key) ?? { value: 0, failed: false };
          if (result.error) {
            entry.failed = true;
            failures += 1;
            firstError ??= result.error;
          } else entry.value += result.count;
          sums.set(key, entry);
        }
        const next: CountMap = {};
        for (const [key, entry] of sums) next[key] = entry.failed && entry.value === 0 ? null : entry.value;
        setCounts(next);
        setPartial(failures > 0 && failures < results.length);
        setError(
          failures > 0
            ? `${failures} of ${results.length} count request${results.length === 1 ? "" : "s"} could not be read${
                firstError ? `: ${firstError}` : ""
              }`
            : null,
        );
        setLoading(false);
      })
      .catch((countError) => {
        if (current !== generation.current) return;
        setError(errorText(countError));
        setPartial(false);
        setLoading(false);
      });

    return;
  }, [clusterId, resources, scopeKey, nonce]);

  useEffect(() => {
    if (!refreshSeconds) return;
    const interval = Math.max(120, refreshSeconds) * 1000;
    const timer = window.setInterval(() => {
      if (!activeRef.current || document.hidden) return;
      setNonce((value) => value + 1);
    }, interval);
    return () => window.clearInterval(timer);
  }, [refreshSeconds]);

  return {
    counts,
    loading,
    error,
    partial,
    refresh: () => setNonce((value) => value + 1),
  };
}

export function countFor(counts: CountMap, resource: ApiResourceInfo): number | null {
  return counts[countKey(resource.apiVersion, resource.kind)] ?? null;
}
