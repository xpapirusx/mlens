# AGENTS.md — working rules for mLens

This file is for AI coding agents and human contributors. Read it before changing
code. It holds the working rules; the other documents own the detail.

---

## 0. Start here

The repository is deliberately documented for repeat agent runs: do not
re-derive the architecture from scratch. Each question has exactly one canonical
source — update that file instead of adding a second copy.

| Question | Canonical source |
|---|---|
| Product identity, non-negotiable rules, pitfalls, commands | this file |
| Internals: processes, IPC, Kubernetes integration, data flows | `docs/ARCHITECTURE.md` |
| Project map, stores, list/watch pipeline, debugging recipe | `docs/PROJECT_CONTEXT.md` |
| Visual language and shell anatomy (the "why" behind the UI) | `docs/DESIGN_SPEC.md` |
| Detailed UI rules per surface | `docs/ui/foundation.md`, `docs/ui/table.md`, `docs/ui/details.md`, `docs/ui/shell.md` |
| Irreversible decisions and their reasons | `docs/decisions.md` |
| Domain terms (ClusterId, kindState, scope, …) | `docs/glossary.md` |
| Review gates before reporting done (P0/P1) | `docs/quality-gates.md` |
| Current version, user-facing history, versioning rules | `CHANGELOG.md` / `CHANGELOG.en.md` (§10 here) |
| FAQ shown inside the app | `FAQ.md` / `FAQ.en.md` |
| Test harness, coverage gaps, how to run the cluster suite | `tests/README.md` |
| User theme format | `docs/themes.md` |
| Licences and attribution | `docs/THIRD_PARTY_NOTICES.md` |

Reading order for a returning agent: `docs/PROJECT_CONTEXT.md` → this file →
`docs/ARCHITECTURE.md` / `docs/DESIGN_SPEC.md` → `CHANGELOG.md`.

Map of this file: §1 identity · §2 stack · §3 repository · §4 state · §5
Kubernetes · §6 UI · §7 themes · §8 commands/tests · §9 pitfalls · §10 done.

There is no separate performance-proposal document. Measure before and after
with the CDP recipe in §8 (`docs/PROJECT_CONTEXT.md` §10) and put the numbers in the
task or PR description; never claim a percentage without a measurement.

**Git commits are the user's job.** Never run `git commit` / `git commit-tree`
or otherwise create commits. `git add` (staging) is fine when a change set is
ready; the user reviews and commits manually.

---

## 1. What mLens is

A standalone Electron Kubernetes IDE written entirely in TypeScript/React.

**Non-negotiable product identity**

- **Application shell = Freelens.** Window chrome, cluster tabs, hotbar, catalog,
  sidebar tree, sibling resource tabs, bottom dock, right-side editor area with
  split panes, keyboard model, state preservation.
- **Kubernetes tooling = Radar.** Design tokens, fonts, icons, table density,
  filters, status language, details composition, logs, terminal surface.
- **Do not swap or blend these responsibilities.** A control's position and
  behaviour comes from Freelens; its visual language comes from Radar.

**Hard constraints**

- No Go, no Go backend, no separate server, no Docker.
- No `kubectl`, `helm`, Node.js or Go requirement for end users.
- Credentials never reach the renderer.
- No mock data in shipped features. If an integration is unavailable, say so.

---

## 2. Stack and process model

- Electron 45, React 19, TypeScript, Vite/electron-vite, Tailwind CSS v4,
  Zustand, xterm.js, node-pty, Monaco, `@kubernetes/client-node`.
- Main process (ESM) owns kubeconfigs, Kubernetes clients, discovery, watches,
  logs, exec WebSockets, port forwarding, PTYs, settings.
- Preload is CommonJS (`out/preload/index.cjs`) and exposes a fixed typed API
  (`window.mlens`). It never exposes `ipcRenderer`.
- Renderer is sandboxed (`sandbox: true`, `contextIsolation: true`,
  `nodeIntegration: false`).
- All IPC channels and payloads are declared in `src/shared/ipc.ts` and
  `src/shared/types.ts`; handlers are registered in `src/main/ipc/register.ts`.

**Never** import Electron or Node APIs in renderer feature code. Use `lib/api.ts`
or Zustand stores.

---

## 3. Repository map

```
src/main/
  index.ts                     lifecycle/window/menu
  ipc/register.ts              all ipcMain handlers
  settings/store.ts            JSON settings (0600), defaults, sanitisation
  kubernetes/
    kubeconfig.ts              sources, contexts, terminal kubeconfig export
    http.ts                    authenticated REST via RequestContext (exec auth)
    discovery.ts               /api, /apis, CRDs, printer columns
    session.ts                 ClusterConnection + ResourceCatalog
    cluster-manager.ts         list/get/counts/mutations/pod containers
    resource-watcher.ts        auto-reconnecting watches
    log-streams.ts             streaming logs
    exec-sessions.ts           exec WebSocket + resize
    exec-status.ts             shared exec status/exit-code parsing
    pod-files.ts               Pod file browser: list + streamed downloads via exec
    pod-files-parse.ts         POSIX listing script + parser (pure, unit-tested)
    port-forwards.ts           loopback TCP → Kubernetes port-forward WebSocket
  terminal/pty-manager.ts      local shells via node-pty
src/preload/                   contextBridge API
src/shared/                    domain types + IPC contract (no Node imports)
src/renderer/
  app-shell/                   Freelens shell: TopBar, ClusterTabs, Hotbar, etc.
  features/
    catalog/                   Welcome + cluster catalog + removal/restore
    navigation/                cluster sidebar, counts
    resource-browser/          Radar table, filters, columns, metrics, dialogs
    resource-details/          Radar details content + inner tabs + tray
    editor/                    VS Code-like editor area: panes, tab strips, splits
    port-forward/              start dialog + active forwards panel
    terminal/                  xterm view + dock
    settings/                  settings dialog
  design-system/
    styles/                    tokens.css, theme.css, themes.css, components.css
    components/                small primitives (Button, Badge, ResourceBar, …)
  lib/                         api, format, status, icons, catalog, columns, monaco
  stores/                      catalog-store, session-store
docs/                          agent docs: ui/, decisions, glossary, themes
tests/                         Vitest units + Playwright Electron E2E
```

---

## 4. State rules

`session-store` holds one `ClusterSession` per cluster:

- `selectedNamespaces: string[]` (`[]` = all), selected kind, per-kind search,
  regex, sort, filters, hidden columns, expanded groups, sidebar width;
- `editor { panes, activePaneId, width, minimized, columnSplit, rowSplit }` —
  the VS Code-like editor area (1–4 panes in a 2×2 grid). Each pane keeps
  `tabs`, `active`, inner `tab` and a 25-entry `history`;
- `dock { open, height, tabs, activeTabId }`.

Resource-table sorting has two layers: the session keeps the current per-kind
choice, and every explicit sort is persisted in `settings.tableSorts` keyed by
`<apiVersion>|<kind>`. When a kind is opened for the first time (no saved sort),
the table defaults to **Age descending** — newest resources first. After that the
last explicit sort wins; a saved key that no longer exists for the kind is
ignored.

`catalog-store` holds settings, kubeconfig sources, `allClusters`, visible
`clusters`, health, active cluster, connect/disconnect, hidden clusters, and the
cross-cluster split (`splitClusterId`, `splitRatio`).

Important:

- **One mounted `ClusterWorkspace` per visited cluster**, hidden with CSS when
  inactive. Do not replace this with unmount-on-switch; terminal PTYs, scroll and
  drawer state must survive cluster switching.
- Never return a new array/object from a Zustand selector. Select stable slices
  (e.g. `state.sessions`, then `Object.keys` in render). Derived arrays in a
  selector cause React error #185 (infinite loop).
- **Custom label/annotation columns** live in `settings.customColumns`
  (`id`, `apiVersion`, `kind`, `source`, `key`, optional `name`), so a column
  created for a kind appears in every cluster serving it. They are created from
  **Choose columns → Custom columns** and appended by
  `getColumnsForKind(resource, showNamespace, customColumns)` before Status/Age;
  the filter/sort value is the raw label/annotation, missing values render `–`,
  and Settings → Labels & annotations lists/removes them. Never key them by kind
  alone — `apiVersion` is part of the identity.
- Column widths and column order are **global settings**, keyed by
  `<apiVersion>|<kind>|<column>` and `<apiVersion>|<kind>`, so each kind tab keeps
  its own widths across clusters. The old `<kind>|<column>` key is still read as
  a fallback for widths saved before the split. The catalog's cluster table keeps
  its own resizable widths in `settings.catalogColumnWidths` (keyed by column id;
  every column is draggable, the first drag pins all tracks to pixels so the flex
  Cluster/Kubeconfig columns do not absorb the change, and a double-click resets
  one column). The catalog has no Namespace column; its Version column reads the
  live session first and falls back to `settings.clusterVersions` (written on
  connect), so the last reported Kubernetes version survives a disconnect.
- Group expansion and favorite kinds are settings/session state, never local
  component state that resets on navigation. Toggles also write
  `settings.sidebarExpandedGroups`; a newly opened cluster seeds its session map
  from it, so the last collapsed/expanded arrangement follows you between
  clusters (an existing cluster keeps its own explicit choices).
- Catalog moves and kind order are settings, not local state: a kind or a CRD
  folder can be dragged onto any sidebar group (top-level or a Custom Resources
  API folder) and the same drag/drop works inside **Customize catalog**. Persist
  it in `settings.catalogMoves` as `kind:<apiVersion>|<kind>` / `group:<id>` →
  target group id. The tree has one folder level, so folders only move to
  top-level groups. Kinds inside a folder can be reordered with the ↑/↓ buttons
  in Customize catalog; the order is `settings.catalogKindOrder[groupId]`.
  **Favorites** reorder by dragging one pinned kind onto another; dropping any
  kind onto a favorite pins it before that row.
- The resource header's previous/next open-resource arrows are opt-in
  (`settings.detailResourceNav`, off by default) and live in Settings → Details;
  they switch tabs inside the same pane, never across panes. The status badge
  next to the kind can be hidden with `settings.detailStatusHidden` (shown by
  default); `settings.detailNamespacePlacement` (`top` default / `bottom`) moves
  the namespace badge between the kind row and the resource-name row. The
  right-side icon group is `shrink-0`: when the pane narrows, identity text
  truncates instead, so Close/Minimize/Expand and the kind actions stay
  clickable. Both toggles live in Settings → Details.
- The namespace scope follows the cluster, not the tab: `selectedNamespaces`
  seeds a new session from `settings.lastNamespaces[clusterId]` (persisted on
  every change), so Pods, DaemonSets and every other kind reopen on the same
  namespace after a restart. `recentNamespaces` only feeds the picker's Recent
  section (newest first, max 5).
- Settings → **Resource views** stores `settings.detailSectionPrefs`
  (`{ order, hidden, open }`), `settings.overviewSectionPrefs` (the same shape
  for Overview blocks) and `settings.detailTabPrefs` (hidden tab ids), keyed by
  `apiVersion|kind` with `*` as the fallback. `overviewSectionCatalog` records
  the sections each kind actually rendered (Overview layouts differ), so the
  editor lists the right blocks. Empty defaults preserve the current layout;
  `DetailsTab`/`OverviewTab` apply the order with flex columns and clear the
  active tab to Overview when that tab is hidden.
- **Session selectors are field-level.** Subscribe to
  `state.sessions[clusterId]?.<field>` with a module-level constant as the
  fallback (`?? []` *inside* a selector allocates a new array on every
  notification — React #185), never to the whole session object: a
  keystroke-level write (`updateKindState`) must not re-render the workspace,
  sidebar and drawer. Cluster chrome that only renders status/info (ClusterTabs,
  Hotbar, CatalogPage, TerminalLauncher, SettingsDialog, AppShell) uses
  `useChromeSessions()` — a stable signature subscription with `getState()`
  reads.
- **Polled hooks keep their identity.** A fetch that found unchanged content
  returns the previous Map/array reference (`lib/stable.ts` — `sameMapValues`,
  `sameStringList`): timer ticks must not invalidate `cellContext` and the
  search/filter/sort memos downstream (A13).
- **Visibility is not a data dependency.** The table's auxiliary hooks
  (`useWarningEvents`, `useClaimPods`, `useServiceEndpoints`,
  `useNodePodCounts`, `useResourceMetrics`, `useResourceCounts`) split "load on
  scope/kind change"
  from "poll while active": `refreshSeconds` (0 ↔ base) and `active` only
  start/stop the interval, never refetch. Switching cluster/editor tabs keeps
  the rows and columns as they are; the next visible tick updates them. Do not
  put `active`/`refreshSeconds` back into the load effect — that would refresh
  every table on every tab switch (the same class of bug fixed for YAML).
- **List/watch payloads are bounded in main.** `boundListPayload` shortens
  strings above 4 KiB with an explicit marker before IPC; `resources.get` keeps
  the complete object for Details/YAML/Diff. Never render a multi-megabyte
  value through a cell: `MiddleEllipsis` binary-searches and caps measurement.
- **Closing a cluster tab clears its renderer caches** (`clearClusterCaches` in
  `session-store`: YAML drafts, Pod-file history, access reviews, compare
  selection, status-tooltip inflight), alongside the main-side teardown: the
  per-session `AbortController` aborts discovery and namespace loads, watch
  reconnect timers are cleared, the watcher/log/exec/pod-files/metrics/port-forward
  state stops, and `releaseKubeAgents`, `clearRbacCache` and `clearHelmCache`
  drop pooled sockets and per-cluster main caches. Closing a resource tab
  discards that pane's YAML draft (`discardYamlDraft`).
- **Shell positions are settings.** `settings.hotbarPosition` is `left`
  (default), `right` or `bottom`; `settings.sidebarPosition` is `left` (default)
  or `right`; `settings.clusterTabsPosition` is `top` (default) or `bottom`.
  `settings.hotbarVisible` hides the rail entirely (the eye button in the cluster
  tab strip toggles it). `AppShell` places the hotbar before/after the main row
  or above the status bar, and `ClusterWorkspace` mirrors the resource sidebar
  and its resize handle. The bottom hotbar is a horizontal bar that follows
  `hotbarIconSize`, ignores `hotbarWidth`, has its own height drag
  (`hotbarHeight`, 40–200px) and sits **below** the cluster tab strip when both
  are at the bottom; side rails keep the width drag.

- **Toolbar widths are global.** `settings.tableSearchWidth` (160–640px,
  default 300) and `settings.tableNamespaceWidth` (0 = auto, otherwise
  120–420px) size the search box and namespace scope picker in every cluster.
  The grip sits on their **left** edge (the right end of the right-aligned
  toolbar group is pinned, so the left edge is the one width changes move);
  dragging right narrows, left widens. The width is written to the DOM during
  the drag and committed once on pointerup. Double-click resets to 300 / auto.
  Do not keep these as session state — they are settings, not per-cluster layout.

- **Column truncation is a setting.** Narrowing a resource-table column cuts
  long names, UIDs, images and paths on the right with an ellipsis by default.
  `settings.tableMiddleEllipsis` (Settings → Tables → **Middle truncation**, off
  by default) restores the middle-ellipsis behaviour that keeps both ends.

- **Keyboard shortcuts are settings.** `settings.shortcutOverrides` maps a
  command id (`palette`, `search`, …) to a combo; `SHORTCUTS` is a proxy that
  reads the override at call time, so `matchesShortcut`/`shortcutText` keep
  working without touching every component. `setShortcutOverrides` runs when
  settings load and from the Shortcuts page; an empty combo means unassigned.
  Never hard-code a combo outside `lib/shortcuts.ts`.

- **Search and filtering are precomputed.** The search box has three modes:
  **All fields** (default, its button starts pressed and can be switched off to
  name-only), label keys and annotation keys; choosing a metadata mode leaves
  All fields off, and clicking its button turns it back on.
  All-fields matches name, namespace, UID, labels (`key=value`) and the
  kind-specific extras declared in `lib/resource-search.ts` (Pod node/IP/ports/
  container state, Service selector/ports/IPs, Node addresses/versions, Event
  message/reason, ConfigMap data/binaryData keys, Secret data/stringData keys,
  workload selectors/conditions, …); extras are gated by
  `isBuiltinApiVersion`, so a CRD that reuses a built-in kind name keeps only the
  generic fields. **Kubernetes list/watch items may omit `apiVersion`/`kind`**
  (only `metadata` + the spec/data/status), so the matcher receives the table's
  selected kind from `ResourceBrowser`; never infer the kind from the row for
  these extras. In a metadata mode a term is a key substring,
  `key=value` / `key: value` to narrow the value (`=value` matches any key; an
  empty side matches everything), and a regex without a separator spans the
  whole `key=value` pair (`salt.*gamma`). The regex toggle applies to both
  sides. Everything is read from the already-loaded objects — there is no
  labels/annotations fetch. Column filters still narrow arbitrary cells. The
  term is debounced
  (`useDebouncedValue`), search + Problems + column filters run in one pass, and
  filter popover options are built lazily on open. Never reintroduce per-keystroke
  O(rows×cols) scans (A10–A11, A20).

---

## 5. Kubernetes rules

- One isolated `KubeConfig` per cluster session, with its own context. A cluster
  connect is cancellable: `Cancel` bumps the renderer run token, disposes the
  session and calls `cluster-disconnect`, which aborts the in-flight main-side
  request (`AbortController`). Late replies from a cancelled attempt must be
  ignored, and `kube:cluster-connect` returns `{ ok, info|error }` instead of
  throwing so Electron never prints an "Error occurred in handler" stack.
  `connect` itself awaits only `/version`; the namespace list and discovery load
  after the workspace opens, so the UI never blocks on a large namespace
  inventory or on enumerating every API group. Discovery has two phases:
  `base` (core + built-in/aggregated groups) then `full` (CRD-served groups only);
  the renderer merges base and replaces it with full, so standard kinds paint
  before a 100+ group CRD inventory. Before the first response the renderer and
  main `ResourceCatalog` are seeded with the standard Kubernetes 1.32 built-in
  catalog (`src/shared/default-resources.ts`); base replaces that seed and the
  full phase adds CRDs. Base does not wait for the CRD inventory request (it can
  be tens of megabytes) and classifies built-in groups by `BUILTIN_GROUPS`; full
  awaits the inventory and fetches the CRD-served groups with 16-way fan-out.
  Every served version of a group is listed (preferred first, so a kind served
  in several versions keeps the preferred `apiVersion`); listing only the
  preferred version dropped CRDs that exist solely in v1beta1 (e.g.
  PinataLabelify in `addons.cluster.x-k8s.io`).
  `kubeRequest` sends `Accept-Encoding: gzip` and decompresses responses while
  `settings.kubeGzip` is on (default true; Settings → Data → **Gzip API
  responses**); off sends ordinary uncompressed requests. When on,
  `settings.kubeGzipKinds` has one checkbox per request category
  (`discovery`, `lists`, `details`, `metrics`, `mutations`, all true by
  default) and a call only asks for gzip when its `kind` is enabled. Toggles
  apply to all new REST calls immediately.
- Every REST call goes through `kubeRequest`, which uses
  `RequestContext` + `applySecurityAuthentication` so tokens, client certs,
  basic auth and exec credential plugins work. Credential-plugin calls are
  queued (client-node shares one `ExecAuth` and token cache), so a cold start
  refreshes the token once instead of spawning one `kubectl oidc-login` per
  concurrent request. The plugin is spawned with `KUBERNETES_EXEC_INFO`
  `spec.interactive: false`, like client-go: oidc-login refreshes silently
  instead of opening the browser/device flow and holding the token-cache lock
  (which made even a terminal `kubectl` wait). Every request also has an overall
  deadline (the socket `timeout` only starts when a socket is assigned), a timed
  out plugin is killed, and a GET is retried once after a pooled
  `ECONNRESET`/`EPIPE`.
- Use discovery (`/api`, `/apis`, CRD list); never hard-code a closed list of
  supported kinds. **Kind alone is not an identity**: a CRD can serve `Node`,
  `Service` or `Event` in its own group. Built-in columns, status mappings,
  overview dispatchers and workload actions must be gated by API group
  (`isBuiltinApiVersion` in `lib/status.ts`), never by the bare kind.
- **Requests are governed per API server.** `kubeRequest` runs every REST call
  through `requestGovernorForServer(cluster.server)`: token bucket (60/s, burst
  120), 16 concurrent, FIFO queue, and a 429 `Retry-After` pauses that server's
  queue. Stats go to `app.perfStats` for the performance panel. Do not bypass it
  with a raw `https.request` for list/details/mutations (WebSocket streams are
  outside the governor by design).
- **Polling is a fallback with a contract.** Hidden cluster workspaces and a
  hidden window pause fallback polling; consecutive failures stretch the next
  interval exponentially with jitter (cap 5 minutes) and reset on a manual
  reload. A machine with no network (`navigator.onLine === false`) skips polls
  entirely (`lib/online.ts::pollAllowed`), and the workspace shows a calm
  "No network connection" banner; `online` resumes the poll immediately. A
  details/list GET that answers **404** is terminal for that object: stop
  polling and show "removed" instead of retrying (a deleted Pod must not spam
  `Error occurred in handler`). Watch reconnects also use exponential backoff +
  jitter and reset when a BOOKMARK/live stream arrives. Never poll while the
  watch is live.
- Lists accept namespace scope; multi-namespace views fetch each scope and merge
  by UID. Watches are per scope and reconnect from the last resourceVersion.
  Client-side search and column filters cover the whole inventory: typing in the
  search box (or activating a filter) calls `useResourceList.loadAll()`, which
  follows every continue token (cap 20 pages) silently and reports progress in
  the footer. Don't "optimize" it back to the first page only.
- Counts use `limit=1` + `remainingItemCount`. The Nodes table's pods-per-node
  numbers come from `resources.nodePodCounts`: main lists Pods, aggregates
  `spec.nodeName` and returns one small map (30 s cache, shared with the
  overview). Never list the Pod inventory in the renderer just to count per node.
  The default
  **`catalogCountsMode: "active"`** counts only the **resource page currently
  open** in the browser, plus **Nodes** and **CRD definitions**; never for
  expanded/collapsed sidebar groups, favorites or search results.
  **`"none"`** disables counts (and clears the cached map), **`"all"`** counts
  every listable kind except synthetic Helm releases and Pod/NodeMetrics.
  Settings → Catalog exposes the three choices. Group headers always show the
  number of **kinds** (announced as such); the tooltip adds the resource total
  when every listable kind in the group has been counted. Poll at ≥120s.
- Metrics (`metrics.k8s.io`) are optional. Missing metrics must render `–`, never
  zero or invented values. Table metrics are fetched only when CPU/Memory columns
  are visible, at ≥60s. The Metrics tab's mini charts read
  `MetricsHistoryStore` in main (30s samples, 120 per series, collected only
  while a Metrics tab is in use); never draw a straight line across a collection
  gap and never claim a longer history than the buffer holds. The Cluster
  overview reuses the same store through `kube:metrics-cluster-history`: node
  samples are summed per timestamp into CPU/memory charts with 15m/1h ranges
  (`useClusterUsage`), the x axis is anchored to the selected range (`now-range
  … now`, a short series sits on the right instead of stretching), and a missing
  metrics API renders an explicit "unavailable" note instead of a zero line.
  `MetricsChart` follows Radar's chart anatomy (left value axis, three time
  labels under the plot from `formatTimeOfDay`, no "span / now" caption); the
  Metrics tab uses larger cards (120px, 68px per container) with the current
  value in the card header.
- Watches are the primary update path; polling is the fallback (Helm, watch
  errors, details/counts). `settings.liveWatch` (default on) controls watch
  streams: off means poll at `refreshIntervalSeconds` instead. The Wifi/WifiOff
  button beside the freshness label and Settings → Data → Live watches toggle it.
  `settings.reduceApiLoad` is separate and only stretches intervals — fallback
  polls to 300s, the details drawer to 60s and events/counts/warnings to ≥120s —
  without changing the watch choice. The leaf button and Settings → Data toggle
  it; default is off.
- Mutations: delete asks for confirmation; force modes additionally require the
  acknowledgement checkbox. **Force delete** (grace period 0) is offered for
  Pods that are not terminating and not finished; **Force finalize** patches
  `metadata.finalizers` to `[]` for any terminating object that still has
  finalizers (the pending deletion then completes). Generic resources show only
  Delete until they are terminating — the same model as Freelens. Scale = merge
  patch of
  `spec.replicas`;
  restart patches `spec.template.metadata.annotations`; pause/resume patches
  `spec.paused` (Deployments); suspend/resume patches `spec.suspend` (Jobs and
  CronJobs); YAML apply supports multi-doc/List and does dry-run before apply.
  The dock's **Apply** creates missing objects or replaces an existing
  kind/name (PUT) after the server-side check. `createOnly: true` is reserved
  for internal one-off creates (the Node debug pod, the manual Job from a
  CronJob).
  Manual scaling is refused when an HPA owns the replica count (checked lazily on
  pressing Scale, not in the background).
- Pod exec takes an **argv array**, never a single command line: the dialog's
  field is parsed by `lib/command-line.ts` (`splitCommandLine`) so
  `sh -c "clear; (bash || ash || sh)"` runs exactly as in kubectl/Freelens.
  The container picker lists app, init and **ephemeral** containers (the latter
  from `spec.ephemeralContainers`/`status.ephemeralContainerStatuses`, marked
  `(ephemeral)`); init/ephemeral containers do not feed the port-forward picker.
  The default command probes bash → ash → sh with `command -v` (no missing-shell
  noise) and execs the first one. Report the process exit code from
  the status frame's `details.causes[reason=ExitCode]` (not `status.code`, which
  is the API error code and usually absent); a missing shell shows a hint, not
  a bare OCI error.
- **Pod files** (Pod tab **Files**) uses `pods/exec` with `tty: false`: a POSIX
  `sh` loop lists `type · isDirectory · base64(name) · size|mtime|mode ·
  base64(link target)`, single files stream through `cat`, folders through
  `tar -ch` (symlinks dereferenced) and are gzipped in main. Never shell out to
  kubectl. Status/exit parsing is shared with exec in `exec-status.ts`. A
  download writes to a temp file and replaces the chosen path only after the
  stream succeeds; the save target is the native dialog only (the renderer
  cannot name a local path; `MLENS_POD_FILES_TEST_DIR` bypasses the dialog for
  CDP smoke runs). Until the Monaco viewer gains write-back it is read-only: a
  preview runs `head -c` for at most 2 MiB + 1 and treats a NUL byte in the
  first 8 KiB as binary, so a multi-GB log never crosses the exec socket. The
  picker lists app containers only: init containers are
  excluded because `pods/exec` cannot open a terminated init container (a
  kubelet 500 is explained if one is reached another way). Browsing needs
  `/bin/sh`, `base64`, `stat` and, for folders,
  `tar` in the container — distroless/scratch images are refused with an
  explanation, exactly like `kubectl cp`. Paths are positional shell arguments
  and normalized in main; filenames are never interpolated into a command.
- **Debug pod** (Pod action strip → Debug) is a `kubectl debug` equivalent
  without the binary: main appends an ephemeral container through
  `PUT /api/v1/namespaces/<ns>/pods/<name>/ephemeralcontainers`, waits up to
  90s for `state.running`, then the renderer opens `sh` in the dock. The dialog
  offers the debug image (default `busybox:1.36`) and an optional
  `targetContainerName`; the warning says the container cannot be removed from
  the Pod. Never shell out to kubectl for this.
- **My permissions** (Settings → My permissions) posts a
  `SelfSubjectRulesReview` for the current kubeconfig identity and one
  namespace (`kube:rbac-self-rules` in `cluster-manager.selfSubjectRules`).
  Render resource and non-resource rules with verb/resource/group/name badges;
  an `incomplete` review and any `*` verb/resource/group get an explicit warning.
  It is independent of the ServiceAccount/Role reverse-lookup sections.
- Port forwarding is implemented over the Kubernetes WebSocket protocol. The
  server sends the 2-byte little-endian port handshake on channels 0 and 1; the
  client strips it and does not send a port prefix. Do not replace this with a
  shell-out to kubectl. Starting a forward opens `http://127.0.0.1:<port>` in
  the system browser when `settings.portForwardOpenBrowser` is on (default);
  the start dialog exposes the checkbox. The dialog defaults the local port to
  a random free port (`portForward.suggest`, reroll with the shuffle button;
  `0` still lets main pick one) and, when the pod declares more than one
  container port, offers them in a `container · name · port/protocol` picker.
  A **Service** target (`service/...`) keeps the loopback listener alive and
  re-resolves a ready EndpointSlice/selector pod on every new connection, so a
  rolling update only drops in-flight sockets; the panel shows the current pod.
- **Shell path** in Settings → Terminal is checked through `app:shell-path`
  (`fs.access(X_OK)` or a PATH lookup) and reports `Found: <path>` /
  `Not found on PATH` in the field hint.
- Terminal shells get a generated, context-pinned kubeconfig (0600) via
  `KUBECONFIG`; never modify the user's kubeconfig. Generated terminal
  kubeconfigs and the `mlens-helm-*`/`mlens-pod-files-*` temp dirs are removed on
  quit (stale leftovers older than an hour are swept), and credential-plugin
  children are killed. Kubeconfig sources, including pasted
  `userData/kubeconfigs/imported-*.yaml`, are never swept.
- Kubeconfig import accepts **any file** (the picker defaults to *All files*,
  no extension is trusted): the file is parsed and must declare at least one
  context. Invalid files are reported individually while valid selections are
  still added. Pasted YAML follows the same validation.
- Settings → Kubeconfig sources also accepts **sync folders** (`settings.kubeconfigSyncPaths`):
  each directory/file is scanned (depth 4, hidden/node_modules skipped) for valid
  kubeconfigs, watched for changes and polled every 30s. The first scan runs
  after the window is shown, and a parse result is cached by path + mtime + size,
  so a rescan only re-parses files that changed. Files added by the
  scanner are tracked in `settings.kubeconfigSyncManaged`; only those are
  removed when they disappear — paths added by the user are never touched.
- Outbound proxy: Settings → Proxy (`proxyMode` direct/manual/system) plus
  per-cluster overrides in the catalog's cluster menu (`clusterProxies`). Manual
  URLs accept `http(s)://` and `socks5://`, with Basic credentials built from
  the username/password fields; `system` resolves the OS PAC. The proxy and
  `allowUntrustedCAs` are applied to the isolated KubeConfig in main, so REST,
  logs, exec/attach and port-forwarding all use the same agent. Reconnect a
  cluster after changing its proxy.
- Chart upgrade/reinstall uses an **optional** Helm CLI (`settings.helmPath`,
  empty = `helm` on PATH; `settings.helmServerSide` passes `--server-side`).
  `helm upgrade --install` receives a context-pinned kubeconfig (proxy/TLS
  included) and the values from the release dialog. If Helm is missing the
  action explains where to set it; release reading/rollback still needs no CLI.
- On every start, existing files listed in the `KUBECONFIG` environment variable
  are merged into `settings.kubeconfigPaths` (deduplicated), so an env-provided
  kubeconfig shows up in the catalog even when settings.json already existed.

---

## 6. UI rules

`docs/DESIGN_SPEC.md` explains the visual language; this section is the contract an
agent must not break. The detailed, per-surface rules live in `docs/ui/`:

| Surface | Document |
|---|---|
| Tokens, typography/scale, status language, copy actions | `docs/ui/foundation.md` |
| Resource table, toolbar, columns, selection, bulk actions, diff | `docs/ui/table.md` |
| Details pane, per-kind Overview, logs, YAML, Files, Events, Related, Map | `docs/ui/details.md` |
| Shell: cluster tabs, editor panes, hotbar, dock, settings, motion | `docs/ui/shell.md` |

Non-negotiables:

- Follow Radar tokens: `bg-theme-base/surface/sidebar/elevated`, text tokens,
  `border-theme-border`, status classes, `.badge`, `.card-inner`, `.dialog`.
  Never raw Tailwind gray/blue for themed surfaces.
- Typography: 16px rem anchor, body/table 14px, `--type-meta` 11px,
  `--type-label` 12px. Never add `calc(9px…)`/`calc(10px…)` one-offs; every size
  scales through `--font-scale`. Use `text-[length:var(--type-*)]` (not a raw
  `calc(px*var(--font-scale))`) so the type ramp has one source of truth.
- Two font axes only: `--font-sans` (`uiFontFamily`) and `--font-mono`
  (`editorFontFamily`, which also drives Monaco). IP addresses are **not**
  identifiers and use the UI font; UIDs, images, ports and paths stay mono.
  `lib/font-size.ts` makes the catalog, resource sidebar, browser toolbar and
  details content read at the table's size.
- Long identifiers (names, UIDs, paths, digests) use `MiddleEllipsis`; keyboard
  focus uses `.focus-ring` / `.focus-ring-inset`; every Copy goes through
  `lib/clipboard.ts`.
- **Buttons and icons**: `Button` covers open-menu look (`menuOpen` / Menu's
  anchor), loading dots (`loading`) and typed icon-only buttons (an accessible
  name is required by the type). Use `.shell-icon-button`/`Button` instead of
  ad-hoc icon buttons. Outline icons share one stroke (`--icon-stroke` via
  `svg.lucide`); status glyphs keep their inline thicker stroke. Keycaps invert
  on light themes.
- Keyboard hints are OS-aware: every combo lives in `src/renderer/lib/shortcuts.ts`
  (`SHORTCUTS`, `GO_TO`), rendered by `shortcutText`/`shortcutTokens` (⌘⇧B on
  macOS, Ctrl+Shift+B on Windows/Linux) and matched by `matchesShortcut`
  (`Mod` = ⌘ on macOS, Ctrl elsewhere; extra modifiers do not fire). Never
  hard-code `⌘` in a component, and keep terminal copy as ⌘C on macOS and
  Ctrl+Shift+C elsewhere so Ctrl+C stays the interrupt key.
- Status is semantic tone only (`success/warning/error/info/neutral`) from
  `resourceStatus` + `--status-*` tokens. Never invent status strings or colours.
  Graduated risk (TLS expiry, policy-style findings) uses the `Severity`
  vocabulary (`critical/high/medium/low/info/unknown`) in `lib/status.ts`,
  which composes those same tones — red → orange → amber; it adds no colours.
  Status surfaces that need the status-circle look use the shared `StatusPill`
  (badge + solid tone circle with a glyph), not per-component hand-rolling.
- The resource table is virtualized with a memoized `TableRow`; layout values and
  row callbacks must stay stable, and sidebar/column drags commit once on
  `pointerup` (no store write per pointermove).
- Details live in the editor area (resizable column, never a modal or a window).
  `settings.layoutStyle` defaults to **classic**: the open resource tabs live in
  one strip above the table toolbar, starting after the catalog sidebar (it keeps
  its height with no tabs, stays while details are minimized, changes resources
  without animation and has a close-all **×**). **classic-down** keeps that same
  strip but places it below the resource table, above the dock.
  **modern** keeps per-pane tab strips, the bottom restore tray and the
  drawer/fold animation. Tabs hide themselves when they
  have nothing to show; never fake content.
- **Large multi-document YAML diffs render progressively**: above two documents
  and 80 KB the diff dialog shows a document list, mounts Monaco only for the
  selected document, and offers **Full diff**. Small manifests keep the full
  diff. Do not mount one Monaco per document.
- **Motion contract**: `--duration-hover` is 100ms linear; panels/menus/toasts
  enter over `--duration-enter` (200ms) and leave over `--duration-exit`
  (100ms) with `--ease-out-cubic`. Use transitions + `@starting-style` for
  overlays (Modal/Menu/Tooltip/Toast) instead of keyframes, and animate only
  opacity/transform. Every transition/animation belongs inside a
  `prefers-reduced-motion` guard. Resizes are not animated while dragging.
- **App-level accessibility** (Settings → **Accessibility**) rides data
  attributes on `<html>`: `data-motion="reduced"` (mirrors the media query
  regardless of the OS), `data-large-targets="on"`, `data-underline-links="on"`
  and `data-contrast="high"`. Chrome targets grow but table rows keep their
  density so virtualization measurements do not change. The flags live in
  `AppSettings` (defaults + sanitizer) and are applied in `AppShell`; the CSS
  lives at the end of `components.css`. A new animation or link style must keep
  working with these flags on.
- **Off-screen work**: `content-visibility: auto` + `contain-intrinsic-size`
  (`.cv-auto`) for Details sections and progressive documents; clear it while a
  menu is expanded. Heavy surfaces (Logs stream, Metrics history, Pod files)
  mount behind `useInView` (IntersectionObserver) so hidden workspaces/dock tabs
  do not open sockets or fetch until visible. `once` latches a running stream.
- **Performance panel**: when Settings → Data → CPU/RAM is on, clicking the
  status-bar CPU/RAM opens `PerformanceDialog`. Renderer hot paths record User
  Timing through `lib/perf.ts` (`list.fetch`, `table.filter`), bounded to 400
  samples; the panel also shows main-process governor counters. Keep new
  instrumentation behind `startPerf`/`endPerf`, never per-keystroke work.

- No huge components. Split table/controls/filters/dialogs/renderers.
- No dead buttons. If not implemented, label it explicitly.

---

## 7. Themes and design system

- Radar (default light/dark) — `styles/tokens.css` + `theme.css`.
- Dracula — `styles/themes.css` (`.theme-dracula`), terminal palette in
  `TerminalView.tsx`.
- Freelens — `.theme-freelens`, teal accent, Freelens terminal palette.
- Proton — `.theme-proton`, slate/blue palette.
- Synthwave '84, Dark Islands, GitHub, GitHub Light, White, Night Owl, Material,
  One Dark Pro, One Dark, Catppuccin (Mocha), Jellybeans, **Ayu**, **Ayu
  Mirage**, **Graphite**, **Solarized**, **High Contrast**, Adwaita, Copilot,
  Min,
  Aura, Slack Aubergine, Bluloco Dark, Om Theme, Vim, **T Theme**,
  **T Black**, **TG Theme**, **TG Black**, **M Theme** and **M Black** —
  `.theme-*` blocks
  in `styles/themes.css`, each with its own `mlens-*` Monaco theme and terminal
  ANSI palette. Every theme except Radar, **GitHub Light**, **White**,
  **T Theme**, **TG Theme** and **M Theme** forces
  dark mode; those five force light. YAML, terminals and logs can override the
  app theme independently through `settings.yamlThemeOverride`,
  `terminalThemeOverride` and `logThemeOverride` (empty = app theme): Monaco
  resolves `mlens-<theme>`, the terminal uses that theme's ANSI palette, and the
  log surface carries `.theme-<name>` (+ `.dark` for dark themes). Theme
  selectors are `.theme-*` (not `html.theme-*`) so a subtree can use another
  theme. The Default (`radar`) override follows the shell's light/dark mode.
- Fonts: UI family is `settings.uiFontFamily` and accepts any listed family
  (DM Sans, Ubuntu, Noto Sans, Noto Serif, DejaVu Sans, Liberation Sans,
  FreeSans, **Atkinson Hyperlegible**, Tinos, System UI and every mono family — DM Mono, Ubuntu Mono, Noto
  Sans Mono, DejaVu Sans Mono, Liberation Mono, FreeMono, JetBrains Mono, Fira
  Code, Source Code Pro, Menlo, Monaco, SF Mono); it is applied as an inline
  `--font-sans` override in `AppShell`.
  Ubuntu, Ubuntu Mono and Atkinson Hyperlegible are bundled WOFF2 subsets under
  `design-system/fonts/` (`fonts.css`); Atkinson is Latin/Latin-Ext only, so
  Cyrillic text falls back to DM Sans. Noto, DejaVu, Liberation and FreeSans
  resolve to the open-source families shipped with Ubuntu 24 and fall back
  cleanly elsewhere. Terminal and editor families are listed in `lib/fonts.ts`
  (`TERMINAL_FONTS`): DM Mono, Ubuntu Mono, Noto Sans Mono, DejaVu Sans Mono,
  Liberation Mono, FreeMono, **JetBrains Mono**, **Fira Code**,
  **Source Code Pro**, then installed Menlo/Monaco/SF Mono. `editorFontFamily`
  is the single mono choice for Monaco **and** CSS `font-mono` values (ports,
  UIDs, image references, paths). **IP addresses are not identifiers**: Pod IP,
  Host IP, Cluster/External IP, load-balancer ingress and Node `Addresses`
  render in the UI font in the details pane (table cells keep their mono
  column). `AppShell` writes `--font-mono` from it, and a
  `html .font-mono { font-family: var(--font-mono) }` override defeats Tailwind
  `@theme inline` baking the default DM Mono literal into the utility. Terminal
  text keeps `terminalFontFamily`. `monoFontStack()` is shared by the editor,
  terminal and UI override. The three OFL fonts are bundled WOFF2 subsets
  (latin / latin-ext / cyrillic, 400+700) and every value must be validated in
  `settings/sanitize.ts` (`MONO_FONT_FAMILIES`, `UI_FONT_FAMILIES`). Any new
  theme must add a CSS block, a Monaco theme and a
  terminal palette, and must pass the all-theme AA contrast matrix in
  `tests/e2e/local.spec.ts` (primary text, secondary, tertiary and status text
  on surface/base/elevated, plus `.btn-brand`). `--brand-contrast` is
  `light-dark(white, #0c0f13)` at the root: bright dark-theme accents take dark
  text, deep light-theme accents take white. A forced-light theme with a bright
  accent (tg-theme) must override it.
- Settings → **Appearance** is a theme gallery, not a compact grid: preview
  cards use the theme's own surfaces/accent, search filters names, and a
  Light/Dark/Custom badge names the variant. `settings.customTheme` selects a
  user theme file; `settings.accentColor` overrides the brand (empty = theme)
  and is layered after the theme in `AppShell`. `--accent-text` is derived from
  the picked colour against the current theme surfaces (AA 4.5:1, blended toward
  the body text), so a black-on-dark or white-on-light custom accent cannot hide
  active labels and links; `--brand-contrast` still flips black/white for filled
  brand controls. User themes are
  `mlens.app/v1` YAML/JSON files in `<userData>/themes`, watched by
  `src/main/theme/store.ts`; `src/main/theme/parse.ts` validates them (hex
  colors, color-token allowlist, at least one variant). Import/export live in
  the gallery; an invalid or removed file falls back to the built-in theme.
  The format and folder are documented in `docs/themes.md` and
  `schemas/mlens-theme-v1.schema.json`. Never let a theme set fonts, spacing,
  radii or shell geometry.
- Pod logs have their own `settings.logFontSize` (11–18px) on top of the global
  font scale; the virtualizer remeasures rows when it changes. `Tooltip` flips
  and clamps to the viewport and uses 12px text, so table/action tooltips near
  an edge stay readable.
- UI language is `settings.language` (`en` default, `ru`; Settings → Appearance
  → **Language**). `lib/i18n.ts` holds a tiny language store plus `tr()`/`useT()`
  and the source-keyed Russian dictionary lives in `lib/i18n-ru.ts` (missing
  keys fall back to English). `Field`, `ChoiceCards` and `Tooltip` translate
  known strings automatically; static `title`/`aria-label`/`placeholder` and
  settings text use `tr()`. Translate UI chrome, settings, tooltips and dialogs
  only — never Kubernetes object names, fields, statuses, kind labels or data.
  `AppShell` syncs the store from settings and sets `<html lang>`.

---

## 8. Commands, tests and profiling

```bash
pnpm install         # postinstall heals node-pty +x and missing Electron runtime
pnpm typecheck       # tsc main+preload+shared and renderer
pnpm build           # typecheck + production build into out/
pnpm test:unit     # Vitest pure utility tests
pnpm test:e2e      # Playwright Electron (local + cluster when configured)
pnpm test:e2e:local
pnpm test:cluster:up # minikube (Docker) + fixtures + tests/.tmp/kubeconfig
pnpm test:cluster:down
make test-unit       # Vitest
make test-e2e        # Playwright (cluster when tests/.tmp/kubeconfig exists)
make test-all        # unit + E2E
make coverage        # Vitest + main-process V8 -> coverage/lcov.info + coverage/unit/lcov.info
make sonar           # coverage + sonar-scanner, if installed
pnpm dev             # electron-vite dev server + Electron window (HMR)
pnpm start           # runs the already built out/ via electron-vite preview
pnpm dist:mac        # DMG + zip
pnpm dist:win        # NSIS
pnpm dist:linux      # AppImage + deb
```

There is **no complete unit/e2e suite** in this repository. A Playwright/Vitest
suite under `tests/` covers the critical API path against a real minikube
cluster and pure utility units; it does not cover every UI gesture. Full recipe,
reports and coverage: `tests/README.md`. Do not invent a different `test`
command.

Which checks to run:

| Change | Required |
|---|---|
| Any source change | `pnpm typecheck` |
| Before declaring work done | `pnpm build` (reruns typecheck) |
| Kubernetes, IPC, sessions, terminal, logs, settings or shell | `pnpm test:unit` + `pnpm test:e2e`. The cluster suite needs `MLENS_TEST_KUBECONFIG`; `tests/e2e/local.spec.ts` runs without it |
| UI-only gesture the harness does not cover | manual smoke from `docs/PROJECT_CONTEXT.md` §9 |
| Before reporting done | walk `docs/quality-gates.md` (P0 blocks, P1 fixed or listed) |
| Markdown or changelog only | nothing |

The CDP probes below are real commands: when markup changes, update the
selector in the probe (for example the catalog cluster name uses
`text-[calc(14px…)]`).

### Packaging notes

- **Linux artifacts can only be built on Linux.** node-pty is a native addon:
  `pnpm install` compiles it for the host, and upstream prebuilds exist only for
  macOS/Windows. `scripts/after-pack.cjs` fails the build with an explanation
  when the packaged node-pty binary does not match the target OS/arch (the usual
  cause: `pnpm dist:linux` on macOS). Use a Linux host or
  `docker run --rm -v "$PWD":/project -w /project electronuserland/builder:22 bash -c "pnpm install && pnpm dist:linux"`.
- `scripts/before-pack.cjs` stages a locally compiled Linux node-pty into
  `prebuilds/linux-<arch>/` because `node-pty/build` is excluded from the
  package; keep both hooks wired in `electron-builder.yml`.
- The deb target requires `homepage` in `package.json`; `desktopName` there plus
  `linux.syncDesktopName: true` keep the `.desktop` file, `StartupWMClass` and
  Electron's app_id aligned.
- **Windows artifacts are built on Windows** (`pnpm dist:win`), which produces
  x64 and arm64 NSIS installers from the prebuilds node-pty ships for both. The
  afterPack guard reads the PE COFF `Machine` field, so a PE binary is classified
  as `win32-x64` / `win32-arm64` instead of a nameless `win32-pe`.
- **GitLab CI** (`.gitlab-ci.yml`): Linux and Windows installers build in Docker
  on `dind-vm` with `electronuserland/builder:22` / `builder:wine`; macOS stays a
  native `macos` job because DMG/.app packaging needs macOS tools. Pipelines are
  created only by **Run pipeline** in the web UI (push/MR/tag pushes are ignored):
  a branch ref builds artifacts, a semver tag also publishes to Nexus and creates
  the GitLab release. Fill in the runner tags and `NEXUS_USER`/`NEXUS_PASSWORD`
  project variables before the first release run.
- **Icons come from `build/icon.svg`** through `pnpm icons`
  (`scripts/build-icons.mjs`, rasterised by Chromium's canvas): `build/icon.png`
  (1024, transparent corners — the Windows `.ico` and macOS `.icns` source) and
  the size-named `build/icons/<size>x<size>.png` set. Linux does not derive a
  set from a single PNG — the converter returns the file as-is — so the deb
  installs `build/icons` into the matching `hicolor/<size>x<size>/apps/mlens.png`
  directories. `electron-builder.yml` names the icon for all three platforms;
  without `linux.icon` the deb ships no icon at all and the `.desktop` file's
  `Icon=mlens` points at nothing.

### macOS notes (the primary dev platform)

- Use Node 22+ and pnpm. If Electron fails with `Error: Electron uninstall`, run
  `node node_modules/electron/install.js` (online) or `pnpm install`.
- `pnpm dev` tests the live source with HMR. `pnpm start` tests the **built**
  `out/`; run `pnpm build` first. If a fix seems missing, check you are not
  looking at a stale dev or preview window.
- To run the built app with DevTools/CDP (profiling):
  `./node_modules/.bin/electron --remote-debugging-port=9222 .`
- Stop a dev session with `Ctrl+C`; stale Electron:
  `pgrep -fal "helmcharts/mlens/node_modules.*Electron"`, then kill the parent
  `Electron .` PID.
- If pods terminals print `posix_spawnp failed`, the node-pty spawn-helper lost
  its executable bit; `pnpm install` / `scripts/postinstall.cjs` repairs it.
- Windows: use PowerShell; paths differ, but `pnpm typecheck` / `pnpm build` are
  identical. Do not use macOS-only `Electron.app` paths in code or scripts.

### Profiling and poking logic

For the real renderer, launch the built app with remote debugging and poke it
through the helper:

```bash
pnpm build
pnpm debug:app                                   # electron --remote-debugging-port=9222 .
pnpm debug:cdp "window.mlens.app.metrics()"      # or --list / --file <path>
```

`window.mlens` exposes clusters/resources/logs/exec/terminal/settings/app;
Zustand stores are module-scoped, so UI flows are reproduced through DOM clicks
or React DevTools in `pnpm dev`. The app is **single-instance**: if mLens is
already open, `pnpm debug:app` only focuses it and exits without opening the
port — quit it first or pass `--user-data-dir=/tmp/mlens-debug`. Full recipe:
`docs/PROJECT_CONTEXT.md` §10.

Use `window.mlens.app.metrics()` (aggregate CPU/RAM), `performance.memory` (JS
heap) and DOM counts over CDP. Record a baseline (idle, table, details, logs)
before changing a hot path and repeat the same scenario afterwards. Never claim a
performance win without a before/after measurement; close the profiled window
when done.

### UI smoke test without a real cluster (used for connect/table/Exec checks)

The repository has no unit/e2e suite, so UI changes are exercised against a
throw-away profile and CDP. This is the exact recipe used for the connect-cancel,
table-font/poll and Exec-dialog work:

```bash
pnpm build
./node_modules/.bin/electron --remote-debugging-port=9222 \
  --user-data-dir=/tmp/mlens-smoke . &
pnpm debug:cdp --list
```

Run the fake API in another terminal (plain HTTP, no certificates, no real
cluster):

```bash
pnpm smoke:fake-kube            # http://127.0.0.1:18443
# add -- --slow-discovery 3000 to test the "workspace opens before discovery" path
```

The fake server also accepts `/api/v1/namespaces/<ns>/pods/<pod>/exec` over
WebSocket and runs the requested command on the host (loopback only), which is
what exercises the Pod **Files** tab. For downloads, start the app with
`MLENS_POD_FILES_TEST_DIR=<dir>` so main saves there instead of opening a native
save dialog CDP cannot drive.

Import this kubeconfig through **Catalog → Paste kubeconfig** (or
`window.mlens.clusters.addKubeconfigContent(...)` via `pnpm debug:cdp`):

```yaml
apiVersion: v1
kind: Config
clusters:
  - name: fake
    cluster:
      server: "http://127.0.0.1:18443"
      insecure-skip-tls-verify: true
contexts:
  - name: fake
    context: { cluster: fake, user: fake, namespace: default }
current-context: fake
users:
  - name: fake
    user: { token: fake }
```

Reload the renderer, click the `fake` cluster, expand **Workloads**, open **Pods**.
Useful probes (all are real commands that were run):

```bash
# reload after importing a kubeconfig
pnpm debug:cdp "location.reload()"

# click a catalog row by its visible name
pnpm debug:cdp "(()=>{const el=[...document.querySelectorAll('div')].find(e=>e.textContent.toLowerCase().includes('fake') && e.className.includes('truncate text-[calc(14px')); el?.closest('.cursor-pointer')?.click(); return Boolean(el);})()"

# expand the Workloads sidebar group and open Pods
pnpm debug:cdp "(()=>{const b=[...document.querySelectorAll('aside button')].find(b=>/workloads/i.test(b.textContent)); b?.click(); return Boolean(b);})()"
pnpm debug:cdp "(()=>{const b=[...document.querySelectorAll('aside button')].find(b=>b.textContent.trim()==='Pods'); b?.click(); return Boolean(b);})()"

# table controls: 1 table, filter chips off, select-all only in the header
pnpm debug:cdp "JSON.stringify({tables:document.querySelectorAll('[data-resource-table]').length,aa:[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()==='Aa').length,chips:[...document.querySelectorAll('button')].filter(b=>b.title.startsWith('Filter by')&&b.className.includes('h-8')).length,headerAll:[...document.querySelectorAll('[data-resource-table] input[type=checkbox]')].filter(i=>i.title.includes('Select all')).length})"

# freshness age before/after a manual Reload data click
pnpm debug:cdp "document.querySelector('[data-resource-table]')?.parentElement?.parentElement?.parentElement?.innerText.match(/\\d+s ago/)?.[0]"
pnpm debug:cdp "(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.title.startsWith('Reload data')); b?.click(); return Boolean(b);})()"
```

For the unreachable-cluster path use a kubeconfig whose `server` is
`https://10.255.255.1:6443` and `insecure-skip-tls-verify: true`. Click the row,
wait for **Connecting**, press **Cancel**, then wait >15s: the catalog must be
visible, `0 open` tabs, no `Cannot connect` screen, no toast and no
`Error occurred in handler` in the electron stdout. The same cluster without
Cancel must show the error window with **Copy error** and **Retry connection**.

For the Exec dialog, open a Pod row → **Exec**, then verify:
`kubectl --context=fake -n default exec web-1 -c app --` is shown and
**Copy kubectl** copies it. The fake API's `ns/default/pods/<name>` endpoint is
what `pods.containers()` reads.

Always quit the CDP window and the fake server afterwards, and delete the
throw-away `--user-data-dir`; never point smoke tests at the user's real profile.

---

## 9. Known pitfalls (read before debugging)

1. **Electron main ESM**: use `import electron from "electron"` and destructure.
   Static named imports of main APIs can fail at link time and exit silently.
2. **Preload must stay CJS** (`out/preload/index.cjs`) because the renderer is
   sandboxed.
3. **node-pty spawn-helper** must be executable. `scripts/postinstall.cjs` handles
   skipped install scripts; if terminals print `posix_spawnp failed`, chmod the
   prebuild helper.
4. **pnpm v12** blocks install scripts; `pnpm-workspace.yaml` allowBuilds lists
   electron/node-pty, and excludes Electron 45.3.3 from minimum release age.
   Electron's runtime download *is* that install script: without
   `node_modules/electron/dist` + `path.txt`, `pnpm dev` dies with
   `Error: Electron uninstall`. The root postinstall (`scripts/postinstall.cjs`)
   now self-heals this on every `pnpm install` by running
   `node node_modules/electron/install.js`. It can still bite when
   `ELECTRON_SKIP_BINARY_DOWNLOAD` is set (the heal is skipped) or when the
   download fails — the postinstall then exits 1 with instructions. Manual cure
   unchanged: run `node node_modules/electron/install.js` once online, or re-run
   `pnpm install`; see README → Electron runtime.
5. **Zustand selectors returning new arrays** cause infinite loops (React #185).
6. **Hidden cluster workspaces** keep watches and mounted terminals; polling is
   disabled for inactive workspaces. Do not "optimize" by unmounting them.
7. **Port-forward protocol**: server sends the port handshake; client must not
   send it. Empty replies usually mean an extra prefix was sent.
8. **CSP** restricts workers to self/blob (Monaco) and connections to localhost.
9. **Metrics API** may be absent/forbidden; never substitute values.
10. **Catalog removal** is non-destructive (`settings.hiddenClusters`); never
    delete or rewrite the user's kubeconfig.
11. **Exec plugins need their binary on PATH.** A kubeconfig with
    `exec.command` (`kubectl oidc-login`, `aws`, `gke-gcloud-auth-plugin`, …) is
    spawned by `@kubernetes/client-node` inheriting main's env, and a GUI launch
    only gets launchd's minimal PATH — that was the `spawn kubectl ENOENT` bug.
    `src/main/path.ts` rebuilds `process.env.PATH` from four layers: the
    explicit `settings.customPath` (Settings → PATH), the login shell's PATH,
    the inherited PATH plus `/etc/paths`/`/etc/paths.d`, and standard prefixes
    (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.krew/bin`,
    `~/go/bin`, `~/.bun/bin`, macOS Cryptex dirs, `/pkg/env/global/bin`).
    Ubuntu/Debian also gets `/etc/environment`, `/usr/games`,
    `/usr/local/games`, `/snap/bin`, `/opt/kubernetes/bin`, Linuxbrew, Flatpak
    exports, Google Cloud SDK, WSL, asdf/mise/volta/cargo and Nix prefixes. The
    custom value wins and is normalized (`~`, `$HOME`, one per line or colon
    separated). Settings updates rebuild PATH immediately for new terminals,
    connections and exec plugins; running processes keep their env. A missing
    kubectl plugin shows as `unknown command "oidc_login" for "kubectl"` rather
    than ENOENT; `errorText` turns it into an install/PATH hint. Do not "fix"
    such errors by bundling kubectl: extend `augmentProcessPath` or surface the
    hint instead. Never rewrite the user's kubeconfig exec args. Freelens syncs
    the login-shell environment; mLens keeps that and adds the explicit PATH
    override for GUI launches that never see a terminal.
12. **TS quirk: a direct `.constructor === Foo` check on a cast object can
    collapse its type to `never`** (aliased-condition narrowing kicks in when
    the result is stored in a const and tested later). Compare through a local
    first: `const ctor = candidate.constructor; if (ctor === http.Agent) …` —
    see `reuseAgent` in `src/main/kubernetes/http.ts`.

---

## 10. Definition of done

**Review gates — the definitions and required evidence are in
`docs/quality-gates.md`.** Walk them before reporting done:

- **P0 (blocks "done"):** feature preservation · real Kubernetes behaviour (no
  mocks, no fake success, no invented values) · Electron/IPC security and
  credential boundary · destructive actions confirm and never touch the user's
  kubeconfig.
- **P1 (fix in the same batch or list explicitly):** side effects on other
  clusters/tabs/sessions · async and listener hygiene · performance by default ·
  UX and accessibility · evidence and honest gaps.
- Typecheck + production build pass.
- Feature works against a real cluster, or clearly reports why it cannot.
- No mock data, no dead controls, no placeholder pages.
- Design follows Radar tokens/density; shell follows Freelens structure.
- State survives cluster switching and, where applicable, app restart.
- Docs updated when behaviour/settings/architecture change. **Change impact —
  update all of these together:**

  | Touched | Also update |
  |---|---|
  | `shared/ipc.ts` / `shared/types.ts` | preload `index.ts`, validation in `main/ipc/register.ts`, the renderer caller in `lib/api.ts`, `docs/ARCHITECTURE.md` §3 |
  | A new `AppSettings` field | `shared/types.ts`, defaults in `settings/store.ts`, `settings/sanitize.ts`, the Settings form, and AGENTS §4/§7 when the behaviour is user-visible |
  | A theme | `styles/themes.css`, the Monaco theme in `lib/monaco.ts`, the terminal palette, and the all-theme contrast test |
  | Status, columns or kind actions | `lib/status.ts` / `lib/columns.tsx` and their unit tests |
  | A user-visible capability | `CHANGELOG.md`, `CHANGELOG.en.md`, `FAQ.md`, `FAQ.en.md`, README highlights |
  | A UI rule or a new surface | the canonical `docs/ui/*.md` file; AGENTS §6 only summarises |
  | A domain term or a reversal of a core decision | `docs/glossary.md` / `docs/decisions.md` |

  **Versioning:**
  check `git log --oneline -3` and `git status --short` **before** writing a
  heading, then apply exactly one of two cases:
  - the current `## vX.Y.Z` heading is **already committed** and the tree only
    carries new work → start a new batch: bump the patch (`+1`) and add a new
    `## vX.Y.Z — DD.MM.YYYY, HH:MM` heading;
  - the heading's own changes are **still uncommitted** → append bullets to
    that existing heading and **do not bump again** for follow-up requests.

  `package.json` and the current heading belong to the last committed batch.
  **Always update `package.json` and the new CHANGELOG heading together** —
  never bump one without the other; read the current version first, because the
  user may have bumped it manually. Never create the commit yourself: the user
  commits, and only they trigger the next bump. There is no `Unreleased`
  section. Entries are user-facing and short — no internal refactors, perf
  notes, file names or verification logs.
- New IPC is in the shared contract and validated in main.
- Destructive actions confirm and never touch user kubeconfig files.
