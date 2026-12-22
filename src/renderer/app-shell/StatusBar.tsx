import { useEffect, useState } from "react";
import { ChevronRight, CircleCheck, CircleExclamationPoint, LoaderCircle } from "lucide-react";
import type { AppMetrics } from "@shared/types";
import { useCatalogStore, useSettingsSlice } from "../stores/catalog-store";
import { useSessionStore } from "../stores/session-store";
import { api } from "../lib/api";
import { useAppInfo } from "../lib/use-app-info";
import { formatBytes } from "../lib/format";
import { kindLabel } from "../lib/icons";
import { cn } from "../lib/cn";
import { Tooltip } from "../design-system/components/Tooltip";
import { ChangelogDialog } from "./ChangelogDialog";
import { PerformanceDialog } from "./PerformanceDialog";
import { tr } from "../lib/i18n";

export function StatusBar({ activeClusterId }: { activeClusterId: string | null }) {
  const settings = useSettingsSlice((current) => ({
    showPerformanceMetrics: current?.showPerformanceMetrics,
    refreshIntervalSeconds: current?.refreshIntervalSeconds,
  }));
  const sources = useCatalogStore((state) => state.sources);
  const clusters = useCatalogStore((state) => state.clusters);
  const health = useCatalogStore((state) => state.health);
  // A14: only the two session fields the bar renders — not the whole session.
  const connected = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.status === "connected" : false),
  );
  const activeContext = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.info?.context : undefined),
  );
  const selectedNamespaces = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.selectedNamespaces : undefined),
  );
  const selectedKind = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.selectedKind : null),
  );
  const locationLabel = selectedKind
    ? selectedKind.kind === "__overview__"
      ? "Overview"
      : kindLabel(selectedKind.kind)
    : null;
  const info = useAppInfo();
  const [metrics, setMetrics] = useState<AppMetrics | null>(null);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [performanceOpen, setPerformanceOpen] = useState(false);
  const showMetrics = settings?.showPerformanceMetrics ?? false;

  useEffect(() => {
    const open = () => setChangelogOpen(true);
    window.addEventListener("mlens:open-changelog", open);
    return () => window.removeEventListener("mlens:open-changelog", open);
  }, []);

  useEffect(() => {
    if (!showMetrics) {
      setMetrics(null);
      return;
    }
    let disposed = false;
    const load = () => {
      if (document.hidden) return;
      void api.app
        .metrics()
        .then((usage) => {
          if (!disposed) setMetrics(usage);
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 5_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [showMetrics]);

  const activeCluster = clusters.find((cluster) => cluster.id === activeClusterId);
  const clusterHealth = activeClusterId ? health[activeClusterId] : undefined;

  return (
    <>
      <footer
        aria-label={tr("Application status")}
        className="flex h-[var(--shell-statusbar-height)] shrink-0 items-center gap-2 border-t border-theme-border bg-theme-base px-3 text-[length:var(--type-meta)] text-theme-text-tertiary"
      >
      <span className="flex items-center gap-1">
        {connected ? (
          <CircleCheck aria-hidden="true" className="h-2.5 w-2.5 text-status-success" />
        ) : clusterHealth?.status === "error" ? (
          <CircleExclamationPoint aria-hidden="true" className="h-2.5 w-2.5 text-status-error" />
        ) : activeClusterId ? (
          <LoaderCircle aria-label={tr("Connecting")} className="h-2.5 w-2.5 animate-spin" />
        ) : (
          <span className="h-1.5 w-1.5 rounded-full bg-theme-text-disabled" />
        )}
        {activeCluster ? activeCluster.name : "No active cluster"}
        {locationLabel ? (
          <span className="flex min-w-0 items-center gap-0.5">
            <ChevronRight aria-hidden="true" className="h-2.5 w-2.5 shrink-0 text-theme-text-disabled" />
            <span className="max-w-[10rem] truncate text-theme-text-secondary">{locationLabel}</span>
          </span>
        ) : null}
        {connected && clusterHealth?.latencyMs ? (
          <span className="font-mono text-theme-text-disabled">{clusterHealth.latencyMs}{tr("ms")}</span>
        ) : null}
      </span>
      <span className="text-theme-text-disabled">·</span>
      <span>
        {clusters.length} {tr("cluster")}{clusters.length === 1 ? "" : "s"} · {sources.length} {tr("kubeconfig source")}
        {sources.length === 1 ? "" : "s"}
      </span>
      {settings && settings.refreshIntervalSeconds === 0 ? (
        <>
          <span className="text-theme-text-disabled">·</span>
          <span className="text-status-warning">{tr("Auto-refresh off")}</span>
        </>
      ) : null}

      <span className="ml-auto hidden items-center gap-2 sm:flex">
        {activeContext ? (
          <span className="max-w-[16rem] truncate font-mono text-theme-text-disabled" title={activeContext}>
            {activeContext}
          </span>
        ) : null}
        {activeClusterId && connected ? (
          <span
            className="flex items-center gap-1 rounded border border-theme-border/70 px-1 font-mono text-theme-text-tertiary"
            title={
              selectedNamespaces && selectedNamespaces.length > 0
                ? `Namespace scope: ${selectedNamespaces.join(", ")}`
                : tr("Namespace scope: all namespaces")
            }
          >
            <span className="text-theme-text-disabled">{tr("ns")}</span>
            <span className="max-w-[12rem] truncate">
              {selectedNamespaces && selectedNamespaces.length > 0
                ? selectedNamespaces.length === 1
                  ? selectedNamespaces[0]
                  : `${selectedNamespaces.length} selected`
                : "all"}
            </span>
          </span>
        ) : null}
        {showMetrics ? (
          <button
            type="button"
            onClick={() => setPerformanceOpen(true)}
            className="whitespace-nowrap rounded px-1 font-mono text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
            title={tr("Total CPU and memory across mLens processes — open the performance panel")}
            aria-label={tr("Open the performance panel")}
          >
            {metrics
              ? `CPU ${metrics.cpuPercent.toFixed(1)}% · RAM ${formatBytes(metrics.memoryBytes)}`
              : "Performance…"}
          </button>
        ) : null}
        <span className={cn("text-theme-text-disabled")}>
          {tr("Electron")} {info?.electron ?? "—"} {tr("· Node")} {info?.node ?? "—"}
        </span>
        <Tooltip
          side="top"
          content={
            <div className="space-y-0.5">
              <div className="font-medium text-theme-text-primary">{tr("mLens")} {info?.version ?? ""}</div>
              <div>{tr("Open the changelog and the feature FAQ.")}</div>
            </div>
          }
        >
          <button
            type="button"
            onClick={() => setChangelogOpen(true)}
            className="-mx-1 rounded px-1 text-theme-text-secondary transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
            aria-label={tr("View changelog")}
          >
            {tr("mLens")} {info?.version ?? "—"}
          </button>
        </Tooltip>
      </span>
      </footer>
      <ChangelogDialog open={changelogOpen} onClose={() => setChangelogOpen(false)} version={info?.version} />
      <PerformanceDialog open={performanceOpen} onClose={() => setPerformanceOpen(false)} />
    </>
  );
}
