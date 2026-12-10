import { KubeConfig, HttpMethod, RequestContext } from "@kubernetes/client-node";
import child_process, { type ChildProcess } from "node:child_process";
import http from "node:http";
import https from "node:https";
import { requestGovernorForServer } from "./request-governor";

/**
 * A1: connection reuse. `applySecurityAuthentication` builds a fresh agent for
 * every request, and a fresh agent has `keepAlive: false` — so each kubeRequest
 * paid a full TCP + TLS handshake (counts polling, discovery and list refreshes
 * fire hundreds of calls). Agents are cached by their effective options (cluster
 * TLS config, proxy, exec-plugin client certs) and rebuilt with keep-alive, so
 * sockets are pooled per cluster configuration. A rotated client cert produces a
 * different key → a new agent; the cache is bounded so stale ones are dropped.
 */
const agentCache = new Map<string, http.Agent | https.Agent>();
const AGENT_CACHE_LIMIT = 24;

/**
 * Identical GETs are common: a table and the open details can ask for the same
 * Pods/Endpoints list at the same moment. Joining the in-flight request avoids
 * a second HTTP round-trip, JSON parse and IPC payload. There is deliberately
 * no TTL cache here — the entry disappears as soon as the request settles, so
 * data can never be served from an older point in time.
 */
const inflightGets = new WeakMap<KubeConfig, Map<string, Promise<unknown>>>();

function reuseAgent(source: unknown): http.Agent | https.Agent | undefined {
  if (!source || typeof source !== "object") return undefined;
  const candidate = source as { options?: Record<string, unknown>; constructor: unknown };
  // Proxy agents (socks/https-proxy) take a different constructor signature:
  // keep client-node's instance as-is rather than risk rebuilding it wrong.
  // (Compare through a local: TS's aliased-condition narrowing on a direct
  // `.constructor ===` check collapses the object type to `never` here.)
  const ctor = candidate.constructor;
  const plain = ctor === http.Agent || ctor === https.Agent;
  if (!plain) return source as http.Agent | https.Agent;

  let key: string;
  try {
    key = JSON.stringify(candidate.options ?? {});
  } catch {
    return source as http.Agent | https.Agent;
  }
  const cached = agentCache.get(key);
  if (cached) return cached;

  const Ctor = ctor as typeof https.Agent;
  const agent = new Ctor({ ...(candidate.options ?? {}), keepAlive: true, keepAliveMsecs: 30_000 });
  agentCache.set(key, agent);
  if (agentCache.size > AGENT_CACHE_LIMIT) {
    const oldest = agentCache.keys().next().value;
    if (oldest !== undefined) agentCache.delete(oldest);
  }
  return agent;
}

/**
 * A5: drop server-managed bookkeeping from list/watch payloads — the UI never
 * renders `managedFields`, and it is the largest per-object overhead on big
 * inventories. Mutates in place; callers pass freshly parsed objects. `get`
 * keeps it so the YAML tab can still show server metadata explicitly.
 */
export function stripServerMetadata<T extends { metadata?: { managedFields?: unknown } }>(object: T): T {
  if (object.metadata && object.metadata.managedFields !== undefined) {
    delete object.metadata.managedFields;
  }
  return object;
}

/**
 * Longest string a table/watch payload keeps. Fleet bundles embed their whole
 * rendered manifests in `spec.resources[].content`, and their `Ready` condition
 * can carry 150 KB diagnostics; a 400-object list then pushes tens of megabytes
 * through IPC on every refresh and status watch event. No table cell shows more
 * than a line, so list/watch payloads keep a bounded prefix and Details/YAML
 * (which use `resources.get`) still receive the complete object.
 */
export const LIST_STRING_LIMIT = 4_096;

function hiddenNotice(chars: number): string {
  const kib = Math.max(1, Math.round(chars / 1024));
  return `… [mLens hid ${kib} KiB from the table payload — open Details or YAML to see the full value]`;
}

/**
 * Bound every string in a list/watch object in place. This is generic on
 * purpose: any CRD can embed megabytes in a string field, and the renderer only
 * needs metadata, status and printer-column values. The marker is explicit so
 * a truncated cell never looks like real data.
 */
export function boundListPayload<T>(value: T): T {
  const walk = (node: unknown): void => {
    if (typeof node === "string") return;
    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) {
        const entry = node[index];
        if (typeof entry === "string") {
          if (entry.length > LIST_STRING_LIMIT) {
            node[index] = entry.slice(0, LIST_STRING_LIMIT) + hiddenNotice(entry.length);
          }
        } else if (entry && typeof entry === "object") {
          walk(entry);
        }
      }
      return;
    }
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const entry = record[key];
      if (typeof entry === "string") {
        if (entry.length > LIST_STRING_LIMIT) {
          record[key] = entry.slice(0, LIST_STRING_LIMIT) + hiddenNotice(entry.length);
        }
      } else if (entry && typeof entry === "object") {
        walk(entry);
      }
    }
  };
  walk(value);
  return value;
}

export class KubeApiError extends Error {
  constructor(
    message: string,
    readonly statusCode?: number,
    readonly reason?: string,
    /** Node transport code (ECONNRESET, EPIPE, …) when the request never reached the API. */
    readonly code?: string,
    /** Delay requested by a 429 Retry-After response. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "KubeApiError";
  }
}

function parseRetryAfter(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/**
 * Exec credential plugins are spawned by `applySecurityAuthentication`. On a
 * cold start every concurrent request (namespaces, discovery groups, counts)
 * would otherwise start its own `kubectl oidc-login`, and the plugin's token
 * cache lock serializes them — the connect then waits minutes instead of
 * seconds. Queue the calls: the first one refreshes the token, the rest hit
 * the in-memory cache. The queue is global because client-node shares one
 * `ExecAuth` and one token cache for every kubeconfig.
 */
let authQueue: Promise<unknown> = Promise.resolve();

/** Plugin processes of the auth call that currently holds the queue. */
let currentExecOwner: Set<ChildProcess> | null = null;
/** Every exec plugin child this process spawned, for the quit sweep. */
const execChildren = new Set<ChildProcess>();
let execAuthPatched = false;

/**
 * client-node spawns the exec plugin without `KUBERNETES_EXEC_INFO`, so a
 * plugin with `interactiveMode: IfAvailable` (kubectl oidc-login) starts the
 * browser/device flow and keeps the token-cache lock open until the user
 * finishes. cluster-go sets this variable; without it kubectl waits on the
 * same lock and even a terminal `kubectl` appears to hang. Pass
 * `interactive: false` so the plugin refreshes silently or fails fast.
 */
function patchExecAuth(): void {
  if (execAuthPatched) return;
  const authenticators = (KubeConfig as unknown as {
    authenticators?: Array<Record<string, unknown>>;
  }).authenticators;
  const execAuth = authenticators?.find((entry) => typeof entry?.execFn === "function");
  const originalSpawn = execAuth?.execFn as typeof child_process.spawn | undefined;
  if (!execAuth || !originalSpawn) return;

  execAuth.execFn = ((command: string, args: string[], options: child_process.SpawnOptions = {}) => {
    const child = originalSpawn(command, args, {
      ...options,
      env: {
        ...process.env,
        ...(options.env as NodeJS.ProcessEnv | undefined),
        KUBERNETES_EXEC_INFO: JSON.stringify({
          apiVersion: "client.authentication.k8s.io/v1beta1",
          kind: "ExecCredential",
          spec: { interactive: false },
        }),
      },
    });
    const owner = currentExecOwner;
    owner?.add(child);
    execChildren.add(child);
    child.once("close", () => {
      owner?.delete(child);
      execChildren.delete(child);
    });
    return child;
  }) as typeof child_process.spawn;
  execAuthPatched = true;
}

/** Rejects when `promise` takes longer than `timeoutMs` or `signal` aborts. */
function withDeadline<T>(promise: Promise<T>, timeoutMs: number, message: string, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(new KubeApiError("Connection cancelled."));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new KubeApiError(message)), timeoutMs);
    const onAbort = () => reject(new KubeApiError("Connection cancelled."));
    signal?.addEventListener("abort", onAbort, { once: true });
    const settle = (callback: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    promise.then(
      (value) => settle(() => resolve(value)),
      (error) => settle(() => reject(error)),
    );
  });
}

async function authenticate(
  kc: KubeConfig,
  context: RequestContext,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<void> {
  patchExecAuth();
  let started = false;
  const owned = new Set<ChildProcess>();
  const run = async (): Promise<void> => {
    started = true;
    currentExecOwner = owned;
    try {
      await kc.applySecurityAuthentication(context);
    } finally {
      currentExecOwner = null;
    }
  };
  const queued = authQueue.then(run, run);
  authQueue = queued.catch(() => undefined);
  try {
    // The deadline covers the wait behind another caller's credential refresh,
    // so a stuck plugin cannot hold every request forever.
    await withDeadline(
      queued,
      timeoutMs,
      "Kubernetes credential plugin timed out. Check the exec command and PATH.",
      signal,
    );
  } catch (error) {
    if (started && error instanceof KubeApiError && /credential plugin/i.test(error.message)) {
      // The rejected promise does not stop the child; a live plugin keeps the
      // token-cache lock and blocks every other kubectl process.
      for (const child of owned) child.kill("SIGTERM");
    }
    throw error;
  }
}

/** Kills credential plugins that are still running when the app quits. */
export function stopExecPlugins(): void {
  for (const child of execChildren) child.kill("SIGTERM");
  execChildren.clear();
}

export interface KubeRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Aborts the in-flight HTTP request (used when a cluster connect is cancelled). */
  signal?: AbortSignal;
  rawBody?: Buffer | string;
}

export function buildApiPath(apiVersion: string, plural: string, namespace?: string): string {
  const base = apiVersion.includes("/") ? `/apis/${apiVersion}` : `/api/${apiVersion}`;
  const scope = namespace ? `/namespaces/${encodeURIComponent(namespace)}` : "";
  return `${base}${scope}/${plural}`;
}

export async function kubeRequest<T>(kc: KubeConfig, apiPath: string, options: KubeRequestOptions = {}): Promise<T> {
  const cluster = kc.getCurrentCluster();
  if (!cluster) throw new KubeApiError("No cluster is selected in this kubeconfig.");
  const governor = requestGovernorForServer(cluster.server);

  let url: URL;
  try {
    url = new URL(`${cluster.server.replace(/\/$/, "")}${apiPath}`);
  } catch {
    throw new KubeApiError(`Invalid Kubernetes API server URL: ${cluster.server}`);
  }

  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }

  const method = (options.method ?? "GET") as HttpMethod;
  const timeoutMs = options.timeoutMs ?? 30_000;
  // A request with an abort signal belongs to one caller (a cluster connect);
  // joining it from elsewhere would ignore that caller's cancellation.
  const coalesce =
    method === HttpMethod.GET &&
    options.body === undefined &&
    options.rawBody === undefined &&
    options.signal === undefined;
  const inflightKey = `${method} ${url.toString()} ${timeoutMs}`;

  if (coalesce) {
    const existing = inflightGets.get(kc)?.get(inflightKey);
    if (existing) return existing as Promise<T>;
  }

  const executeOnce = async (): Promise<T> => {
    const requestOptions: https.RequestOptions = {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json, */*",
        ...(options.body !== undefined || options.rawBody !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        ...options.headers,
      },
      timeout: timeoutMs,
    };

    // Build the same authenticated request context the generated Kubernetes
    // clients use. This resolves bearer tokens, basic auth and exec credential
    // plugins (EKS, GKE, AKS) and configures the TLS agent.
    const context = new RequestContext(url.toString(), method);
    await authenticate(kc, context, timeoutMs, options.signal);
    for (const [key, value] of Object.entries(context.getHeaders())) {
      (requestOptions.headers as Record<string, string>)[key] = value;
    }
    const agent = context.getAgent();
    if (agent) requestOptions.agent = reuseAgent(agent) ?? agent;

    const body =
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined;
    if (body !== undefined) {
      requestOptions.headers = {
        ...requestOptions.headers,
        "Content-Length": Buffer.byteLength(body as Buffer | string),
      };
    }

    const transport = url.protocol === "https:" ? https : http;

    if (options.signal?.aborted) throw new KubeApiError("Connection cancelled.");

    return await new Promise<T>((resolve, reject) => {
      const request = transport.request(url, requestOptions, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const status = response.statusCode ?? 0;

          if (status >= 200 && status < 300) {
            if (!text) {
              resolve(undefined as T);
              return;
            }
            try {
              resolve(JSON.parse(text) as T);
            } catch {
              resolve(text as T);
            }
            return;
          }

          let message = text;
          let reason: string | undefined;
          try {
            const parsed = JSON.parse(text) as { message?: string; reason?: string; code?: number };
            message = parsed.message ?? text;
            reason = parsed.reason;
          } catch {
            // keep raw text
          }

          if (status === 401) message = `Authentication failed: ${message}`;
          else if (status === 403) message = `Access denied by RBAC: ${message}`;
          else if (status === 404) message = `Not found: ${message}`;
          const retryAfterMs = parseRetryAfter(response.headers["retry-after"]);
          if (status === 429) {
            message = `Rate limited by the Kubernetes API: ${message}`;
          }

          reject(
            new KubeApiError(
              message || `Kubernetes API responded with ${status}`,
              status,
              reason,
              undefined,
              retryAfterMs,
            ),
          );
        });
      });

      request.on("timeout", () => {
        request.destroy(new KubeApiError("Kubernetes API request timed out."));
      });
      // `timeout` only starts once a socket is assigned. Enforce an overall
      // deadline as well: a queued or half-open connection (flaky IPv6,
      // load balancer dropping idle sockets) could otherwise wait forever.
      const deadlineTimer = setTimeout(
        () => request.destroy(new KubeApiError("Kubernetes API request timed out.")),
        timeoutMs,
      );
      request.once("close", () => clearTimeout(deadlineTimer));
      if (options.signal) {
        const signal = options.signal;
        const onAbort = () => request.destroy(new KubeApiError("Connection cancelled."));
        signal.addEventListener("abort", onAbort, { once: true });
        request.on("close", () => signal.removeEventListener("abort", onAbort));
      }
      request.on("error", (error) => {
        const code = (error as NodeJS.ErrnoException).code;
        reject(
          error instanceof KubeApiError
            ? error
            : new KubeApiError(
                `Cannot reach the Kubernetes API: ${error.message}. Check the server address, Network and certificates.`,
                undefined,
                code,
                code,
              ),
        );
      });

      if (body !== undefined) request.write(body);
      request.end();
    });
  };

  const execute = async (): Promise<T> => {
    try {
      return await governor.run(executeOnce);
    } catch (error) {
      if (error instanceof KubeApiError && (error.statusCode === 429 || error.retryAfterMs)) {
        governor.penalize(error.retryAfterMs ?? 5_000);
      }
      const code =
        error instanceof KubeApiError
          ? error.code
          : (error as NodeJS.ErrnoException | undefined)?.code;
      const reset = method === HttpMethod.GET && (code === "ECONNRESET" || code === "EPIPE");
      if (!reset || options.signal?.aborted) throw error;
      // A pooled keep-alive socket can be closed by the server between two
      // requests. Go's transport retries an idempotent request on a fresh
      // connection; do the same once, so discovery does not lose a group.
      return await governor.run(executeOnce);
    }
  };

  if (!coalesce) return execute();

  const map = inflightGets.get(kc) ?? new Map<string, Promise<unknown>>();
  const pending = execute();
  map.set(inflightKey, pending);
  inflightGets.set(kc, map);
  // Clean up on both outcomes; the original rejection still reaches the caller.
  void pending.then(
    () => map.delete(inflightKey),
    () => map.delete(inflightKey),
  );
  return pending;
}

export function errorMessage(error: unknown): string {
  if (error instanceof KubeApiError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}
