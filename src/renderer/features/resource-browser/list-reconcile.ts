import type { KubeObject, WatchEventPayload } from "@shared/types";

/**
 * Pure list/watch reconciliation used by `useResourceList`. Pulled out of the
 * hook so the semantics that keep tables stable under watches and silent
 * refreshes are directly testable.
 */

/** UID is the identity; a recreated object without one falls back to ns/name. */
export function itemKey(item: KubeObject): string {
  return item.metadata?.uid ?? `${item.metadata?.namespace}/${item.metadata?.name}`;
}

/**
 * Merge parallel namespace-scoped list results into one table. The same UID
 * can only appear once; a later scope wins when the API returns duplicates.
 */
export function mergeByUid(items: KubeObject[]): KubeObject[] {
  const byUid = new Map<string, KubeObject>();
  for (const item of items) byUid.set(itemKey(item), item);
  return [...byUid.values()];
}

/**
 * Reuse the previous object references when a silent refresh returns the same
 * resourceVersion. The IPC layer always produces fresh objects, so without
 * this every list refresh defeats TableRow memoization and re-runs the whole
 * filter/sort pipeline even though nothing changed.
 */
export function reconcileItems(previous: KubeObject[], next: KubeObject[]): KubeObject[] {
  if (previous.length === 0) return next;
  const sameVersion = (left: KubeObject, right: KubeObject): boolean => {
    const leftRv = left.metadata?.resourceVersion;
    const rightRv = right.metadata?.resourceVersion;
    return Boolean(leftRv && rightRv && leftRv === rightRv && itemKey(left) === itemKey(right));
  };
  if (
    previous.length === next.length &&
    previous.every((entry, index) => entry === next[index] || sameVersion(entry, next[index]))
  ) {
    return previous;
  }

  const byKey = new Map<string, KubeObject>();
  for (const entry of previous) byKey.set(itemKey(entry), entry);
  let changed = previous.length !== next.length;
  const merged = next.map((entry, index) => {
    const old = byKey.get(itemKey(entry));
    if (old && sameVersion(old, entry)) {
      if (previous[index] !== old) changed = true;
      return old;
    }
    changed = true;
    return entry;
  });
  return changed ? merged : previous;
}

/**
 * Append a continuation page without duplicating a row the watch already
 * delivered while the page was in flight. The watch object is newer than the
 * list snapshot, so the existing row wins; only unseen keys are appended.
 */
export function appendPage(previous: KubeObject[], page: KubeObject[]): KubeObject[] {
  if (previous.length === 0) return page;
  const seen = new Set(previous.map(itemKey));
  const added: KubeObject[] = [];
  for (const item of page) {
    const key = itemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    added.push(item);
  }
  return added.length > 0 ? [...previous, ...added] : previous;
}

/**
 * Apply a whole watch batch in one pass. Every event is resolved against the
 * original list (uid first, then name, so a recreated object still matches its
 * old row), the last op per row wins, then at most one new array is built.
 */
export function applyWatchEvents(current: KubeObject[], events: WatchEventPayload[]): KubeObject[] {
  const slots = new Map<string, number>();
  for (let i = 0; i < current.length; i++) {
    const meta = current[i].metadata;
    if (meta?.uid) slots.set(meta.uid, i);
    if (meta?.name) slots.set(`${meta.namespace}/${meta.name}`, i);
  }

  const slotOps = new Map<number, WatchEventPayload>();
  const newOps = new Map<string, WatchEventPayload>();
  let relevant = 0;
  for (const event of events) {
    const object = event.object;
    if (!object?.metadata?.name) continue;
    if (event.type !== "ADDED" && event.type !== "MODIFIED" && event.type !== "DELETED") continue;
    relevant += 1;
    const meta = object.metadata;
    const key = meta.uid ?? `${meta.namespace}/${meta.name}`;
    const byUid = meta.uid ? slots.get(meta.uid) : undefined;
    const target = byUid ?? slots.get(`${meta.namespace}/${meta.name}`) ?? -1;
    if (target === -1) newOps.set(key, event);
    else slotOps.set(target, event);
  }
  if (relevant === 0) return current;

  const next: KubeObject[] = [];
  let changed = false;
  for (let i = 0; i < current.length; i++) {
    const event = slotOps.get(i);
    if (event) {
      changed = true;
      if (event.type !== "DELETED" && event.object) next.push(event.object);
      continue;
    }
    next.push(current[i]);
  }
  // New objects land at the front, like the single-event path did.
  const added: KubeObject[] = [];
  for (const event of newOps.values()) {
    if (event.type === "DELETED" || !event.object) continue; // was never in the list
    added.push(event.object);
    changed = true;
  }
  return changed ? [...added, ...next] : current;
}
