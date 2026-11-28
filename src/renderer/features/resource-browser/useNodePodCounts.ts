import { useEffect, useRef, useState } from "react";
import { api, call } from "../../lib/api";
import { sameMapValues } from "../../lib/stable";

/**
 * Maps node name → number of pods currently scheduled on it, for the Nodes
 * table's Pods bar (`used / allocatable`). The count is computed in main
 * (ClusterManager.nodePodCounts), so the renderer receives one small map per
 * refresh and never the Pod inventory.
 *
 * Only fetched while the Nodes table is on screen in an active workspace. A
 * refresh requested while hidden is deferred until the workspace is shown.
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
  const pendingRef = useRef(false);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    if (active && pendingRef.current) setNonce((value) => value + 1);
  }, [active]);

  useEffect(() => {
    if (!applicable) {
      setCounts((current) => (current.size === 0 ? current : new Map()));
      return;
    }
    if (!activeRef.current) {
      pendingRef.current = true;
      return;
    }
    pendingRef.current = false;
    let disposed = false;
    const load = async () => {
      try {
        const record = await call(api.resources.nodePodCounts({ clusterId }));
        if (disposed) return;
        const next = new Map(Object.entries(record));
        // A13: identical counts keep the previous map identity.
        setCounts((current) => (sameMapValues(current, next, (left, right) => left === right) ? current : next));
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
