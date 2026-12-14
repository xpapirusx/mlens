import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiResourceInfo, KubeObject, WatchEventBatch, WatchEventPayload } from "@shared/types";
import { api, call, errorText } from "../../lib/api";
import { helmRow } from "../../lib/helm";
import { appendPage, applyWatchEvents, mergeByUid, reconcileItems } from "./list-reconcile";
import { pollAllowed } from "../../lib/online";
import { endPerf, startPerf } from "../../lib/perf";

/**
 * Last "All namespaces" rows per kind, so switching a namespace back to All
 * paints the rows that were already loaded instead of an empty table. Only the
 * all-namespaces scope is cached; per-namespace lists stay lean.
 */
interface AllScopeSnapshot {
  items: KubeObject[];
  continueToken?: string;
  total: number | null;
  loadedPages: number;
  resourceVersion?: string;
  lastUpdated: number | null;
}

const MAX_ALL_SCOPE_CACHE = 4;
const MAX_CACHED_ROWS = 5_000;
const MAX_CACHED_TOTAL_ROWS = 6_000;

export interface ResourceListState {
  items: KubeObject[];
  loading: boolean;
  /** True while one "Load more" page is in flight. */
  loadingMore: boolean;
  /** True while "load every page" (search across all names) is running. */
  loadingAll: boolean;
  error: string | null;
  watchState: "connecting" | "live" | "error" | "off";
  lastUpdated: number | null;
  hasMore: boolean;
  total: number | null;
  refresh: (silent?: boolean, force?: boolean) => Promise<void>;
  loadMore: () => Promise<void>;
  /** Follows every continue token so client-side search sees all names. */
  loadAll: () => Promise<void>;
  /** Re-subscribes the live watches (after a watch failure). */
  restartWatch: () => void;
}

/**
 * Resource listing with multiple namespace scopes.
 *
 * `namespaces = []` means "all namespaces". A single namespace uses the normal
 * paged list + resourceVersion watch. Several namespaces are fetched in
 * parallel and each namespace gets its own watch; the merged list is presented
 * as one table (Radar-style), with the Namespace column visible.
 */
export function useResourceList(options: {
  clusterId: string;
  resource: ApiResourceInfo | undefined;
  namespaces: string[];
  refreshSeconds: number;
  /** Off: do not open watch streams; poll at `refreshSeconds` instead. */
  watchEnabled?: boolean;
  /** Visible workspace: hidden cluster tabs pause fallback polling. */
  active?: boolean;
}): ResourceListState {
  const { clusterId, resource, namespaces, refreshSeconds, watchEnabled = true, active = true } = options;
  const [items, setItems] = useState<KubeObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watchState, setWatchState] = useState<ResourceListState["watchState"]>("off");
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [continueToken, setContinueToken] = useState<string | undefined>(undefined);
  const [total, setTotal] = useState<number | null>(null);
  const [listEpoch, setListEpoch] = useState(0);
  /** Bumped by a manual reload so the fallback poll interval restarts. */
  const [pollEpoch, setPollEpoch] = useState(0);

  const generation = useRef(0);
  const subscriptions = useRef<string[]>([]);
  const resourceVersionRef = useRef<string | undefined>(undefined);
  const loadedOnce = useRef(false);
  /**
   * The scope whose list request is currently in flight. Polling must not
   * supersede it: a slow list (Helm inventories with thousands of revision
   * Secrets take tens of seconds) would otherwise be discarded every 30s and
   * the table would stay on "Loading…" forever.
   */
  const inFlightScope = useRef<string | null>(null);
  const loadingAllRef = useRef(false);
  /** Whether the next fetch follows a namespace-only change (keep rows, no spinner). */
  const silentScopeChange = useRef(false);
  const previousResourceKey = useRef<string | null>(null);
  /** A just-restored All scope uses its watch/resume instead of re-listing. */
  const skipNextRefresh = useRef(false);
  /** Pages already on screen; a manual reload repeats that many pages. */
  const loadedPageCount = useRef(1);
  /** Consecutive fallback-poll failures; grows the next interval. */
  const pollFailures = useRef(0);
  /** All-namespaces snapshots, keyed by cluster|apiVersion|kind. */
  const allScopeCache = useRef<Map<string, AllScopeSnapshot>>(new Map());
  // Refs are read by the cleanup that saves the All scope when leaving it: the
  // state values in that closure are still the ones being left behind.
  const itemsRef = useRef<KubeObject[]>(items);
  const continueRef = useRef<string | undefined>(continueToken);
  const totalRef = useRef<number | null>(total);
  const lastUpdatedRef = useRef<number | null>(lastUpdated);
  itemsRef.current = items;
  continueRef.current = continueToken;
  totalRef.current = total;
  lastUpdatedRef.current = lastUpdated;

  const apiVersion = resource?.apiVersion;
  const kind = resource?.kind;
  /** Helm releases come from release secrets, not from a watchable API. */
  const isHelm = kind === "HelmRelease" && apiVersion === "helm.sh/v1";
  const scopes: Array<string | undefined> =
    !resource?.namespaced || namespaces.length === 0 ? [undefined] : namespaces;
  const scopeKey = `${resource?.apiVersion ?? ""}|${resource?.kind ?? ""}|${[...namespaces].sort().join(",")}`;
  const allScopeKey = `${clusterId}|${apiVersion ?? ""}|${kind ?? ""}`;
  const multiple = scopes.length > 1;

  const fetchPage = useCallback(
    async (token: string | undefined, silent: boolean, pageIndex = 1) => {
      if (!resource || !apiVersion || !kind) return;
      if (inFlightScope.current === scopeKey) return null;
      inFlightScope.current = scopeKey;
      const perfStarted = startPerf();
      const current = ++generation.current;
      let failed = false;
      if (!silent) setLoading(true);
      try {
        if (isHelm) {
          const summaries: Awaited<ReturnType<typeof api.helm.list>> = [];
          const failures: string[] = [];
          for (const scope of scopes) {
            try {
              summaries.push(...(await call(api.helm.list({ clusterId, namespace: scope }))));
            } catch (listError) {
              failures.push(errorText(listError));
            }
          }
          if (current !== generation.current) return;
          // Every scope failed → surface the first error like any list failure.
          if (failures.length === scopes.length && summaries.length === 0) throw new Error(failures[0]);
          const rows = summaries.map(helmRow);
          resourceVersionRef.current = undefined;
          setError(null);
          setContinueToken(undefined);
          setItems(rows);
          setTotal(rows.length);
          loadedPageCount.current = 1;
          if (!loadedOnce.current) {
            loadedOnce.current = true;
            setListEpoch((value) => value + 1);
          }
          setLastUpdated(Date.now());
          setLoading(false);
          return undefined;
        }
        if (scopes.length === 1) {
          const result = await call(
            api.resources.list({
              clusterId,
              apiVersion,
              kind,
              namespace: scopes[0],
              limit: 2000,
              continueToken: token,
            }),
          );
          if (current !== generation.current) return;
          resourceVersionRef.current = result.resourceVersion ?? undefined;
          setError(null);
          setContinueToken(result.continueToken);
          setItems((previous) =>
            token ? appendPage(previous, result.items) : reconcileItems(previous, result.items),
          );
          setTotal((current) =>
            token ? current : result.items.length + (result.remainingItemCount ?? 0),
          );
          loadedPageCount.current = Math.max(loadedPageCount.current, pageIndex);
          if (!token && !loadedOnce.current) {
            loadedOnce.current = true;
            setListEpoch((value) => value + 1);
          }
          setLastUpdated(Date.now());
          return result.continueToken;
        } else {
          const results = await Promise.all(
            scopes.map((scope) =>
              call(
                api.resources.list({
                  clusterId,
                  apiVersion,
                  kind,
                  namespace: scope,
                  limit: 1000,
                }),
              ),
            ),
          );
          if (current !== generation.current) return;
          // A2: every namespace list carries a cluster-wide resourceVersion —
          // keep it so the per-namespace watches resume from the list instead
          // of replaying the whole collection as per-object events.
          resourceVersionRef.current = results.find((result) => result.resourceVersion)?.resourceVersion;
          setError(null);
          setContinueToken(undefined);
          setItems((previous) => reconcileItems(previous, mergeByUid(results.flatMap((result) => result.items))));
          setTotal(results.reduce((sum, result) => sum + result.items.length + (result.remainingItemCount ?? 0), 0));
          loadedPageCount.current = 1;
          if (!loadedOnce.current) {
            loadedOnce.current = true;
            setListEpoch((value) => value + 1);
          }
        }
        setLastUpdated(Date.now());
        return undefined;
      } catch (fetchError) {
        failed = true;
        pollFailures.current += 1;
        if (current !== generation.current) return undefined;
        setError(errorText(fetchError));
        return undefined;
      } finally {
        if (inFlightScope.current === scopeKey) inFlightScope.current = null;
        if (!failed && current === generation.current) pollFailures.current = 0;
        if (current === generation.current) {
          setLoading(false);
          endPerf(
            "list.fetch",
            perfStarted,
            `${kind}${token ? " · more" : ""}${scopes.length > 1 ? ` · ${scopes.length} scopes` : ""}`,
          );
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clusterId, apiVersion, kind, resource, scopeKey],
  );

  const refresh = useCallback(
    async (silent = false, force = false) => {
      // A manual reload resets the freshness clock immediately, so the user sees
      // the action even while a slow API is still answering, and restarts the
      // fallback poll interval from this moment.
      if (force) {
        pollFailures.current = 0;
        setLastUpdated(Date.now());
        setPollEpoch((value) => value + 1);
      }
      const targetPages = Math.max(1, loadedPageCount.current);
      let token: string | undefined | null;
      let attempts = 0;
      // A poll may already hold the scope. Manual refresh waits for it instead
      // of being silently dropped.
      do {
        token = await fetchPage(undefined, silent, 1);
        if (token !== null || !force || attempts >= 20) break;
        attempts += 1;
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      } while (token === null);
      if (token === null) return;
      // A table that was extended with "Load more"/search already shows more
      // than the first page. Re-follow those pages so filtered/visible rows are
      // force-polled instead of being truncated to page one.
      let page = 1;
      while (token && page < targetPages) {
        const next = await fetchPage(token, true, page + 1);
        if (next === null) break;
        token = next;
        page += 1;
      }
    },
    [fetchPage],
  );

  const loadMore = useCallback(async () => {
    if (!continueToken || loadingMore) return;
    setLoadingMore(true);
    try {
      await fetchPage(continueToken, true, loadedPageCount.current + 1);
    } finally {
      setLoadingMore(false);
    }
  }, [continueToken, fetchPage, loadingMore]);

  /**
   * Pull every remaining page (capped) so table search and column filters cover
   * the whole inventory, not only the first 2000 rows. Silent: rows appear as
   * pages arrive and the footer reports progress.
   */
  const loadAll = useCallback(async () => {
    if (loadingAllRef.current) return;
    let token: string | null | undefined = continueToken;
    if (!token) return;
    loadingAllRef.current = true;
    setLoadingAll(true);
    let pages = 0;
    let skips = 0;
    let pageIndex = loadedPageCount.current;
    try {
      while (token && pages < 20) {
        const next = await fetchPage(token, true, pageIndex + 1);
        if (next === null) {
          // A poll/refresh holds the scope; wait and retry the same page.
          skips += 1;
          if (skips > 20) break;
          await new Promise((resolve) => window.setTimeout(resolve, 250));
          continue;
        }
        skips = 0;
        pages += 1;
        pageIndex += 1;
        token = next;
      }
    } finally {
      loadingAllRef.current = false;
      setLoadingAll(false);
    }
  }, [continueToken, fetchPage]);

  /** A watch that failed is only polled; this re-opens the live stream. */
  const restartWatch = useCallback(() => setListEpoch((value) => value + 1), []);

  // Save the All-namespaces rows when leaving that scope. Doing this in a
  // cleanup (instead of an effect on every item update) means a switch to a
  // namespace cannot overwrite the All cache with the namespace's rows.
  const allScope = namespaces.length === 0;
  useEffect(() => {
    if (!allScope) return;
    return () => {
      if (lastUpdatedRef.current === null || itemsRef.current.length > MAX_CACHED_ROWS) return;
      const cache = allScopeCache.current;
      const entry: AllScopeSnapshot = {
        items: itemsRef.current,
        continueToken: continueRef.current,
        total: totalRef.current,
        loadedPages: loadedPageCount.current,
        resourceVersion: resourceVersionRef.current,
        lastUpdated: lastUpdatedRef.current,
      };
      cache.delete(allScopeKey);
      cache.set(allScopeKey, entry);
      let rows = [...cache.values()].reduce((sum, snapshot) => sum + snapshot.items.length, 0);
      while (cache.size > 1 && (cache.size > MAX_ALL_SCOPE_CACHE || rows > MAX_CACHED_TOTAL_ROWS)) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        rows -= cache.get(oldest)?.items.length ?? 0;
        cache.delete(oldest);
      }
    };
  }, [allScope, allScopeKey]);

  useEffect(() => {
    const resourceKey = `${clusterId}|${apiVersion ?? ""}|${kind ?? ""}`;
    const resourceChanged = previousResourceKey.current !== resourceKey;
    previousResourceKey.current = resourceKey;
    if (!resourceChanged) {
      // Coming back to All namespaces: paint the previous All rows instead of
      // an empty table while the refresh is in flight. Per-namespace scopes are
      // not cached; they are small and change often.
      if (namespaces.length === 0) {
        const cached = allScopeCache.current.get(allScopeKey);
        if (cached) {
          setItems(cached.items);
          setContinueToken(cached.continueToken);
          setTotal(cached.total);
          setLastUpdated(cached.lastUpdated);
          loadedPageCount.current = cached.loadedPages;
          resourceVersionRef.current = cached.resourceVersion;
          loadedOnce.current = true;
          silentScopeChange.current = true;
          // A fresh cached view plus the resumed watch is complete; re-listing
          // the whole scope again is exactly the "opened from scratch" reload
          // this cache exists to avoid. Older data still goes through refresh.
          skipNextRefresh.current = Date.now() - (cached.lastUpdated ?? 0) < 15_000;
          allScopeCache.current.delete(allScopeKey);
          allScopeCache.current.set(allScopeKey, cached);
          return;
        }
      }
      // A namespace-scope change is not a different kind: keep the current rows
      // on screen and refetch silently, so clicking a Namespace cell swaps the
      // data without the central loading spinner.
      silentScopeChange.current = loadedOnce.current;
      loadedPageCount.current = 1;
      return;
    }
    setItems([]);
    setContinueToken(undefined);
    setTotal(null);
    setLastUpdated(null);
    resourceVersionRef.current = undefined;
    loadedOnce.current = false;
    setListEpoch(0);
  }, [clusterId, apiVersion, kind, scopeKey, allScopeKey, namespaces.length]);

  useEffect(() => {
    if (!resource) {
      setItems([]);
      setError(null);
      return;
    }
    const silent = silentScopeChange.current;
    silentScopeChange.current = false;
    if (skipNextRefresh.current) {
      skipNextRefresh.current = false;
    } else {
      void refresh(silent);
    }
    // A Create-from-YAML apply in the dock does not know which table is open:
    // every mounted list refetches when this fires.
    const onApplied = () => void refresh(true);
    window.addEventListener("mlens:resources-applied", onApplied);
    return () => window.removeEventListener("mlens:resources-applied", onApplied);
  }, [resource, refresh]);

  // Polling is a fallback for kinds/streams without a live watch (Helm, watch
  // errors). While the watch is live, a full list every refreshInterval only
  // duplicates work the stream already delivers. `pollEpoch` restarts the
  // interval after a manual reload; `setInterval` keeps ticking even when a
  // concurrent fetch makes one tick skip, so the age can no longer run away.
  useEffect(() => {
    if (!resource || !refreshSeconds || (watchEnabled && watchState === "live")) return;
    let disposed = false;
    let timer = 0;
    const schedule = (delay: number) => {
      timer = window.setTimeout(tick, Math.max(1_000, Math.min(300_000, delay)));
    };
    const tick = () => {
      if (disposed) return;
      // Inactive cluster workspaces and a hidden window keep their watches but
      // pause fallback polling. Failures stretch the next interval with jitter
      // (capped at 5 minutes) so a 429/5xx cluster is not hammered. A machine
      // with no network skips the tick entirely instead of timing out.
      if (active && pollAllowed()) void refresh(true);
      const failures = Math.min(6, pollFailures.current);
      const base = refreshSeconds * 1000 * 2 ** failures;
      schedule(base * (0.85 + Math.random() * 0.3));
    };
    schedule(refreshSeconds * 1000 * (0.85 + Math.random() * 0.3));
    // The network came back (or the machine woke up): poll immediately and
    // forget the failure backoff.
    const onOnline = () => {
      pollFailures.current = 0;
      if (active) void refresh(true);
    };
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [resource, refresh, refreshSeconds, watchState, pollEpoch, watchEnabled, active]);

  // Live watches: one per scope so multi-namespace views stay live too.
  useEffect(() => {
    if (!resource || !apiVersion || !kind) {
      setWatchState("off");
      return;
    }
    // Helm releases are secret-backed: there is no watch, polling refreshes them.
    if (isHelm) {
      setWatchState("off");
      return;
    }
    if (!watchEnabled) {
      setWatchState("off");
      return;
    }
    // A2: both single- and multi-scope watches start from the list's
    // resourceVersion — a watch without one replays the entire collection as
    // per-object events (the multi-namespace path did exactly that). The
    // effect re-runs via `listEpoch` once the first list arrives.
    if (!resourceVersionRef.current) {
      setWatchState("off");
      return;
    }

    const ids = scopes.map(
      (_, index) =>
        `watch-${clusterId}-${apiVersion}-${kind}-${scopes[index] ?? "all"}-${Math.random().toString(36).slice(2, 7)}`,
    );
    const previous = subscriptions.current;
    subscriptions.current = ids;
    let disposed = false;
    setWatchState("connecting");

    const off = api.resources.onWatchEvent((batch: WatchEventBatch) => {
      if (disposed) return;
      let nextState: ResourceListState["watchState"] | null = null;
      const data: WatchEventPayload[] = [];
      for (const entry of batch.events) {
        if (!ids.includes(entry.subscriptionId)) continue;
        if (entry.type === "ERROR") {
          nextState = "error";
          continue;
        }
        // Everything else — including the synthetic BOOKMARK ping main sends
        // when the stream is established — means the watch is live.
        nextState = "live";
        if (entry.object?.metadata?.name) data.push(entry);
      }
      if (nextState !== null) setWatchState(nextState);
      if (data.length === 0) return;

      // Track the newest cluster-wide resourceVersion so a later scope switch
      // resumes without replaying the whole collection (A2).
      for (const entry of data) {
        const resourceVersion = entry.object?.metadata?.resourceVersion;
        if (resourceVersion) resourceVersionRef.current = resourceVersion;
      }

      setItems((current) => applyWatchEvents(current, data));
      setLastUpdated(Date.now());
    });

    ids.forEach((subscriptionId, index) => {
      void api.resources
        .watch({
          subscriptionId,
          clusterId,
          apiVersion,
          kind,
          namespace: scopes[index],
          resourceVersion: resourceVersionRef.current,
        })
        .catch((watchError) => {
          if (disposed) return;
          setWatchState("error");
          console.warn("[watch] failed", errorText(watchError));
        });
    });

    return () => {
      disposed = true;
      off();
      for (const id of [...ids, ...previous]) void api.resources.unwatch(id).catch(() => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, apiVersion, kind, scopeKey, resource, multiple, listEpoch, watchEnabled]);

  return {
    items,
    loading,
    loadingMore,
    loadingAll,
    error,
    watchState,
    lastUpdated,
    hasMore: Boolean(continueToken),
    total,
    refresh,
    loadMore,
    loadAll,
    restartWatch,
  };
}

export function useDebouncedValue<T>(value: T, delay = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
