import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AlertTriangle, Copy, Filter as FilterIcon, Info, Search, Terminal } from "lucide-react";
import { api, errorText } from "../../../lib/api";
import { copyText } from "../../../lib/clipboard";
import { Spinner } from "../../../design-system/components/Spinner";
import { cn } from "../../../lib/cn";
import { useCatalogStore, useSettingsSlice } from "../../../stores/catalog-store";
import { useDocumentDarkMode } from "../../../lib/use-dark-mode";
import { hasOverlay } from "../../../lib/overlay";
import { SHORTCUTS, matchesShortcut } from "../../../lib/shortcuts";
import { ContextMenu } from "../../../design-system/components/ContextMenu";
import { MenuItem, MenuSeparator } from "../../../design-system/components/Menu";
import { LogGroupItem } from "./LogLine";
import { LogsSearchBar, LogsToolbar, type StructuredMode } from "./LogsToolbar";
import { LogPaletteContext, resolveLogPalette } from "./log-palette";
import { formatLogTimestamp, parseLogLine, stripAnsi, type LogSearchHighlight } from "./log-format";
import { associateContinuations, groupContinuations } from "./log-level";
import type { LogEntry, LogLevel } from "./log-types";
import { useLogBuffer } from "./use-log-buffer";
import { useInView } from "../../../lib/use-in-view";
import { useLogSearch } from "./use-log-search";
import { tr } from "../../../lib/i18n";

const MAX_PARTIAL_LINE = 100_000;
const FLUSH_MS = 160;
const TS_FORMATS = ["time-local", "time-utc", "iso-local", "iso-utc", "relative", "epoch"] as const;
type TimestampFormat = (typeof TS_FORMATS)[number];

const ALL_LEVELS: LogLevel[] = ["error", "warn", "info", "debug", "unknown"];

function storedBoolean(key: string, fallback: boolean): boolean {
  try {
    const value = localStorage.getItem(key);
    if (value === "true") return true;
    if (value === "false") return false;
  } catch {
    // localStorage can be unavailable; fall through to the default.
  }
  return fallback;
}

function storedString<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null;
    if (value && allowed.includes(value)) return value;
  } catch {
    // ignore
  }
  return fallback;
}

function storedNumber(key: string, allowed: readonly number[], fallback: number): number {
  try {
    const value = Number(localStorage.getItem(key));
    if (allowed.includes(value)) return value;
  } catch {
    // ignore
  }
  return fallback;
}

function storedStringList(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

/**
 * The pod log surface: Radar's viewer on mLens' streaming IPC. Lines are parsed
 * into records (timestamp, content, severity), filtered by level, searched with
 * literal/regex and only/hide modes, and rendered with ANSI colours, structured
 * JSON/logfmt summaries, stack-trace grouping and selectable timestamps.
 */
export function LogsViewer({
  clusterId,
  namespace,
  pod,
  containers,
  initContainers = [],
  active = true,
  initialContainer,
}: {
  clusterId: string;
  namespace: string;
  pod: string;
  containers: string[];
  initContainers?: string[];
  /** The dock/editor pane showing this viewer owns Ctrl+F; hidden ones do not. */
  active?: boolean;
  /** Container requested from the Logs action menu. */
  initialContainer?: string;
}) {
  const { ref: rootRef, inView } = useInView<HTMLDivElement>();
  const startedRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchFocusedRef = useRef(false);
  // Dock tabs and hidden editor panes stay mounted. Do not open the log stream
  // until this surface has actually been on screen once; after that it keeps
  // streaming even if the user switches tabs.
  const shouldStart = active || inView || startedRef.current;
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const settings = useSettingsSlice((current) => ({
    logThemeOverride: current?.logThemeOverride,
    logFontSize: current?.logFontSize,
    fontScale: current?.fontScale,
  }));
  const appDark = useDocumentDarkMode();
  const logThemeOverride = settings?.logThemeOverride ?? "";
  const palette = useMemo(
    () => resolveLogPalette(appDark, logThemeOverride),
    [appDark, logThemeOverride],
  );
  const baseLogFontSize = settings?.logFontSize ?? 12;
  const logFontSize = Math.max(
    9,
    Math.round(baseLogFontSize * (settings?.fontScale ?? 1)),
  );
  const logLineHeight = Math.round(logFontSize * 1.55);

  const containerOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of [...containers, ...initContainers]) {
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push(name);
    }
    return list;
  }, [containers, initContainers]);

  const [container, setContainer] = useState(() =>
    initialContainer && containerOptions.includes(initialContainer) ? initialContainer : (containerOptions[0] ?? ""),
  );
  const [previous, setPrevious] = useState(false);
  const [tailLines, setTailLines] = useState(500);
  const [sinceSeconds, setSinceSeconds] = useState(() =>
    storedNumber("mlens-logs-since", [0, 300, 900, 3600], 0),
  );
  const [streamStopped, setStreamStopped] = useState(false);
  const [connection, setConnection] = useState<
    "connecting" | "streaming" | "paused" | "ended" | "error"
  >("connecting");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const resumeRef = useRef(false);

  const [showTimestamps, setShowTimestamps] = useState(() => storedBoolean("mlens-logs-timestamps", false));
  const [tsFormat, setTsFormat] = useState<TimestampFormat>(() =>
    storedString("mlens-logs-ts-format", TS_FORMATS, "time-local"),
  );
  const [ansiEnabled, setAnsiEnabled] = useState(() => storedBoolean("mlens-logs-ansi", true));
  const [wordWrap, setWordWrap] = useState(() => storedBoolean("mlens-logs-wrap", true));
  const [collapseStacks, setCollapseStacks] = useState(() => storedBoolean("mlens-logs-collapse-stacks", true));
  const [structuredMode, setStructuredMode] = useState<StructuredMode>(() =>
    storedString("mlens-logs-structured-mode", ["compact", "expanded", "raw"] as const, "compact"),
  );
  const [showLineNumbers, setShowLineNumbers] = useState(() =>
    storedBoolean("mlens-logs-line-numbers", false),
  );
  // Right-click on a line: copy and search actions anchored at the pointer.
  const [lineMenu, setLineMenu] = useState<{ x: number; y: number; entry: LogEntry } | null>(null);
  const [menuSelection, setMenuSelection] = useState("");
  const [recentQueries, setRecentQueries] = useState<string[]>(() =>
    storedStringList("mlens-logs-recent-queries"),
  );
  const [enabledLevels, setEnabledLevels] = useState<Set<LogLevel>>(() => new Set(ALL_LEVELS));
  const [expandedStacks, setExpandedStacks] = useState<Set<number>>(() => new Set());

  const buffer = useLogBuffer();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textBufferRef = useRef("");
  const partialRef = useRef("");
  // Id of the newest line when the reader paused. New lines since then feed the
  // "Scroll to bottom · N new lines" pill even while the live buffer grows.
  const pausedAtRef = useRef<number | null>(null);
  const latestEntryIdRef = useRef(buffer.latestEntryId);
  latestEntryIdRef.current = buffer.latestEntryId;

  useEffect(() => {
    if (initialContainer && containerOptions.includes(initialContainer)) setContainer(initialContainer);
  }, [initialContainer, containerOptions]);

  useEffect(() => {
    if (containerOptions.length === 0) return;
    setContainer((current) => (containerOptions.includes(current) ? current : containerOptions[0]));
  }, [containerOptions]);

  // Stream lifecycle. Timestamps are always requested so the Time toggle and
  // the format picker act on already-buffered lines without reopening a stream.
  useEffect(() => {
    if (!container) return;
    if (!shouldStart) return;
    startedRef.current = true;
    if (streamStopped) {
      // Stop asks main to close the WebSocket; the buffer stays exactly as it
      // is, so a large log does not keep growing while it is being inspected.
      setConnection("paused");
      textBufferRef.current = "";
      partialRef.current = "";
      return;
    }
    const resuming = resumeRef.current;
    resumeRef.current = false;
    const streamId = `logs-${clusterId}-${namespace}-${pod}-${container}-${Date.now()}`;
    let disposed = false;

    if (!resuming) {
      buffer.clear();
      buffer.setFollowing(true);
      pausedAtRef.current = null;
      setExpandedStacks(new Set());
    }
    setStreamError(null);
    setConnection("connecting");
    textBufferRef.current = "";
    partialRef.current = "";

    const drain = () => {
      const chunk = textBufferRef.current;
      if (!chunk) return;
      textBufferRef.current = "";
      setConnection("streaming");
      const data = partialRef.current + chunk;
      const cut = data.lastIndexOf("\n");
      let complete: string[];
      if (cut === -1) {
        // No newline yet: keep the tail, force-splitting a runaway line.
        if (data.length <= MAX_PARTIAL_LINE) {
          partialRef.current = data;
          return;
        }
        complete = [data.slice(0, MAX_PARTIAL_LINE)];
        partialRef.current = data.slice(MAX_PARTIAL_LINE);
      } else {
        partialRef.current = data.slice(cut + 1);
        complete = data.slice(0, cut).split("\n");
      }
      buffer.appendBatch(
        complete.map((line) => {
          const { timestamp, content } = parseLogLine(line);
          return { timestamp, content, container, pod };
        }),
      );
    };

    const offChunk = api.logs.onChunk((payload) => {
      if (payload.streamId !== streamId || disposed) return;
      textBufferRef.current += payload.chunk;
      if (textBufferRef.current.length > 1_500_000) drain();
    });

    const offEnd = api.logs.onEnd((payload) => {
      if (payload.streamId !== streamId || disposed) return;
      drain();
      if (partialRef.current) {
        const tail = partialRef.current;
        partialRef.current = "";
        const { timestamp, content } = parseLogLine(tail);
        buffer.appendBatch([{ timestamp, content, container, pod }]);
      }
      setConnection(payload.error ? "error" : "ended");
      if (payload.error) setStreamError(payload.error);
    });

    const flush = window.setInterval(() => {
      if (!disposed) drain();
    }, FLUSH_MS);

    void api.logs
      .start({
        streamId,
        clusterId,
        namespace,
        pod,
        container,
        follow: !previous,
        previous,
        // A resume continues with new lines only; replaying the tail would
        // duplicate rows already kept in the buffer.
        tailLines: resuming ? 0 : tailLines,
        sinceSeconds: resuming ? undefined : sinceSeconds > 0 ? sinceSeconds : undefined,
        timestamps: true,
      })
      .then(() => {
        if (!disposed) {
          setConnection((current) => (current === "connecting" ? "streaming" : current));
        }
      })
      .catch((error) => {
        if (disposed) return;
        setConnection("error");
        setStreamError(errorText(error));
      });

    return () => {
      disposed = true;
      window.clearInterval(flush);
      offChunk();
      offEnd();
      void api.logs.stop(streamId).catch(() => undefined);
    };
    // buffer is a stable hook object; its functions are used through refs below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, namespace, pod, container, previous, tailLines, sinceSeconds, nonce, streamStopped, shouldStart]);

  // Associate stack-trace continuations with their record so level filters and
  // grouping treat a trace as one line.
  const association = useMemo(() => {
    const { headOf, effectiveLevel } = associateContinuations(buffer.entries);
    const headIdById = new Map<number, number>();
    for (let i = 0; i < buffer.entries.length; i += 1) {
      if (headOf[i] !== i) headIdById.set(buffer.entries[i].id, buffer.entries[headOf[i]].id);
    }
    return { headOf, effectiveLevel, headIdById };
  }, [buffer.entries]);

  const recordEntries = useMemo(
    () =>
      buffer.entries.map((entry, index) =>
        association.effectiveLevel[index] === entry.level ? entry : { ...entry, level: association.effectiveLevel[index] },
      ),
    [buffer.entries, association],
  );

  const levelFilteredEntries = useMemo(() => {
    const allEnabled = ALL_LEVELS.every((level) => enabledLevels.has(level));
    if (allEnabled) return recordEntries;
    return recordEntries.filter((entry) => enabledLevels.has(entry.level));
  }, [recordEntries, enabledLevels]);

  const levelCounts = useMemo(() => {
    const counts: Record<LogLevel, number> = { error: 0, warn: 0, info: 0, debug: 0, unknown: 0 };
    let index = 0;
    for (const entry of buffer.entries) {
      // Count records only: a 40-frame stack trace is one error.
      if (association.headOf[index] === index) counts[entry.level] += 1;
      index += 1;
    }
    return counts;
  }, [buffer.entries, association]);

  const virtualizerRef = useRef<ReturnType<typeof useVirtualizer<HTMLDivElement, Element>> | null>(null);
  // Jumping between matches is instant: a smooth scroll lags behind repeated
  // ↑ presses (and can miss the target when the reader walks matches upwards).
  const scrollToIndex = useCallback((index: number) => {
    virtualizerRef.current?.scrollToIndex(index, { align: "center", behavior: "auto" });
  }, []);

  const recordIdOf = useCallback(
    (entry: (typeof recordEntries)[number]) => {
      const headId = association.headIdById.get(entry.id);
      return headId ?? entry.id;
    },
    [association],
  );

  const setBufferFollowing = buffer.setFollowing;
  const pauseFollowing = useCallback(() => {
    if (pausedAtRef.current === null) pausedAtRef.current = latestEntryIdRef.current;
    setBufferFollowing(false);
  }, [setBufferFollowing]);
  const resumeFollowing = useCallback(() => {
    pausedAtRef.current = null;
    setBufferFollowing(true);
  }, [setBufferFollowing]);
  const search = useLogSearch(levelFilteredEntries, scrollToIndex, recordIdOf, pauseFollowing);

  // `-exclude` terms remove lines from the rendered set in every mode.
  const displayedBase = search.hasExcludes ? search.baseEntries : levelFilteredEntries;
  const displayEntries = search.isFiltering ? search.filteredEntries : displayedBase;
  const hiddenCount = levelFilteredEntries.length - displayEntries.length;
  const hasStructuredEntries = useMemo(
    () => buffer.entries.some((entry) => entry.isJson || entry.isLogfmt || entry.isZap),
    [buffer.entries],
  );
  const pendingLineCount =
    !buffer.isFollowing && pausedAtRef.current !== null
      ? Math.max(0, buffer.latestEntryId - pausedAtRef.current)
      : 0;

  // A new search query jumps to its first match once the deferred scan has run;
  // later appends do not yank the view while the reader inspects a match.
  const scrolledQueryRef = useRef("");
  useEffect(() => {
    if (!search.query) {
      scrolledQueryRef.current = "";
      return;
    }
    if (search.deferredQuery !== search.query) return;
    if (scrolledQueryRef.current === search.query || search.mode === "hide" || search.matchIndices.length === 0) return;
    scrolledQueryRef.current = search.query;
    pauseFollowing();
    const entry = displayedBase[search.matchIndices[0]];
    const index =
      search.mode === "only" ? search.filteredEntries.findIndex((candidate) => candidate.id === entry?.id) : search.matchIndices[0];
    if (index >= 0) window.requestAnimationFrame(() => scrollToIndex(index));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.query, search.deferredQuery, search.matchIndices, search.mode]);

  const groupedEntries = useMemo(() => {
    if (!collapseStacks || search.query) {
      return displayEntries.map((entry) => ({ head: entry, continuations: [] }));
    }
    return groupContinuations(displayEntries, association.headIdById);
  }, [displayEntries, collapseStacks, search.query, association]);

  const currentHighlightId =
    search.matchIndices.length === 0 || search.mode === "hide"
      ? -1
      : (displayedBase[search.matchIndices[search.currentMatch]]?.id ?? -1);

  const virtualizer = useVirtualizer({
    count: groupedEntries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => logLineHeight,
    overscan: 20,
  });
  virtualizerRef.current = virtualizer;

  const isFollowingRef = useRef(buffer.isFollowing);
  isFollowingRef.current = buffer.isFollowing;

  // Pin new output to the bottom while following; a paused reader keeps their place.
  useLayoutEffect(() => {
    if (!buffer.isFollowing) return;
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    const frame = window.requestAnimationFrame(() => {
      const current = scrollRef.current;
      if (current && isFollowingRef.current) current.scrollTop = current.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [groupedEntries, buffer.isFollowing]);

  // Selecting log text pauses following, so the text a reader is dragging never
  // scrolls away under the pointer.
  useEffect(() => {
    const onSelectionChange = () => {
      const selection = document.getSelection();
      if (
        !isFollowingRef.current ||
        !selection ||
        selection.isCollapsed ||
        !selection.anchorNode ||
        !scrollRef.current?.contains(selection.anchorNode)
      ) {
        return;
      }
      pauseFollowing();
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [pauseFollowing]);

  // Mod+F (⌘F / Ctrl+F) opens log search — except when typing elsewhere or
  // inside xterm.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!active) return;
      if (!matchesShortcut(event, SHORTCUTS.search)) return;
      if (event.defaultPrevented || hasOverlay()) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(".xterm")) return;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      event.preventDefault();
      search.open();
      searchInputRef.current?.focus({ preventScroll: true });
      searchInputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search, active]);

  // F3 / Shift+F3 walk the matches without focusing the field first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!active || event.key !== "F3") return;
      if (event.defaultPrevented || hasOverlay()) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(".xterm")) return;
      if (search.matchIndices.length === 0) return;
      event.preventDefault();
      if (event.shiftKey) search.goToPrev();
      else search.goToNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, search]);

  // Opening a Logs surface puts the caret in the search field at once (like
  // Freelens), so a reader can start narrowing the stream without clicking.
  // Only the first activation focuses: switching back to a dock tab keeps
  // whatever the user was doing elsewhere.
  useEffect(() => {
    if (!active || searchFocusedRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      searchFocusedRef.current = true;
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  // "Relative" timestamps need a periodic tick to stay honest while idle.
  const [, setNowTick] = useState(0);
  useEffect(() => {
    if (tsFormat !== "relative" || !showTimestamps) return;
    const timer = window.setInterval(() => setNowTick((value) => value + 1), 15_000);
    return () => window.clearInterval(timer);
  }, [tsFormat, showTimestamps]);

  const visibleText = useCallback(
    () =>
      displayEntries
        .map((entry) => {
          const timestamp = showTimestamps && entry.timestamp ? `${entry.timestamp} ` : "";
          return `${timestamp}${stripAnsi(entry.content)}`;
        })
        .join("\n"),
    [displayEntries, showTimestamps],
  );

  const copyVisible = () => {
    copyText(visibleText(), `Copied ${displayEntries.length} log line${displayEntries.length === 1 ? "" : "s"}`);
  };

  const textForEntries = useCallback(
    (entries: LogEntry[]) =>
      entries
        .map((entry) => {
          const timestamp = showTimestamps && entry.timestamp ? `${entry.timestamp} ` : "";
          return `${timestamp}${stripAnsi(entry.content)}`;
        })
        .join("\n"),
    [showTimestamps],
  );

  const downloadEntries = (text: string, suffix: string) => {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${namespace}_${pod}_${container}${suffix}.log`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const downloadShown = () => {
    downloadEntries(textForEntries(displayEntries), "");
  };

  const downloadAll = () => {
    downloadEntries(textForEntries(buffer.getRetainedEntries()), "_all");
  };

  const toggleFollow = () => {
    // Pause or resume the reading view; the stream itself stays open so a
    // pause never throws away the buffered lines.
    if (buffer.isFollowing) pauseFollowing();
    else resumeFollowing();
  };

  const changeContainer = (next: string) => {
    resumeRef.current = false;
    setStreamStopped(false);
    setContainer(next);
  };

  const changeTailLines = (next: number) => {
    resumeRef.current = false;
    setStreamStopped(false);
    setTailLines(next);
  };

  const changeSince = (next: number) => {
    resumeRef.current = false;
    setStreamStopped(false);
    setSinceSeconds(next);
    store("mlens-logs-since", String(next));
  };

  const adjustLogFontSize = (delta: number) => {
    const next = Math.max(11, Math.min(18, baseLogFontSize + delta));
    if (next !== baseLogFontSize) void updateSettings({ logFontSize: next });
  };

  const togglePrevious = () => {
    resumeRef.current = false;
    setStreamStopped(false);
    setPrevious((value) => !value);
  };

  const toggleStream = () => {
    if (streamStopped) {
      resumeRef.current = true;
      setStreamStopped(false);
    } else {
      setStreamStopped(true);
    }
  };

  const reconnect = () => {
    if (streamStopped) {
      resumeRef.current = true;
      setStreamStopped(false);
      return;
    }
    setNonce((value) => value + 1);
  };

  const toggleLevel = (level: LogLevel, solo = false) => {
    setEnabledLevels((current) => {
      // Alt+click solos the level; Alt+click again restores every level.
      if (solo) {
        if (current.size === 1 && current.has(level)) return new Set(ALL_LEVELS);
        return new Set([level]);
      }
      const next = new Set(current);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      return next;
    });
  };

  const toggleStack = (id: number) => {
    setExpandedStacks((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const cycleStructuredMode = () => {
    const order: StructuredMode[] = ["compact", "expanded", "raw"];
    setStructuredMode((current) => {
      const next = order[(order.indexOf(current) + 1) % order.length];
      store("mlens-logs-structured-mode", next);
      return next;
    });
  };

  const pickStructuredMode = (mode: StructuredMode) => {
    setStructuredMode(mode);
    store("mlens-logs-structured-mode", mode);
  };

  const toggleTimestamps = () => {
    setShowTimestamps((current) => {
      store("mlens-logs-timestamps", String(!current));
      return !current;
    });
  };

  const pickTimestampFormat = (format: TimestampFormat) => {
    setTsFormat(format);
    setShowTimestamps(true);
    store("mlens-logs-ts-format", format);
    store("mlens-logs-timestamps", "true");
  };

  const toggleAnsi = () => {
    setAnsiEnabled((current) => {
      store("mlens-logs-ansi", String(!current));
      return !current;
    });
  };

  const toggleWrap = () => {
    setWordWrap((current) => {
      store("mlens-logs-wrap", String(!current));
      return !current;
    });
  };

  const toggleCollapseStacks = () => {
    setCollapseStacks((current) => {
      store("mlens-logs-collapse-stacks", String(!current));
      return !current;
    });
  };

  const toggleLineNumbers = () => {
    setShowLineNumbers((current) => {
      store("mlens-logs-line-numbers", String(!current));
      return !current;
    });
  };

  const openLineMenu = (entry: LogEntry, event: React.MouseEvent) => {
    event.preventDefault();
    // The menu is a reading action: freeze the window so the line does not
    // slide away under the pointer while the reader decides.
    pauseFollowing();
    const selection = document.getSelection()?.toString().trim() ?? "";
    setMenuSelection(selection.length > 0 && selection.length <= 120 ? selection : "");
    setLineMenu({ x: event.clientX, y: event.clientY, entry });
  };

  const closeLineMenu = () => setLineMenu(null);

  const copyLineWithTimestamp = (entry: LogEntry) => {
    const stamp = entry.timestamp ? `${formatLogTimestamp(entry.timestamp, tsFormat)} ` : "";
    copyText(`${stamp}${stripAnsi(entry.content)}`, "Log line copied with timestamp");
  };

  const searchMenuSelection = (mode: "highlight" | "only") => {
    if (!menuSelection) return;
    // Quote the phrase so a value with spaces stays one search term.
    search.setQuery(`"${menuSelection.replace(/"/g, "")}"`);
    search.setIsRegex(false);
    search.setMode(mode);
    search.open();
    closeLineMenu();
  };

  const rememberQuery = (value: string) => {
    const query = value.trim();
    if (!query) return;
    setRecentQueries((current) => {
      const next = [query, ...current.filter((entry) => entry !== query)].slice(0, 8);
      store("mlens-logs-recent-queries", JSON.stringify(next));
      return next;
    });
  };

  const clearRecentQueries = () => {
    setRecentQueries([]);
    store("mlens-logs-recent-queries", "[]");
  };

  const clearFilters = () => {
    search.setQuery("");
    search.setIsRegex(false);
    search.setIsCaseSensitive(false);
    search.setMode("highlight");
    setEnabledLevels(new Set(ALL_LEVELS));
  };

  const filterByValue = (value: string) => {
    // Quote the value so filtering by "dial tcp ..." does not split it into
    // several include terms.
    search.setQuery(`"${value.replace(/"/g, "")}"`);
    search.setIsRegex(false);
    search.setMode("only");
    if (!search.isOpen) search.open();
  };

  // Literal search may carry several include terms and `-exclude` tokens; the
  // viewer passes only the include terms to the highlighter.
  // An exclude-only query (`-timeout`) filters lines but has no marks to draw;
  // leaving the line untouched keeps ANSI colours for that case.
  const searchHighlight: LogSearchHighlight | undefined =
    search.query && (search.isRegex || search.highlightTerms.length > 0)
      ? {
          query: search.query,
          isRegex: search.isRegex,
          isCaseSensitive: search.isCaseSensitive,
          terms: search.isRegex ? undefined : search.highlightTerms,
        }
      : undefined;

  const filtersActive = Boolean(search.query) || enabledLevels.size < ALL_LEVELS.length;

  const viewState = streamStopped
    ? { key: "stopped", label: tr("Stream stopped"), tone: "neutral" as const }
    : connection === "error"
      ? { key: "error", label: tr("Stream error"), tone: "error" as const }
      : connection === "ended"
        ? { key: "ended", label: tr("Stream ended"), tone: "neutral" as const }
        : connection === "connecting"
          ? { key: "connecting", label: tr("Connecting"), tone: "warning" as const }
          : !buffer.isFollowing
            ? { key: "paused", label: tr("Live · view paused"), tone: "warning" as const }
            : { key: "live", label: tr("Live"), tone: "success" as const };
  const showBanner =
    (connection === "error" && buffer.entries.length > 0) || (connection === "ended" && !previous);

  const logHelpId = useId();
  const isLoading = connection === "connecting" && buffer.entries.length === 0;
  const showError = connection === "error" && buffer.entries.length === 0;

  return (
    <LogPaletteContext.Provider value={palette}>
      <div
        ref={rootRef}
        className={cn(
          "flex h-full min-h-0 flex-col",
          palette.containerBg,
          // A named override applies that theme's token block to this subtree;
          // the portal menus stay on the app theme, which is intentional (they
          // float above the shell, not inside the log surface).
          logThemeOverride && `theme-${logThemeOverride}`,
          logThemeOverride && palette.colorScheme === "dark" && "dark",
        )}
        style={{ colorScheme: palette.colorScheme }}
      >
      <p id={logHelpId} className="sr-only">
        {tr("Log output for")} {namespace}/{pod}{tr(", container")} {container}{tr(". Press Command or Control plus F to search, Enter and Shift+Enter (or F3 and Shift+F3) to walk matches. Right-click a line to copy it or search the selected text.")}
      </p>
      <LogsToolbar
        containers={containers}
        initContainers={initContainers}
        container={container}
        onContainerChange={changeContainer}
        tailLines={tailLines}
        onTailLinesChange={changeTailLines}
        sinceSeconds={sinceSeconds}
        onSinceChange={changeSince}
        follow={buffer.isFollowing}
        onToggleFollow={toggleFollow}
        previous={previous}
        onTogglePrevious={togglePrevious}
        streamStopped={streamStopped}
        onToggleStream={toggleStream}
        levelCounts={levelCounts}
        enabledLevels={enabledLevels}
        onToggleLevel={toggleLevel}
        lineCount={displayEntries.length}
        bufferedLineCount={buffer.entries.length}
        onReconnect={reconnect}
        onCopy={copyVisible}
        onDownloadShown={downloadShown}
        onDownloadAll={downloadAll}
        onClear={() => {
          buffer.clear();
          setExpandedStacks(new Set());
        }}
      />

      {/* The search row is always present: it owns the field, the modes and
          the match navigation, and the field takes focus when the surface
          opens. */}
      <LogsSearchBar
        query={search.query}
        onQueryChange={search.setQuery}
        isRegex={search.isRegex}
        onToggleRegex={search.toggleRegex}
        isCaseSensitive={search.isCaseSensitive}
        onToggleCaseSensitive={search.toggleCaseSensitive}
        mode={search.mode}
        onModeChange={search.setMode}
        regexError={search.regexError}
        matchCount={search.matchCount}
        currentMatch={search.currentMatch}
        hiddenCount={hiddenCount}
        modeIsHide={search.mode === "hide"}
        onNext={search.goToNext}
        onPrev={search.goToPrev}
        searchInputRef={searchInputRef}
        recentQueries={recentQueries}
        onPickRecentQuery={(value) => {
          search.setQuery(value);
          search.setMode("highlight");
          search.open();
        }}
        onClearRecentQueries={clearRecentQueries}
        filtersActive={filtersActive}
        onClearFilters={clearFilters}
        onCommitQuery={rememberQuery}
        logFontSize={baseLogFontSize}
        onAdjustLogFontSize={adjustLogFontSize}
        hasStructuredEntries={hasStructuredEntries}
        structuredMode={structuredMode}
        onCycleStructuredMode={cycleStructuredMode}
        onPickStructuredMode={pickStructuredMode}
        streamState={viewState}
        collapseStacks={collapseStacks}
        onToggleCollapseStacks={toggleCollapseStacks}
        ansiEnabled={ansiEnabled}
        onToggleAnsi={toggleAnsi}
        wordWrap={wordWrap}
        onToggleWrap={toggleWrap}
        showLineNumbers={showLineNumbers}
        onToggleLineNumbers={toggleLineNumbers}
        showTimestamps={showTimestamps}
        onToggleTimestamps={toggleTimestamps}
        tsFormat={tsFormat}
        onPickTimestampFormat={pickTimestampFormat}
      />

      {showBanner ? (
        <div
          className={cn(
            "flex shrink-0 items-center gap-2 border-b px-2 py-1 text-[length:var(--type-meta)]",
            palette.border,
            palette.toolbarBgMuted,
          )}
        >
          {connection === "error" ? (
            <AlertTriangle className={cn("h-3.5 w-3.5 shrink-0", palette.textError)} />
          ) : (
            <Info className={cn("h-3.5 w-3.5 shrink-0", palette.textTertiary)} />
          )}
          <span
            className={cn(
              "shrink-0 font-medium",
              connection === "error" ? palette.textError : palette.textSecondary,
            )}
          >
            {connection === "error" ? "Log stream error" : "Log stream ended"}
          </span>
          {connection === "error" && streamError ? (
            <span className={cn("min-w-0 flex-1 truncate", palette.textSecondary)} title={streamError}>
              {streamError}
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <button
            type="button"
            onClick={reconnect}
            className={cn(
              "shrink-0 rounded border px-2 py-0.5 transition-colors",
              palette.borderLight,
              palette.textSecondary,
              palette.hoverText,
              palette.hoverBg,
            )}
          >
            {tr("Reconnect")}
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <div className={cn("flex flex-1 items-center justify-center", palette.textTertiary)}>
          <Spinner label={tr("Connecting to log stream…")} />
        </div>
      ) : showError ? (
        <div className={cn("flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center", palette.textError)}>
          <Terminal className="h-8 w-8" />
          <span className="text-xs">{streamError ?? "Log stream failed"}</span>
        </div>
      ) : groupedEntries.length === 0 ? (
        <div className={cn("relative flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center", palette.textTertiary)}>
          <Terminal className="h-8 w-8" />
          <div className="text-xs">
            {buffer.entries.length > 0
              ? `Filters hide all ${buffer.entries.length.toLocaleString()} loaded lines`
              : previous
                ? "No logs from the previous container instance"
                : "No logs available"}
          </div>
          <ScrollToBottom
            visible={!buffer.isFollowing}
            pending={pendingLineCount}
            onScrollToBottom={resumeFollowing}
          />
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            role="log"
            aria-live="off"
            aria-label={`Log output: ${namespace}/${pod} ${container}`}
            aria-describedby={logHelpId}
            className={cn("h-full selectable overflow-auto py-1 font-mono", palette.textPrimary)}
            style={{ fontSize: logFontSize, lineHeight: `${logLineHeight}px` }}
            onScroll={(event) => {
              const element = event.currentTarget;
              const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
              if (atBottom) {
                if (!buffer.isFollowing) resumeFollowing();
              } else {
                pauseFollowing();
              }
            }}
          >
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const group = groupedEntries[virtualRow.index];
                if (!group) return null;
                return (
                  <div
                    key={group.head.id}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    className="absolute left-0 top-0 w-full"
                    style={{ top: virtualRow.start }}
                  >
                    <LogGroupItem
                      group={group}
                      search={search.mode === "hide" ? undefined : searchHighlight}
                      showTimestamp={showTimestamps}
                      tsFormat={tsFormat}
                      ansiEnabled={ansiEnabled}
                      isCurrentMatch={group.head.id === currentHighlightId}
                      wordWrap={wordWrap}
                      defaultExpanded={structuredMode === "expanded"}
                      rawStructured={structuredMode === "raw"}
                      onFilterValue={filterByValue}
                      isStackExpanded={expandedStacks.has(group.head.id)}
                      onToggleStack={toggleStack}
                      lineNumber={showLineNumbers ? virtualRow.index + 1 : undefined}
                      onContextMenu={openLineMenu}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <ScrollToBottom
            visible={!buffer.isFollowing}
            pending={pendingLineCount}
            onScrollToBottom={resumeFollowing}
          />
        </div>
      )}

      <div
        className={cn(
          "flex h-6 shrink-0 items-center gap-3 border-t px-3 text-[length:var(--type-meta)]",
          palette.border,
          palette.toolbarBg,
          palette.textTertiary,
        )}
      >
        <span className="shrink-0">{displayEntries.length.toLocaleString()} {tr("shown")}</span>
        {buffer.retainedLineCount > displayEntries.length ? (
          <span className="shrink-0">{buffer.retainedLineCount.toLocaleString()} {tr("buffered")}</span>
        ) : null}
        {search.query ? <span className="shrink-0">{search.matchCount.toLocaleString()} {tr("matches")}</span> : null}
        <span className="ml-auto truncate font-mono">
          {connection === "error"
            ? tr("Stream error — Reconnect to retry")
            : connection === "ended"
              ? previous
                ? tr("Previous instance snapshot ended")
                : tr("Stream ended — Reconnect to continue")
              : connection === "paused"
                ? tr("Stream stopped — buffered lines kept")
                : buffer.missingLineCount > 0
                  ? tr("Older lines were dropped from the buffer")
                  : buffer.isFollowing
                    ? tr("Following output")
                    : tr("Scroll paused — jump to end to follow")}
        </span>
      </div>
      </div>

      <ContextMenu
        open={Boolean(lineMenu)}
        x={lineMenu?.x ?? 0}
        y={lineMenu?.y ?? 0}
        onClose={closeLineMenu}
        width={268}
      >
        {lineMenu ? (
          <>
            <MenuItem
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => {
                copyText(stripAnsi(lineMenu.entry.content), "Log line copied");
                closeLineMenu();
              }}
            >
              {tr("Copy line")}
            </MenuItem>
            <MenuItem
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => {
                copyLineWithTimestamp(lineMenu.entry);
                closeLineMenu();
              }}
            >
              {tr("Copy with timestamp")}
            </MenuItem>
            {menuSelection ? (
              <>
                <MenuSeparator />
                <MenuItem
                  icon={<Search className="h-3.5 w-3.5" />}
                  onClick={() => searchMenuSelection("highlight")}
                >
                  {tr("Search “")}{menuSelection.length > 32 ? `${menuSelection.slice(0, 32)}…` : menuSelection}”
                </MenuItem>
                <MenuItem
                  icon={<FilterIcon className="h-3.5 w-3.5" />}
                  onClick={() => searchMenuSelection("only")}
                >
                  {tr("Only matching “")}{menuSelection.length > 24 ? `${menuSelection.slice(0, 24)}…` : menuSelection}”
                </MenuItem>
              </>
            ) : null}
            <MenuSeparator />
            <MenuItem
              icon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => {
                copyVisible();
                closeLineMenu();
              }}
            >
              {tr("Copy all shown lines")}
            </MenuItem>
          </>
        ) : null}
      </ContextMenu>
    </LogPaletteContext.Provider>
  );
}

function ScrollToBottom({
  visible,
  pending,
  onScrollToBottom,
}: {
  visible: boolean;
  pending: number;
  onScrollToBottom: () => void;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onScrollToBottom}
      className="btn-brand absolute bottom-3 right-4 z-10 rounded-full px-3 py-1.5 text-xs shadow-lg"
    >
      {tr("Scroll to bottom")}
      {pending > 0 ? ` · ${pending >= 20_000 ? "20K+" : pending.toLocaleString()} new ${pending === 1 ? "line" : "lines"}` : ""}
    </button>
  );
}
