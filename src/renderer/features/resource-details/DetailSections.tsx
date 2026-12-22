import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { DetailSectionPrefs } from "@shared/types";
import { Check, Clock3, Copy } from "lucide-react";
import { stringify } from "yaml";
import { cn } from "../../lib/cn";
import { CollapseSection } from "../../design-system/components/Collapse";
import { Tooltip } from "../../design-system/components/Tooltip";
import { MiddleEllipsis } from "../../design-system/components/MiddleEllipsis";
import { conditionToneFor, toneClass, toneTextClass } from "../../lib/status";
import { formatRelativeTime, formatTimestamp, formatAge } from "../../lib/format";
import { copyText } from "../../lib/clipboard";
import { tr } from "../../lib/i18n";

/**
 * One bordered list of property rows — the same "related" anatomy as the
 * Related tab: a single rounded container, hairline dividers, hover tint.
 * Used by every Overview (Pods, workloads, nodes, custom resources) and by
 * Details, so key/value content reads identically across kinds.
 */
export function PropertyList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-md border border-theme-border", className)}>
      {children}
    </div>
  );
}

/** `Age` property with the exact creation timestamp on hover. */
export function AgeProperty({
  timestamp,
  toggleable = false,
}: {
  timestamp?: string;
  /** Offer a small relative/absolute toggle next to the value. */
  toggleable?: boolean;
}) {
  const [absolute, setAbsolute] = useState(false);
  if (!timestamp) return <Property label="Age" value="–" />;
  const value = absolute ? formatTimestamp(timestamp) : formatAge(timestamp);
  if (toggleable) {
    return (
      <Property
        label="Age"
        value={
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate">{value}</span>
            <button
              type="button"
              className="shrink-0 rounded p-0.5 text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
              title={absolute ? tr("Show relative age") : tr("Show absolute time")}
              aria-label={absolute ? tr("Show relative age") : tr("Show absolute time")}
              aria-pressed={absolute}
              onClick={() => setAbsolute((current) => !current)}
            >
              <Clock3 className="h-3 w-3" />
            </button>
          </span>
        }
      />
    );
  }
  return (
    <Property
      label="Age"
      value={
        <Tooltip
          side="top"
          content={
            <div className="space-y-0.5">
              <div className="text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">{tr("Created")}</div>
              <div className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{formatTimestamp(timestamp)}</div>
            </div>
          }
        >
          <span>{value}</span>
        </Tooltip>
      }
    />
  );
}

/**
 * Copy affordance for a value. It is present in the layout from the start and
 * only fades in on hover/focus, so long rows never shift when the pointer moves
 * and screen readers still reach it through Tab.
 */
export function CopyIconButton({
  text,
  label = "Copy value",
  className,
  alwaysVisible = false,
}: {
  text: string;
  label?: string;
  className?: string;
  /** Keep the icon visible instead of revealing it on row hover. */
  alwaysVisible?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <button
      type="button"
      className={cn(
        "shrink-0 rounded p-0.5 text-theme-text-tertiary transition-opacity hover:bg-theme-hover hover:text-theme-text-primary focus-ring",
        alwaysVisible ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        className,
      )}
      title={tr(label)}
      aria-label={tr(label)}
      onClick={(event) => {
        event.stopPropagation();
        copyText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="h-3 w-3 text-status-success" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

export function Property({
  label,
  value,
  copyable,
  copyValue,
  mono,
  middle,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** Set to false to keep a plain string value without a Copy button. */
  copyable?: boolean;
  /** Text copied when `value` is a node (a link or a badge) instead of a string. */
  copyValue?: string;
  mono?: boolean;
  /** Middle-truncate long identifiers; defaults to on for mono string values. */
  middle?: boolean;
  className?: string;
}) {
  const display = value === undefined || value === null || value === "" ? "–" : value;
  const stringValue =
    typeof display === "string" || typeof display === "number" ? String(display) : null;
  // Middle-truncation only pays off for genuinely long identifiers. A short
  // name or version keeps its natural width so the Copy button sits right next
  // to the value instead of being pushed to the far edge of the row.
  const showMiddle = Boolean(
    stringValue && (middle ?? mono) && stringValue.length > 40,
  );
  // Every plain value is copyable: the full string is copied, never the label.
  const canCopy = copyable !== false;
  const copyString =
    copyValue && copyValue !== "–"
      ? copyValue
      : stringValue && stringValue !== "–"
        ? stringValue
        : null;

  return (
    <div
      className={cn(
        "group flex items-start gap-2 border-t border-theme-border-subtle px-2 py-1.5 text-[length:var(--type-body)] transition-colors first:border-t-0 hover:bg-overlay-hover",
        className,
      )}
    >
      <span
        className="w-40 shrink-0 truncate text-theme-text-tertiary"
        title={typeof label === "string" ? tr(label) : undefined}
      >
        {typeof label === "string" ? tr(label) : label}
      </span>
      <span
        className={cn(
          "min-w-0 break-words",
          // MiddleEllipsis measures its own width (`w-full`). It needs the
          // value to take the row's remaining space so widening the card
          // reveals more of the value instead of freezing at "3…".
          showMiddle ? "flex-1" : "max-w-full",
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
      {canCopy && copyString ? <CopyIconButton text={copyString} /> : null}
    </div>
  );
}

/** Provided by the Details pane so its sections can be reordered/hidden. */
export const DetailSectionPrefsContext = createContext<DetailSectionPrefs | null>(null);

/** Provided by the Overview so the settings editor can learn its section list. */
export const DetailSectionCatalogContext = createContext<
  ((section: { id: string; label: string }) => void) | null
>(null);

function sectionSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function DetailSection({
  id,
  label: labelProp,
  title,
  icon,
  children,
  defaultOpen = true,
  actions,
  count,
}: {
  /** Stable section id from `shared/detail-views`; omitted sections ignore prefs. */
  id?: string;
  /** Catalog label when `title` is dynamic; defaults to a string title. */
  label?: string;
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  count?: number;
}) {
  const prefs = useContext(DetailSectionPrefsContext);
  const catalog = useContext(DetailSectionCatalogContext);
  // String titles give every Overview section a stable id without touching
  // every call site; dynamic titles pass `id` (and usually `label`) explicitly.
  const sectionId = id ?? (typeof title === "string" ? sectionSlug(title) : undefined);
  const label = labelProp ?? (typeof title === "string" ? title : sectionId ?? "");
  const shownTitle = typeof title === "string" ? tr(title) : title;
  useEffect(() => {
    if (sectionId && catalog) catalog({ id: sectionId, label });
  }, [catalog, label, sectionId]);
  if (sectionId && prefs?.hidden?.includes(sectionId)) return null;
  const openPref = sectionId ? prefs?.open?.[sectionId] : undefined;
  const open = openPref === "open" ? true : openPref === "closed" ? false : defaultOpen;
  const order = sectionId ? prefs?.order?.indexOf(sectionId) ?? -1 : -1;
  const section = (
    <CollapseSection
      // `defaultOpen` is only read on mount; remount when the preference changes.
      key={`${sectionId ?? "section"}:${open}`}
      title={
        <>
          {shownTitle}
          {count !== undefined ? (
            <span className="ml-1.5 rounded bg-theme-elevated px-1 py-px font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
              {count}
            </span>
          ) : null}
        </>
      }
      icon={icon}
      defaultOpen={open}
      actions={actions}
    >
      <div className={open ? "cv-auto" : undefined}>{children}</div>
    </CollapseSection>
  );
  if (order < 0) return section;
  return (
    <div className="min-w-0" style={{ order }}>
      {section}
    </div>
  );
}

export function ConditionsList({ conditions }: { conditions: Array<Record<string, any>> }) {
  if (!conditions?.length) {
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No conditions reported.")}</div>;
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
          {counts.success > 0 ? <span className="status-text-healthy">{counts.success} {tr("healthy")}</span> : null}
          {counts.warning > 0 ? (
            <span className="status-text-warning">{counts.warning} {tr("warning")}</span>
          ) : null}
          {counts.error > 0 ? <span className="status-text-error">{counts.error} {tr("error")}</span> : null}
          {counts.other > 0 ? <span className="text-theme-text-tertiary">{counts.other} {tr("other")}</span> : null}
          <span className="text-theme-text-disabled">{tr("of")} {conditions.length}</span>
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
                        <div className="font-medium text-theme-text-primary">{tr("Last transition")}</div>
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
    return <span className="text-theme-text-tertiary">{tr("null")}</span>;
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
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No data.")}</div>;
  }

  return (
    <div className="space-y-2">
      {meta ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
          {meta}
        </div>
      ) : null}
      <div className="overflow-hidden rounded-md border border-theme-border">
      {entries.map(([key, value]) => {
        const decoded = secret ? safeBase64(value) : value;
        const shown = !secret || revealed.has(key);
        return (
          <div
            key={key}
            className="border-t border-theme-border-subtle px-2.5 py-2 transition-colors first:border-t-0 hover:bg-overlay-hover"
          >
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-chrome)] font-medium text-theme-text-secondary" title={key}>
                {key}
              </span>
              {secret ? (
                <button
                  type="button"
                  className="shrink-0 rounded px-1 py-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary focus-ring"
                  aria-label={shown ? tr("Hide value") : tr("Reveal value")}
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
                title={tr("Copy key")}
                aria-label={tr("Copy key")}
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
                title={secret ? tr("Copy decoded value") : tr("Copy value")}
                aria-label={secret ? tr("Copy decoded value") : tr("Copy value")}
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
        {masked ? <span className="sr-only">{tr("masked")}</span> : null}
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
