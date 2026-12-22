import { useEffect, useMemo, useState } from "react";
import { Activity, Copy, RotateCcw } from "lucide-react";
import type { AppMetrics, AppPerfStats, RequestGovernorStats } from "@shared/types";
import { Modal } from "../design-system/components/Modal";
import { Button } from "../design-system/components/Button";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { clearPerfSamples, perfSamples, type PerfSample } from "../lib/perf";
import { copyText } from "../lib/clipboard";
import { cn } from "../lib/cn";
import { tr } from "../lib/i18n";

interface MeasureSummary {
  name: string;
  count: number;
  last: number;
  avg: number;
  max: number;
  detail?: string;
}

function summarize(samples: PerfSample[]): MeasureSummary[] {
  const byName = new Map<string, { count: number; total: number; max: number; last: number; detail?: string }>();
  for (const sample of samples) {
    const current = byName.get(sample.name);
    if (!current) {
      byName.set(sample.name, {
        count: 1,
        total: sample.ms,
        max: sample.ms,
        last: sample.ms,
        detail: sample.detail,
      });
      continue;
    }
    current.count += 1;
    current.total += sample.ms;
    current.max = Math.max(current.max, sample.ms);
    current.last = sample.ms;
    if (sample.detail) current.detail = sample.detail;
  }
  return [...byName.entries()]
    .map(([name, value]) => ({
      name,
      count: value.count,
      last: value.last,
      avg: value.total / value.count,
      max: value.max,
      detail: value.detail,
    }))
    .sort((left, right) => right.max - left.max);
}

function ms(value: number): string {
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
}

export function PerformanceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [metrics, setMetrics] = useState<AppMetrics | null>(null);
  const [perf, setPerf] = useState<AppPerfStats | null>(null);
  const [samples, setSamples] = useState<PerfSample[]>([]);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const load = () => {
      if (disposed) return;
      setSamples(perfSamples());
      void api.app
        .metrics()
        .then((value) => !disposed && setMetrics(value))
        .catch(() => undefined);
      void api.app
        .perfStats()
        .then((value) => !disposed && setPerf(value))
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 1_500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [open]);

  const summaries = useMemo(() => summarize(samples), [samples]);
  const governors: RequestGovernorStats[] = perf?.governors ?? [];
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } })
    .memory;

  const copyReport = () => {
    copyText(
      JSON.stringify(
        {
          at: new Date().toISOString(),
          metrics,
          heap: heap
            ? { used: heap.usedJSHeapSize, limit: heap.jsHeapSizeLimit }
            : null,
          governors,
          measures: summaries,
        },
        null,
        2,
      ),
      "Performance report copied",
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={860}
      title={tr("Performance")}
      subtitle={tr("Renderer User Timing samples and the main-process Kubernetes request governor.")}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              clearPerfSamples();
              setSamples([]);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {tr("Clear samples")}
          </Button>
          <Button variant="ghost" onClick={copyReport}>
            <Copy className="h-3.5 w-3.5" />
            {tr("Copy report")}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {tr("Close")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="CPU" value={metrics ? `${metrics.cpuPercent.toFixed(1)}%` : "—"} />
          <Stat label="RAM" value={metrics ? formatBytes(metrics.memoryBytes) : "—"} />
          <Stat label="JS heap" value={heap ? formatBytes(heap.usedJSHeapSize) : "—"} />
          <Stat
            label="API queue"
            value={`${governors.reduce((sum, entry) => sum + entry.inFlight, 0)} running · ${governors.reduce(
              (sum, entry) => sum + entry.queued,
              0,
            )} queued`}
          />
        </div>

        <section className="space-y-1.5">
          <h3 className="text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
            {tr("Request governor")}
          </h3>
          <div className="overflow-hidden rounded-lg border border-theme-border">
            {governors.length === 0 ? (
              <div className="px-3 py-4 text-[length:var(--type-chrome)] text-theme-text-tertiary">
                {tr("No Kubernetes requests yet in this session.")}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[length:var(--type-meta)]">
                  <thead className="bg-theme-base text-left text-theme-text-tertiary">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">{tr("Server")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Run")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Queue")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Done")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">429</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Last")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Avg")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Max")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Pause")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {governors.map((entry) => (
                      <tr key={entry.server} className="border-t border-theme-border text-theme-text-secondary">
                        <td className="max-w-[18rem] truncate px-2 py-1.5 font-mono" title={entry.server}>
                          {entry.server}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono">{entry.inFlight}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{entry.queued}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{entry.completed}</td>
                        <td className={cn("px-2 py-1.5 text-right font-mono", entry.throttled > 0 && "text-status-warning")}>
                          {entry.throttled}
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.lastMs)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.avgMs)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.maxMs)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">
                          {entry.retryAfterMs > 0 ? `${Math.ceil(entry.retryAfterMs / 1000)}s` : "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
            {tr("User Timing")}
          </h3>
          <div className="overflow-hidden rounded-lg border border-theme-border">
            {summaries.length === 0 ? (
              <div className="flex items-center gap-2 px-3 py-4 text-[length:var(--type-chrome)] text-theme-text-tertiary">
                <Activity className="h-4 w-4" />
                {tr("Interact with a table to collect samples.")}
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full border-collapse text-[length:var(--type-meta)]">
                  <thead className="sticky top-0 bg-theme-base text-left text-theme-text-tertiary">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">{tr("Measure")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Count")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Last")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Avg")}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{tr("Max")}</th>
                      <th className="px-2 py-1.5 font-medium">{tr("Latest detail")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.map((entry) => (
                      <tr key={entry.name} className="border-t border-theme-border text-theme-text-secondary">
                        <td className="px-2 py-1.5 font-mono text-theme-text-primary">{entry.name}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{entry.count}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.last)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.avg)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{ms(entry.max)}</td>
                        <td className="max-w-[18rem] truncate px-2 py-1.5 text-theme-text-tertiary" title={entry.detail}>
                          {entry.detail ?? "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-theme-border bg-theme-surface px-3 py-2">
      <div className="text-[length:var(--type-meta)] uppercase tracking-wider text-theme-text-tertiary">{label}</div>
      <div className="mt-0.5 font-mono text-[length:var(--type-chrome)] text-theme-text-primary">{value}</div>
    </div>
  );
}
