import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Filter } from "lucide-react";
import {
  highlightLogSearch,
  parseLogfmt,
  parseZapConsole,
  tokenizeJson,
  tokenizeLogfmt,
  unescapeJsonStrings,
  type LogSearchHighlight,
  type ZapConsoleRecord,
} from "./log-format";
import { selectLevelField, selectPostgresRecord } from "./log-level";
import { useLogPalette, getLogLevelColor, type LogPalette } from "./log-palette";
import type { LogLevel } from "./log-types";
import { tr } from "../../../lib/i18n";

interface StructuredLogLineProps {
  content: string;
  level: LogLevel;
  wordWrap: boolean;
  isLogfmt?: boolean;
  /** zap console line (`LEVEL\tlogger\tmessage\t{…}`). */
  isZap?: boolean;
  defaultExpanded?: boolean;
  /** Expanded field values become click-to-filter chips when this is set. */
  onFilterValue?: (value: string) => void;
  /** Active search: matches stay highlighted inside the chosen format. */
  search?: LogSearchHighlight;
  /** `false` (ANSI colours hidden) drops token/error colours; text goes plain. */
  colorize?: boolean;
}

/**
 * JSON, logfmt and zap console records render as a readable summary (level
 * badge, message, error, caller, field count) and can expand into a
 * syntax-coloured tree with click-to-filter values — Radar's structured log
 * line.
 */
export function StructuredLogLine({
  content,
  level,
  wordWrap,
  isLogfmt,
  isZap,
  defaultExpanded,
  onFilterValue,
  search,
  colorize = true,
}: StructuredLogLineProps) {
  const palette = useLogPalette();
  // null = user hasn't toggled this line; defer to the global structured mode.
  const [localExpanded, setLocalExpanded] = useState<boolean | null>(null);
  // Switching Compact ↔ Expanded is a global command: drop per-line overrides
  // so every structured line follows the new mode. Without this, a line the
  // user expanded once stayed open in Compact (and a collapsed one stayed
  // closed in Expanded), which looked like the mode switch was ignored.
  useEffect(() => {
    setLocalExpanded(null);
  }, [defaultExpanded]);
  const expanded = localExpanded ?? defaultExpanded ?? false;

  const parsed = useMemo(() => {
    if (isZap) return null;
    try {
      return isLogfmt ? parseLogfmt(content) : (JSON.parse(content.trim()) as Record<string, unknown>);
    } catch {
      return null;
    }
  }, [content, isLogfmt, isZap]);

  const zap = useMemo(() => (isZap ? parseZapConsole(content) : null), [content, isZap]);

  if (zap) {
    return (
      <ZapConsoleLine
        record={zap}
        level={level}
        wordWrap={wordWrap}
        expanded={expanded}
        onToggle={() => setLocalExpanded(!expanded)}
        onFilterValue={onFilterValue}
        palette={palette}
        search={search}
        colorize={colorize}
      />
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return (
      <span
        className={`${wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"} ${
          colorize ? getLogLevelColor(level, palette) : palette.textPrimary
        }`}
      >
        {content}
      </span>
    );
  }

  const fieldCount = Object.keys(parsed).length;
  const toggle = () => setLocalExpanded(!expanded);
  const chevron = expanded ? (
    <ChevronDown className={`h-3 w-3 shrink-0 ${palette.textTertiary}`} />
  ) : (
    <ChevronRight className={`h-3 w-3 shrink-0 ${palette.textTertiary}`} />
  );
  const summary = (
    <SummaryLine
      obj={parsed}
      level={level}
      line={content}
      palette={palette}
      search={search}
      colorize={colorize}
    />
  );
  const fieldChip = <span className={`${palette.textTertiary} ml-1 inline-block whitespace-nowrap`}>{`{${fieldCount} fields}`}</span>;

  return (
    <span>
      <span
        onClick={toggle}
        className={`cursor-pointer rounded px-0.5 -ml-0.5 ${palette.hoverSurface} ${
          wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"
        }`}
      >
        <span className="mr-0.5 inline-flex items-center align-middle">{chevron}</span>
        {summary}
        {fieldChip}
      </span>
      {expanded ? (
        <span className={`ml-4 block ${wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`}>
          {isLogfmt ? (
            <ExpandedLogfmt obj={parsed} onFilterValue={onFilterValue} palette={palette} search={search} colorize={colorize} />
          ) : (
            <JsonExpanded
              text={unescapeJsonStrings(JSON.stringify(parsed, null, 2))}
              onFilterValue={onFilterValue}
              palette={palette}
              search={search}
              colorize={colorize}
            />
          )}
        </span>
      ) : null}
    </span>
  );
}

/**
 * zap console record: `[LEVEL] message  error=…  logger  {N fields}` with the
 * field object expandable below. The logger name stays quiet at the end so the
 * message reads first, as in Radar's structured summary.
 */
function ZapConsoleLine({
  record,
  level,
  wordWrap,
  expanded,
  onToggle,
  onFilterValue,
  palette,
  search,
  colorize,
}: {
  record: ZapConsoleRecord;
  level: LogLevel;
  wordWrap: boolean;
  expanded: boolean;
  onToggle: () => void;
  onFilterValue?: (value: string) => void;
  palette: LogPalette;
  search?: LogSearchHighlight;
  colorize: boolean;
}) {
  const entries = record.fields ? Object.entries(record.fields) : [];
  const rawErr = record.fields?.error ?? record.fields?.err ?? record.fields?.Error;
  const err =
    typeof rawErr === "string"
      ? rawErr
      : (nestedField(record.fields ?? {}, "error", "message") ??
        nestedField(record.fields ?? {}, "err", "message") ??
        nestedField(record.fields ?? {}, "Error", "message"));
  const wrapClass = wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";
  const canExpand = entries.length > 0;
  const chevron = canExpand ? (
    expanded ? (
      <ChevronDown className={`h-3 w-3 shrink-0 ${palette.textTertiary}`} />
    ) : (
      <ChevronRight className={`h-3 w-3 shrink-0 ${palette.textTertiary}`} />
    )
  ) : (
    <span className="inline-block h-3 w-3 shrink-0" />
  );

  return (
    <span>
      <span
        onClick={canExpand ? onToggle : undefined}
        className={`${canExpand ? `cursor-pointer rounded px-0.5 -ml-0.5 ${palette.hoverSurface}` : ""} ${wrapClass}`}
      >
        <span className="mr-0.5 inline-flex items-center align-middle">{chevron}</span>
        <span className={`${levelBadgeColor(level, palette)} mr-1.5 inline-block rounded px-1 py-px text-[10px] font-semibold`}>
          {formatLevel(record.level, level)}
        </span>
        {record.message ? <Hl text={record.message} search={search} className={palette.textPrimary} /> : null}
        {typeof err === "string" ? (
          <span className={`${colorize ? palette.textError : palette.textPrimary} ml-2`}>
            {tr("error=")}<Hl text={err} search={search} />
          </span>
        ) : null}
        {record.logger ? <Hl text={record.logger} search={search} className={`${palette.textDisabled} ml-2`} /> : null}
        {canExpand ? (
          <span className={`${palette.textTertiary} ml-1 inline-block whitespace-nowrap`}>{`{${entries.length} fields}`}</span>
        ) : null}
      </span>
      {expanded && canExpand ? (
        <span className={`ml-4 block ${wrapClass}`}>
          {entries.map(([key, value]) => (
            <div key={key}>
              <Hl text={key} search={search} className={colorize ? "log-key" : undefined} />
              <span className={palette.textTertiary}>=</span>
              <FilterableValue
                value={formatZapValue(value)}
                onFilter={typeof value === "object" && value !== null ? undefined : onFilterValue}
                color={colorize ? zapValueColor(value, palette) : undefined}
                palette={palette}
                search={search}
              />
            </div>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function formatZapValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function zapValueColor(value: unknown, palette: LogPalette): string | undefined {
  if (value === null) return palette.syntaxNull;
  switch (typeof value) {
    case "string":
      // Same as raw: string values stay plain.
      return undefined;
    case "number":
      return palette.syntaxNumber;
    case "boolean":
      return palette.syntaxBoolean;
    default:
      return undefined;
  }
}

/** Text with the active search highlighted; escapes the text and only adds
 *  `<mark>` wrappers, so it is safe for innerHTML. */
function Hl({
  text,
  search,
  color,
  className,
}: {
  text: string;
  search?: LogSearchHighlight;
  color?: string;
  className?: string;
}) {
  const style = color ? { color } : undefined;
  if (!search?.query) {
    return (
      <span className={className} style={style}>
        {text}
      </span>
    );
  }
  return (
    <span
      className={className}
      style={style}
      dangerouslySetInnerHTML={{ __html: highlightLogSearch(text, search) }}
    />
  );
}

function FilterableValue({
  value,
  onFilter,
  color,
  palette,
  search,
}: {
  value: string;
  onFilter?: (value: string) => void;
  color?: string;
  palette: LogPalette;
  search?: LogSearchHighlight;
}) {
  if (!onFilter) return <Hl text={value} search={search} color={color} />;
  return (
    <span className={`group/flt inline-flex items-baseline gap-0.5 rounded align-baseline ${palette.hoverSurface}`}>
      <Hl text={value} search={search} color={color} />
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onFilter(value);
        }}
        className={`px-0.5 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/flt:opacity-100 ${palette.textTertiary} ${palette.hoverText}`}
        title={`Filter to lines containing "${value}"`}
        aria-label={`Filter to lines containing ${value}`}
      >
        <Filter className="inline h-3 w-3" />
      </button>
    </span>
  );
}

/** Pretty-printed JSON with filterable primitive values, preserving layout. */
function JsonExpanded({
  text,
  onFilterValue,
  palette,
  search,
  colorize,
}: {
  text: string;
  onFilterValue?: (value: string) => void;
  palette: LogPalette;
  search?: LogSearchHighlight;
  colorize: boolean;
}) {
  const nodes: ReactNode[] = [];
  let idx = 0;
  for (const { type, value } of tokenizeJson(text)) {
    if (type === "key") {
      nodes.push(
        <Hl key={`k${idx++}`} text={value} search={search} className={colorize ? "log-key" : undefined} />,
      );
      nodes.push(<span key={`c${idx++}`}>:</span>);
    } else if (type === "string") {
      const inner = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      nodes.push(
        <FilterableValue
          key={`s${idx++}`}
          value={inner}
          onFilter={onFilterValue}
          color={undefined}
          palette={palette}
          search={search}
        />,
      );
    } else if (type === "number" || type === "boolean") {
      nodes.push(
        <FilterableValue
          key={`${type[0]}${idx++}`}
          value={value}
          onFilter={onFilterValue}
          color={colorize ? (type === "number" ? palette.syntaxNumber : palette.syntaxBoolean) : undefined}
          palette={palette}
          search={search}
        />,
      );
    } else if (type === "null") {
      nodes.push(
        <Hl key={`z${idx++}`} text={value} search={search} color={colorize ? palette.syntaxNull : undefined} />,
      );
    } else {
      nodes.push(<Hl key={`t${idx++}`} text={value} search={search} />);
    }
  }
  return <>{nodes}</>;
}

function SummaryLine({
  obj,
  level,
  palette,
  line,
  search,
  colorize,
}: {
  obj: Record<string, unknown>;
  level: LogLevel;
  palette: LogPalette;
  line: string;
  search?: LogSearchHighlight;
  colorize: boolean;
}) {
  const rawLevel = selectLevelField(obj)?.raw;
  const pgRecord = selectPostgresRecord(obj);
  const msg = pgRecord?.record.message ?? obj.msg ?? obj.message;
  const rawErr = obj.error ?? obj.err;
  const err =
    typeof rawErr === "string"
      ? rawErr
      : (nestedField(obj, "error", "message") ?? nestedField(obj, "err", "message"));
  const caller = obj.caller ?? obj.source;
  const nonBlank = (value: unknown) => typeof value === "string" && value.trim() !== "";
  const hasSummary = nonBlank(msg) || nonBlank(err) || nonBlank(caller);

  return (
    <>
      {rawLevel != null ? (
        <span className={`${levelBadgeColor(level, palette)} mr-1.5 inline-block rounded px-1 py-px text-[10px] font-semibold`}>
          {formatLevel(rawLevel, level)}
        </span>
      ) : null}
      {typeof msg === "string" ? <Hl text={msg} search={search} className={palette.textPrimary} /> : null}
      {typeof err === "string" ? (
        <span className={`${colorize ? palette.textError : palette.textPrimary} ml-2`}>
          {tr("error=")}<Hl text={err} search={search} />
        </span>
      ) : null}
      {typeof caller === "string" ? (
        <Hl text={caller} search={search} className={`${palette.textDisabled} ml-2`} />
      ) : null}
      {!hasSummary ? <Hl text={line.trim()} search={search} className={palette.textPrimary} /> : null}
    </>
  );
}

function ExpandedLogfmt({
  obj,
  onFilterValue,
  palette,
  search,
  colorize,
}: {
  obj: Record<string, unknown>;
  onFilterValue?: (value: string) => void;
  palette: LogPalette;
  search?: LogSearchHighlight;
  colorize: boolean;
}) {
  return (
    <>
      {Object.entries(obj).map(([key, val]) => (
        <div key={key}>
          <Hl text={key} search={search} className={colorize ? "log-key" : undefined} />
          <span className={palette.textTertiary}>=</span>
          <FilterableValue
            value={String(val)}
            onFilter={onFilterValue}
            color={undefined}
            palette={palette}
            search={search}
          />
        </div>
      ))}
    </>
  );
}

function nestedField(obj: Record<string, unknown>, parent: string, child: string): unknown {
  const value = obj[parent];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return (value as Record<string, unknown>)[child];
  }
  return undefined;
}

const NUMERIC_LEVEL_LABELS: Record<LogLevel, string> = { error: "ERR", warn: "WARN", info: "INFO", debug: "DBG", unknown: "?" };

function formatLevel(level: unknown, resolved: LogLevel): string {
  if (typeof level === "number") return NUMERIC_LEVEL_LABELS[resolved];
  return String(level).toUpperCase();
}

function levelBadgeColor(level: LogLevel, palette: LogPalette): string {
  switch (level) {
    case "error":
      return palette.levelBadgeError;
    case "warn":
      return palette.levelBadgeWarn;
    case "info":
      return palette.levelBadgeInfo;
    case "debug":
      return palette.levelBadgeDebug;
    default:
      return palette.levelBadgeNeutral;
  }
}

/** Colour a raw value token by its logfmt/JSON type; keys use the row-level
 *  `.log-key` class and strings stay plain, exactly like the expanded tree. */
function tokenColor(type: string, palette: LogPalette): string | undefined {
  switch (type) {
    case "number":
      return palette.syntaxNumber;
    case "boolean":
      return palette.syntaxBoolean;
    case "null":
      return palette.syntaxNull;
    default:
      return undefined;
  }
}

/**
 * Raw structured line: the original text with syntax colours instead of one
 * flat level colour. The raw view now reads like the compact summary — plain
 * text plus coloured keys, strings, numbers and booleans — and search matches
 * stay highlighted.
 */
export function RawStructuredLine({
  content,
  isLogfmt,
  isZap,
  wordWrap,
  search,
  colorize = true,
}: {
  content: string;
  isLogfmt?: boolean;
  isZap?: boolean;
  wordWrap: boolean;
  search?: LogSearchHighlight;
  colorize?: boolean;
}) {
  const palette = useLogPalette();
  const wrapClass = wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";
  const tokens = useMemo(() => {
    const jsonTokens = (text: string) =>
      tokenizeJson(text).map((token) => ({
        value: token.value,
        key: token.type === "key",
        color: colorize ? tokenColor(token.type, palette) : undefined,
      }));
    if (isLogfmt) {
      return tokenizeLogfmt(content).map((token) => ({
        value: token.value,
        key: token.type === "key",
        color: colorize ? tokenColor(token.type, palette) : undefined,
      }));
    }
    if (isZap) {
      const firstTab = content.indexOf("\t");
      if (firstTab > 0) {
        const secondTab = content.indexOf("\t", firstTab + 1);
        const head: Array<{ value: string; key?: boolean; color?: string }> = [
          { value: content.slice(0, firstTab), key: true },
        ];
        if (secondTab > 0) {
          head.push({ value: content.slice(firstTab, secondTab), color: colorize ? "var(--text-disabled)" : undefined });
        }
        const rest = content.slice(secondTab > 0 ? secondTab : firstTab);
        return [...head, ...jsonTokens(rest)];
      }
    }
    return jsonTokens(content);
  }, [content, isLogfmt, isZap, palette, colorize]);

  return (
    <span className={`${wrapClass} ${palette.textPrimary}`}>
      {tokens.map((token, index) => (
        <Hl
          key={index}
          text={token.value}
          search={search}
          className={colorize && token.key ? "log-key" : undefined}
          color={token.color}
        />
      ))}
    </span>
  );
}
