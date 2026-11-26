import { useEffect, useRef, useState } from "react";
import { api, call } from "../../lib/api";
import { sameMapValues } from "../../lib/stable";

const PAGE_LIMIT = 2000;
const MAX_PAGES = 10;

/**
 * Maps node name → number of pods currently scheduled on it, for the Nodes
 * table's Pods bar (`used / allocatable`). Only fetched while a Nodes table is
 * on screen. Pods are listed once cluster-wide and counted here, so one refresh
 * costs a few paged list calls instead of one request per node.
 */
export function useNodePodCounts({
  clusterId,
  active,
  applicable = true,
  refreshSeconds,
}: {
  clusterId: string;
  active: boolean;
  /** The Nodes table is selected, regardless of workspace visibility. */
  applicable?: boolean;
  refreshSeconds: number;
}): Map<string, number> {
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [nonce, setNonce] = useState(0);
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    if (!applicable) {
      setCounts((current) => (current.size === 0 ? current : new Map()));
      return;
    }
    let disposed = false;
    const load = async () => {
      const next = new Map<string, number>();
      let token: string | undefined;
      let pages = 0;
      try {
        do {
          const result = await call(
            api.resources.list({
              clusterId,
              apiVersion: "v1",
              kind: "Pod",
              limit: PAGE_LIMIT,
              continueToken: token,
            }),
          );
          if (disposed) return;
          for (const pod of result.items) {
            const node = pod.spec?.nodeName;
            if (typeof node === "string" && node) next.set(node, (next.get(node) ?? 0) + 1);
          }
          token = result.continueToken;
          pages += 1;
        } while (token && pages < MAX_PAGES);
        if (!disposed) {
          // A13: identical counts keep the previous map identity.
          setCounts((current) => (sameMapValues(current, next, (left, right) => left === right) ? current : next));
        }
      } catch {
        // Counts are an enhancement; on failure the cell falls back to "–"
        // instead of inventing zero.
      }
    };
    void load();
    return () => {
      disposed = true;
    };
  }, [applicable, clusterId, nonce]);

  useEffect(() => {
    if (!applicable || !refreshSeconds) return;
    const interval = window.setInterval(() => {
      if (!activeRef.current || document.hidden) return;
      setNonce((value) => value + 1);
    }, Math.max(30, refreshSeconds) * 1000);
    return () => window.clearInterval(interval);
  }, [applicable, refreshSeconds]);

  return counts;
}
