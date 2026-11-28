import type { LogEntry } from "./log-types";

/** Hard cap on retained lines — the viewer never holds more than this in memory. */
export const MAX_LOG_BUFFER_SIZE = 20_000;

/**
 * Pure state of the log viewer buffer. `reading` is the frozen window while the
 * user has scrolled away; `null` means following the live tail.
 */
export interface LogBufferState {
  latest: LogEntry[];
  reading: LogEntry[] | null;
}

export const EMPTY_LOG_BUFFER: LogBufferState = { latest: [], reading: null };

/**
 * Append enriched entries. While the reader is frozen at the tail and nothing
 * has been evicted yet, the reading window moves with the new entries; once
 * eviction starts the window stays exactly where it was.
 */
export function appendLogBatch(
  state: LogBufferState,
  batch: LogEntry[],
  max = MAX_LOG_BUFFER_SIZE,
): LogBufferState {
  if (batch.length === 0) return state;
  const combined = state.latest.concat(batch);
  const latest = combined.length > max ? combined.slice(combined.length - max) : combined;
  const reading =
    state.reading === null
      ? null
      : state.reading === state.latest && combined.length <= max
        ? latest
        : state.reading;
  return { latest, reading };
}

export function setLogFollowing(state: LogBufferState, following: boolean): LogBufferState {
  if (following) return state.reading === null ? state : { ...state, reading: null };
  return state.reading === null ? { ...state, reading: state.latest } : state;
}

export function clearLogBuffer(): LogBufferState {
  return EMPTY_LOG_BUFFER;
}

export interface LogBufferView {
  entries: LogEntry[];
  isFollowing: boolean;
  pendingLineCount: number;
  retainedLineCount: number;
  missingLineCount: number;
  latestEntryId: number;
  /** Everything still in memory: the frozen window plus newer lines. */
  retainedEntries: LogEntry[];
}

/** Derived counts shown in the viewer footer and the "jump to live" button. */
export function logBufferView(state: LogBufferState): LogBufferView {
  const entries = state.reading ?? state.latest;
  const isFollowing = state.reading === null;
  const pendingLineCount = (state.latest.at(-1)?.id ?? -1) - (entries.at(-1)?.id ?? -1);
  const readingLastId = entries.at(-1)?.id ?? -1;
  const latestFirstId = state.latest[0]?.id ?? 0;
  const overlap = Math.max(0, readingLastId - latestFirstId + 1);
  const retainedLineCount = isFollowing
    ? state.latest.length
    : entries.length + state.latest.length - overlap;
  const missingLineCount = isFollowing ? 0 : Math.max(0, latestFirstId - readingLastId - 1);
  return {
    entries,
    isFollowing,
    pendingLineCount,
    retainedLineCount,
    missingLineCount,
    latestEntryId: state.latest.at(-1)?.id ?? -1,
    // Computed on access: the viewer re-derives this object on every render,
    // and the concatenated copy is only needed by the download action.
    get retainedEntries(): LogEntry[] {
      if (isFollowing || state.reading === state.latest) return state.latest;
      return [...state.reading!, ...state.latest.filter((entry) => entry.id > readingLastId)];
    },
  };
}
