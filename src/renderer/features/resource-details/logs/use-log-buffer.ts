import { useCallback, useRef, useState } from "react";
import { isLogfmt, parseZapConsole } from "./log-format";
import { detectLevel } from "./log-level";
import {
  appendLogBatch,
  clearLogBuffer,
  EMPTY_LOG_BUFFER,
  logBufferView,
  setLogFollowing,
  type LogBufferState,
} from "./log-buffer";
import type { LogEntry } from "./log-types";

export type { LevelSource, LogLevel } from "./log-types";
export type { LogEntry } from "./log-types";

function isJsonContent(content: string): boolean {
  const trimmed = content.trimStart();
  return trimmed[0] === "{" && trimmed[trimmed.length - 1] === "}";
}

type RawLogEntry = Omit<LogEntry, "id" | "level" | "levelSource" | "isJson" | "isLogfmt" | "isZap">;

export interface LogBuffer {
  entries: LogEntry[];
  isFollowing: boolean;
  retainedLineCount: number;
  missingLineCount: number;
  pendingLineCount: number;
  /** Id of the newest line in the live buffer, even while the reading window is frozen. */
  latestEntryId: number;
  getRetainedEntries: () => LogEntry[];
  setFollowing: (following: boolean) => void;
  appendBatch: (entries: RawLogEntry[]) => void;
  clear: () => void;
}

/**
 * Holds the streamed lines. While the reader scrolls away the visible window is
 * frozen (`reading`), so incoming lines never move the text under the cursor;
 * returning to the bottom swaps back to the live buffer. The state transitions
 * live in `log-buffer.ts` and are unit tested there.
 */
export function useLogBuffer(): LogBuffer {
  const [buffer, setBuffer] = useState<LogBufferState>(EMPTY_LOG_BUFFER);
  const idCounter = useRef(0);

  const enrichEntry = useCallback((raw: RawLogEntry): LogEntry => {
    const isJson = isJsonContent(raw.content);
    const detected = detectLevel(raw.content);
    const isZap = !isJson && parseZapConsole(raw.content) !== null;
    return {
      ...raw,
      id: idCounter.current++,
      level: detected.level,
      levelSource: detected.source,
      isJson,
      isLogfmt: !isJson && !isZap && isLogfmt(raw.content),
      isZap,
    };
  }, []);

  const appendBatch = useCallback(
    (batch: RawLogEntry[]) => {
      if (batch.length === 0) return;
      const enriched = batch.map(enrichEntry);
      setBuffer((previous) => appendLogBatch(previous, enriched));
    },
    [enrichEntry],
  );

  const clear = useCallback(() => setBuffer(clearLogBuffer()), []);

  const setFollowing = useCallback((following: boolean) => {
    setBuffer((previous) => setLogFollowing(previous, following));
  }, []);

  const getRetainedEntries = useCallback(() => logBufferView(buffer).retainedEntries, [buffer]);
  const view = logBufferView(buffer);

  return {
    entries: view.entries,
    isFollowing: view.isFollowing,
    retainedLineCount: view.retainedLineCount,
    missingLineCount: view.missingLineCount,
    pendingLineCount: view.pendingLineCount,
    latestEntryId: view.latestEntryId,
    getRetainedEntries,
    setFollowing,
    appendBatch,
    clear,
  };
}
