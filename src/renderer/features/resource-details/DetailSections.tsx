import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { stringify } from "yaml";
import { cn } from "../../lib/cn";
import { CollapseSection } from "../../design-system/components/Collapse";
import { Tooltip } from "../../design-system/components/Tooltip";
import { MiddleEllipsis } from "../../design-system/components/MiddleEllipsis";
import { conditionToneFor, toneClass, toneTextClass } from "../../lib/status";
import { formatRelativeTime, formatTimestamp, formatAge } from "../../lib/format";
import { copyText } from "../../lib/clipboard";

export function PropertyList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("space-y-1.5", className)}>{children}</div>;
}

/** `Age` property with the exact creation timestamp on hover. */
export function AgeProperty({ timestamp }: { timestamp?: string }) {
  if (!timestamp) return <Property label="Age" value="–" />;
  return (
    <Property
      label="Age"
      value={
        <Tooltip
          side="top"
          content={
            <div className="space-y-0.5">
              <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">Created</div>
              <div className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{formatTimestamp(timestamp)}</div>
            </div>
          }
        >
          <span>{formatAge(timestamp)}</span>
        </Tooltip>
      }
    />
  );
}

export function Property({
  label,
  value,
  copyable,
  mono,
  middle,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  copyable?: boolean;
  mono?: boolean;
  /** Middle-truncate long identifiers; defaults to on for mono string values. */
  middle?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const display = value === undefined || value === null || value === "" ? "–" : value;
  const stringValue =
    typeof display === "string" || typeof display === "number" ? String(display) : null;
  const showMiddle = Boolean(stringValue && (middle ?? mono));

  return (
    <div className={cn("flex items-start gap-2 text-[length:var(--type-body)]", className)}>
      <span
        className="w-36 shrink-0 truncate text-theme-text-tertiary"
        title={typeof label === "string" ? label : undefined}
      >
        {label}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 break-words",
          mono ? "font-mono" : "",
          "text-theme-text-primary",
        )}
      >
        {showMiddle && stringValue ? (
          <MiddleEllipsis
            text={stringValue}
            className={mono ? "font-mono" : undefined}
          />
        ) : (
          display
        )}
      </span>
      {copyable && typeof display === "string" ? (
        <button
          type="button"
          className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
          title="Copy value"
          aria-label="Copy value"
          onClick={() => {
            copyText(String(display));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="h-3 w-3 text-status-success" /> : <Copy className="h-3 w-3" />}
        </button>
      ) : null}
    </div>
  );
}

export function DetailSection({
  title,
  icon,
  children,
  defaultOpen = true,
  actions,
  count,
}: {
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  count?: number;
}) {
  return (
    <CollapseSection
      title={
        <>
          {title}
          {count !== undefined ? (
            <span className="ml-1.5 rounded bg-theme-elevated px-1 py-px font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
              {count}
            </span>
          ) : null}
        </>
      }
      icon={icon}
      defaultOpen={defaultOpen}
      actions={actions}
    >
      {children}
    </CollapseSection>
  );
}

export function ConditionsList({ conditions }: { conditions: Array<Record<string, any>> }) {
  if (!conditions?.length) {
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">No conditions reported.</div>;
  }

  const sorted = [...conditions].sort((a, b) => {
    const left = new Date(a.lastTransitionTime ?? a.lastUpdateTime ?? 0).getTime();
    const right = new Date(b.lastTransitionTime ?? b.lastUpdateTime ?? 0).getTime();
    return right - left;
  });

  // Compact summary keeps a long condition list scannable: the detail rows
  // below still carry the exact reason/message/timestamp.
  const counts = { success: 0, warning: 0, error: 0, other: 0 };
  for (const condition of conditions) {
    const tone = conditionToneFor(condition);
    if (tone === "success") counts.success += 1;
    else if (tone === "warning") counts.warning += 1;
    else if (tone === "error") counts.error += 1;
    else counts.other += 1;
  }

  return (
    <div>
      {conditions.length > 1 ? (
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--type-meta)]">
          {counts.success > 0 ? <span className="status-text-healthy">{counts.success} healthy</span> : null}
          {counts.warning > 0 ? (
            <span className="status-text-warning">{counts.warning} warning</span>
          ) : null}
          {counts.error > 0 ? <span className="status-text-error">{counts.error} error</span> : null}
          {counts.other > 0 ? <span className="text-theme-text-tertiary">{counts.other} other</span> : null}
          <span className="text-theme-text-disabled">of {conditions.length}</span>
        </div>
      ) : null}
      <div className="relative space-y-2.5">
        <div className="absolute bottom-1 left-[52px] top-1 w-px bg-theme-border" aria-hidden />
        {sorted.map((condition, index) => {
          const tone = conditionToneFor(condition);
          return (
            <div key={`${condition.type}-${index}`} className="flex items-start gap-2">
              <span className="w-12 shrink-0 pt-0.5 text-right text-[length:var(--type-meta)] text-theme-text-disabled">
                {condition.lastTransitionTime ? (
                  <Tooltip
                    side="top"
                    content={
                      <div className="space-y-0.5">
                        <div className="font-medium text-theme-text-primary">Last transition</div>
                        <div>{formatTimestamp(condition.lastTransitionTime)}</div>
                      </div>
                    }
                  >
                    <span>{formatRelativeTime(condition.lastTransitionTime)}</span>
                  </Tooltip>
                ) : (
                  "—"
                )}
              </span>
              <span
                className={cn(
                  "relative z-10 mt-1 h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-theme-surface",
                  tone === "success"
                    ? "bg-status-success-fill"
                    : tone === "error"
                      ? "bg-status-error-fill"
                      : tone === "warning"
                        ? "bg-status-warning-fill"
                        : "bg-theme-text-disabled",
                )}
              />
              <div className="min-w-0 flex-1 pb-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[length:var(--type-body)] font-medium text-theme-text-primary">{condition.type}</span>
                  <span className={cn("badge-sm", toneClass(tone))}>
                    {condition.status ?? "Unknown"}
                  </span>
                  {condition.reason ? (
                    <span className={cn("text-[length:var(--type-meta)]", toneTextClass(tone as never))}>{condition.reason}</span>
                  ) : null}
                </div>
                {condition.message ? (
                  <div className="mt-0.5 break-words text-[length:var(--type-chrome)] leading-relaxed text-theme-text-tertiary">
                    {condition.message}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function YamlValue({ value }: { value: unknown }) {
  const text = useMemo(() => {
    try {
      return String(stringify(value, { lineWidth: 0 })).trimEnd();
    } catch {
      return JSON.stringify(value, null, 2);
    }
  }, [value]);
  if (value === null || value === undefined) {
    return <span className="text-theme-text-tertiary">null</span>;
  }
  return (
    <pre className="max-h-72 select-text overflow-auto whitespace-pre rounded-md border border-theme-border-subtle bg-theme-base p-2 font-mono text-[length:var(--type-chrome)] leading-relaxed text-theme-text-secondary">
      {text}
    </pre>
  );
}

/** Nested spec/status values are YAML, not an ad-hoc tree. */
export function NestedObject({ value }: { value: unknown }) {
  return <YamlValue value={value} />;
}

export function KeyValueList({
  data,
  secret,
  meta,
}: {
  data: Record<string, string>;
  secret?: boolean;
  meta?: React.ReactNode;
}) {
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const entries = Object.entries(data ?? {});

  if (entries.length === 0) {
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">No data.</div>;
  }

  return (
    <div className="space-y-2">
      {meta ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {meta}
        </div>
      ) : null}
      {entries.map(([key, value]) => {
        const decoded = secret ? safeBase64(value) : value;
        const shown = !secret || revealed.has(key);
        return (
          <div key={key} className="rounded-md border border-theme-border-subtle bg-theme-base px-2.5 py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-chrome)] font-medium text-theme-text-secondary" title={key}>
                {key}
              </span>
              {secret ? (
                <button
                  type="button"
                  className="shrink-0 rounded px-1 py-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                  aria-label={shown ? "Hide value" : "Reveal value"}
                  onClick={() =>
                    setRevealed((current) => {
                      const next = new Set(current);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    })
                  }
                >
                  {shown ? "Hide" : "Reveal"}
                </button>
              ) : null}
              <button
                type="button"
                title="Copy key"
                aria-label="Copy key"
                className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                onClick={() => copyText(key)}
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
            <ValueBlock value={shown ? decoded : "••••••••••••"} masked={!shown} />
            <div className="mt-1 flex justify-end">
              <button
                type="button"
                title={secret ? "Copy decoded value" : "Copy value"}
                aria-label={secret ? "Copy decoded value" : "Copy value"}
                className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                // A Secret's data is base64 in the API, but the useful thing to
                // paste is the decoded value — even while the row is masked.
                onClick={() => copyText(decoded)}
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

const MAX_RENDERED_LINES = 400;

/** Value with a Freelens-style line-number gutter, capped so huge blobs stay cheap. */
function ValueBlock({ value, masked }: { value: string; masked?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const allLines = value.split("\n");
  const lines = expanded ? allLines : allLines.slice(0, MAX_RENDERED_LINES);
  const overflow = allLines.length - lines.length;
  const truncated = !masked && allLines.length > MAX_RENDERED_LINES;
  return (
    <div className="mt-1 overflow-hidden rounded border border-theme-border-subtle bg-theme-base">
      <div className="flex max-h-64 overflow-auto">
        {expanded ? null : (
          <div className="sticky left-0 shrink-0 select-none border-r border-theme-border-subtle bg-theme-elevated px-1.5 py-1 text-right font-mono text-[length:var(--type-meta)] leading-[1.45] text-theme-text-disabled">
            {lines.map((_, index) => (
              <div key={index}>{index + 1}</div>
            ))}
          </div>
        )}
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all px-2 py-1 font-mono text-[length:var(--type-chrome)] leading-[1.45] text-theme-text-primary">
          {lines.join("\n")}
          {overflow > 0 ? `\n… +${overflow} lines` : ""}
        </pre>
        {masked ? <span className="sr-only">masked</span> : null}
      </div>
      {truncated ? (
        <div className="flex items-center justify-between gap-2 border-t border-theme-border-subtle px-2 py-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
          <span className="min-w-0 truncate">
            {expanded ? `All ${allLines.length.toLocaleString()} lines` : `First ${MAX_RENDERED_LINES} of ${allLines.length.toLocaleString()} lines`}
          </span>
          <button
            type="button"
            className="shrink-0 font-medium text-accent-text hover:underline"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? `Show first ${MAX_RENDERED_LINES}` : `Show all ${allLines.length.toLocaleString()}`}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function safeBase64(value: string): string {
  try {
    return atob(value);
  } catch {
    return value;
  }
}
