import { useEffect, useState } from "react";
import type { ClusterUsageHistory } from "@shared/types";
import { api, call, errorText } from "../../lib/api";

/**
 * Aggregated cluster CPU/memory samples. The main process samples nodes every
 * 30s while the overview is open and keeps one hour; this hook re-reads the
 * ring every 15s.
 */
export function useClusterUsage({
  clusterId,
  active,
  refreshMs = 15_000,
}: {
  clusterId: string;
  active: boolean;
  refreshMs?: number;
}): { history: ClusterUsageHistory | null; error: string | null; loading: boolean } {
  const [history, setHistory] = useState<ClusterUsageHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const load = async () => {
      if (document.hidden) return;
      setLoading(true);
      try {
        const next = await call(api.metrics.clusterHistory({ clusterId }));
        if (!disposed) {
          setHistory(next);
          setError(null);
        }
      } catch (reason) {
        if (!disposed) setError(errorText(reason));
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), refreshMs);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [active, clusterId, refreshMs]);

  return { history, error, loading };
}
