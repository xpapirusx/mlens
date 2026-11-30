/**
 * Last container and directory per Pod for the Pod **Files** tab. Kept outside
 * React so peeking at another tab and coming back does not dump the user at
 * `/` again, but bounded and cluster-scoped so a closed cluster tab leaves
 * nothing behind.
 */
const LAST_PATH = new Map<string, string>();
const LAST_CONTAINER = new Map<string, string>();
const MAX_ENTRIES = 200;

function remember(map: Map<string, string>, key: string, value: string): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function podKey(clusterId: string, namespace: string, pod: string): string {
  return `${clusterId}|${namespace}|${pod}`;
}

function containerKey(clusterId: string, namespace: string, pod: string, container: string): string {
  return `${podKey(clusterId, namespace, pod)}|${container}`;
}

export function rememberedContainer(clusterId: string, namespace: string, pod: string): string | undefined {
  return LAST_CONTAINER.get(podKey(clusterId, namespace, pod));
}

export function rememberContainer(clusterId: string, namespace: string, pod: string, container: string): void {
  remember(LAST_CONTAINER, podKey(clusterId, namespace, pod), container);
}

export function rememberedPath(
  clusterId: string,
  namespace: string,
  pod: string,
  container: string,
): string | undefined {
  return LAST_PATH.get(containerKey(clusterId, namespace, pod, container));
}

export function rememberPath(
  clusterId: string,
  namespace: string,
  pod: string,
  container: string,
  path: string,
): void {
  remember(LAST_PATH, containerKey(clusterId, namespace, pod, container), path);
}

/** Drop the remembered paths/containers of one cluster (all when omitted). */
export function clearPodFileMemory(clusterId?: string): void {
  if (!clusterId) {
    LAST_PATH.clear();
    LAST_CONTAINER.clear();
    return;
  }
  const prefix = `${clusterId}|`;
  for (const map of [LAST_PATH, LAST_CONTAINER]) {
    for (const key of [...map.keys()]) {
      if (key.startsWith(prefix)) map.delete(key);
    }
  }
}
