import { useEffect, useState } from "react";
import { api, call } from "./api";

export interface ResourceAccess {
  /** `null` while the review is in flight or unavailable. */
  delete: boolean | null;
  patch: boolean | null;
  create: boolean | null;
}

const UNKNOWN: ResourceAccess = { delete: null, patch: null, create: null };

/**
 * One review per cluster/group/resource/verb/namespace. The cache keeps the
 * same promise, so opening several rows does not flood the apiserver.
 */
const cache = new Map<string, Promise<boolean>>();

function accessKey(
  clusterId: string,
  verb: string,
  group: string,
  resource: string,
  namespace?: string,
): string {
  return `${clusterId}|${group}|${resource}|${verb}|${namespace ?? ""}`;
}

function review(
  clusterId: string,
  verb: string,
  group: string,
  resource: string,
  namespace?: string,
): Promise<boolean> {
  const key = accessKey(clusterId, verb, group, resource, namespace);
  const existing = cache.get(key);
  if (existing) return existing;
  // Fail open: a review that cannot run (network error, old apiserver) must not
  // hide an action the user may legitimately perform.
  const promise = call(api.rbac.selfAccess({ clusterId, verb, resource, group, namespace }))
    .then((result) => result.allowed)
    .catch(() => true);
  cache.set(key, promise);
  return promise;
}

/**
 * SelfSubjectAccessReview for the actions the resource browser offers.
 * `null` means "not known yet" — the UI should keep the action enabled so a
 * slow or forbidden review never hides a control the user actually can use.
 */
export function useResourceAccess({
  clusterId,
  group,
  resource,
  namespace,
  enabled = true,
}: {
  clusterId: string;
  group: string;
  resource: string;
  namespace?: string;
  enabled?: boolean;
}): ResourceAccess {
  const [access, setAccess] = useState<ResourceAccess>(UNKNOWN);

  useEffect(() => {
    if (!enabled || !resource) {
      setAccess(UNKNOWN);
      return;
    }
    let cancelled = false;
    void Promise.all([
      review(clusterId, "delete", group, resource, namespace),
      review(clusterId, "patch", group, resource, namespace),
      review(clusterId, "create", group, resource, namespace),
    ]).then(([canDelete, canPatch, canCreate]) => {
      if (!cancelled) {
        setAccess({ delete: canDelete, patch: canPatch, create: canCreate });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clusterId, group, resource, namespace, enabled]);

  return access;
}

/**
 * Drop cached answers for one cluster (a closed tab must not leave promises
 * around), or everything for tests.
 */
export function clearResourceAccessCache(clusterId?: string): void {
  if (!clusterId) {
    cache.clear();
    return;
  }
  const prefix = `${clusterId}|`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}
