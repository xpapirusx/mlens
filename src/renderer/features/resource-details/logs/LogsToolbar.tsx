import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  Braces,
  CaseSensitive,
  ChevronDown,
  ChevronUp,
  CircleStop,
  Copy,
  EyeOff,
  Filter as FilterIcon,
  Highlighter,
  History,
  LoaderCircle,
  Pause,
  Play,
  RefreshCw,
  Regex,
  SlidersHorizontal,
  Square,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import { cn } from "../../../lib/cn";
import { SHORTCUTS, shortcutText } from "../../../lib/shortcuts";
import { Menu, MenuItem, MenuSeparator } from "../../../design-system/components/Menu";
import { SearchInput } from "../../../design-system/components/SearchInput";
import { Tooltip } from "../../../design-system/components/Tooltip";
import { useLogPalette, type LogPalette } from "./log-palette";
import type { LogLevel } from "./log-types";
import { TIMESTAMP_FORMAT_LABELS, type TimestampFormat } from "./log-format";
import type { LogSearchMode } from "./use-log-search";
import { tr } from "../../../lib/i18n";

export type StructuredMode = "compact" | "expanded" | "raw";

const STRUCTURED_MODE_LABELS: Record<StructuredMode, string> = {
  compact: "Compact",
  expanded: "Expanded",
  raw: "Raw",
};

const STRUCTURED_MODE_DESCRIPTIONS: Record<StructuredMode, string> = {
  compact: "Summary line with field count",
  expanded: "All fields shown as a tree",
  raw: "Original log line, unparsed",
};

const TIMESTAMP_FORMATS: TimestampFormat[] = ["time-local", "time-utc", "iso-local", "iso-utc", "relative", "epoch"];

const LEVEL_OPTIONS: Array<{ level: LogLevel; label: string; noun: string }> = [
  { level: "error", label: "ERR", noun: "error logs" },
  { level: "warn", label: "WARN", noun: "warning logs" },
  { level: "info", label: "INFO", noun: "info logs" },
  { level: "debug", label: "DBG", noun: "debug logs" },
  { level: "unknown", label: "OTHER", noun: "lines with no level" },
];

function buttonInactive(palette: LogPalette): string {
  return `rounded p-1.5 transition-colors ${palette.textSecondary} ${palette.hoverText} ${palette.hoverBg}`;
}
function buttonInactiveTertiary(palette: LogPalette): string {
  return `rounded p-1.5 transition-colors ${palette.textTertiary} ${palette.hoverText} ${palette.hoverBg}`;
}
function selectClass(palette: LogPalette): string {
  return `h-6 rounded border ${palette.borderLight} ${palette.elevatedBg} px-1 text-[length:var(--type-meta)] ${palette.textSecondary} focus:outline-none disabled:opacity-40`;
}

export interface LogsToolbarProps {
  containers: string[];
  initContainers: string[];
  container: string;
  onContainerChange: (container: string) => void;
  tailLines: number;
  onTailLinesChange: (lines: number) => void;
  sinceSeconds: number;
  onSinceChange: (seconds: number) => void;
  follow: boolean;
  onToggleFollow: () => void;
  previous: boolean;
  onTogglePrevious: () => void;
  streamStopped: boolean;
  onToggleStream: () => void;
  levelCounts: Record<LogLevel, number>;
  enabledLevels: Set<LogLevel>;
  onToggleLevel: (level: LogLevel, solo?: boolean) => void;
  lineCount: number;
  bufferedLineCount: number;
  onReconnect: () => void;
  onCopy: () => void;
  onDownloadShown: () => void;
  onDownloadAll: () => void;
  onClear: () => void;
}

export function LogsToolbar(props: LogsToolbarProps) {
  const {
    containers, container, onContainerChange,
    initContainers,
    tailLines, onTailLinesChange,
    sinceSeconds, onSinceChange,
    follow, onToggleFollow,
    previous, onTogglePrevious,
    streamStopped, onToggleStream,
    levelCounts, enabledLevels, onToggleLevel,
    lineCount, bufferedLineCount, onReconnect, onCopy, onDownloadShown, onDownloadAll, onClear,
  } = props;
  const palette = useLogPalette();

  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5 ${palette.border} ${palette.toolbarBg}`}>
      <Tooltip content="Container" side="bottom" delay={140}>
        <select
          value={container}
          onChange={(event) => onContainerChange(event.target.value)}
          className={`h-6 max-w-[13rem] rounded border ${palette.borderLight} ${palette.elevatedBg} px-1.5 text-[length:var(--type-meta)] ${palette.textSecondary} focus:outline-none`}
          aria-label={tr("Container")}
        >
          {containers.map((name) => (
            <option key={name} value={name} className={palette.optionBg}>
              {name}
            </option>
          ))}
          {initContainers.map((name) => (
            <option key={`init:${name}`} value={name} className={palette.optionBg}>
              {name} {tr("(init)")}
            </option>
          ))}
        </select>
      </Tooltip>

      <Tooltip content="How many trailing lines to load" side="bottom" delay={140}>
        <select
          value={tailLines}
          onChange={(event) => onTailLinesChange(Number(event.target.value))}
          className={selectClass(palette)}
          aria-label={tr("Tail lines")}
        >
          {[200, 500, 1000, 5000].map((value) => (
            <option key={value} value={value} className={palette.optionBg}>
              {value} {tr("lines")}
            </option>
          ))}
        </select>
      </Tooltip>

      <Tooltip content="Only lines from this time window" side="bottom" delay={140}>
        <select
          value={sinceSeconds}
          onChange={(event) => onSinceChange(Number(event.target.value))}
          className={selectClass(palette)}
          aria-label={tr("Time range")}
        >
          <option value={0} className={palette.optionBg}>
            {tr("All time")}
          </option>
          <option value={300} className={palette.optionBg}>
            {tr("Last 5 min")}
          </option>
          <option value={900} className={palette.optionBg}>
            {tr("Last 15 min")}
          </option>
          <option value={3600} className={palette.optionBg}>
            {tr("Last 1 hour")}
          </option>
        </select>
      </Tooltip>

      <Tooltip
        content={follow ? tr("Pause the view — new lines keep streaming") : tr("Follow new lines")}
        side="bottom"
        delay={140}
      >
        <button
          type="button"
          onClick={onToggleFollow}
          aria-pressed={follow}
          className={cn(
            "flex h-6 items-center gap-1 rounded border px-1.5 text-[length:var(--type-meta)] transition-colors",
            follow
              ? palette.followActive
              : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
          )}
        >
          {follow ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
          {follow ? tr("Following") : tr("Paused")}
        </button>
      </Tooltip>

      <Tooltip
        content={
          previous
            ? tr("Previous-instance logs are a fixed snapshot")
            : streamStopped
              ? tr("Resume loading new lines")
              : tr("Stop loading new lines (keeps the current buffer)")
        }
        side="bottom"
        delay={140}
      >
        <button
          type="button"
          onClick={onToggleStream}
          disabled={previous}
          aria-pressed={streamStopped}
          className={cn(
            "flex h-6 items-center gap-1 rounded border px-1.5 text-[length:var(--type-meta)] transition-colors disabled:opacity-40",
            streamStopped
              ? palette.stopActive
              : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
          )}
        >
          {streamStopped ? <Play className="h-2.5 w-2.5" /> : <Square className="h-2.5 w-2.5" />}
          {streamStopped ? "Resume" : "Stop"}
        </button>
      </Tooltip>

      <Tooltip content="Logs from the pod's previous instance" side="bottom" delay={140}>
        <button
          type="button"
          onClick={onTogglePrevious}
          aria-pressed={previous}
          className={cn(
            "flex h-6 items-center gap-1 rounded border px-1.5 text-[length:var(--type-meta)] transition-colors disabled:opacity-40",
            previous
              ? `${palette.borderLight} ${palette.toolbarActive}`
              : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
          )}
        >
          {tr("Previous")}
        </button>
      </Tooltip>

      <div className="ml-1 flex flex-wrap items-center gap-1" role="group" aria-label={tr("Level filters")}>
        {LEVEL_OPTIONS.map(({ level, label, noun }) => {
          const active = enabledLevels.has(level);
          const count = levelCounts[level];
          return (
            <Tooltip
              key={level}
              content={tr("{action} {noun} · Alt+click to show only", {
                action: active ? tr("Hide") : tr("Show"),
                noun: tr(noun),
              })}
              side="bottom"
              delay={140}
            >
              <button
                type="button"
                onClick={(event) => onToggleLevel(level, event.altKey)}
                aria-pressed={active}
                className={cn(
                  "whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                  active ? levelActiveColor(level, palette) : `border-transparent ${palette.textDisabled} ${palette.hoverText}`,
                )}
              >
                {label}
                {count > 0 ? ` ${count}` : ""}
              </button>
            </Tooltip>
          );
        })}
      </div>

      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">

        <ToolbarButton onClick={onReconnect} title={tr("Reconnect the log stream")} ariaLabel="Reconnect logs">
          <RefreshCw className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton onClick={onCopy} title={tr("Copy the lines currently shown")} disabled={lineCount === 0} ariaLabel="Copy logs">
          <Copy className="h-4 w-4" />
        </ToolbarButton>

        <Menu
          align="end"
          width={250}
          className={palette.menuClass}
          trigger={({ open, toggle }) => (
            <Tooltip content="Download logs" side="bottom" delay={140}>
              <button
                type="button"
                onClick={toggle}
                aria-label={tr("Download logs")}
                aria-haspopup="menu"
                aria-expanded={open}
                disabled={lineCount === 0 && bufferedLineCount === 0}
                className={cn(
                  "rounded p-1.5 transition-colors disabled:opacity-40",
                  open ? palette.toolbarActive : buttonInactive(palette),
                )}
              >
                <ArrowDownToLine className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
        >
          {({ close }) => (
            <div className={palette.menuText}>
              <MenuItem
                disabled={lineCount === 0}
                onClick={() => {
                  onDownloadShown();
                  close();
                }}
              >
                {tr("Download shown (")}{lineCount.toLocaleString()})
              </MenuItem>
              <MenuItem
                disabled={bufferedLineCount === 0}
                onClick={() => {
                  onDownloadAll();
                  close();
                }}
              >
                {tr("Download all buffered (")}{bufferedLineCount.toLocaleString()})
              </MenuItem>
            </div>
          )}
        </Menu>

        <ToolbarButton onClick={onClear} title={tr("Clear logs")} disabled={bufferedLineCount === 0} ariaLabel="Clear logs">
          <Trash2 className="h-4 w-4" />
        </ToolbarButton>
      </div>
    </div>
  );
}

function levelActiveColor(level: LogLevel, palette: LogPalette): string {
  switch (level) {
    case "error":
      return palette.levelActiveError;
    case "warn":
      return palette.levelActiveWarn;
    case "info":
      return palette.levelActiveInfo;
    case "debug":
      return palette.levelActiveDebug;
    default:
      return palette.levelActiveOther;
  }
}

function ToolbarButton({
  active,
  onClick,
  title,
  disabled,
  ariaLabel,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  title: string;
  disabled?: boolean;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const palette = useLogPalette();
  return (
    <Tooltip content={title} side="bottom" delay={140}>
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? title}
        aria-pressed={active === undefined ? undefined : active}
        disabled={disabled}
        className={cn(
          "rounded p-1.5 transition-colors disabled:opacity-40",
          active ? palette.toolbarActive : `${buttonInactive(palette)}`,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

const SEARCH_MODES: Array<{ mode: LogSearchMode; label: string; tip: string; Icon: typeof FilterIcon }> = [
  { mode: "highlight", label: "Highlight", tip: "Show all lines and highlight matches", Icon: Highlighter },
  { mode: "only", label: "Only matching", tip: "Show only matching lines, with their stack traces", Icon: FilterIcon },
  { mode: "hide", label: "Hide matching", tip: "Hide matching lines and their stack traces, like grep -v", Icon: EyeOff },
];

export interface LogsSearchBarProps {
  query: string;
  onQueryChange: (query: string) => void;
  isRegex: boolean;
  onToggleRegex: () => void;
  isCaseSensitive: boolean;
  onToggleCaseSensitive: () => void;
  mode: LogSearchMode;
  onModeChange: (mode: LogSearchMode) => void;
  regexError: string | null;
  matchCount: number;
  currentMatch: number;
  hiddenCount: number;
  modeIsHide: boolean;
  onNext: () => void;
  onPrev: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  recentQueries: string[];
  onPickRecentQuery: (query: string) => void;
  onClearRecentQueries: () => void;
  filtersActive: boolean;
  onClearFilters: () => void;
  onCommitQuery: (query: string) => void;
  hasStructuredEntries: boolean;
  structuredMode: StructuredMode;
  onCycleStructuredMode: () => void;
  onPickStructuredMode: (mode: StructuredMode) => void;
  streamState: { key: string; label: string; tone: "success" | "warning" | "error" | "neutral" };
  collapseStacks: boolean;
  onToggleCollapseStacks: () => void;
  ansiEnabled: boolean;
  onToggleAnsi: () => void;
  wordWrap: boolean;
  onToggleWrap: () => void;
  showLineNumbers: boolean;
  onToggleLineNumbers: () => void;
  showTimestamps: boolean;
  onToggleTimestamps: () => void;
  tsFormat: TimestampFormat;
  onPickTimestampFormat: (format: TimestampFormat) => void;
  logFontSize: number;
  onAdjustLogFontSize: (delta: number) => void;
}

/** The logs search row: timestamps, modes, the field (regex and case live
 *  inside it, like the resource list search) and match navigation. */
export function LogsSearchBar(props: LogsSearchBarProps) {
  const {
    query, onQueryChange, isRegex, onToggleRegex, isCaseSensitive, onToggleCaseSensitive,
    mode, onModeChange, regexError, matchCount, currentMatch, hiddenCount, modeIsHide,
    onNext, onPrev, searchInputRef,
    recentQueries, onPickRecentQuery, onClearRecentQueries, filtersActive, onClearFilters, onCommitQuery,
    hasStructuredEntries, structuredMode, onCycleStructuredMode, onPickStructuredMode, streamState,
    collapseStacks, onToggleCollapseStacks, ansiEnabled, onToggleAnsi, wordWrap, onToggleWrap,
    showLineNumbers, onToggleLineNumbers,
    showTimestamps, onToggleTimestamps, tsFormat, onPickTimestampFormat,
    logFontSize, onAdjustLogFontSize,
  } = props;
  const palette = useLogPalette();

  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1.5 ${palette.border} ${palette.toolbarBgMuted}`}>
      {/* Display options: timestamps, their format and the reading switches.
          The trigger sits first on the search row, where the timestamp toggle
          used to be. */}
      <Menu
        align="start"
        width={264}
        className={palette.menuClass}
        trigger={({ open, toggle }) => (
          <Tooltip content="Display options" side="bottom" delay={140}>
            <button
              type="button"
              onClick={toggle}
              aria-label={tr("Display options")}
              aria-haspopup="menu"
              aria-expanded={open}
              className={cn(
                "relative rounded p-1.5 transition-colors",
                open ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
              {showTimestamps ||
              tsFormat !== "time-local" ||
              !collapseStacks ||
              !ansiEnabled ||
              showLineNumbers ||
              logFontSize !== 12 ? (
                <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent-text" aria-hidden />
              ) : null}
            </button>
          </Tooltip>
        )}
      >
        {({ close }) => (
          <div className={palette.menuText}>
            {(
              [
                ["Show timestamps", showTimestamps, onToggleTimestamps],
                ["Group stack traces", collapseStacks, onToggleCollapseStacks],
                ["ANSI colours", ansiEnabled, onToggleAnsi],
                ["Line numbers", showLineNumbers, onToggleLineNumbers],
              ] as const
            ).map(([label, checked, onToggle]) => (
              <button
                key={label}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                onClick={() => {
                  onToggle();
                  close();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs ${palette.menuHover}`}
              >
                <span>{label}</span>
                {checked ? <span className={`text-[10px] ${palette.menuAccent}`}>✓</span> : null}
              </button>
            ))}
            <MenuSeparator />
            <div className={`px-2 py-1 text-[10px] uppercase tracking-wide ${palette.menuMuted}`}>{tr("Timestamp format")}</div>
            {TIMESTAMP_FORMATS.map((format) => (
              <button
                key={format}
                type="button"
                role="menuitemradio"
                aria-checked={tsFormat === format}
                onClick={() => {
                  onPickTimestampFormat(format);
                  close();
                }}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs ${palette.menuHover}`}
              >
                <span>{TIMESTAMP_FORMAT_LABELS[format]}</span>
                {tsFormat === format ? <span className={`text-[10px] ${palette.menuAccent}`}>✓</span> : null}
              </button>
            ))}
            <MenuSeparator />
            <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-xs">
              <span>{tr("Font size")}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onAdjustLogFontSize(-1)}
                  disabled={logFontSize <= 11}
                  aria-label={tr("Decrease log font size")}
                  className={`flex h-5 w-5 items-center justify-center rounded border ${palette.borderLight} ${palette.textSecondary} ${palette.hoverBg} disabled:opacity-40`}
                >
                  −
                </button>
                <span className={`w-5 text-center font-mono ${palette.textPrimary}`}>{logFontSize}</span>
                <button
                  type="button"
                  onClick={() => onAdjustLogFontSize(1)}
                  disabled={logFontSize >= 18}
                  aria-label={tr("Increase log font size")}
                  className={`flex h-5 w-5 items-center justify-center rounded border ${palette.borderLight} ${palette.textSecondary} ${palette.hoverBg} disabled:opacity-40`}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        )}
      </Menu>

      {hasStructuredEntries ? (
        <div className="flex items-center">
          <Tooltip
            content={tr("Structured logs: {mode} — {description} (click to cycle)", {
              mode: tr(STRUCTURED_MODE_LABELS[structuredMode]),
              description: tr(STRUCTURED_MODE_DESCRIPTIONS[structuredMode]),
            })}
            side="bottom"
            delay={140}
          >
            <button
              type="button"
              onClick={onCycleStructuredMode}
              aria-label={tr("Structured log display mode: {mode}", {
                mode: tr(STRUCTURED_MODE_LABELS[structuredMode]),
              })}
              className={cn("rounded-l p-1.5 transition-colors", structuredMode === "compact" ? buttonInactive(palette) : palette.toolbarActive)}
            >
              <Braces className="h-4 w-4" />
            </button>
          </Tooltip>
          <Menu
            align="start"
            width={230}
            className={palette.menuClass}
            trigger={({ open, toggle }) => (
              <Tooltip content="Pick structured log display mode" side="bottom" delay={140}>
                <button
                  type="button"
                  onClick={toggle}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={cn(
                    "rounded-r px-1.5 py-1.5 text-[10px] font-medium transition-colors",
                    structuredMode === "compact" ? buttonInactiveTertiary(palette) : palette.toolbarActive,
                  )}
                >
                  {STRUCTURED_MODE_LABELS[structuredMode]}
                  <ChevronDown className="ml-0.5 inline h-3 w-3" />
                </button>
              </Tooltip>
            )}
          >
            {({ close }) => (
              <div className={palette.menuText}>
                <div className={`px-2 py-1 text-[10px] uppercase tracking-wide ${palette.menuMuted}`}>{tr("Structured display")}</div>
                {(["compact", "expanded", "raw"] as StructuredMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={structuredMode === mode}
                    onClick={() => {
                      onPickStructuredMode(mode);
                      close();
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded px-2 py-1.5 text-left text-xs ${palette.menuHover}`}
                  >
                    <span className="flex flex-col">
                      <span>{STRUCTURED_MODE_LABELS[mode]}</span>
                      <span className={`text-[10px] ${palette.menuMuted}`}>{STRUCTURED_MODE_DESCRIPTIONS[mode]}</span>
                    </span>
                    {structuredMode === mode ? <span className={`mt-0.5 text-[10px] ${palette.menuAccent}`}>✓</span> : null}
                  </button>
                ))}
              </div>
            )}
          </Menu>
        </div>
      ) : null}

      {(() => {
        const hint =
          streamState.key === "live"
            ? tr("Live — following output")
            : streamState.key === "paused"
              ? tr("Live — view paused; new lines keep streaming")
              : streamState.key === "stopped"
                ? tr("Stream stopped — buffered lines kept")
                : streamState.key === "ended"
                  ? tr("Stream ended — reconnect to continue")
                  : streamState.key === "error"
                    ? tr("Stream error")
                    : tr("Connecting to the log stream…");
        const tone =
          streamState.tone === "error"
            ? palette.textError
            : streamState.tone === "warning"
              ? "text-status-warning"
              : streamState.tone === "success"
                ? "text-status-success"
                : palette.textTertiary;
        return (
          <Tooltip content={hint} side="bottom" delay={140}>
            <span
              role="status"
              aria-label={hint}
              className={cn("flex h-6 w-6 items-center justify-center rounded", tone)}
            >
              {streamState.key === "error" ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : streamState.key === "connecting" ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : streamState.key === "paused" ? (
                <Pause className="h-3.5 w-3.5" />
              ) : streamState.key === "stopped" ? (
                <Square className="h-3.5 w-3.5" />
              ) : streamState.key === "ended" ? (
                <CircleStop className="h-3.5 w-3.5" />
              ) : (
                <Activity className="h-3.5 w-3.5" />
              )}
            </span>
          </Tooltip>
        );
      })()}

      <Tooltip content={wordWrap ? tr("Disable word wrap") : tr("Enable word wrap")} side="bottom" delay={140}>
        <button
          type="button"
          onClick={onToggleWrap}
          aria-pressed={wordWrap}
          aria-label={wordWrap ? tr("Disable word wrap") : tr("Enable word wrap")}
          className={cn(
            "rounded p-1.5 transition-colors",
            wordWrap ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
          )}
        >
          <WrapText className="h-4 w-4" />
        </button>
      </Tooltip>

      <div className={`ml-1 flex shrink-0 items-center rounded border ${palette.border}`} role="radiogroup" aria-label={tr("Search mode")}>
        {SEARCH_MODES.map(({ mode: option, label, tip, Icon }) => (
          <Tooltip key={option} content={tip} side="bottom" delay={140}>
            <button
              type="button"
              role="radio"
              aria-checked={mode === option}
              aria-label={label}
              onClick={() => onModeChange(option)}
              className={cn(
                "flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 text-[11px] transition-colors",
                mode === option ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
              )}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        ))}
      </div>

      {/* 60% of the row by default, capped so the counter and arrows always
          stay on the same line instead of wrapping. */}
      <div className="w-[60%] min-w-[10rem] max-w-[calc(100%-30rem)]">
        <SearchInput
          ref={searchInputRef}
          size="sm"
          value={query}
          onChange={onQueryChange}
          onBlur={() => onCommitQuery(query)}
          regexError={Boolean(regexError)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              if (query) onQueryChange("");
              else event.currentTarget.blur();
            } else if (event.key === "Enter") {
              event.preventDefault();
              onCommitQuery(query);
              if (event.shiftKey) onPrev();
              else onNext();
            }
          }}
          trailing={
            <>
              <Tooltip content="Regex search" side="bottom" delay={140}>
                <button
                  type="button"
                  onClick={onToggleRegex}
                  aria-pressed={isRegex}
                  aria-label={tr("Regex search")}
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                    isRegex
                      ? "bg-skyhook-500/20 text-accent-text"
                      : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                  )}
                >
                  <Regex className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              <Tooltip content={isCaseSensitive ? tr("Case-sensitive match") : tr("Match case")} side="bottom" delay={140}>
                <button
                  type="button"
                  onClick={onToggleCaseSensitive}
                  aria-pressed={isCaseSensitive}
                  aria-label={tr("Match case")}
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded transition-colors focus-ring",
                    isCaseSensitive
                      ? "bg-skyhook-500/20 text-accent-text"
                      : "text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                  )}
                >
                  <CaseSensitive className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </>
          }
          placeholder={tr("Search logs…")}
          aria-label={tr("Search logs")}
          shortcut={shortcutText(SHORTCUTS.search)}
        />
      </div>

      {query ? (
        <>
          <span
            aria-live="polite"
            className={cn("whitespace-nowrap text-xs", regexError ? palette.textError : palette.textTertiary)}
          >
            {regexError
              ? "Invalid regex"
              : modeIsHide
                ? `${hiddenCount} hidden`
                : matchCount > 0
                  ? `${currentMatch + 1} / ${matchCount}`
                  : "0 results"}
          </span>
          {!modeIsHide ? (
            <>
              <Tooltip content="Previous match (Shift+Enter / Shift+F3)" side="bottom" delay={140}>
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={matchCount === 0}
                  aria-label={tr("Previous match")}
                  className={`rounded p-1 ${palette.textSecondary} ${palette.hoverText} disabled:opacity-30`}
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
              <Tooltip content="Next match (Enter / F3)" side="bottom" delay={140}>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={matchCount === 0}
                  aria-label={tr("Next match")}
                  className={`rounded p-1 ${palette.textSecondary} ${palette.hoverText} disabled:opacity-30`}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </>
          ) : null}
        </>
      ) : null}

      {filtersActive ? (
        <Tooltip content="Clear the search and level filters" side="bottom" delay={140}>
          <button
            type="button"
            onClick={onClearFilters}
            aria-label={tr("Clear filters")}
            className={`rounded p-1 ${palette.textTertiary} ${palette.hoverText}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      ) : null}

      {recentQueries.length > 0 ? (
        <Menu
          align="end"
          width={280}
          className={palette.menuClass}
          trigger={({ open, toggle }) => (
            <Tooltip content="Recent searches" side="bottom" delay={140}>
              <button
                type="button"
                onClick={toggle}
                aria-label={tr("Recent searches")}
                aria-haspopup="menu"
                aria-expanded={open}
                className={cn(
                  "rounded p-1 transition-colors",
                  open ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
                )}
              >
                <History className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        >
          {({ close }) => (
            <div className={palette.menuText}>
              {recentQueries.map((entry) => (
                <MenuItem
                  key={entry}
                  onClick={() => {
                    onPickRecentQuery(entry);
                    close();
                  }}
                >
                  <span className="truncate font-mono text-xs">{entry}</span>
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem
                onClick={() => {
                  onClearRecentQueries();
                  close();
                }}
              >
                {tr("Clear history")}
              </MenuItem>
            </div>
          )}
        </Menu>
      ) : null}
    </div>
  );
}
