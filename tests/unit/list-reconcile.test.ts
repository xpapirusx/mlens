import { describe, expect, it } from "vitest";
import type { KubeObject, WatchEventPayload } from "@shared/types";
import {
  appendPage,
  applyWatchEvents,
  itemKey,
  mergeByUid,
  reconcileItems,
} from "../../src/renderer/features/resource-browser/list-reconcile";

const object = (uid: string, name: string, rv?: string, namespace = "default"): KubeObject => ({
  apiVersion: "v1",
  kind: "Pod",
  metadata: { uid, name, namespace, resourceVersion: rv },
});

const names = (items: KubeObject[]) => items.map((item) => item.metadata?.name);
const event = (
  type: WatchEventPayload["type"],
  payload?: KubeObject,
): WatchEventPayload => ({ subscriptionId: "s1", type, object: payload });

describe("itemKey", () => {
  it("uses the UID and falls back to namespace/name", () => {
    expect(itemKey(object("u1", "web-1"))).toBe("u1");
    const noUid = { metadata: { name: "web-1", namespace: "default" } } as KubeObject;
    expect(itemKey(noUid)).toBe("default/web-1");
  });
});

describe("mergeByUid", () => {
  it("keeps one row per UID across namespace scopes", () => {
    const first = object("u1", "web-1");
    const second = object("u1", "web-1", "9");
    expect(mergeByUid([first, second])).toEqual([second]);
  });

  it("falls back to namespace/name when UIDs are missing", () => {
    const a = { metadata: { name: "web", namespace: "a" } } as KubeObject;
    const b = { metadata: { name: "web", namespace: "b" } } as KubeObject;
    const duplicate = { metadata: { name: "web", namespace: "a" } } as KubeObject;
    expect(names(mergeByUid([a, b, duplicate]))).toEqual(["web", "web"]);
    expect(mergeByUid([a, b, duplicate])).toHaveLength(2);
  });
});

describe("reconcileItems", () => {
  it("adopts the first page as-is", () => {
    const next = [object("u1", "a")];
    expect(reconcileItems([], next)).toBe(next);
  });

  it("keeps the previous array when every row has the same resourceVersion", () => {
    const previous = [object("u1", "a", "5"), object("u2", "b", "7")];
    const refreshed = [object("u1", "a", "5"), object("u2", "b", "7")];
    expect(reconcileItems(previous, refreshed)).toBe(previous);
  });

  it("reuses unchanged rows when another row changed", () => {
    const previous = [object("u1", "a", "5"), object("u2", "b", "7")];
    const changedB = object("u2", "b", "8");
    const merged = reconcileItems(previous, [object("u1", "a", "5"), changedB]);
    expect(merged[0]).toBe(previous[0]);
    expect(merged[1]).toBe(changedB);
  });

  it("drops rows that are no longer returned", () => {
    const previous = [object("u1", "a", "5"), object("u2", "b", "7")];
    const merged = reconcileItems(previous, [object("u1", "a", "5")]);
    expect(names(merged)).toEqual(["a"]);
  });

  it("uses the new order when the API returns the same rows differently", () => {
    const a = object("u1", "a", "5");
    const b = object("u2", "b", "7");
    const merged = reconcileItems([a, b], [object("u2", "b", "7"), object("u1", "a", "5")]);
    expect(names(merged)).toEqual(["b", "a"]);
    expect(merged).toContain(a);
    expect(merged).toContain(b);
  });

  it("cannot reuse a row without a resourceVersion", () => {
    const previous = [object("u1", "a")];
    const refreshed = object("u1", "a");
    expect(reconcileItems(previous, [refreshed])[0]).toBe(refreshed);
  });
});

describe("appendPage", () => {
  it("appends unseen rows in page order", () => {
    const previous = [object("u1", "a")];
    const page = [object("u2", "b"), object("u3", "c")];
    expect(names(appendPage(previous, page))).toEqual(["a", "b", "c"]);
  });

  it("lets the watch-delivered row win over the stale page snapshot", () => {
    const watched = object("u1", "a", "9");
    const page = [object("u1", "a", "8"), object("u2", "b", "4")];
    const merged = appendPage([watched], page);
    expect(merged[0]).toBe(watched);
    expect(names(merged)).toEqual(["a", "b"]);
  });

  it("keeps the previous array when the page is already loaded", () => {
    const previous = [object("u1", "a")];
    expect(appendPage(previous, [object("u1", "a", "2")])).toBe(previous);
  });

  it("returns the page itself when nothing was loaded before", () => {
    const page = [object("u1", "a")];
    expect(appendPage([], page)).toBe(page);
  });
});

describe("applyWatchEvents", () => {
  it("replaces a modified row in place instead of moving it", () => {
    const a = object("u1", "a", "1");
    const b = object("u2", "b", "1");
    const c = object("u3", "c", "1");
    const updated = object("u2", "b", "2");
    const next = applyWatchEvents([a, b, c], [event("MODIFIED", updated)]);
    expect(names(next)).toEqual(["a", "b", "c"]);
    expect(next[1]).toBe(updated);
    expect(next[0]).toBe(a);
    expect(next[2]).toBe(c);
  });

  it("keeps the position for a status-only modification", () => {
    const a = object("u1", "a", "1");
    const b = object("u2", "b", "1");
    const statusOnly = { ...object("u1", "a", "2"), status: { phase: "Running" } };
    const next = applyWatchEvents([a, b], [event("MODIFIED", statusOnly)]);
    expect(names(next)).toEqual(["a", "b"]);
    expect(next[0]).toBe(statusOnly);
  });

  it("removes a deleted row", () => {
    const next = applyWatchEvents([object("u1", "a"), object("u2", "b")], [
      event("DELETED", object("u1", "a")),
    ]);
    expect(names(next)).toEqual(["b"]);
  });

  it("prepends a new object like the old single-event path", () => {
    const next = applyWatchEvents([object("u1", "a")], [event("ADDED", object("u2", "b"))]);
    expect(names(next)).toEqual(["b", "a"]);
  });

  it("matches a recreated object by namespace and name", () => {
    const old = object("u-old", "web");
    const recreated = object("u-new", "web", "3");
    const next = applyWatchEvents([old], [event("MODIFIED", recreated)]);
    expect(next).toEqual([recreated]);
  });

  it("applies the last operation for a row and the whole batch in one pass", () => {
    const a = object("u1", "a");
    const b = object("u2", "b");
    const next = applyWatchEvents([a, b], [
      event("MODIFIED", object("u1", "a", "2")),
      event("DELETED", object("u1", "a")),
      event("MODIFIED", object("u2", "b", "3")),
      event("ADDED", object("u3", "c")),
    ]);
    expect(names(next)).toEqual(["c", "b"]);
  });

  it("ignores events that do not change the visible rows", () => {
    const a = object("u1", "a");
    const current = [a];
    expect(applyWatchEvents(current, [event("ERROR")])).toBe(current);
    expect(applyWatchEvents(current, [event("BOOKMARK")])).toBe(current);
    expect(applyWatchEvents(current, [event("DELETED", object("u9", "never-listed"))])).toBe(current);
    expect(applyWatchEvents(current, [{ subscriptionId: "s1", type: "ADDED" }])).toBe(current);
  });

  it("ignores objects without a name", () => {
    const current = [object("u1", "a")];
    const nameless = { metadata: { uid: "u2" } } as KubeObject;
    expect(applyWatchEvents(current, [event("ADDED", nameless)])).toBe(current);
  });

  it("does not resurrect an object deleted before it was ever listed", () => {
    const current = [object("u1", "a")];
    const next = applyWatchEvents(current, [
      event("ADDED", object("u2", "b")),
      event("DELETED", object("u2", "b")),
    ]);
    expect(next).toBe(current);
  });
});
