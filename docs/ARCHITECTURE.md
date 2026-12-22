# mLens — Architecture

> Canonical for internals: processes, IPC, Kubernetes integration, data flows.
> Working rules live in `../AGENTS.md`; the debugging map in `PROJECT_CONTEXT.md`.
> Do not restate UI rules here — link to `docs/ui/*.md` instead.


mLens is a single Electron application. The main process owns every privileged
operation (kubeconfig files, TLS clients, Kubernetes watches, log streams, pod
exec WebSockets, PTYs, settings persistence). The renderer is a sandboxed React
app that talks to main only through a typed, allow-listed IPC bridge.

---

## 1. Process model

```
┌──────────────────────────── Electron main (Node/ESM) ───────────────────────────┐
│ app lifecycle · BrowserWindow · menu · settings.json                             │
│                                                                                  │
│  KubeconfigManager ──> ClusterManager ──> ClusterConnection (per cluster)        │
│                                │              ├── KubeConfig (isolated context)  │
│                                │              ├── DiscoveryService + cache      │
│                                │              └── ResourceCatalog               │
│                                ├── ResourceWatcher   (watch per table)          │
│                                ├── LogStreams        (pod log streams)          │
│                                ├── ExecSessions      (pod exec WebSockets)      │
│                                └── PodFiles          (container file browser)   │
│                                                                                  │
│  PtyManager (node-pty) · SettingsStore (JSON, 0600)                             │
└───────────────────────────────────┬──────────────────────────────────────────────┘
                    contextBridge / ipcMain.handle + webContents.send
┌───────────────────────────────────▼──────────────────────────────────────────────┐
│ Preload (CJS, sandboxed) — window.mlens: MlensApi                                │
└───────────────────────────────────┬──────────────────────────────────────────────┘
┌───────────────────────────────────▼──────────────────────────────────────────────┐
│ Renderer (React 19, sandbox: true, contextIsolation: true, no Node integration)  │
│                                                                                  │
│  Zustand stores          App shell (Freelens)          Radar design system        │
│  ├── catalog-store       ├── TopBar / Hotbar          ├── tokens / theme          │
│  ├── session-store       ├── ClusterWorkspace         ├── table / badges / menus  │
│  └── toast               ├── Details drawer           └── Monaco / xterm          │
│                          └── Terminal dock                                      │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### Why this split

- Kubeconfigs and exec credential plugins must run in a trusted process with file
  system and child-process access.
- The renderer never receives certificates, tokens, or arbitrary filesystem
  access. It receives only the Kubernetes objects and streams it needs.
- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`; the
  preload exposes a **fixed API surface** and never a generic `ipcRenderer`.
- A Content-Security-Policy in `index.html` restricts scripts to self, styles to
  self + inline (Tailwind/Monaco), fonts/images to self/data/blob, and workers to
  self/blob (Monaco worker).

---

## 2. Repository layout

```
src/
  main/
    index.ts                     app lifecycle, BrowserWindow, menu
    ipc/register.ts              all ipcMain handlers (validation + wiring)
    settings/store.ts            JSON settings, sanitisation, change events
    kubernetes/
      kubeconfig.ts              sources, contexts, stable ids, paste import
      http.ts                    authenticated REST helper via RequestContext
      discovery.ts               /api, /apis, CRDs, printer columns, categories
      session.ts                 ClusterConnection + ResourceCatalog
      cluster-manager.ts         connect/disconnect, list/get, counts, mutations
      resource-watcher.ts        resilient watch loop (reconnects, bookmarks)
      log-streams.ts             pod log streaming with abort + text decoding
      exec-sessions.ts           Kubernetes exec WebSocket + resize
      exec-status.ts             exec status frame → exit code + error
      pod-files.ts               container file list + streamed downloads
      pod-files-parse.ts         POSIX listing script + parser
      port-forwards.ts           loopback TCP → Kubernetes port-forward WebSocket
    terminal/pty-manager.ts      real local shells via node-pty
  preload/
    index.ts                     contextBridge implementation
    index.d.ts                   window.mlens typing
  shared/
    types.ts                     domain types (no Node/Electron imports)
    ipc.ts                       channel names + MlensApi contract
    pod-path.ts                  POSIX container path normalize/join
    keys.ts                      resource-count key format
  renderer/
    app-shell/                   Freelens-inspired chrome
    features/
      catalog/                   welcome + cluster catalog + paste import
      navigation/                cluster sidebar, resource counts
      resource-browser/          Radar-style table, filters, dialogs
      resource-details/          Radar-style drawer, resource tabs + renderers
      port-forward/              start dialog + active forwards panel
      terminal/                  xterm view + terminal dock
      settings/                  settings dialog
    design-system/
      styles/                    tokens.css, theme.css, components.css
      components/                small reusable primitives
    lib/                         api, format, status, icons, columns, monaco
    stores/                      catalog-store, session-store
```

Constraints applied while building:

- No React component mixes Electron IPC with rendering logic; every call goes
  through `lib/api.ts` / Zustand stores.
- Components stay focused (the largest is the resource browser, which is split
  into table, controls, filter popover and dialogs).
- Shared domain types are importable from both processes and contain no runtime
  Electron/Node dependencies.

---

## 3. IPC contract

The full contract is `src/shared/ipc.ts` (`MlensApi`). Channels are constants, not
string literals scattered across the code.

| Namespace | Operations |
|---|---|
| `app` | version/platform info, open external URL, minimise/maximise/close, window state, CPU/RAM metrics, request-governor stats (`perfStats`) |
| `clusters` | list kubeconfigs + contexts, import file dialog, import path, import pasted YAML, remove source, connect, disconnect, health, namespaces |
| `resources` | discover (with `resourcesDiscoverProgress` phase-progress events), list (filters/paging), get, watch/unwatch, counts, pods-per-node counts (aggregated in main), delete, apply YAML, scale, restart, watch events |
| `pods` | container list |
| `rbac` | effective ServiceAccount permissions (direct + group-inherited bindings, flattened rules), the reverse lookup by Role/ClusterRole (bindings + rules), `SelfSubjectRulesReview` for the current identity and `SelfSubjectAccessReview` for one verb/resource/namespace (used to disable actions the user cannot perform) |
| `policy` | per-resource policy findings read from the cluster's PolicyReport / ClusterPolicyReport families |
| `helm` | Helm releases parsed from `owner=helm` Secrets (list + one release with values/manifests); no Helm binary |
| `logs` | start/stop stream, chunk/end events |
| `exec` | start, input, resize, close, data/exit events |
| `podFiles` | list a container directory, read a bounded text preview, stream a file/folder download, cancel a download |
| `terminal` | create, input, resize, close, data/exit events |
| `settings` | get, update (including `shortcutOverrides`), changed event |

All handlers validate their input. Errors are ordinary `Error`s with messages
intended for humans; the renderer strips Electron's wrapper prefix in
`lib/api.ts`.

Streaming events are correlated by an opaque id (`subscriptionId`, `streamId`,
`sessionId`) generated by the renderer. Listeners filter by that id, so multiple
tables/terminals can stream concurrently.

---

## 4. Kubernetes integration

### 4.1 Kubeconfig catalog

`KubeconfigManager` reads the paths stored in settings. First launch seeds them
from `~/.kube/config` plus `KUBECONFIG` (path-delimiter separated, deduped,
existing files only). Each context becomes a cluster entry:

```
clusterId = `${absolute kubeconfig path}::${context name}`
```

This is stable, human-readable in logs, and lets the manager resolve the exact
file and context without a global "current context" side effect. The file is
never modified. Pasted kubeconfigs are validated, written under
`<userData>/kubeconfigs/<name>-<timestamp>.yaml` with mode `0600`, then added as
a source.

Favourites and recent clusters live in `<userData>/settings.json`.

### 4.2 Per-cluster connection

`ClusterManager.connect(id)` creates a **new `KubeConfig` instance**, loads only
that file, validates the context exists, and calls `setCurrentContext(context)`.
Connections are cached in `Map<clusterId, ClusterConnection>`; connecting is
idempotent. Each connection owns:

- its own `DiscoveryService` (5-minute cache) and `ResourceCatalog`;
- version/latency metadata;
- its own watcher/log/exec entries (tracked with the cluster id so a disconnect
  stops only that cluster's streams).

Concurrent clusters therefore cannot leak auth context into one another.

### 4.3 Authentication

Every request is built with the generated-client machinery so all kubeconfig auth
modes work without reimplementation:

```ts
const context = new RequestContext(url, method as HttpMethod);
await kubeConfig.applySecurityAuthentication(context);
// copy context.getHeaders() and context.getAgent() into node:https options
```

This covers bearer tokens, basic auth, client certificates, and **exec credential
plugins** (EKS/GKE/AKS `aws`, `gke-gcloud-auth-plugin`, `kubelogin`, etc.) via the
library's authenticators.

**Request governor.** Every REST call goes through
`requestGovernorForServer(cluster.server)` in `kubeRequest`: a per-server token
bucket (60 requests/s, burst 120), at most 16 concurrent requests, a FIFO queue and
a 429 `Retry-After` pause for that server. Counters (`inFlight`, `queued`,
`started`, `failed`, `throttled`, latency) are exposed as `app.perfStats` and
shown in the performance panel. `kubeRequest` also sends `Accept-Encoding: gzip`
and decompresses the response while `settings.kubeGzip` is on (default; the
Settings → Data → **Gzip API responses** switch; off sends plain requests):
CRD inventories and large custom-resource lists are tens of megabytes of JSON
on the wire, which would otherwise dominate list and discovery time. While the
master switch is on, `settings.kubeGzipKinds` gates compression per request
category — `discovery` (API/CRD discovery), `lists` (tables, counts, namespaces,
RBAC/Helm/policy lists), `details` (single-object reads, version/health and
permission checks), `metrics` (`metrics.k8s.io`) and `mutations` (POST/PUT/
PATCH/DELETE, including apply, scale, restart and Helm rollback). Every
`kubeRequest` call passes its `kind`; unchecked categories send plain requests.
Both settings are pushed to main on load and on every settings update/reset via
`setKubeGzipSettings`. Watch/exec/log/port-forward WebSockets are not
governed (they are long-lived streams). CA data, `skipTLSVerify`, TLS server name and proxy URLs
are applied by the agent created in the same step. The renderer never sees any of
it.

### 4.4 Discovery and CRDs

Discovery is a TypeScript implementation of the standard flow, split into two
phases so the standard catalog is usable before a large CRD inventory loads:

1. `GET /api/v1`, `GET /apis` and the CRD list; the CRD inventory request starts
   in parallel but the base phase does not wait for it (it can be 10+ MB). The
   inventory decides which `/apis` groups are CRD-served.
2. **Base phase** (`discover(..., "base")`): fetch every served version of each
   built-in/aggregated group (apps, batch, metrics, …; classified by name) and
   return those resources immediately. The cached base is shared with the full
   phase.
3. **Full phase** (`discover(..., "full")`): await the CRD inventory, fetch every
   served version of the CRD-served groups (plus unknown aggregated groups),
   merge them with the base and return the complete inventory. Discovery fan-out
   is 16 group versions at a time. Versions are ordered preferred-first and the
   first entry per `group/kind` wins, so a kind present in several versions
   keeps the preferred `apiVersion` while a CRD served only in a non-preferred
   version (e.g. PinataLabelify in `addons.cluster.x-k8s.io/v1beta1` when the
   group prefers v1) is still discovered.
4. CRD metadata marks `isCrd`, collect short names/categories and
   `additionalPrinterColumns`.
5. Drop subresources and non-listable kinds; dedupe by `group/kind`.
6. Assign catalog categories (workloads/network/config/…) or `custom:<group>`.

`session-store.refreshDiscovery` calls `base` first, merges it into the session
(so an already-open CRD table keeps working) and then calls `full`; a forced
refresh invalidates both main-side caches while the second call reuses the fresh
base. The `DiscoveryService` keeps an epoch so stale in-flight work from a
superseded refresh never overwrites the newer result. Main streams per-phase
`done`/`total` request progress through `kube:resources-discover-progress`
(`DiscoveryProgress`, coalesced at ~80 ms); the renderer maps base to 0–50% and
full to 50–100% for the compact indicator beside the cluster version. Partial
warnings and fatal errors live in the same indicator's popover (details, text
size, copy, retry) instead of a sidebar banner.

Before the first response, both the renderer session and main's
`ResourceCatalog` are seeded with the standard Kubernetes 1.32 built-in catalog
(`src/shared/default-resources.ts`), so the sidebar groups and default kinds are
usable the moment the cluster workspace opens without waiting for discovery. The
first base response replaces that seed with the cluster's real built-in
inventory; the full phase then adds CRD-served groups. The seed is only a
starting point, never an authoritative “supported resources” list: a CRD
installed a minute ago appears after discovery refresh. Kind names are not
unique across groups — a CRD can serve `Node` — so built-in tables, status
mappings, overview dispatchers and workload actions are gated by API group
(`isBuiltinApiVersion` in `lib/status.ts`), never by bare kind.

### 4.5 Multiple namespace scopes

A session stores `selectedNamespaces: string[]`; empty means all namespaces. The
renderer fetches each scope independently and merges rows by UID, starts one
watch per scope, and sums sidebar counts per kind. Exactly one selected namespace
is a normal paged list with a resourceVersion watch; several namespaces hide the
paging control and cap each scope at 1000 rows for the first iteration. The
Namespace column is shown whenever the scope is not exactly one namespace.

### 4.6 Lists, watches, counts

- **List**: raw REST with `limit`, `continue`, `labelSelector`, `fieldSelector`,
  scoped to a namespace when the kind is namespaced. 2000 items per page; the UI
  can append further pages.
- **Payload budget**: list and watch objects are bounded in main
  (`boundListPayload`): every string above 4 KiB keeps its first 4 KiB plus an
  explicit "hidden by mLens" marker. CRD list rows also drop their `spec`
  except top-level keys used by their printer columns (`pruneCrdListObject`);
  Details, YAML, Diff and search-by-extras always use `resources.get`'s complete
  object. Fleet `Bundle` embeds its rendered manifests in
  `spec.resources[].content` and puts 150 KB diagnostics into a `Ready`
  condition that a printer column renders; unbounded payloads made scrolling the
  table allocate several gigabytes. `resources.get` is unchanged, so Details,
  YAML and Diff always receive the complete object.
- **Memory release.** Decoding a tens-of-megabytes list temporarily grows the
  main heap; V8 keeps the freed pages until pressure, so `scheduleMemoryRelease`
  runs an explicit `HeapProfiler.collectGarbage` through an in-process inspector
  session after large list responses and cluster teardown. Closing a cluster
  also aborts background work, clears watchers/timers and pooled agents, and
  drops RBAC/Helm caches.
- **Watch**: `@kubernetes/client-node` `Watch` on the same scope, with bookmarks.
  The watcher automatically reconnects from the last `resourceVersion` after
  server timeouts, and surfaces fatal errors to the UI. ADDED/MODIFIED/DELETED
  events are applied to the visible rows. Reconnects use exponential backoff +
  jitter (cap 30s) and reset when a live BOOKMARK arrives.
- **Polling**: independent reconcile interval from settings; it is a fallback
  only while the watch is not live. Hidden cluster workspaces and a hidden
  window pause it. Consecutive failures multiply the interval (with jitter, cap
  5 minutes); a manual reload resets the counter.
- **Counts**: `limit=1` plus `metadata.remainingItemCount`, six requests in
  parallel. A 150-kind cluster costs 150 tiny list calls instead of full lists.
  Failures are surfaced as “counts unavailable”, never as zero.

### 4.6a Object events

The details **Events** tab lists core `v1/Event` by `involvedObject.uid` when the
object has a UID (kind/name fallback for old objects), following every continue
token up to 20 pages of 500. `renderer/lib/events.ts` folds core `v1` and
`events.k8s.io/v1` into one shape: latest of `series.lastObservedTime` /
`eventTime` / `lastTimestamp` / `deprecatedLastTimestamp` / `creationTimestamp`,
count from `series.count` / `count` / `deprecatedCount`, `regarding` or
`involvedObject`, and `note` or `message`. The Events tab, Event table, Event
overview and warning poll all use it, so a busy object no longer hides events
behind a single 200-item page.

### 4.7 Mutations

- **Delete**: `DELETE` with `DeleteOptions` and background propagation; force
  delete adds `gracePeriodSeconds: 0`.
- **Scale**: merge patch `spec.replicas`.
- **Restart**: merge patch of `spec.template.metadata.annotations` with
  `kubectl.kubernetes.io/restartedAt` (and an `mlens.io` marker).
- **Pause / resume rollout**: merge patch `spec.paused` (Deployments).
- **Suspend / resume**: merge patch `spec.suspend` (Jobs and CronJobs).
- **Cordon / uncordon**: merge patch `spec.unschedulable` (Nodes).
- The renderer refuses manual scaling when a HorizontalPodAutoscaler targets the
  workload; the HPA list is read lazily on pressing Scale, never in the background.
- **Apply YAML**: multi-document parsing; `List` documents are flattened; each
  object is resolved through discovery (so CRDs work), then created with `POST`
  or replaced with `PUT` using the existing `resourceVersion`. `status` and
  `managedFields` are stripped. Dry run sends `dryRun=All`.
- **YAML edits** from the details drawer use the same apply path. Apply failures
  are surfaced in a copyable error dialog from both surfaces; the YAML buffer is
  never cleared on failure.
- **Guided create**: when `settings.guidedCreate` is on (default off),
  `GuidedCreateDialog` renders Deployment, Service, ConfigMap, Secret, Job,
  CronJob, PVC and Namespace forms into an ordinary manifest and sends it
  through the same `resources.apply` IPC with `createOnly: true`. It
  preselects the current resource kind; its YAML-editor action calls
  `openYamlTab(..., initialYaml)` and the dock tab seeds/replaces its buffer via
  the tab's `seed`. No new mutation channel exists; the server still validates
  the object.

RBAC failures (401/403) and 404s are translated into clear messages. Write
controls are still shown for read-only users, but the server's error is presented
instead of silently doing nothing; capability-aware scoping is on the roadmap.

### 4.7a Visibility-gated surfaces

Cluster workspaces and dock tabs stay mounted while hidden. Surfaces that open
sockets or start collectors are gated by `lib/use-in-view.ts`:
`LogsViewer` does not start `logs.start` until its root has intersected once,
`MetricsTab` only wakes `useMetricsHistory` in view, and `FilesTab` waits before
`pods.containers` / `podFiles.list`. `once: true` latches after the first
intersection so switching tabs does not tear down a running stream. Off-screen
Details sections additionally use `content-visibility: auto`.

### 4.8 Logs

`Log.log(namespace, pod, container, writable, { follow, previous, tailLines,
sinceSeconds, timestamps })` writes to a `Writable` that forwards decoded UTF-8
chunks over IPC. The toolbar's time-range picker (All time / 5m / 15m / 1h) sets
`sinceSeconds`; tail lines still cap the returned count.
Stopping aborts the request. The renderer always requests timestamps, buffers
chunks every 160 ms and turns each complete line into a record (timestamp,
message, detected level, JSON/logfmt shape); the retained buffer is capped at
20 000 records. Lines are virtualized with `@tanstack/react-virtual`. While the
reader is at the bottom the view follows; scrolling up freezes the visible
window (`reading`) so incoming lines cannot move the text under the cursor, and
a pending count feeds the "scroll to bottom" pill. Search, level filters and
stack-trace grouping operate on records, never on a monolithic text string.

### 4.9 Pod exec and attach

`Exec.exec(...)` is used with a custom `Writable` stdout that exposes
`rows`/`columns` and emits `resize`; the library's `TerminalSizeQueue` turns those
events into `v4.channel.k8s.io` resize frames. stdin is a `PassThrough` fed by
xterm. Text is decoded with a streaming `TextDecoder` so multi-byte glyphs are not
split across chunks. Status frames and socket closes both terminate the session.

The exec command is an **argv array**: the dialog's field is a command line
parsed by `lib/command-line.ts` (`splitCommandLine`), so
`sh -c "clear; (bash || ash || sh)"` is sent as three arguments exactly like
kubectl/Freelens does; so a missing shell
does not scatter "not found" lines into the session. The process exit
code comes from the status frame's `details.causes[reason=ExitCode]`; `status.code`
is the API error code (absent for a normal exit), so using it reported every
`exit 7` as success. API/runtime failures keep their message and report no exit
code, and the terminal explains a missing shell.

Attach uses the same session plumbing with `Attach.attach(...)` and no command:
`term.mode = "attach"` streams the running process (tty off), while exec opens an
interactive shell with tty on. The drawer exposes both, and the dock renders them
identically.

### 4.9a Pod file browser

Kubernetes has no filesystem API, so the Pod **Files** tab is `pods/exec` plus
the utilities inside the image (the same contract as `kubectl cp`). `PodFiles`
runs `tty: false` exec sessions and checks the status frame with the shared
`readExecStatus`; stdout is binary-safe.

- Listing runs one POSIX `sh` loop with the directory as a positional argument.
  Each entry is `type · isDirectory · base64(name) · size|mtime|mode ·
  base64(link target)`, so tabs/newlines in names survive the round trip.
  `stat -c` covers GNU/BusyBox, with a BSD `stat -f` fallback for the smoke
  server; entries are sorted directories-first in main.
- A single file streams `cat` into a `PassThrough`. A folder streams
  `tar -ch -C <parent> ./<name>` (symlinks dereferenced) through gzip.
- `read` (the Monaco preview) runs `head -c` for at most 2 MiB + 1, so a huge
  file is never transferred; a NUL byte in the first 8 KiB is treated as
  binary and no text is returned. The preview is read-only (P2a).
- Downloads go to a temp file and are copied over the chosen path only after the
  exec succeeds, so a failure never truncates an existing file. The native save
  dialog picks the target and the saved item is revealed with
  `shell.showItemInFolder`; the renderer cannot provide a local path.
  `MLENS_POD_FILES_TEST_DIR` bypasses the dialog and the reveal for CDP smoke
  runs.
- Cancel closes the exec socket and the download rejects as canceled.
- Missing `/bin/sh`, `base64`, `tar` or a denied `pods/exec` surfaces as an
  explanation, not a bare OCI error. Distroless images are not browseable.

### 4.10 Local terminals and cluster context

`PtyManager` spawns `$SHELL` (or configured shell) via node-pty with
`TERM=xterm-256color`, `COLORTERM=truecolor`, `TERM_PROGRAM=mLens`, a real cwd and
window size. Resize is forwarded; page reload/unmount closes the PTY.

For a cluster terminal, `KubeconfigManager.writeTerminalKubeconfig()` exports a
copy of the resolved kubeconfig with `current-context` and (when exactly one
namespace is selected) the context namespace applied, writes it mode `0600`
under `<userData>/terminal-kubeconfigs`, and injects `KUBECONFIG`,
`MLENS_CLUSTER` and `MLENS_NAMESPACE` into the PTY environment. The user's own
kubeconfig is never modified. This is the same user-visible behaviour as
Freelens' per-cluster terminal, without a proxy binary.

### 4.11 Metrics for tables

`useResourceMetrics` reads `metrics.k8s.io/v1beta1` `PodMetrics`/`NodeMetrics`
for the current namespace scope (Pod tables) or cluster-wide (Node tables), maps
samples by `namespace/name` and by node name, and refreshes at the table poll
interval. CPU/memory cells aggregate container usage and compare it with summed
requests/limits from the Pod spec (request marker), or show node usage against
allocatable for Nodes. Missing metrics render `–`; there is no fallback to
synthetic numbers. The whole metrics query is skipped when the metrics API is not
discovered or the workspace is hidden.

### 4.11a Metrics history for the Metrics tab

`MetricsHistoryStore` (`src/main/kubernetes/metrics-history.ts`) keeps a rolling
per-cluster buffer because the metrics API only serves the current sample. It
starts with the first `kube:metrics-history` read for a Pod or Node, then LISTs
`PodMetrics` and `NodeMetrics` every 30s into a 120-sample ring per container and
per node (one hour). Collection pauses after ten idle minutes and is discarded on
disconnect; nothing is persisted. Cluster-wide `PodMetrics` is preferred, with a
per-namespace fallback (bounded to 12 namespaces) when a namespace-scoped RBAC
denies it. When `metrics.k8s.io` is not discovered the store reports
`unavailable` rather than zeros. The renderer draws it with
`MetricsChart` (Radar-style area sparkline, CPU/memory tokens, request/limit and
allocatable reference lines, hover crosshair); pod totals are summed by sample
timestamp, and a collection gap is drawn as a gap.

### 4.12 Related resources

`useRelatedResources` resolves relationships on demand when the Related tab is
open: owner references, label selectors (services ↔ pods, workloads → pods),
ReplicaSet revisions, CronJob-created Jobs, pod-referenced ConfigMaps/Secrets,
node-scoped pods and bound PVs. Every list is read through the same authenticated
REST path; RBAC failures are reported as warnings instead of inventing links.
`useOwnerChain` additionally walks owner references upward (up to 8 levels/16
fetches) and returns both levels and child→owner links. Related replaces its
direct Owners group with an **Owner chain** group when ancestors exist.

### 4.12a Resource map

`ResourceMapTab` reuses those groups instead of a second relationship resolver,
and is hidden unless `settings.mapTab` is on (default off). The renderer lays
out `useOwnerChain` levels as Ancestors → Owners columns on the left, the
selected object in the middle and each dependent group in a column to the right;
edges follow the owner-chain child→owner links (reversed) and root→dependent
groups as cubic SVG paths. The canvas
is a transform (`translate` + `scale`) with pointer panning, wheel zoom around
the cursor and fit-to-view; group chips toggle columns and each group is capped
at 30 nodes with a note pointing at the Related tab. Clicking a node uses the
normal `openInPane` path and re-selects the Map tab, so the graph is navigable
one hop at a time. No cluster-wide enumeration or layout worker is involved.

### 4.13 Port forwarding

`PortForwardManager` implements the Kubernetes WebSocket port-forward protocol
(`v4.channel.k8s.io`) directly:

1. A `net.Server` listens on `127.0.0.1:<local>` (0 = free port).
2. Every accepted TCP connection opens a WebSocket to
   `/api/v1/namespaces/<ns>/pods/<pod>/portforward?ports=<remote>`.
3. Auth and TLS come from the same `RequestContext` path as REST requests.
4. The server sends a channel+2-byte-little-endian-port handshake on channels 0
   (data) and 1 (errors); the client strips it and forwards raw bytes, prefixing
   outgoing data with the channel byte only.
5. Stop closes the listener, sockets and tunnels; cluster disconnect stops only
   that cluster's forwards; app quit stops all.

No kubectl process and no SPDY implementation are involved. Limits: TCP only,
one port per forward, loopback bind. Service port cards resolve a ready endpoint
Pod and its EndpointSlice port in the renderer and pass `service` with the pod.
For a service-backed forward, `resolveTarget` verifies the current pod on every
new local connection and otherwise picks a ready EndpointSlice endpoint (then
the Service selector), so a rolling update retargets without restarting the
listener. Pod-only forwards stay pinned to their pod.

### 4.14 Policy reports

`policyResource(connection, { kind, namespace, name })` answers "what does this
cluster's policy engine say about this resource". Discovery decides which
families exist (`PolicyReport` and `ClusterPolicyReport` in any group, so both
`wgpolicyk8s.io` and the newer `reports.k8s.io` are covered); namespaced
reports are read in the resource's namespace, cluster reports cluster-wide.
Results whose `subject` matches kind/name/namespace are counted per result
value and the notable ones (everything except `pass`) are returned as findings.

States are explicit, because an empty answer means several unrelated things:
no report kinds discovered → `not_installed` (the section renders nothing);
every family denied → `deferred` + `rbac_denied` (a calm note); a genuine list
fault → thrown, so the section shows the error; zero matches → "no policy
applies". A family that could not be read while others could is reported in
`deniedGroups`, which suppresses the word "All" from the passing claim.

### 4.15 RBAC reverse lookup

`rbacSubject(connection, { namespace, name })` answers "what can this
ServiceAccount actually do": it lists Roles, ClusterRoles, RoleBindings and
ClusterRoleBindings (paged, `limit=500`, up to 20 pages), resolves each binding
to its rules, and reports

- `direct` — bindings whose subject is the ServiceAccount;
- `inheritedFromGroups` — bindings that reach it through the implicit groups
  every ServiceAccount belongs to (`system:authenticated`,
  `system:serviceaccounts`, `system:serviceaccounts:<ns>`), each tagged with
  the group that brought it in;
- `flat` — deduplicated rules across both, capped at 500 with `truncated`;
- `scopeNamespace` when a RoleBinding points at a ClusterRole, so the UI never
  presents a namespace-scoped grant as cluster-wide.

The four cluster lists are cached per cluster for 10 seconds (a failed fetch is
not cached), so opening several Pods costs one burst. The renderer shows the
result as the "Permissions via ServiceAccount" section on Pod and workload
Overviews; a 403 is rendered as a calm note rather than an error, because
reading RBAC is a bonus feature.

### 4.16 Helm releases without Helm

`listHelmReleases` / `getHelmRelease` read the `owner=helm` Secrets directly:
base64(Secret value) → a second base64 when the gzip magic bytes are missing
(Helm's own value is base64-encoded twice on the wire) → gunzip → release JSON.
One row per `namespace/name` keeps the highest revision; the detail call returns
the deployed values (YAML) and the rendered manifests, both capped at 200k
characters with a `truncated` flag. A corrupted secret is skipped instead of
failing the whole list.

The renderer treats releases as a synthetic kind (`HELM_RELEASES_RESOURCE` in
`lib/catalog.ts`): the sidebar shows a Helm group, `useResourceList` swaps its
fetch for `kube:helm-list` (polling only — there is nothing to watch), rows are
shaped as ordinary objects (`lib/helm.ts`) so search, sort, filters, columns and
selection work unchanged, and the drawer shows a dedicated Overview (status,
chart, values, manifests) with the other tabs hidden — there is no API kind to
query for events, apply YAML or counts, so Create/Delete are not offered.

`helmRollback` is the one mutation: it re-applies the target revision's stored
manifest through the normal multi-document apply path and only then appends a
new release record — a copy of the target's JSON with `version = max + 1`,
`status: deployed` and `last_deployed: now`, encoded the way Helm encodes it
(`base64(base64(gzip(json)))`) and named `…<release>.v<N>`. History therefore
stays append-only and nothing is deleted; a failed manifest apply means no new
record. `getHelmRelease` additionally returns the revision list and the objects
parsed out of the manifest, which back the Revisions and Resources sections.
A true `upgrade` is deliberately absent: re-rendering a chart needs Helm's
template engine.

### 4.17 YAML draft vs baseline

`YamlTab` keeps `baseline` (the object serialized when edit mode starts) beside
the draft `value`; the auto-refresh cannot make the buffer look dirty while
editing. **Diff** opens `YamlDraftDiffDialog`: the original is the baseline, the
modified side is the draft, and `YamlDiffEditor` reports added/removed lines
from Monaco's `getLineChanges()` (the stats subscription only reads — it never
calls `revealFirstDiff`, which would loop with `onDidUpdateDiff`). **Compare
with server** refetches the live object via `resources.get`, re-serializes it
with the current "ignore server metadata" setting and replaces the baseline;
**Revert** copies the baseline back into the draft. Applying closes the dialog.
Above two `---` documents and 80 KB total, the dialog switches to a progressive
view: a document list (kind/name, changed dot) on the left and a Monaco diff for
the selected document only; **Full diff** restores the whole manifest. The
document splitter is source-level, so original formatting and block scalars are
preserved.

### 4.18 Hotbar folders and names

Favourites remain the source of truth for the hotbar. A folder is
`{ id, name, clusters }` in `settings.hotbarFolders`; the slot stores
`folder:<id>`. `resolvedPages` expands a folder to its member clusters (only
favourites that still exist), marks them placed so the auto-fill pass does not
duplicate them, and a cluster in any folder is excluded from unplaced
favourites. Dragging a cluster onto a folder slot adds it; moving a folder
swaps slots like any tile. Page capacity trimming and `settings.hotbarNames`
(custom tile label, independent of the cluster name) are sanitized in main.

node-pty's prebuilt `spawn-helper` must be executable; `scripts/postinstall.cjs`
enforces that because `pnpm --ignore-scripts` (used in some CI setups) skips
node-pty's own postinstall.

---

## 5. Renderer state model

Two Zustand stores:

### `catalog-store`

- settings (theme, refresh interval, terminal preferences, favourites, recents,
  kubeconfig paths, layout sizes);
- kubeconfig sources and context list;
- connection health per cluster;
- `activeClusterId` and connect/disconnect actions.

### `session-store`

One `ClusterSession` per cluster id. A session is created lazily and never
destroyed on cluster switch. It holds:

```ts
status, info, namespaces, resources (discovery),
namespace scope, selectedKind,
kindStates[apiVersion|kind] = { search, regex, sort, filters, hiddenColumns },
expandedGroups, sidebarWidth,
editor { panes[].{tabs, active, tab, history}, activePaneId, width, minimized, columnSplit, rowSplit },
dock { open, height, tabs, activeTabId }
```

Settings add `tableRowHeight` (24–52), `collapseCatalogGroups` (default true),
`favoriteKinds` (pinned sidebar kinds), `customColumns` (label/annotation table
columns bound to `apiVersion` + `kind`, shared across clusters) and
`hiddenClusters` (catalog removal).

The synthetic kind `{ apiVersion: "", kind: "__overview__" }` selects the
per-cluster Overview page. It is the default selected kind after connecting, is
rendered by `features/overview/ClusterOverview.tsx` instead of a table, and is
filtered out of sibling tabs and the kind lookup. The page reads only cheap
counts (`limit=1`), one Node list and the 20 most recent Warning events while it
is visible; it adds no watchers.
Removing a cluster only drops it from the visible catalog: the kubeconfig file is
never modified. Hidden sessions are disconnected and disposed, and the Removed
view can restore contexts without touching Kubernetes. The cluster catalog uses
the same always-visible checkbox selection as resource tables.

This is the substitute for Freelens' per-cluster iframe heap. Everything the user
perceives as “my place in this cluster” lives here. Network/data caches are
deliberately not stored: list data is fetched live and reconciled by watch/poll.

Freelens preserves cluster state by keeping every cluster iframe alive. mLens
does the equivalent in React: `AppShell` mounts one `ClusterWorkspace` per
visited session and hides inactive ones with `display: none`. The cluster tab
strip switches those workspaces; inside a workspace the editor area's pane tab
strips switch the active resource of each pane. Hidden workspaces
keep their tables, scroll positions, editor panes and terminal xterm instances
mounted; polling is disabled while inactive, but watch streams stay connected.
Terminal tabs are therefore never unmounted on a cluster switch, so running
shells and pod exec sessions survive until the user closes the tab or
disconnects the cluster.

---

## 6. UI layering and styling

- Tailwind CSS v4 with CSS-first tokens. Design tokens are plain CSS custom
  properties using `light-dark()`; `.dark` on `<html>` plus `color-scheme` drives
  the theme. `@theme inline` maps tokens to `bg-theme-*`, `text-theme-*`,
  `border-theme-*` utilities.
- No component library is used for the product UI. Primitives (Button, Badge,
  Tooltip, Menu, Modal, ContextMenu, Collapse, Tabs, SearchInput, Toast,
  EmptyState) are small local components.
- Monaco is bundled locally (no CDN) with its own worker; YAML highlighting,
  find/replace, folding and the VS Code line/comment editing contributions
  (`linesOperations`, `comment`) are registered explicitly. CSP allows blob
  workers for it.
- xterm.js is bundled with fit/search/web-links addons.
- Icons are `lucide-react`; a single kind→icon map is shared by the sidebar,
  sibling tabs, details header and command palette.

---

## 7. Build and packaging

- **electron-vite** builds three targets:
  - main → ESM (`out/main/index.js`), externalising `@kubernetes/client-node`
    and node-pty;
  - preload → CommonJS (`out/preload/index.cjs`) because the preload runs
    sandboxed;
  - renderer → static files with hashed assets.
- `"type": "module"` makes the main bundle ESM. Electron's main-process `electron`
  module exposes named APIs only through its default export at runtime, so main
  uses `import electron from "electron"` and destructures once.
- **electron-builder** targets:
  - macOS: DMG + ZIP, arm64/x64, hardened runtime, entitlements for JIT and
    node-pty's native library;
  - Windows: NSIS, x64/arm64;
  - Linux: AppImage + deb. The deb target needs `homepage` in `package.json`
    (electron-builder refuses to build it without one) and uses
    `linux.maintainer` as the package maintainer.
- `npmRebuild: false`: node-pty 1.1 ships N-API prebuilds, ABI-stable across
  Electron versions. `node-pty` is unpacked from asar. Other platforms/arches'
  prebuilds are excluded at pack time.
- node-pty publish only macOS and Windows prebuilds; on Linux the addon is
  compiled by node-gyp during `pnpm install`. `scripts/before-pack.cjs` copies
  that host build into `prebuilds/<platform>-<arch>/` (electron-builder drops
  `node-pty/build`, which holds host-only artefacts), and
  `scripts/after-pack.cjs` refuses to package a node-pty binary whose format/
  architecture does not match the target. As a result Linux artifacts can only
  be produced on Linux (or in the `electronuserland/builder:22` image).
- `desktopName` in `package.json` plus `linux.syncDesktopName: true` keep the
  `.desktop` filename, `StartupWMClass` and Electron's app_id in sync so Linux
  desktops associate the window with the launcher entry.
- End users need no Node.js, Go, kubectl, Docker or separate backend. The
  installer contains Chromium, Node, the Kubernetes client, and the PTY bridge.

Commands:

```bash
pnpm install          # or npm install
pnpm dev              # electron-vite dev
pnpm typecheck        # main + renderer tsc
pnpm build            # typecheck + electron-vite build
pnpm dist:mac         # dmg + zip
pnpm dist:win         # nsis
pnpm dist:linux       # AppImage + deb
```

---

## 8. Security decisions

| Risk | Mitigation |
|---|---|
| Renderer compromise | `sandbox: true`, no Node integration, contextIsolation, fixed preload API |
| Arbitrary IPC | channel allow-list; input validation in every handler |
| Credential leakage | credentials stay in main; renderer receives only Kubernetes objects/log bytes |
| Malicious kubeconfig | parsed by the Kubernetes client; exec plugins run only because the user configured them locally; pasted files written 0600 |
| External navigation | `setWindowOpenHandler` denies popups; `http(s)` URLs open in the OS browser; `will-navigate` blocked |
| CSP | self-only scripts, blob workers for Monaco, no remote resources |
| Subprocesses | only node-pty (local shell) and exec credential plugins (explicitly configured by the kubeconfig) |
| Pod files | read over `pods/exec`; a download only replaces the path chosen in the native save dialog, and only after the stream succeeds |
| Deletion | destructive actions are confirm dialogs; no auto-delete; apply requires explicit action |

Secrets are never rendered in tables. In the details drawer values are masked
until the user presses “Reveal” for a specific key.

---

## 9. Failure handling

- Connection errors are classified (auth, RBAC, DNS/TLS, timeout) into readable
  messages; the cluster workspace shows a retry/cancel screen.
- `spawn … ENOENT` (a kubeconfig `exec` plugin's binary, usually `kubectl`) is
  reported with an actionable hint instead of a bare error, and main augments
  `process.env.PATH` at startup — inherited PATH, `/etc/paths` + `/etc/paths.d`,
  Homebrew prefixes, then the login shell's own PATH — so GUI launches resolve
  the same binaries a terminal does.
- Discovery failures do not block the connection: the header indicator next to
  the cluster version turns into an exclamation icon whose popover reports
  partial discovery or the fatal error, with copy and retry.
- List errors appear inline with retry, never as an empty table.
- Watch errors downgrade the freshness indicator to polling; polling continues.
- Logs show connection state, stream errors and the exact pod/container.
- Metrics are hidden with an explicit “metrics.k8s.io not installed” message.
- Cluster disconnect stops only that cluster's watchers, log streams, exec
  sessions, port forwards and (on window close) PTYs. It aborts the session's
  `AbortController` (background discovery, namespace list), clears watch
  reconnect timers, destroys that KubeConfig's pooled HTTP agents and drops its
  RBAC snapshots and decoded Helm release cache; failed/cancelled connects do the
  same. The renderer also clears that cluster's module-scoped caches (access
  checks, Pod-file history, status-tooltip inflight, YAML drafts, comparison
  selection) so closing a tab lets the session be collected; closing a resource
  pane tab discards its YAML draft.

---

## 10. Key trade-offs

1. **No iframe-per-cluster.** Freelens gets isolation from separate origins and
   JS realms. mLens gets it from per-cluster `KubeConfig` instances in main and a
   keyed renderer session. This keeps the security model (`sandbox: true`,
   preload bridge) intact instead of enabling Node in subframes. The visible
   behaviour — preserved navigation/tabs when switching — is reproduced.
2. **No generic “resource tab” store.** Freelens uses sidebar routes, sibling
   tabs and a right drawer. mLens follows that: sibling tabs switch kinds; the
   drawer shows one resource at a time with a back stack. The dock is reserved
   for terminals, as in Freelens.
3. **Live data over caches.** Watches plus polling mean switching back to a
   cluster shows fresh data while UI state is restored instantly.
4. **Raw REST over generated typed APIs.** A small authenticated HTTP helper and
   discovery-driven paths let mLens support every built-in kind and every CRD
   without shipping hundreds of generated API modules. Typed objects are used
   only as an opaque `KubeObject` shape in the UI.
5. **Honest placeholders.** Anything not implemented is labelled, not faked:
   no mock clusters, metrics, or logs anywhere.

---

## 11. Extension points for the next stages

- **Helm**: parse release secrets (`sh.helm.release.v1.*`) in TypeScript; no Helm
  binary needed.
- **Topology**: build a graph from owner references, selectors and service
  endpoints already fetched for Related.
- **Prometheus**: optional URL from settings; query range API for charts.
- **Capability-aware UI**: SelfSubjectAccessReview per namespace/kind to hide
  write actions instead of relying on server errors.
- **Multi-window**: create additional application windows sharing main-process
  cluster sessions; the renderer state is already keyed per cluster.
