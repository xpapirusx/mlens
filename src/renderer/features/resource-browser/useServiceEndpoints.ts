import { useEffect, useMemo, useRef, useState } from "react";
import type { ApiResourceInfo, KubeObject } from "@shared/types";
import { listAllItems } from "../../lib/list-all";
import { sameMapValues } from "../../lib/stable";

const ENDPOINTS_MAX_PAGES = 10;

/**
 * Maps `${namespace}/${service}` → the number of ready addresses behind it,
 * read from the core `Endpoints` objects. Only fetched while a Service table is
 * on screen: one request per namespace scope, nothing at all for other kinds.
 * Missing entries mean "not fetched", which the Endpoints cell renders as "–"
 * rather than pretending the Service has no backends.
 */
export function useServiceEndpoints({
  clusterId,
  resource,
  namespaces,
  active,
  refreshSeconds,
}: {
  clusterId: string;
  resource: ApiResourceInfo | undefined;
  namespaces: string[];
  active: boolean;
  refreshSeconds: number;
}): Map<string, number> {
  const [endpoints, setEndpoints] = useState<KubeObject[]>([]);
  const [nonce, setNonce] = useState(0);
  const stableRef = useRef<Map<string, number>>(new Map());
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  const applicable = !resource?.isCrd && resource?.kind === "Service";
  const scopeKey = namespaces.join("|");

  useEffect(() => {
    if (!applicable) {
      setEndpoints([]);
      return;
    }
    let disposed = false;
    const load = async () => {
      const scopes = namespaces.length ? namespaces : [undefined];
      const results = await Promise.allSettled(
        scopes.map((namespace) =>
          listAllItems({ clusterId, apiVersion: "v1", kind: "Endpoints", namespace }, 2000, ENDPOINTS_MAX_PAGES),
        ),
      );
      if (disposed) return;
      const found: KubeObject[] = [];
      for (const result of results) {
        if (result.status === "fulfilled") found.push(...result.value.items);
      }
      setEndpoints(found);
    };
    void load();
    return () => {
      disposed = true;
    };
  }, [applicable, clusterId, scopeKey, nonce]);

  useEffect(() => {
    if (!applicable || !refreshSeconds) return;
    const interval = window.setInterval(() => {
      if (!activeRef.current || document.hidden) return;
      setNonce((value) => value + 1);
    }, Math.max(30, refreshSeconds) * 1000);
    return () => window.clearInterval(interval);
  }, [applicable, refreshSeconds]);

  return useMemo(() => {
    const built = new Map<string, number>();
    for (const item of endpoints) {
      const namespace = item.metadata?.namespace ?? "";
      const name = item.metadata?.name ?? "";
      const subsets = (item.subsets ?? []) as Array<{ addresses?: unknown[] }>;
      let count = 0;
      for (const subset of subsets) count += (subset.addresses ?? []).length;
      built.set(`${namespace}/${name}`, count);
    }
    // A13: unchanged content keeps the previous identity (see lib/stable.ts).
    if (sameMapValues(stableRef.current, built, (left, right) => left === right)) return stableRef.current;
    stableRef.current = built;
    return built;
  }, [endpoints]);
}
