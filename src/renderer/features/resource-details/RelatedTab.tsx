import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Network, Puzzle, Server, X } from "lucide-react";
import type { RelatedGroup } from "./useDetailsData";
import { getKindIcon, kindLabel } from "../../lib/icons";
import { cn } from "../../lib/cn";
import { type Tone } from "../../lib/status";
import { StatusPill } from "../../design-system/components/Badge";
import { Spinner } from "../../design-system/components/Spinner";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Button } from "../../design-system/components/Button";
import { SearchInput } from "../../design-system/components/SearchInput";
import { tr } from "../../lib/i18n";

function matchesQuery(query: string, regex: boolean, haystack: string[]): boolean {
  if (!query) return true;
  const text = haystack.join(" ");
  if (!regex) return text.toLowerCase().includes(query.toLowerCase());
  try {
    return new RegExp(query, "i").test(text);
  } catch {
    // An invalid pattern matches nothing rather than throwing on every row.
    return false;
  }
}

export function RelatedTab({
  groups,
  loading,
  error,
  warnings,
  onNavigate,
  onRetry,
}: {
  groups: RelatedGroup[];
  loading: boolean;
  error: string | null;
  warnings?: string[];
  onNavigate: (kind: string, name: string, namespace?: string, apiVersion?: string) => void;
  onRetry: () => void;
}) {
  const [query, setQuery] = useState("");
  const [regex, setRegex] = useState(false);
  const [kinds, setKinds] = useState<string[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);

  const regexError = useMemo(() => {
    if (!regex || !query) return false;
    try {
      new RegExp(query);
      return false;
    } catch {
      return true;
    }
  }, [query, regex]);

  const availableKinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of groups) {
      for (const item of group.items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [groups]);

  const originalCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of groups) counts.set(group.title, group.items.length);
    return counts;
  }, [groups]);

  const visibleGroups = useMemo(() => {
    const selected = new Set(kinds);
    return groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (selected.size > 0 && !selected.has(item.kind)) return false;
          return matchesQuery(query, regex, [
            item.kind,
            item.name,
            item.namespace ?? "",
            item.relationship,
            item.status?.text ?? "",
          ]);
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [groups, kinds, query, regex]);

  const filteredCount = visibleGroups.reduce((total, group) => total + group.items.length, 0);
  const totalCount = groups.reduce((total, group) => total + group.items.length, 0);
  const hasFilters = Boolean(query) || kinds.length > 0;

  if (loading && groups.length === 0) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Spinner label="Resolving related resources…" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="p-4">
        <InlineError
          title={tr("Could not resolve related resources")}
          message={error}
          action={
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {tr("Retry")}
            </Button>
          }
        />
      </div>
    );
  }

  const toolbar =
    totalCount > 0 ? (
      <div className="sticky top-0 z-10 -mx-3 -mt-3 border-b border-theme-border bg-theme-surface px-3 py-2">
      <div className="flex items-center gap-2">
        <div className="w-72 min-w-32">
          <SearchInput
            value={query}
            onChange={setQuery}
            regex={regex}
            onRegexChange={setRegex}
            regexError={regexError}
            placeholder={tr("Filter related…")}
            shortcut=""
          />
        </div>
        <span className="font-mono text-[length:var(--type-chrome)] text-theme-text-tertiary">
          {filteredCount} / {totalCount}
        </span>
        {hasFilters ? (
          <button
            type="button"
            className="flex h-7 items-center gap-1 rounded border border-theme-border px-2 text-[length:var(--type-chrome)] text-theme-text-secondary transition-colors hover:bg-theme-hover"
            onClick={() => {
              setQuery("");
              setRegex(false);
              setKinds([]);
            }}
          >
            <X className="h-3 w-3" />
            {tr("Clear")}
          </button>
        ) : null}
      </div>
      {availableKinds.length > 1 ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {availableKinds.map(([kind, count]) => {
            const active = kinds.includes(kind);
            const Icon = getKindIcon(kind);
            return (
              <button
                key={kind}
                type="button"
                onClick={() =>
                  setKinds((current) =>
                    current.includes(kind) ? current.filter((entry) => entry !== kind) : [...current, kind],
                  )
                }
                className={cn(
                  "flex h-7 items-center gap-1 rounded-full border px-2 text-[length:var(--type-chrome)] transition-colors",
                  active
                    ? "border-skyhook-500/50 bg-skyhook-500/10 text-accent-text"
                    : "border-theme-border bg-theme-elevated text-theme-text-secondary hover:bg-theme-hover",
                )}
                title={tr("{count} related {kind}", { count, kind: tr(kindLabel(kind)) })}
              >
                <Icon className="h-3 w-3" />
                {kind}
                <span className="font-mono opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  ) : null;

  if (groups.length === 0) {
    return (
      <div>
        {warnings?.length ? (
          <div className="m-3 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-ui)] text-status-warning">
            <div className="flex items-center justify-between gap-2 font-medium">
              <span className="flex min-w-0 items-center gap-1.5">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {tr("Some relations could not be read (RBAC or API errors)")}
              </span>
              <button type="button" className="shrink-0 underline hover:no-underline" onClick={onRetry}>
                {tr("Retry")}
              </button>
            </div>
            {warnings.map((warning) => (
              <div key={warning} className="mt-1 break-words font-mono text-[length:var(--type-chrome)] opacity-80">
                {warning}
              </div>
            ))}
          </div>
        ) : null}
        <EmptyState
          icon={<Network />}
          title={tr("No related resources")}
          description={tr("mLens checks owner references, label selectors, services, mounted configuration and pod-to-node relationships for this kind.")}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 p-3">
      {toolbar}
      {visibleGroups.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <div className="text-sm text-theme-text-secondary">{tr("No related resources match these filters.")}</div>
          <button
            type="button"
            className="text-xs text-accent-text hover:underline"
            onClick={() => {
              setQuery("");
              setRegex(false);
              setKinds([]);
            }}
          >
            {tr("Clear filters")}
          </button>
        </div>
      ) : (
        visibleGroups.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="text-[length:var(--type-chrome)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                {tr(group.title)}
              </span>
              <span className="rounded bg-theme-elevated px-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {group.items.length}
                {hasFilters && group.items.length !== (originalCounts.get(group.title) ?? 0)
                  ? ` / ${originalCounts.get(group.title) ?? 0}`
                  : ""}
              </span>
            </div>
            {/* Container queries: the pane can be narrow while the window is wide,
                so columns drop out based on the list width, not the viewport. */}
            <div className="@container overflow-hidden rounded-md border border-theme-border">
              {group.items.map((item, index) => {
                const Icon = getKindIcon(item.kind);
                return (
                  <button
                    key={`${item.kind}-${item.namespace}-${item.name}-${index}`}
                    type="button"
                    onClick={() => onNavigate(item.kind, item.name, item.namespace, item.apiVersion)}
                    className={cn(
                      "flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-theme-hover/100",
                      index > 0 && "border-t border-theme-border-subtle",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                    <span className="w-28 shrink-0 truncate text-[length:var(--type-ui)] text-theme-text-tertiary" title={item.kind}>
                      {item.kind}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-body)] text-theme-text-primary"
                      title={item.name}
                    >
                      {item.name}
                    </span>
                    {item.namespace ? (
                      <span
                        className="hidden max-w-[8rem] shrink-0 truncate text-[length:var(--type-ui)] text-theme-text-disabled @[440px]:block"
                        title={item.namespace}
                      >
                        {item.namespace}
                      </span>
                    ) : null}
                    <span
                      className="hidden w-36 shrink-0 truncate text-[length:var(--type-ui)] text-theme-text-tertiary @[720px]:block"
                      title={tr(item.relationship)}
                    >
                      {tr(item.relationship)}
                    </span>
                    {item.status ? (
                      <StatusPill tone={item.status.tone as Tone} size="sm">{item.status.text}</StatusPill>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
      {warnings?.length ? (
        <div className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-chrome)] text-status-warning">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              {tr("Some relations could not be read ({count}).", { count: warnings.length })}
            </span>
            <button type="button" className="shrink-0 underline hover:no-underline" onClick={onRetry}>
              {tr("Retry")}
            </button>
            <button
              type="button"
              className="shrink-0 underline hover:no-underline"
              onClick={() => setWarningsOpen((value) => !value)}
            >
              {warningsOpen ? tr("Hide") : tr("Show")}
            </button>
          </div>
          {warningsOpen ? (
            <ul className="mt-1.5 space-y-1 border-t border-status-warning-border pt-1.5 font-mono">
              {warnings.map((warning, index) => (
                <li key={`${index}-${warning}`} className="break-words">
                  {warning}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-disabled">
        <Puzzle className="h-3 w-3" />
        {tr("Relationships are computed from the live API, not inferred from static manifests.")}
      </div>
    </div>
  );
}

export function MetricsUnavailable({ reason, action }: { reason: string; action?: ReactNode }) {
  return (
    <EmptyState
      icon={<Server />}
      title={tr("Metrics are not available")}
      description={reason}
      action={action}
    />
  );
}
