import { useCallback, useEffect, useRef, useState } from "react";
import type { KubeObject, ResourceKey } from "@shared/types";
import { api, call, errorText } from "../../lib/api";
import { helmDetailRow } from "../../lib/helm";
import { equalitySelector, listAllItems } from "../../lib/list-all";
import { resourceStatus, isBuiltinApiVersion } from "../../lib/status";
import { tr } from "../../lib/i18n";

/** Related lists follow up to 5 pages of 1000 per kind. */
const RELATED_MAX_PAGES = 5;

export interface ResourceObjectState {
  object: KubeObject | null;
  loading: boolean;
  error: string | null;
  /** The API answered 404: the object was deleted (or replaced). Polling stops. */
  notFound: boolean;
  /** When the last successful fetch completed; null after a resource switch. */
  lastUpdated: number | null;
  refresh: () => Promise<void>;
}

export function useResourceObject(
  clusterId: string,
  ref: ResourceKey | null,
  refreshSeconds: number,
  active = true,
): ResourceObjectState {
  const [object, setObject] = useState<KubeObject | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const gen = useRef(0);
  const objectRef = useRef<KubeObject | null>(null);
  // Failure backoff: a dead network or a timed-out credential plugin must not
  // be retried every 15s. The interval keeps ticking, but a tick is skipped
  // until the next allowed attempt; any success resets it.
  const failures = useRef(0);
  const nextAttempt = useRef(0);
  // A 404 is terminal for this key: the object was deleted (or replaced). Stop
  // polling until the user retries or the resource identity changes.
  const missing = useRef(false);
  // Recently opened resources per pane. Switching tabs back to a resource the
  // user already visited paints its last object immediately and refreshes in
  // the background, instead of dropping to the full-pane loading spinner.
  const objectCache = useRef<Map<string, KubeObject>>(new Map());
  useEffect(() => {
    objectRef.current = object;
  }, [object]);
  // `active` only gates polling — it must not be an effect dependency. Dock
  // tabs stay mounted while hidden, so toggling it used to clear the cached
  // object, swap the YAML editor for a spinner and unmount the buffer; an
  // unsaved document was reloaded from the API on every tab switch.
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const refresh = useCallback(async () => {
    if (!ref) return;
    const current = ++gen.current;
    // Only the first load shows the spinner — polling must not flip `loading`
    // (and re-render the whole drawer) every tick.
    if (!objectRef.current) setLoading(true);
    try {
      // Helm releases are parsed from secrets in main, not read from an API
      // resource, so this one kind takes a different path.
      const next =
        ref.kind === "HelmRelease" && ref.apiVersion === "helm.sh/v1"
          ? helmDetailRow(
              await call(api.helm.get({ clusterId, namespace: ref.namespace ?? "", name: ref.name })),
            )
          : await call(api.resources.get(ref));
      if (current !== gen.current) return;
      // A18: keep the previous identity while the resourceVersion is
      // unchanged — a ≤15s poll otherwise re-renders the whole Overview tab
      // for an object that did not change.
      const previous = objectRef.current;
      const previousRv = previous?.metadata?.resourceVersion;
      const nextRv = next.metadata?.resourceVersion;
      const resolved =
        previous && nextRv && previousRv === nextRv ? previous : next;
      const key = `${clusterId}|${ref.apiVersion}|${ref.kind}|${ref.namespace ?? ""}|${ref.name}`;
      objectCache.current.delete(key);
      objectCache.current.set(key, resolved);
      if (objectCache.current.size > 30) {
        const oldest = objectCache.current.keys().next().value;
        if (oldest) objectCache.current.delete(oldest);
      }
      setObject(resolved);
      setError(null);
      missing.current = false;
      failures.current = 0;
      nextAttempt.current = 0;
      setNotFound(false);
      setLastUpdated(Date.now());
    } catch (fetchError) {
      if (current !== gen.current) return;
      const message = errorText(fetchError);
      // 404 is a normal end of life for a live object, not an outage: stop the
      // poll and show a calm state instead of retrying forever.
      if (/not found|404|NotFound/i.test(message)) {
        missing.current = true;
        setNotFound(true);
      } else {
        failures.current += 1;
        const base = Math.min(15_000 * 2 ** (failures.current - 1), 300_000);
        nextAttempt.current = Date.now() + base * (0.85 + Math.random() * 0.3);
      }
      setError(message);
    } finally {
      if (current === gen.current) setLoading(false);
    }
  }, [clusterId, ref]);

  const resourceKey = ref
    ? `${clusterId}|${ref.apiVersion}|${ref.kind}|${ref.namespace ?? ""}|${ref.name}`
    : `${clusterId}|`;
  // The resource identity, not the object reference: a parent re-render that
  // reconstructs an identical ResourceKey must not reset the loaded object.
  const loadedKey = useRef<string | null>(null);

  useEffect(() => {
    if (loadedKey.current !== resourceKey) {
      loadedKey.current = resourceKey;
      const cached = objectCache.current.get(resourceKey) ?? null;
      // Paint the last known object immediately when the user switches back to
      // a tab; only a genuinely new resource shows the first-load spinner.
      objectRef.current = cached;
      setObject(cached);
      setError(null);
      setNotFound(false);
      missing.current = false;
      failures.current = 0;
      nextAttempt.current = 0;
      setLastUpdated(cached ? Date.now() : null);
    }
    void refresh();
    if (!refreshSeconds) return;
    const timer = window.setInterval(() => {
      // A18: hidden clusters and a hidden window must not poll the drawer.
      if (!activeRef.current || document.hidden) return;
      // Offline: an attempt would only time out (and with an exec credential
      // plugin, spawn a process). The `online` listener below refreshes.
      if (navigator.onLine === false) return;
      // Backoff after a failed poll, and stop entirely once the object is gone.
      if (missing.current || Date.now() < nextAttempt.current) return;
      void refresh();
    }, Math.max(5, refreshSeconds) * 1000);
    return () => window.clearInterval(timer);
  }, [refresh, refreshSeconds, resourceKey]);

  // The network came back (or the machine woke up): forget the failure backoff
  // and probe once immediately. A recreated object with the same name resumes
  // normally; a still-missing one sets the 404 state again.
  useEffect(() => {
    const onOnline = () => {
      if (!ref) return;
      failures.current = 0;
      nextAttempt.current = 0;
      missing.current = false;
      void refresh();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [ref, refresh]);

  // Returning to a tab/workspace refreshes in place. The cached object stays,
  // so a mounted YAML editor keeps its buffer (and edit mode) across switches.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current && ref) void refresh();
    wasActive.current = active;
  }, [active, ref, refresh]);

  return { object, loading, error, notFound, lastUpdated, refresh };
}

import { eventFacts, eventFieldSelector, eventTimestampValue } from "../../lib/events";

export function useEvents(
  clusterId: string,
  ref: ResourceKey | null,
  refreshSeconds: number,
  enabled = true,
  uid?: string,
): { events: KubeObject[]; loading: boolean; error: string | null; truncated: boolean; refresh: () => void } {
  const [events, setEvents] = useState<KubeObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [nonce, setNonce] = useState(0);
  const failures = useRef(0);
  const nextAttempt = useRef(0);

  useEffect(() => {
    if (!ref || !enabled) return;
    let disposed = false;
    const load = async () => {
      setLoading(true);
      try {
        // Follow every page: a busy object can easily have thousands of
        // events, and a single 200-item page silently hid the older ones.
        const items: KubeObject[] = [];
        const selector = eventFieldSelector(ref.kind, ref.name, uid);
        let continueToken: string | undefined;
        let pages = 0;
        do {
          const result = await call(
            api.resources.list({
              clusterId,
              apiVersion: "v1",
              kind: "Event",
              namespace: ref.namespace,
              fieldSelector: selector,
              limit: 500,
              continueToken,
            }),
          );
          items.push(...result.items);
          continueToken = result.continueToken;
          pages += 1;
        } while (continueToken && pages < 20);
        if (disposed) return;
        const sorted = items.sort(
          (left, right) => eventTimestampValue(eventFacts(right)) - eventTimestampValue(eventFacts(left)),
        );
        setEvents(sorted);
        setTruncated(Boolean(continueToken));
        setError(null);
        failures.current = 0;
        nextAttempt.current = 0;
      } catch (fetchError) {
        if (!disposed) {
          failures.current += 1;
          const base = Math.min(15_000 * 2 ** (failures.current - 1), 300_000);
          nextAttempt.current = Date.now() + base * (0.85 + Math.random() * 0.3);
          setError(errorText(fetchError));
        }
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      // Offline or backing off: skip this tick instead of timing out again.
      if (navigator.onLine === false || Date.now() < nextAttempt.current) return;
      void load();
    }, Math.max(5, refreshSeconds) * 1000);
    const onOnline = () => {
      failures.current = 0;
      nextAttempt.current = 0;
      void load();
    };
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [clusterId, ref, refreshSeconds, enabled, nonce, uid]);

  return { events, loading, error, truncated, refresh: () => setNonce((value) => value + 1) };
}

/**
 * Cheap visibility/count probe for the Events tab: one page (`limit=100`) plus
 * `remainingItemCount`. The full hook only runs when the tab is open;
 * this lets the tab stay hidden while the object has no events and show the
 * real count when they start arriving (60s re-check).
 */
export function useEventProbe(
  clusterId: string,
  ref: ResourceKey | null,
  enabled = true,
  uid?: string,
): number {
  const [count, setCount] = useState(0);
  const subject = ref
    ? `${ref.apiVersion}|${ref.kind}|${ref.namespace ?? ""}|${ref.name}|${uid ?? ""}`
    : "";

  useEffect(() => {
    if (!enabled || !ref) return;
    let disposed = false;
    const load = async () => {
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "v1",
            kind: "Event",
            namespace: ref.namespace,
            fieldSelector: eventFieldSelector(ref.kind, ref.name, uid),
            // One page is enough for the badge and the tab visibility: exact
            // for ordinary objects, and bounded when a noisy object has more.
            limit: 100,
          }),
        );
        if (!disposed) {
          setCount(result.items.length + (result.remainingItemCount ?? 0));
        }
      } catch {
        if (!disposed) setCount(0);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (navigator.onLine === false) return;
      void load();
    }, 60_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
    // `ref` is captured through `subject`; its identity changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, subject, enabled]);

  return count;
}

export interface ServiceEndpointsState {
  ready: string[];
  notReady: string[];
  /** Pod names from the ready addresses' targetRef — the port-forward targets. */
  readyPods: string[];
  loading: boolean;
  error: string | null;
  /** False when the Service has no Endpoints object at all. */
  exists: boolean;
}

/**
 * Addresses behind one Service, read from the core `Endpoints` object (the
 * same source the table's Endpoints column uses). Absent object = no backends,
 * which is a fact worth showing, not an error.
 */
export function useServiceEndpointsDetail(
  clusterId: string,
  namespace: string | undefined,
  name: string | undefined,
  refreshSeconds = 60,
): ServiceEndpointsState {
  const [state, setState] = useState<ServiceEndpointsState>({
    ready: [],
    notReady: [],
    readyPods: [],
    loading: false,
    error: null,
    exists: false,
  });

  useEffect(() => {
    if (!namespace || !name) return;
    let disposed = false;
    const load = async () => {
      setState((current) => ({ ...current, loading: true }));
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "v1",
            kind: "Endpoints",
            namespace,
            fieldSelector: `metadata.name=${name}`,
            limit: 1,
          }),
        );
        if (disposed) return;
        const object = result.items[0];
        const subsets = ((object?.subsets ?? []) as Array<{
          addresses?: Array<{ ip?: string; targetRef?: { kind?: string; name?: string } }>;
          notReadyAddresses?: Array<{ ip?: string }>;
        }>);
        const ready: string[] = [];
        const notReady: string[] = [];
        const readyPods: string[] = [];
        for (const subset of subsets) {
          for (const address of subset.addresses ?? []) {
            if (address.ip) ready.push(address.ip);
            if (address.targetRef?.kind === "Pod" && address.targetRef.name) readyPods.push(address.targetRef.name);
          }
          for (const address of subset.notReadyAddresses ?? []) if (address.ip) notReady.push(address.ip);
        }
        setState({ ready, notReady, readyPods, loading: false, error: null, exists: Boolean(object) });
      } catch (fetchError) {
        if (!disposed) {
          setState({ ready: [], notReady: [], readyPods: [], loading: false, error: errorText(fetchError), exists: false });
        }
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(30, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [clusterId, namespace, name, refreshSeconds]);

  return state;
}

export interface ServiceEndpointSliceState {
  items: KubeObject[];
  loading: boolean;
  error: string | null;
}
/**
 * EndpointSlices that belong to one Service (selected by the standard
 * `kubernetes.io/service-name` label). The details view uses them for the
 * ready/total status and — more importantly — for the pod names and resolved
 * target ports the Service's port-forward action needs.
 */
export function useServiceEndpointSlices(
  clusterId: string,
  namespace: string | undefined,
  name: string | undefined,
  refreshSeconds = 30,
): ServiceEndpointSliceState {
  const [state, setState] = useState<ServiceEndpointSliceState>({ items: [], loading: false, error: null });

  useEffect(() => {
    if (!namespace || !name) return;
    let disposed = false;
    const load = async () => {
      setState((current) => ({ ...current, loading: true }));
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "discovery.k8s.io/v1",
            kind: "EndpointSlice",
            namespace,
            labelSelector: `kubernetes.io/service-name=${name}`,
            limit: 200,
          }),
        );
        if (disposed) return;
        setState({ items: result.items as KubeObject[], loading: false, error: null });
      } catch (fetchError) {
        if (!disposed) setState({ items: [], loading: false, error: errorText(fetchError) });
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(15, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [clusterId, namespace, name, refreshSeconds]);

  return state;
}

export interface ClaimPodsState {
  pods: KubeObject[];
  loading: boolean;
  error: string | null;
}

/**
 * Pods in this namespace that mount a specific PersistentVolumeClaim. Used by
 * the PVC details view to answer "who is using this volume?" — the table's Pods
 * column already does it for the whole list, but the open claim needs one
 * claim's consumers while the table may be on another scope.
 */
export function useClaimPods(
  clusterId: string,
  namespace: string | undefined,
  claimName: string | undefined,
  refreshSeconds = 60,
): ClaimPodsState {
  const [state, setState] = useState<ClaimPodsState>({ pods: [], loading: false, error: null });

  useEffect(() => {
    if (!namespace || !claimName) {
      setState({ pods: [], loading: false, error: null });
      return;
    }
    let disposed = false;
    const load = async () => {
      setState((current) => ({ ...current, loading: current.pods.length === 0 }));
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "v1",
            kind: "Pod",
            namespace,
            limit: 2000,
          }),
        );
        if (disposed) return;
        const pods = result.items.filter((pod) =>
          ((pod.spec?.volumes ?? []) as Array<Record<string, any>>).some(
            (volume) => volume.persistentVolumeClaim?.claimName === claimName,
          ),
        );
        setState({ pods, loading: false, error: null });
      } catch (fetchError) {
        if (!disposed) setState({ pods: [], loading: false, error: errorText(fetchError) });
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(30, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [clusterId, namespace, claimName, refreshSeconds]);

  return state;
}

export interface ClaimObjectsState {
  byName: Map<string, KubeObject>;
  loading: boolean;
  error: string | null;
}

/**
 * The PVC objects behind a Pod's volumes, so the Volumes section can show a
 * claim's live phase next to its link instead of just the claim name.
 */
export function useClaimObjects(
  clusterId: string,
  namespace: string | undefined,
  names: string[],
  refreshSeconds = 60,
): ClaimObjectsState {
  const [state, setState] = useState<ClaimObjectsState>({ byName: new Map(), loading: false, error: null });
  const namesKey = names.join("|");

  useEffect(() => {
    if (!namespace || names.length === 0) {
      setState({ byName: new Map(), loading: false, error: null });
      return;
    }
    let disposed = false;
    const load = async () => {
      setState((current) => ({ ...current, loading: current.byName.size === 0 }));
      try {
        const result = await call(
          api.resources.list({
            clusterId,
            apiVersion: "v1",
            kind: "PersistentVolumeClaim",
            namespace,
            limit: 1000,
          }),
        );
        if (disposed) return;
        const wanted = new Set(names);
        const byName = new Map<string, KubeObject>();
        for (const item of result.items) {
          const name = item.metadata?.name;
          if (name && wanted.has(name)) byName.set(name, item);
        }
        setState({ byName, loading: false, error: null });
      } catch (fetchError) {
        if (!disposed) setState({ byName: new Map(), loading: false, error: errorText(fetchError) });
      }
    };
    void load();
    if (!refreshSeconds) return () => { disposed = true; };
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, Math.max(30, refreshSeconds) * 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
    // namesKey is the stable representation of the names array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, namespace, namesKey, refreshSeconds]);

  return state;
}

export interface OwnerChainEntry {
  kind: string;
  apiVersion: string;
  name: string;
  namespace?: string;
  status?: { text: string; tone: string };
  /** Set when the owner itself could not be read (deleted, or RBAC denied). */
  note?: string;
}

/** Stable key for an owner-chain node (also used by the Map layout). */
export function ownerChainKey(entry: {
  apiVersion: string;
  kind: string;
  namespace?: string;
  name: string;
}): string {
  return `${entry.apiVersion}|${entry.kind}|${entry.namespace ?? ""}|${entry.name}`;
}

const OWNER_CHAIN_MAX_LEVELS = 8;
const OWNER_CHAIN_MAX_FETCHES = 16;

/**
 * Walks owner references upward — owner, owner's owner, … — so the Details
 * tab can show the whole ownership chain as one column. Owners live in the
 * child's namespace (Kubernetes rejects cross-namespace owner references),
 * and the API ignores the namespace for cluster-scoped kinds anyway.
 */
export function useOwnerChain(
  clusterId: string,
  object: KubeObject | null,
  enabled = true,
): {
  levels: OwnerChainEntry[][];
  links: Array<{ child: string; owner: string }>;
  loading: boolean;
  error: string | null;
} {
  const [levels, setLevels] = useState<OwnerChainEntry[][]>([]);
  const [links, setLinks] = useState<Array<{ child: string; owner: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subject = object
    ? `${object.metadata?.uid ?? `${object.metadata?.namespace}/${object.metadata?.name}`}`
    : "";

  useEffect(() => {
    if (!enabled || !object) {
      setLevels([]);
      setLinks([]);
      setError(null);
      return;
    }
    let disposed = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      const seen = new Set<string>();
      const collectedLinks: Array<{ child: string; owner: string }> = [];
      const seenLinks = new Set<string>();
      const addLink = (child: string, owner: string) => {
        if (!child || !owner || child === owner) return;
        const key = `${child}->${owner}`;
        if (seenLinks.has(key)) return;
        seenLinks.add(key);
        collectedLinks.push({ child, owner });
      };
      let fetches = 0;
      const rootKey = ownerChainKey({
        apiVersion: object.apiVersion,
        kind: object.kind,
        namespace: object.metadata?.namespace,
        name: object.metadata?.name,
      });
      let frontier: Array<{
        ref: { kind: string; apiVersion: string; name: string };
        namespace?: string;
        childKey: string;
      }> = (object.metadata?.ownerReferences ?? []).map((owner) => ({
        ref: owner,
        namespace: object.metadata?.namespace,
        childKey: rootKey,
      }));
      const collected: OwnerChainEntry[][] = [];

      while (frontier.length > 0 && collected.length < OWNER_CHAIN_MAX_LEVELS && fetches < OWNER_CHAIN_MAX_FETCHES) {
        const level: OwnerChainEntry[] = [];
        const next: typeof frontier = [];
        await Promise.all(
          frontier.map(async ({ ref, namespace, childKey }) => {
            const key = ownerChainKey(ref);
            if (seen.has(key)) return;
            seen.add(key);
            addLink(childKey, key);
            fetches += 1;
            try {
              const owner = await call(
                api.resources.get({
                  clusterId,
                  apiVersion: ref.apiVersion,
                  kind: ref.kind,
                  namespace,
                  name: ref.name,
                }),
              );
              if (disposed) return;
              const status = resourceStatus(owner, owner.kind ?? ref.kind);
              level.push({
                kind: ref.kind,
                apiVersion: ref.apiVersion,
                name: ref.name,
                namespace: owner.metadata?.namespace ?? namespace,
                status: { text: status.text, tone: status.tone },
              });
              for (const parent of owner.metadata?.ownerReferences ?? []) {
                next.push({ ref: parent, namespace: owner.metadata?.namespace, childKey: key });
              }
            } catch (fetchError) {
              if (disposed) return;
              const message = errorText(fetchError);
              level.push({
                kind: ref.kind,
                apiVersion: ref.apiVersion,
                name: ref.name,
                namespace,
                note: /not found|404/i.test(message) ? "Owner no longer exists" : message,
              });
            }
          }),
        );
        if (disposed) return;
        if (level.length > 0) {
          level.sort((left, right) => left.name.localeCompare(right.name));
          collected.push(level);
        }
        frontier = next;
      }
      if (!disposed) {
        setLevels(collected);
        setLinks(collectedLinks);
        setLoading(false);
      }
    };
    void load();
    return () => {
      disposed = true;
    };
    // The subject key changes whenever a different resource is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, subject, enabled]);

  return { levels, links, loading, error };
}

export interface RelatedItem {
  kind: string;
  apiVersion: string;
  namespace?: string;
  name: string;
  status?: { text: string; tone: string };
  relationship: string;
}

export interface RelatedGroup {
  title: string;
  items: RelatedItem[];
}

export interface RelatedResult {
  groups: RelatedGroup[];
  loading: boolean;
  error: string | null;
  warnings: string[];
  refresh: () => void;
}

function toItem(object: KubeObject, relationship: string): RelatedItem {
  const status = resourceStatus(object, object.kind);
  return {
    kind: object.kind,
    apiVersion: object.apiVersion,
    namespace: object.metadata?.namespace,
    name: object.metadata?.name,
    relationship,
    status: { text: status.text, tone: status.tone },
  };
}

function matchesSelector(labels: Record<string, string> | undefined, selector: Record<string, string>): boolean {
  if (!selector || Object.keys(selector).length === 0) return false;
  return Object.entries(selector).every(([key, value]) => labels?.[key] === value);
}

export function useRelatedResources(
  clusterId: string,
  ref: ResourceKey | null,
  object: KubeObject | null,
  enabled = true,
): RelatedResult {
  const [groups, setGroups] = useState<RelatedGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [nonce, setNonce] = useState(0);
  // A19: key the effect on uid+resourceVersion instead of the object identity
  // — a drawer poll re-fetches the object every ≤15s, and depending on the
  // object used to re-fetch every related list with it.
  const subject = object
    ? `${object.metadata?.uid ?? `${object.metadata?.namespace}/${object.metadata?.name}`}:${object.metadata?.resourceVersion ?? ""}`
    : "";

  useEffect(() => {
    if (!ref || !object || !enabled) {
      setGroups([]);
      setWarnings([]);
      return;
    }
    let disposed = false;
    // Custom resources may reuse a built-in kind name (MetalMonk serves `Node`);
    // the built-in relationship rules below only apply to the real kinds.
    const kind = isBuiltinApiVersion(ref.apiVersion) ? ref.kind : "";
    const namespace = object.metadata?.namespace;

    const list = async (
      apiVersion: string,
      listKind: string,
      listNamespace?: string,
      fieldSelector?: string,
      labelSelector?: string,
    ) => {
      try {
        // Label selectors are applied by the server, so a namespace with many
        // Pods is not transferred just to find the few that match.
        const result = await listAllItems(
          {
            clusterId,
            apiVersion,
            kind: listKind,
            namespace: listNamespace,
            fieldSelector,
            labelSelector,
          },
          1000,
          RELATED_MAX_PAGES,
        );
        return result.items.map((item) => ({
          ...item,
          kind: item.kind ?? listKind,
          apiVersion: item.apiVersion ?? apiVersion,
        }));
      } catch (listError) {
        const message = errorText(listError);
        setWarnings((current) => (current.includes(message) ? current : [...current, message]));
        return [];
      }
    };

    const load = async () => {
      setLoading(true);
      try {
        const output: RelatedGroup[] = [];
        const owners: RelatedItem[] = [];

        for (const owner of object.metadata?.ownerReferences ?? []) {
          owners.push({
            kind: owner.kind,
            apiVersion: owner.apiVersion,
            // Owner references do not carry a namespace: the owner may be
            // cluster-scoped even when the child is namespaced.
            namespace: undefined,
            name: owner.name,
            relationship: "owner",
            status: { text: "owner", tone: "info" },
          });
        }
        if (owners.length) output.push({ title: "Owners", items: owners });

        if (kind === "Pod") {
          const services = (await list("v1", "Service", namespace)).filter((service) =>
            matchesSelector(object.metadata?.labels, (service.spec as any)?.selector ?? {}),
          );
          if (services.length) output.push({ title: "Services", items: services.map((item) => toItem(item, "selects this pod")) });

          const configMaps = new Set<string>();
          const secrets = new Set<string>();
          for (const volume of (object.spec as any)?.volumes ?? []) {
            if (volume.configMap?.name) configMaps.add(volume.configMap.name);
            if (volume.secret?.secretName) secrets.add(volume.secret.secretName);
          }
          for (const container of [
            ...((object.spec as any)?.containers ?? []),
            ...((object.spec as any)?.initContainers ?? []),
          ]) {
            for (const env of container.envFrom ?? []) {
              if (env.configMapRef?.name) configMaps.add(env.configMapRef.name);
              if (env.secretRef?.name) secrets.add(env.secretRef.name);
            }
            for (const env of container.env ?? []) {
              if (env.valueFrom?.configMapKeyRef?.name) configMaps.add(env.valueFrom.configMapKeyRef.name);
              if (env.valueFrom?.secretKeyRef?.name) secrets.add(env.valueFrom.secretKeyRef.name);
            }
          }
          const referenced: RelatedItem[] = [];
          for (const name of configMaps) {
            referenced.push({ kind: "ConfigMap", apiVersion: "v1", namespace, name, relationship: "mounted / env", status: { text: "referenced", tone: "neutral" } });
          }
          for (const name of secrets) {
            referenced.push({ kind: "Secret", apiVersion: "v1", namespace, name, relationship: "mounted / env", status: { text: "referenced", tone: "neutral" } });
          }
          if (referenced.length) output.push({ title: "Referenced config", items: referenced });
        }

        if (["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob"].includes(kind)) {
          const selector = (object.spec as any)?.selector?.matchLabels ?? (object.spec as any)?.template?.metadata?.labels ?? {};
          if (Object.keys(selector).length) {
            const pods = (await list("v1", "Pod", namespace, undefined, equalitySelector(selector))).filter((pod) =>
              matchesSelector(pod.metadata?.labels, selector),
            );
            if (pods.length) output.push({ title: "Pods", items: pods.map((item) => toItem(item, "managed by this workload")) });
          }

          if (kind === "Deployment") {
            const replicaSets = (await list("apps/v1", "ReplicaSet", namespace)).filter((rs) =>
              (rs.metadata?.ownerReferences ?? []).some((owner) => owner.uid === object.metadata?.uid),
            );
            if (replicaSets.length) output.push({ title: "ReplicaSets", items: replicaSets.map((item) => toItem(item, "revision")) });
          }

          if (kind === "CronJob") {
            const jobs = (await list("batch/v1", "Job", namespace)).filter((job) =>
              (job.metadata?.ownerReferences ?? []).some((owner) => owner.uid === object.metadata?.uid),
            );
            if (jobs.length) output.push({ title: "Jobs", items: jobs.map((item) => toItem(item, "created by schedule")) });
          }
        }

        if (kind === "Service") {
          const selector = (object.spec as any)?.selector ?? {};
          if (Object.keys(selector).length) {
            const pods = (await list("v1", "Pod", namespace, undefined, equalitySelector(selector))).filter((pod) =>
              matchesSelector(pod.metadata?.labels, selector),
            );
            if (pods.length) output.push({ title: "Selected pods", items: pods.map((item) => toItem(item, "selected by service")) });
          }
        }

        if (kind === "Node") {
          const pods = await list("v1", "Pod", undefined, `spec.nodeName=${ref.name}`);
          if (pods.length) {
            output.push({
              title: tr("Pods on node"),
              items: pods.map((item) => toItem(item, tr("scheduled here"))),
            });
          }
        }

        if (kind === "PersistentVolumeClaim") {
          const volumeName = (object.spec as any)?.volumeName;
          if (volumeName) {
            output.push({
              title: "Volume",
              items: [
                {
                  kind: "PersistentVolume",
                  apiVersion: "v1",
                  name: volumeName,
                  relationship: "bound volume",
                  status: { text: "bound", tone: "success" },
                },
              ],
            });
          }
        }

        if (!disposed) {
          setGroups(output);
          setError(null);
        }
      } catch (relatedError) {
        if (!disposed) setError(errorText(relatedError));
      } finally {
        if (!disposed) setLoading(false);
      }
    };

    void load();
    return () => {
      disposed = true;
    };
    // `object` is intentionally excluded: `subject` (uid + resourceVersion)
    // changes exactly when the object's content changes; discovery data
    // doesn't change the relations either.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clusterId, ref, subject, enabled, nonce]);

  return { groups, loading, error, warnings, refresh: () => setNonce((value) => value + 1) };
}
