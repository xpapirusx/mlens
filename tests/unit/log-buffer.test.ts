import { describe, expect, it } from "vitest";
import {
  appendLogBatch,
  clearLogBuffer,
  EMPTY_LOG_BUFFER,
  logBufferView,
  setLogFollowing,
} from "../../src/renderer/features/resource-details/logs/log-buffer";
import type { LogEntry } from "../../src/renderer/features/resource-details/logs/log-types";

const entry = (id: number): LogEntry => ({
  id,
  timestamp: `2026-01-01T00:00:${String(id).padStart(2, "0")}Z`,
  content: `line ${id}`,
  container: "app",
  level: "unknown",
  levelSource: "none",
  isJson: false,
  isLogfmt: false,
  isZap: false,
});

const ids = (entries: LogEntry[]) => entries.map((item) => item.id);

describe("appendLogBatch", () => {
  it("starts from an empty live buffer", () => {
    const state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2)]);
    expect(ids(state.latest)).toEqual([1, 2]);
    expect(state.reading).toBeNull();
    expect(logBufferView(state)).toMatchObject({
      isFollowing: true,
      pendingLineCount: 0,
      retainedLineCount: 2,
      missingLineCount: 0,
      latestEntryId: 2,
    });
  });

  it("ignores an empty batch", () => {
    const state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1)]);
    expect(appendLogBatch(state, [])).toBe(state);
  });

  it("evicts the oldest lines at the cap", () => {
    const state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2), entry(3), entry(4)], 3);
    expect(ids(state.latest)).toEqual([2, 3, 4]);
    expect(logBufferView(state).retainedLineCount).toBe(3);
  });

  it("keeps a frozen tail window growing until eviction starts", () => {
    let state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2)], 10);
    state = setLogFollowing(state, false);
    expect(state.reading).toBe(state.latest);

    state = appendLogBatch(state, [entry(3)], 10);
    expect(ids(state.latest)).toEqual([1, 2, 3]);
    expect(state.reading).toBe(state.latest);
    expect(logBufferView(state)).toMatchObject({
      isFollowing: false,
      pendingLineCount: 0,
      retainedLineCount: 3,
      missingLineCount: 0,
    });
  });

  it("freezes the reading window once eviction starts", () => {
    let state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2), entry(3)], 10);
    state = setLogFollowing(state, false);
    state = appendLogBatch(state, [entry(4), entry(5)], 4);

    const view = logBufferView(state);
    expect(ids(state.latest)).toEqual([2, 3, 4, 5]);
    expect(ids(view.entries)).toEqual([1, 2, 3]);
    expect(view).toMatchObject({
      isFollowing: false,
      pendingLineCount: 2,
      retainedLineCount: 5,
      missingLineCount: 0,
      latestEntryId: 5,
    });
    expect(ids(view.retainedEntries)).toEqual([1, 2, 3, 4, 5]);
  });

  it("reports lines that were evicted before the frozen window ends", () => {
    let state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2)], 10);
    state = setLogFollowing(state, false);
    state = appendLogBatch(state, [entry(3), entry(4), entry(5)], 3);
    state = appendLogBatch(state, [entry(6)], 3);

    const view = logBufferView(state);
    expect(ids(state.latest)).toEqual([4, 5, 6]);
    expect(view.pendingLineCount).toBe(4);
    expect(view.missingLineCount).toBe(1);
    expect(ids(view.retainedEntries)).toEqual([1, 2, 4, 5, 6]);
  });
});

describe("setLogFollowing", () => {
  it("freezes at the current tail and resumes with the latest lines", () => {
    const live = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2)]);
    const frozen = setLogFollowing(live, false);
    expect(ids(frozen.reading ?? [])).toEqual([1, 2]);

    const resumed = setLogFollowing(frozen, true);
    expect(resumed.reading).toBeNull();
    expect(logBufferView(resumed).entries).toBe(resumed.latest);
  });

  it("is a no-op when already in the requested mode", () => {
    const live = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1)]);
    expect(setLogFollowing(live, true)).toBe(live);
    const frozen = setLogFollowing(live, false);
    expect(setLogFollowing(frozen, false)).toBe(frozen);
  });
});

describe("logBufferView counters", () => {
  it("is empty for an empty buffer", () => {
    expect(logBufferView(EMPTY_LOG_BUFFER)).toMatchObject({
      entries: [],
      isFollowing: true,
      pendingLineCount: 0,
      retainedLineCount: 0,
      missingLineCount: 0,
      latestEntryId: -1,
      retainedEntries: [],
    });
  });

  it("does not report missing lines while following", () => {
    const state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1), entry(2)], 1);
    expect(logBufferView(state)).toMatchObject({
      pendingLineCount: 0,
      missingLineCount: 0,
      retainedLineCount: 1,
    });
  });
});

describe("clearLogBuffer", () => {
  it("returns the empty buffer", () => {
    expect(clearLogBuffer()).toBe(EMPTY_LOG_BUFFER);
    const state = appendLogBatch(EMPTY_LOG_BUFFER, [entry(1)]);
    expect(logBufferView(clearLogBuffer()).entries).toHaveLength(0);
    expect(state.latest).toHaveLength(1);
  });
});
