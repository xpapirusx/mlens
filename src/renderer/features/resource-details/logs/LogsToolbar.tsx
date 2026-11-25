import {
  ArrowDownToLine,
  Braces,
  CaseSensitive,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  EyeOff,
  Filter as FilterIcon,
  Highlighter,
  ListCollapse,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Regex,
  Search,
  Square,
  SunMoon,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import { cn } from "../../../lib/cn";
import { Menu } from "../../../design-system/components/Menu";
import { useLogPalette, type LogPalette } from "./log-palette";
import type { LogLevel } from "./log-types";
import type { LogThemeMode } from "@shared/types";
import { TIMESTAMP_FORMAT_LABELS, type TimestampFormat } from "./log-format";
import type { LogSearchMode } from "./use-log-search";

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

const TIMESTAMP_SHORT_LABELS: Record<TimestampFormat, string> = {
  "time-local": "Local time",
  "time-utc": "UTC time",
  "iso-local": "Full date",
  "iso-utc": "UTC date",
  relative: "Relative",
  epoch: "Unix time",
};

const TIMESTAMP_FORMATS: TimestampFormat[] = ["time-local", "time-utc", "iso-local", "iso-utc", "relative", "epoch"];

const LEVEL_OPTIONS: Array<{ level: LogLevel; label: string; noun: string }> = [
  { level: "error", label: "ERR", noun: "error logs" },
  { level: "warn", label: "WARN", noun: "warning logs" },
  { level: "info", label: "INFO", noun: "info logs" },
  { level: "debug", label: "DBG", noun: "debug logs" },
  { level: "unknown", label: "OTHER", noun: "lines with no level" },
];

const LOG_THEME_OPTIONS: Array<{ mode: LogThemeMode; label: string }> = [
  { mode: "match", label: "Match app theme" },
  { mode: "dark", label: "Dark" },
  { mode: "light", label: "Light" },
];

function buttonInactive(palette: LogPalette): string {
  return `rounded p-1.5 transition-colors ${palette.textSecondary} ${palette.hoverText} ${palette.hoverBg}`;
}
function buttonInactiveTertiary(palette: LogPalette): string {
  return `rounded p-1.5 transition-colors ${palette.textTertiary} ${palette.hoverText} ${palette.hoverBg}`;
}
function selectClass(palette: LogPalette): string {
  return `h-6 rounded border ${palette.borderLight} ${palette.elevatedBg} px-1 text-[calc(10px*var(--font-scale))] ${palette.textSecondary} focus:outline-none disabled:opacity-40`;
}

export interface LogsToolbarProps {
  containers: string[];
  initContainers: string[];
  container: string;
  onContainerChange: (container: string) => void;
  tailLines: number;
  onTailLinesChange: (lines: number) => void;
  follow: boolean;
  onToggleFollow: () => void;
  previous: boolean;
  onTogglePrevious: () => void;
  streamStopped: boolean;
  onToggleStream: () => void;
  levelCounts: Record<LogLevel, number>;
  enabledLevels: Set<LogLevel>;
  onToggleLevel: (level: LogLevel) => void;
  hasStructuredEntries: boolean;
  structuredMode: StructuredMode;
  onCycleStructuredMode: () => void;
  onPickStructuredMode: (mode: StructuredMode) => void;
  showTimestamps: boolean;
  onToggleTimestamps: () => void;
  tsFormat: TimestampFormat;
  onPickTimestampFormat: (format: TimestampFormat) => void;
  collapseStacks: boolean;
  onToggleCollapseStacks: () => void;
  ansiEnabled: boolean;
  onToggleAnsi: () => void;
  wordWrap: boolean;
  onToggleWrap: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  lineCount: number;
  bufferedLineCount: number;
  onReconnect: () => void;
  onCopy: () => void;
  onDownload: () => void;
  onClear: () => void;
  logTheme: LogThemeMode;
  onPickLogTheme: (mode: LogThemeMode) => void;
}

export function LogsToolbar(props: LogsToolbarProps) {
  const {
    containers, container, onContainerChange,
    initContainers,
    tailLines, onTailLinesChange,
    follow, onToggleFollow,
    previous, onTogglePrevious,
    streamStopped, onToggleStream,
    levelCounts, enabledLevels, onToggleLevel,
    hasStructuredEntries, structuredMode, onCycleStructuredMode, onPickStructuredMode,
    showTimestamps, onToggleTimestamps, tsFormat, onPickTimestampFormat,
    collapseStacks, onToggleCollapseStacks,
    ansiEnabled, onToggleAnsi,
    wordWrap, onToggleWrap,
    searchOpen, onToggleSearch,
    lineCount, bufferedLineCount, onReconnect, onCopy, onDownload, onClear,
    logTheme, onPickLogTheme,
  } = props;
  const palette = useLogPalette();

  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2 py-1.5 ${palette.border} ${palette.toolbarBg}`}>
      <select
        value={container}
        onChange={(event) => onContainerChange(event.target.value)}
        className={`h-6 max-w-[13rem] rounded border ${palette.borderLight} ${palette.elevatedBg} px-1.5 text-[calc(11px*var(--font-scale))] ${palette.textSecondary} focus:outline-none`}
        title="Container"
        aria-label="Container"
      >
        {containers.map((name) => (
          <option key={name} value={name} className={palette.optionBg}>
            {name}
          </option>
        ))}
        {initContainers.map((name) => (
          <option key={`init:${name}`} value={name} className={palette.optionBg}>
            {name} (init)
          </option>
        ))}
      </select>

      <select
        value={tailLines}
        onChange={(event) => onTailLinesChange(Number(event.target.value))}
        className={selectClass(palette)}
        title="How many trailing lines to load"
        aria-label="Tail lines"
      >
        {[200, 500, 1000, 5000].map((value) => (
          <option key={value} value={value} className={palette.optionBg}>
            {value} lines
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={onToggleFollow}
        aria-pressed={follow}
        title={follow ? "Stop following new lines" : "Follow new lines"}
        className={cn(
          "flex h-6 items-center gap-1 rounded border px-1.5 text-[calc(10px*var(--font-scale))] transition-colors",
          follow
            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
            : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
        )}
      >
        {follow ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
        Follow
      </button>

      <button
        type="button"
        onClick={onToggleStream}
        disabled={previous}
        aria-pressed={streamStopped}
        title={
          previous
            ? "Previous-instance logs are a fixed snapshot"
            : streamStopped
              ? "Resume loading new lines"
              : "Stop loading new lines (keeps the current buffer)"
        }
        className={cn(
          "flex h-6 items-center gap-1 rounded border px-1.5 text-[calc(10px*var(--font-scale))] transition-colors disabled:opacity-40",
          streamStopped
            ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
            : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
        )}
      >
        {streamStopped ? <Play className="h-2.5 w-2.5" /> : <Square className="h-2.5 w-2.5" />}
        {streamStopped ? "Resume" : "Stop"}
      </button>

      <button
        type="button"
        onClick={onTogglePrevious}
        aria-pressed={previous}
        title="Logs from the pod's previous instance"
        className={cn(
          "flex h-6 items-center gap-1 rounded border px-1.5 text-[calc(10px*var(--font-scale))] transition-colors disabled:opacity-40",
          previous
            ? `${palette.borderLight} ${palette.toolbarActive}`
            : `${palette.borderLight} ${palette.elevatedBg} ${palette.textSecondary} ${palette.hoverText}`,
        )}
      >
        Previous
      </button>

      <div className="ml-1 flex flex-wrap items-center gap-1" role="group" aria-label="Level filters">
        {LEVEL_OPTIONS.map(({ level, label, noun }) => {
          const active = enabledLevels.has(level);
          const count = levelCounts[level];
          return (
            <button
              key={level}
              type="button"
              onClick={() => onToggleLevel(level)}
              aria-pressed={active}
              title={`${active ? "Hide" : "Show"} ${noun}`}
              className={cn(
                "whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                active ? levelActiveColor(level, palette) : `border-transparent ${palette.textDisabled} ${palette.hoverText}`,
              )}
            >
              {label}
              {count > 0 ? ` ${count}` : ""}
            </button>
          );
        })}
      </div>

      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {hasStructuredEntries ? (
          <div className="flex items-center">
            <button
              type="button"
              onClick={onCycleStructuredMode}
              title={`Structured logs: ${STRUCTURED_MODE_LABELS[structuredMode]} — ${STRUCTURED_MODE_DESCRIPTIONS[structuredMode]} (click to cycle)`}
              aria-label={`Structured log display mode: ${STRUCTURED_MODE_LABELS[structuredMode]}`}
              className={cn("rounded-l p-1.5 transition-colors", structuredMode === "compact" ? buttonInactive(palette) : palette.toolbarActive)}
            >
              <Braces className="h-4 w-4" />
            </button>
            <Menu
              align="end"
              width={230}
              className={palette.menuClass}
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  title="Pick structured log display mode"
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
              )}
            >
              {({ close }) => (
                <div className={palette.menuText}>
                  <div className={`px-2 py-1 text-[10px] uppercase tracking-wide ${palette.menuMuted}`}>Structured display</div>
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

        <div className="flex items-center">
          <button
            type="button"
            onClick={onToggleTimestamps}
            aria-pressed={showTimestamps}
            title={showTimestamps ? "Hide timestamps" : "Show timestamps"}
            className={cn("rounded-l p-1.5 transition-colors", showTimestamps ? palette.toolbarActive : buttonInactive(palette))}
          >
            <Clock className="h-4 w-4" />
          </button>
          <Menu
            align="end"
            width={190}
            className={palette.menuClass}
            trigger={({ open, toggle }) => (
              <button
                type="button"
                onClick={toggle}
                title={`Timestamp format: ${TIMESTAMP_FORMAT_LABELS[tsFormat]}`}
                aria-label="Pick timestamp format"
                aria-haspopup="menu"
                aria-expanded={open}
                className={cn(
                  "rounded-r px-1.5 py-1.5 text-[10px] font-medium transition-colors",
                  showTimestamps ? palette.toolbarActive : buttonInactiveTertiary(palette),
                )}
              >
                {TIMESTAMP_SHORT_LABELS[tsFormat]}
                <ChevronDown className="ml-0.5 inline h-3 w-3" />
              </button>
            )}
          >
            {({ close }) => (
              <div className={palette.menuText}>
                <div className={`px-2 py-1 text-[10px] uppercase tracking-wide ${palette.menuMuted}`}>Timestamp format</div>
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
              </div>
            )}
          </Menu>
        </div>

        <ToolbarButton
          active={collapseStacks}
          onClick={onToggleCollapseStacks}
          title={collapseStacks ? "Stop grouping stack traces" : "Group stack-trace lines"}
        >
          <ListCollapse className="h-4 w-4" />
        </ToolbarButton>

        <Menu
          align="end"
          width={200}
          className={palette.menuClass}
          trigger={({ open, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              title="Log viewer theme"
              aria-label="Log viewer theme"
              aria-haspopup="menu"
              aria-expanded={open}
              className={cn("rounded p-1.5 transition-colors", buttonInactive(palette))}
            >
              <SunMoon className="h-4 w-4" />
            </button>
          )}
        >
          {({ close }) => (
            <div className={palette.menuText}>
              <div className={`px-2 py-1 text-[10px] uppercase tracking-wide ${palette.menuMuted}`}>Log theme</div>
              {LOG_THEME_OPTIONS.map((option) => (
                <button
                  key={option.mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={logTheme === option.mode}
                  onClick={() => {
                    onPickLogTheme(option.mode);
                    close();
                  }}
                  className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs ${palette.menuHover}`}
                >
                  <span>{option.label}</span>
                  {logTheme === option.mode ? <span className={`text-[10px] ${palette.menuAccent}`}>✓</span> : null}
                </button>
              ))}
            </div>
          )}
        </Menu>

        <ToolbarButton active={ansiEnabled} onClick={onToggleAnsi} title={ansiEnabled ? "Hide ANSI colours" : "Render ANSI colours"}>
          <Palette className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton active={wordWrap} onClick={onToggleWrap} title={wordWrap ? "Disable word wrap" : "Enable word wrap"}>
          <WrapText className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton active={searchOpen} onClick={onToggleSearch} title="Search (Ctrl+F)" ariaLabel="Search logs">
          <Search className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton onClick={onReconnect} title="Reconnect the log stream" ariaLabel="Reconnect logs">
          <RefreshCw className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton onClick={onCopy} title="Copy the lines currently shown" disabled={lineCount === 0} ariaLabel="Copy logs">
          <Copy className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton onClick={onDownload} title="Download the lines currently shown" disabled={lineCount === 0} ariaLabel="Download logs">
          <ArrowDownToLine className="h-4 w-4" />
        </ToolbarButton>

        <ToolbarButton onClick={onClear} title="Clear logs" disabled={bufferedLineCount === 0} ariaLabel="Clear logs">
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
    <button
      type="button"
      onClick={onClick}
      title={title}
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
  onClose: () => void;
}

export function LogsSearchBar(props: LogsSearchBarProps) {
  const {
    query, onQueryChange, isRegex, onToggleRegex, isCaseSensitive, onToggleCaseSensitive,
    mode, onModeChange, regexError, matchCount, currentMatch, hiddenCount, modeIsHide,
    onNext, onPrev, onClose,
  } = props;
  const palette = useLogPalette();

  return (
    <div className={`flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1.5 ${palette.border} ${palette.toolbarBgMuted}`}>
      <Search className={`h-3.5 w-3.5 shrink-0 ${palette.textSecondary}`} />
      <input
        autoFocus
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
          else if (event.key === "Enter") {
            if (event.shiftKey) onPrev();
            else onNext();
          }
        }}
        placeholder="Search logs…"
        aria-label="Search logs"
        className={`min-w-0 flex-1 basis-[calc(100%-2rem)] bg-transparent text-[calc(12px*var(--font-scale))] ${palette.textPrimary} ${palette.placeholder} focus:outline-none`}
      />

      <button
        type="button"
        onClick={onToggleRegex}
        aria-pressed={isRegex}
        aria-label="Regex search"
        title="Regex"
        className={cn("rounded p-1 transition-colors", isRegex ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`)}
      >
        <Regex className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onToggleCaseSensitive}
        aria-pressed={isCaseSensitive}
        aria-label="Match case"
        title="Match case"
        className={cn(
          "rounded p-1 transition-colors",
          isCaseSensitive ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
        )}
      >
        <CaseSensitive className="h-3.5 w-3.5" />
      </button>

      <div className={`flex shrink-0 items-center rounded border ${palette.border}`} role="radiogroup" aria-label="Search mode">
        {SEARCH_MODES.map(({ mode: option, label, tip, Icon }) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            aria-label={label}
            title={tip}
            onClick={() => onModeChange(option)}
            className={cn(
              "flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 text-[11px] transition-colors",
              mode === option ? palette.toolbarActive : `${palette.textTertiary} ${palette.hoverText}`,
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{label}</span>
          </button>
        ))}
      </div>

      {query ? (
        <>
          <span className={cn("whitespace-nowrap text-xs", regexError ? palette.textError : palette.textTertiary)}>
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
              <button
                type="button"
                onClick={onPrev}
                disabled={matchCount === 0}
                aria-label="Previous match"
                title="Previous (Shift+Enter)"
                className={`rounded p-1 ${palette.textSecondary} ${palette.hoverText} disabled:opacity-30`}
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={matchCount === 0}
                aria-label="Next match"
                title="Next (Enter)"
                className={`rounded p-1 ${palette.textSecondary} ${palette.hoverText} disabled:opacity-30`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="Clear search"
            title="Clear search"
            className={`rounded p-1 ${palette.textSecondary} ${palette.hoverText}`}
          >
            <X className="h-3 w-3" />
          </button>
        </>
      ) : null}
    </div>
  );
}
