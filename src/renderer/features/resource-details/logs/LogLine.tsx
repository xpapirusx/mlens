import { ChevronDown, ChevronRight, Copy } from "lucide-react";
import { cn } from "../../../lib/cn";
import { copyText } from "../../../lib/clipboard";
import { RawStructuredLine, StructuredLogLine } from "./StructuredLogLine";
import {
  ansiToHtml,
  formatLogTimestamp,
  highlightLogSearch,
  stripAnsi,
  type LogSearchHighlight,
  type TimestampFormat,
} from "./log-format";
import { getLogLevelColor, useLogPalette } from "./log-palette";
import type { LogGroup } from "./log-level";
import type { LogEntry } from "./log-types";
import { tr } from "../../../lib/i18n";

export interface LogLineProps {
  entry: LogEntry;
  /** Active search (query, regex/case, literal highlight terms). */
  search?: LogSearchHighlight;
  showTimestamp: boolean;
  tsFormat: TimestampFormat;
  ansiEnabled: boolean;
  isCurrentMatch: boolean;
  wordWrap: boolean;
  defaultExpanded: boolean;
  rawStructured: boolean;
  onFilterValue?: (value: string) => void;
  leadSlot?: React.ReactNode;
  /** 1-based visible row number (off unless the Display menu enables it). */
  lineNumber?: number;
  /** Right-click on a log line: copy and search actions. */
  onContextMenu?: (entry: LogEntry, event: React.MouseEvent) => void;
}

function LogLine(props: LogLineProps) {
  const {
    entry, search, showTimestamp, tsFormat,
    ansiEnabled, isCurrentMatch, wordWrap, defaultExpanded, rawStructured, onFilterValue, leadSlot,
    lineNumber, onContextMenu,
  } = props;
  const palette = useLogPalette();
  // Hiding ANSI colours also turns off the viewer's own text highlighting:
  // tokens, level tint and error colour all fall back to the plain text colour.
  const colorize = ansiEnabled;
  const levelColor = colorize ? getLogLevelColor(entry.level, palette) : palette.textPrimary;
  const wrapClass = wordWrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre";

  const structured = Boolean(entry.isJson || entry.isLogfmt || entry.isZap);

  let content: React.ReactNode;
  if (structured) {
    // Structured lines keep the chosen format while searching: the query is
    // highlighted inside compact/expanded/raw instead of falling back to raw.
    content = rawStructured ? (
      <RawStructuredLine
        content={entry.content}
        wordWrap={wordWrap}
        isLogfmt={entry.isLogfmt}
        isZap={entry.isZap}
        search={search}
        colorize={colorize}
      />
    ) : (
      <StructuredLogLine
        content={entry.content}
        level={entry.level}
        wordWrap={wordWrap}
        isLogfmt={entry.isLogfmt}
        isZap={entry.isZap}
        defaultExpanded={defaultExpanded}
        onFilterValue={onFilterValue}
        search={search}
        colorize={colorize}
      />
    );
  } else if (search) {
    content = (
      <span
        className={`${wrapClass} ${levelColor}`}
        dangerouslySetInnerHTML={{ __html: highlightLogSearch(stripAnsi(entry.content), search) }}
      />
    );
  } else if (ansiEnabled) {
    content = (
      <span className={`${wrapClass} ${levelColor}`} dangerouslySetInnerHTML={{ __html: ansiToHtml(entry.content) }} />
    );
  } else {
    content = <span className={`${wrapClass} ${levelColor}`}>{stripAnsi(entry.content)}</span>;
  }

  return (
    <div
      className={cn(
        "group flex px-2 leading-5",
        `log-row-${entry.level}`,
        palette.hoverSurface,
        isCurrentMatch && palette.currentMatchBg,
      )}
      onContextMenu={onContextMenu ? (event) => onContextMenu(entry, event) : undefined}
    >
      {lineNumber !== undefined ? (
        <span
          aria-hidden="true"
          className={cn("w-11 shrink-0 select-none pr-2 text-right tabular-nums", palette.textDisabled)}
        >
          {lineNumber}
        </span>
      ) : null}
      {leadSlot}
      {showTimestamp && entry.timestamp ? (
        <span className={`${palette.textTertiary} shrink-0 select-none whitespace-nowrap pr-2`} title={entry.timestamp}>
          {formatLogTimestamp(entry.timestamp, tsFormat)}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">{content}</span>
      <button
        type="button"
        onClick={() => copyText(stripAnsi(entry.content), "Log line copied")}
        className={cn(
          "ml-1 shrink-0 rounded p-0.5 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100",
          palette.textTertiary,
          palette.hoverText,
        )}
        title={tr("Copy line")}
        aria-label={tr("Copy log line")}
      >
        <Copy className="h-3 w-3" />
      </button>
    </div>
  );
}

export interface LogGroupItemProps extends Omit<LogLineProps, "entry" | "leadSlot" | "isCurrentMatch"> {
  group: LogGroup<LogEntry>;
  isCurrentMatch: boolean;
  isStackExpanded: boolean;
  onToggleStack: (id: number) => void;
}

export function LogGroupItem(props: LogGroupItemProps) {
  const { group, isStackExpanded, onToggleStack, lineNumber, ...rest } = props;
  const palette = useLogPalette();
  const hasStack = group.continuations.length > 0;

  const stackToggle = hasStack ? (
    <button
      type="button"
      onClick={() => onToggleStack(group.head.id)}
      className={cn("mr-1 shrink-0 self-start rounded p-0.5", palette.textTertiary, palette.hoverText, palette.hoverSurface)}
      title={isStackExpanded ? tr("Collapse stack trace") : `Expand ${group.continuations.length} stack frames`}
    >
      {isStackExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
    </button>
  ) : null;

  return (
    <div>
      <LogLine entry={group.head} {...rest} lineNumber={lineNumber} leadSlot={stackToggle} />
      {hasStack && !isStackExpanded ? (
        <button
          type="button"
          onClick={() => onToggleStack(group.head.id)}
          className={cn(
            "block w-full py-0 pl-6 pr-2 text-left text-[10px]",
            palette.textTertiary,
            palette.hoverText,
            palette.hoverSurface,
          )}
        >
          [+{group.continuations.length} {tr("stack")} {group.continuations.length === 1 ? "line" : "lines"}]
        </button>
      ) : null}
      {hasStack && isStackExpanded
        ? group.continuations.map((continuation) => (
            <div key={continuation.id} className="pl-4">
              <LogLine entry={continuation} {...rest} isCurrentMatch={false} />
            </div>
          ))
        : null}
    </div>
  );
}
