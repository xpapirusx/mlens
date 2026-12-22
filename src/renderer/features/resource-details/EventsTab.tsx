import { useMemo, useState } from "react";
import type { KubeObject } from "@shared/types";
import { cn } from "../../lib/cn";
import { formatRelativeTime, formatTimestamp } from "../../lib/format";
import { eventFacts } from "../../lib/events";
import { Spinner } from "../../design-system/components/Spinner";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Button } from "../../design-system/components/Button";
import { AlertTriangle, Info } from "lucide-react";
import { tr } from "../../lib/i18n";

export function EventsTab({
  events,
  loading,
  error,
  truncated = false,
  onRetry,
}: {
  events: KubeObject[];
  loading: boolean;
  error: string | null;
  /** The page cap was reached; older events are not shown. */
  truncated?: boolean;
  onRetry: () => void;
}) {
  const [warningsOnly, setWarningsOnly] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    return events.filter((event) => {
      const facts = eventFacts(event);
      if (warningsOnly && facts.type !== "Warning") return false;
      const term = query.trim().toLowerCase();
      if (!term) return true;
      return `${facts.reason} ${facts.message} ${facts.source?.component}`.toLowerCase().includes(term);
    });
  }, [events, warningsOnly, query]);

  if (loading && events.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner label="Loading events…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4">
        <InlineError
          title={tr("Could not load events")}
          message={error}
          action={
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  const filteredOut = events.length > 0 && filtered.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-theme-border bg-theme-base px-3">
        <label className="flex cursor-pointer items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary">
          <input
            type="checkbox"
            checked={warningsOnly}
            onChange={(event) => setWarningsOnly(event.target.checked)}
            className="h-3 w-3 rounded border-theme-border accent-skyhook-500"
          />
          {tr("Warnings only")}
        </label>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tr("Filter events…")}
          className="ml-auto h-6 w-56 rounded border border-theme-border bg-theme-elevated px-2 text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
        />
        {truncated ? (
          <span
            className="text-[length:var(--type-meta)] text-status-warning"
            title={tr("The API returned more pages than the Events tab follows; narrow the time range or use the Events table for the full set.")}
          >
            {tr("first page(s)")}
          </span>
        ) : null}
        <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {filtered.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Info />}
            title={filteredOut ? tr("No matching events") : tr("No events")}
            description={
              filteredOut
                ? "Clear the filter or turn off Warnings only to see every event for this resource."
                : "Kubernetes events are retained for about an hour by default. Nothing matched this resource."
            }
            action={
              filteredOut ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setWarningsOnly(false);
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          filtered.map((event, index) => {
            const facts = eventFacts(event);
            const warning = facts.type === "Warning";
            return (
              <div
                key={`${event.metadata?.uid ?? index}`}
                className={cn(
                  "rounded-md border-l-2 px-2.5 py-2",
                  warning
                    ? "border-status-error-border bg-status-error-bg"
                    : "border-skyhook-500/60 bg-theme-elevated/40",
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {warning ? (
                    <AlertTriangle className="h-3 w-3 text-status-error" />
                  ) : (
                    <Info className="h-3 w-3 text-skyhook-400" />
                  )}
                  <span className="text-[length:var(--type-body)] font-medium text-theme-text-primary">
                    {facts.reason || "Event"}
                  </span>
                  <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                    {facts.source?.component}
                    {facts.source?.host ? ` · ${facts.source.host}` : ""}
                  </span>
                  {facts.count > 1 ? (
                    <span className="badge-sm status-unknown">×{facts.count}</span>
                  ) : null}
                  <span
                    className="ml-auto text-[length:var(--type-meta)] text-theme-text-disabled"
                    title={formatTimestamp(facts.timestamp)}
                  >
                    {formatRelativeTime(facts.timestamp)}
                  </span>
                </div>
                <div className="mt-1 whitespace-pre-wrap break-words text-[length:var(--type-meta)] leading-relaxed text-theme-text-secondary">
                  {facts.message || "–"}
                </div>
                <div className="mt-1 font-mono text-[length:var(--type-meta)] text-theme-text-disabled">
                  {facts.regarding.kind}/{facts.regarding.name}
                  {facts.regarding.namespace ? ` · ${facts.regarding.namespace}` : ""}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
