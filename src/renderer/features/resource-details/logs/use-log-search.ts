import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { escapeRegExp, splitLogQuery, stripAnsi } from "./log-format";
import type { LogEntry } from "./log-types";

export type LogSearchMode = "highlight" | "only" | "hide";


interface UseLogSearchReturn {
  query: string;
  /** The deferred query the match scan was computed for. */
  deferredQuery: string;
  setQuery: (query: string) => void;
  isRegex: boolean;
  toggleRegex: () => void;
  setIsRegex: (value: boolean) => void;
  isCaseSensitive: boolean;
  toggleCaseSensitive: () => void;
  setIsCaseSensitive: (value: boolean) => void;
  mode: LogSearchMode;
  setMode: (mode: LogSearchMode) => void;
  isFiltering: boolean;
  matchCount: number;
  currentMatch: number;
  matchIndices: number[];
  filteredEntries: LogEntry[];
  regexError: string | null;
  goToNext: () => void;
  goToPrev: () => void;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** Literal include terms used for match highlighting. */
  highlightTerms: string[];
  /** Lines left after `-exclude` terms; the viewer renders this set whenever
   *  an exclusion is active, so `-term` removes lines from every mode. */
  baseEntries: LogEntry[];
  hasExcludes: boolean;
}

/**
 * The lines a search mode leaves visible. Only and Hide act on whole records:
 * a match on any line of a stack trace keeps or hides the trace together.
 */
export function applySearchMode<T extends { id: number }>(
  entries: readonly T[],
  matchIndices: readonly number[],
  mode: LogSearchMode,
  recordIdOf: (entry: T) => number = (entry) => entry.id,
): T[] {
  if (mode === "highlight") return [...entries];
  const matchedRecords = new Set(matchIndices.map((index) => recordIdOf(entries[index])));
  const keepMatches = mode === "only";
  return entries.filter((entry) => matchedRecords.has(recordIdOf(entry)) === keepMatches);
}

/**
 * Search over the buffered lines: literal or regex, case-sensitive or not, and
 * three modes — highlight matches in place, show only matching records, or
 * hide them (`grep -v`). Match scanning is deferred so typing never blocks on a
 * large buffer.
 */
export function useLogSearch(
  entries: LogEntry[],
  scrollToIndex: (index: number) => void,
  recordIdOf?: (entry: LogEntry) => number,
  onNavigate?: () => void,
): UseLogSearchReturn {
  const [query, setQuery] = useState("");
  const [isRegex, setIsRegex] = useState(false);
  const [isCaseSensitive, setIsCaseSensitive] = useState(false);
  const [mode, setMode] = useState<LogSearchMode>("highlight");
  const [currentMatch, setCurrentMatch] = useState(0);
  // Navigation reads the index from a ref: two clicks in one render batch
  // would otherwise both start from the same stale `currentMatch` and the
  // second press would not move (the "previous sometimes does nothing" bug).
  const currentMatchRef = useRef(0);
  const [isOpen, setIsOpen] = useState(false);

  const deferredQuery = useDeferredValue(query);
  const parsed = useMemo(
    () => (isRegex ? { includes: [] as string[], excludes: [] as string[] } : splitLogQuery(deferredQuery)),
    [deferredQuery, isRegex],
  );
  // `-term` exclusions remove lines outright (every mode), the way grep -v and
  // Stern behave; an include-only query keeps the whole level-filtered set.
  const baseEntries = useMemo(() => {
    if (parsed.excludes.length === 0) return entries;
    const flags = isCaseSensitive ? "" : "i";
    const patterns = parsed.excludes.map((term) => new RegExp(escapeRegExp(term), flags));
    return entries.filter((entry) => !patterns.some((pattern) => pattern.test(stripAnsi(entry.content))));
  }, [entries, parsed.excludes, isCaseSensitive]);
  // Highlight follows the live query (not the deferred scan) so marks appear
  // as the reader types; exclusions are not part of the highlight set.
  const highlightTerms = useMemo(
    () => (isRegex ? [] : splitLogQuery(query).includes),
    [query, isRegex],
  );

  const { matchIndices, regexError } = useMemo(() => {
    if (!deferredQuery) return { matchIndices: [] as number[], regexError: null };
    try {
      const flags = isCaseSensitive ? "" : "i";
      // Regex mode searches the whole query; literal mode splits it into
      // include terms and `-term` exclusions (all includes must match, any
      // exclusion rejects the line).
      const includePatterns = isRegex
        ? [new RegExp(deferredQuery, flags)]
        : parsed.includes.map((term) => new RegExp(escapeRegExp(term), flags));
      const indices: number[] = [];
      for (let i = 0; i < baseEntries.length; i += 1) {
        const text = stripAnsi(baseEntries[i].content);
        if (includePatterns.every((pattern) => pattern.test(text))) indices.push(i);
      }
      return { matchIndices: indices, regexError: null };
    } catch (error) {
      return { matchIndices: [] as number[], regexError: error instanceof Error ? error.message : "Invalid regex" };
    }
  }, [baseEntries, deferredQuery, isRegex, isCaseSensitive, parsed.includes]);

  // Gate on the live query too, so clearing or closing search unfilters immediately.
  const isFiltering = mode !== "highlight" && Boolean(query) && Boolean(deferredQuery) && !regexError;
  const filteredEntries = useMemo(
    () => (isFiltering ? applySearchMode(baseEntries, matchIndices, mode, recordIdOf) : baseEntries),
    [baseEntries, isFiltering, mode, matchIndices, recordIdOf],
  );
  const filteredIndexById = useMemo(() => {
    if (mode !== "only" || !isFiltering) return null;
    return new Map(filteredEntries.map((entry, index) => [entry.id, index]));
  }, [mode, isFiltering, filteredEntries]);

  const prevCriteria = useRef({ query, isRegex, isCaseSensitive });
  useEffect(() => {
    if (
      prevCriteria.current.query !== query ||
      prevCriteria.current.isRegex !== isRegex ||
      prevCriteria.current.isCaseSensitive !== isCaseSensitive
    ) {
      currentMatchRef.current = 0;
      setCurrentMatch(0);
      prevCriteria.current = { query, isRegex, isCaseSensitive };
    }
  }, [query, isRegex, isCaseSensitive]);

  const scrollToMatch = useCallback(
    (matchIdx: number) => {
      if (matchIdx < 0 || matchIdx >= matchIndices.length || mode === "hide") return;
      onNavigate?.();
      if (mode === "only") {
        const index = filteredIndexById?.get(entries[matchIndices[matchIdx]].id);
        if (index === undefined) return;
        scrollToIndex(index);
      } else {
        scrollToIndex(matchIndices[matchIdx]);
      }
    },
    [entries, filteredIndexById, matchIndices, mode, onNavigate, scrollToIndex],
  );

  const goToNext = useCallback(() => {
    if (matchIndices.length === 0 || mode === "hide") return;
    const base = currentMatchRef.current < matchIndices.length ? currentMatchRef.current : 0;
    const next = (base + 1) % matchIndices.length;
    currentMatchRef.current = next;
    setCurrentMatch(next);
    scrollToMatch(next);
  }, [matchIndices.length, mode, scrollToMatch]);

  const goToPrev = useCallback(() => {
    if (matchIndices.length === 0 || mode === "hide") return;
    const base = currentMatchRef.current < matchIndices.length ? currentMatchRef.current : 0;
    const prev = (base - 1 + matchIndices.length) % matchIndices.length;
    currentMatchRef.current = prev;
    setCurrentMatch(prev);
    scrollToMatch(prev);
  }, [matchIndices.length, mode, scrollToMatch]);

  const toggleRegex = useCallback(() => setIsRegex((value) => !value), []);
  const toggleCaseSensitive = useCallback(() => setIsCaseSensitive((value) => !value), []);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => {
    setIsOpen(false);
    setQuery("");
  }, []);

  return {
    query,
    deferredQuery,
    setQuery,
    isRegex,
    toggleRegex,
    setIsRegex,
    isCaseSensitive,
    toggleCaseSensitive,
    setIsCaseSensitive,
    mode,
    setMode,
    isFiltering,
    matchCount: matchIndices.length,
    currentMatch,
    matchIndices,
    filteredEntries,
    regexError,
    goToNext,
    goToPrev,
    isOpen,
    open,
    close,
    highlightTerms,
    baseEntries,
    hasExcludes: parsed.excludes.length > 0,
  };
}
