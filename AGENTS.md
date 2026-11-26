# AGENTS.md — working rules for mLens

This file is for AI coding agents and human contributors. Read it before changing
code. The product decisions live in `DESIGN_SPEC.md`; the technical contract in
`ARCHITECTURE.md`; the project map, data flows and repeat-agent context in
`PROJECT_CONTEXT.md`; the delivery history in `CHANGELOG.md`; profiling notes in
`PERFORMANCE_OPTIMIZATION_PROPOSALS.md` and
`RESOURCE_TABLE_PERFORMANCE_PROPOSALS.md`.

---

## 0. Reading order for a returning agent

1. `PROJECT_CONTEXT.md` — processes, data flows, stores, list/watch pipeline,
   verification and profiling recipe.
2. `AGENTS.md` (this file) — product identity, rules, pitfalls and commands.
3. `ARCHITECTURE.md` for the technical contract and `DESIGN_SPEC.md` for UI
   decisions.
4. `PERFORMANCE_OPTIMIZATION_PROPOSALS.md` and
   `RESOURCE_TABLE_PERFORMANCE_PROPOSALS.md` before touching lists, watches,
   tables or metrics.
5. `CHANGELOG.md` for the current version and recent user-facing batches.


Do not re-derive the architecture from scratch; the repository is deliberately
documented for repeat agent runs.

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
- Column widths and column order are **global settings**, keyed by
  `<apiVersion>|<kind>|<column>` and `<apiVersion>|<kind>`, so each kind tab keeps
  its own widths across clusters. The old `<kind>|<column>` key is still read as
  a fallback for widths saved before the split.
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
- **Search and filtering are precomputed.** The search box has three fields:
  resource name (default), label keys and annotation keys. In a metadata mode a
  term is a key substring, `key=value` / `key: value` to narrow the value
  (`=value` matches any key; an empty side matches everything), and a regex
  without a separator spans the whole `key=value` pair (`salt.*gamma`). The regex
  toggle applies to both sides. Metadata is read from the already-loaded objects
  and only while such a mode is active — there is no labels/annotations fetch.
  Namespace, status and other cells are narrowed through the column filters,
  never implicitly by the search term. The term is debounced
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
  `connect` itself awaits only `/version` + namespaces; discovery starts in
  parallel main-side and the renderer joins it after opening the workspace, so
  the UI never blocks on enumerating every API group.
- Every REST call goes through `kubeRequest`, which uses
  `RequestContext` + `applySecurityAuthentication` so tokens, client certs,
  basic auth and exec credential plugins work.
- Use discovery (`/api`, `/apis`, CRD list); never hard-code a closed list of
  supported kinds. **Kind alone is not an identity**: a CRD can serve `Node`,
  `Service` or `Event` in its own group. Built-in columns, status mappings,
  overview dispatchers and workload actions must be gated by API group
  (`isBuiltinApiVersion` in `lib/status.ts`), never by the bare kind.
- Lists accept namespace scope; multi-namespace views fetch each scope and merge
  by UID. Watches are per scope and reconnect from the last resourceVersion.
  Client-side search and column filters cover the whole inventory: typing in the
  search box (or activating a filter) calls `useResourceList.loadAll()`, which
  follows every continue token (cap 20 pages) silently and reports progress in
  the footer. Don't "optimize" it back to the first page only.
- Counts use `limit=1` + `remainingItemCount`. Fetch counts only for the
  **resource page currently open** in the browser, plus **Nodes** and **CRD
  definitions**; never for expanded/collapsed sidebar groups, favorites or
  search results. Group headers always show the number of **kinds** (announced
  as such); the tooltip adds the resource total when every listable kind in the
  group has been counted. Poll at ≥120s.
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
  The default command probes bash → ash → sh with `command -v` (no missing-shell
  noise) and execs the first one. Report the process exit code from
  the status frame's `details.causes[reason=ExitCode]` (not `status.code`, which
  is the API error code and usually absent); a missing shell shows a hint, not
  a bare OCI error.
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
- Terminal shells get a generated, context-pinned kubeconfig (0600) via
  `KUBECONFIG`; never modify the user's kubeconfig.
- Kubeconfig import accepts **any file** (the picker defaults to *All files*,
  no extension is trusted): the file is parsed and must declare at least one
  context. Invalid files are reported individually while valid selections are
  still added. Pasted YAML follows the same validation.
- Settings → Kubeconfig sources also accepts **sync folders** (`settings.kubeconfigSyncPaths`):
  each directory/file is scanned (depth 4, hidden/node_modules skipped) for valid
  kubeconfigs, watched for changes and polled every 30s. Files added by the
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

- Follow Radar tokens: `bg-theme-base/surface/sidebar/elevated`, text tokens,
  `border-theme-border`, status classes, `.badge`, `.card-inner`, `.dialog`.
  Never use raw Tailwind gray/blue for themed surfaces.
- Typography: DM Sans / DM Mono. Table header 12px uppercase; rows 14px; details
  section text 13px; console/log text 11–13px monospace.
- Resource bars (`ResourceBar`) use Radar's **stacked** layout by default:
  `used / total` and the percentage above the track, never inline. Table CPU
  values are millicores (`2200m`, `formatCpuMilli`), memory is short (`851Mi`,
  `formatMemoryShort`). The `count` scheme (blue, amber above 90%) is for node
  pod counts — `allocatable.pods` is a Quantity, parse it with
  `parseQuantityCount` (`110`, `1k`), never with `parseCpu`. A pod's CPU/Memory
  tooltip is Radar's `buildContainerResourceTooltip` equivalent: containers
  sorted by percentage (top three), then `Node <name>` with
  `X% used · this pod Y%` (node usage/allocatable come from `useResourceMetrics`).
  CPU/Memory columns sort by **actual usage** (`value` reads
  `context.podMetrics` / `context.nodeMetrics`), never by requests/allocatable;
  missing samples are 0. Every Age surface uses `AgeProperty`/an Age tooltip with
  `creationTimestamp`.
- Connecting screen: a **circular** spinner (never a rounded square) over the
  cluster tile, a real three-step checklist driven by `ClusterSession.connectStage`
  (`api` → `namespaces` → `discovery` → `done`) with checkmarks/spinner/pending
  dots, a progress bar fed by `connectPercent`, and the percentage in the bottom
  row next to Cancel. Steps are set by `session-store.initialize()`, not faked in
  the component.
- Table: 44px rows by default (configurable 24–52), 40px header, fixed layout,
  always-visible selection checkbox, column resize (72px min), horizontal scroll,
  column visibility and order, filters/search/sort. The row above the table
  (namespace scope, search, kind, Live/poll, filter buttons) has its own
  **Table toolbar font size** (`settings.tableToolbarFontSize`); rows and column
  headers use **Table text size** (`settings.tableTextSize`). Both live in
  Settings → Data & tables and multiply the global `--font-scale` locally. The
  table root also sets its own `font-size`, so cells that simply inherit (the
  Namespace link) scale too, not only `text-sm`/`text-xs`. The
  toolbar **Filter by …** chips are opt-in (`settings.tableFilterButtons`,
  default off) because the same filter icon is always available in the column
  header. The header checkbox is the only select-all control (`Select all
  visible` used to be duplicated in the toolbar). Manual **Reload data** resets
  the freshness clock, re-arms the fallback poll timer and re-follows every page
  that was already loaded, so filtered rows are force-refreshed too. The default
  column order ends with **Status, Age** for every kind; custom resources drop
  CRD printer columns
  that duplicate Age (`name: Age` or `.metadata.creationTimestamp`) because the
  generic Age column is always appended. A saved `settings.tableColumnOrder`
  still wins, so a user's own arrangement is remembered. Age is a compact 60px
  column (`compact: true` → `px-2`) and is appended for every discovered kind,
  Helm releases included. The flexible **Name** column is capped at half of the
  table on the first open of a kind (`minmax(220px, 50%)`); resizing it stores
  an explicit per-kind pixel width (the usual saved-width override). **Settings → Data & tables → Table borders**
  (`settings.tableBorders`) hides row separators and column dividers for a
  borderless table.
- The Pod table's **Security** column summarises the container `securityContext`
  in one word — `Privileged`, `Root`, `Escalation`, `Custom`, `Non-root`,
  `Read-only` — and leaves unconfigured pods a quiet `–`. It is `defaultHidden`
  (enable it in the column picker), so it never widens a first-open table. Sort
  order is a risk ramp (first click brings privileged pods up); the column
  filter uses the same labels; the tooltip lists pod-level and per-container
  settings. The logic and the shared posture cache live in
  `lib/pod-security.tsx`; the Pod overview ends its container block with a
  collapsed **Security context** section built from the same facts.
- Pod overview lists **ephemeral containers** separately (violet `ephemeral`
  badge) from `spec.ephemeralContainers` and reads
  `status.ephemeralContainerStatuses`. A failing ephemeral container surfaces in
  the pod status (CrashLoopBackOff/OOMKilled/Error), but starting or succeeded
  ones never change readiness and never downgrade a healthy pod.
- Container images are not a table column. The Pod overview's image name opens
  a small menu: **Open registry page** (Docker Hub, GHCR, Quay, GCR, ECR via
  `lib/image-url.ts`), **Copy reference** and **Copy "docker pull" command**.
  A local registry-layer download + filesystem browser is not implemented yet;
  do not add a dead "download & view" action until that main-process feature
  exists.
- The Pod action strip's **Logs** button is a menu when the Pod has more than
  one container: each row shows the container name, `(init)`/`(ephemeral)` and
  its current state, and opens that container in the dock or pane. With one
  container the click opens it directly and the tooltip names it. The choice
  travels through `LogsDockTab.container` / `EditorPaneState.logsContainer` to
  `LogsViewer` without remounting the other tabs.
- Table rows are a memoized `TableRow` (`ResourceTable.tsx`): layout values
  (`gridTemplate`, `stickyOffsets`, `effectiveWidths`) are memoized and
  row-level callbacks go through stable `latest`-ref wrappers — fresh inline
  closures handed to rows defeat the memo. The sidebar drag writes the width
  straight to the DOM (`rootRef` on the `<aside>`) and commits to the store
  once on `pointerup`; never call `setSidebarWidth` per pointermove.
- Logs render from a record array (parsed timestamp/message/level, plus a
  partial tail, cap 20 000 records) through `@tanstack/react-virtual`; the
  stream flush moves buffered chunks into complete records every 160ms. Do not
  go back to a monolithic `text` string (concat + `.slice(-1_500_000)` per
  flush) or an unvirtualized `records.map` — chatty containers used to freeze
  the tab on ~30k DOM rows. While the focused pane shows the Logs tab,
  `⌘F`/`Ctrl+F` opens **Find in logs** (the table search yields that shortcut);
  Enter/Shift+Enter walk the matches. The viewer is Radar's: level chips with
  counts, structured JSON/logfmt/zap-console summaries (level, logger, message,
  expandable JSON fields), ANSI, timestamp formats, stack grouping (including
  blank-line-separated Go frames), and a frozen reading window when the user
  scrolls away from live output.
- The namespace scope picker lists **All namespaces** first, then a **Recent**
  section (the last 5 namespaces chosen in this cluster, persisted in
  `settings.recentNamespaces[clusterId]`, newest first; already-selected ones
  stay in the chosen group), then the currently selected namespaces, then the
  rest alphabetically. Search and the system-namespace toggle filter every
  group; **Enter** selects the exact
  match (or the first unselected result). Clicking a namespace cell
  scopes the list; the **Namespace column stays visible even for a single
  namespace** so the table does not rebuild its columns under the cursor. The
  picker stays content-sized up to 14rem with 30px extra button padding; the
  table **Search** field is 300px (280px when a namespace is selected) and
  **Create** is 98px wide. Hide the column
  through the column picker if it is noise. A namespace-scope change fetches
  **silently** — current rows stay until the new scope's page arrives, no spinner;
  only a kind/cluster change or the first load shows the loading state.
- Status: semantic tone only (`success/warning/error/info/neutral`). Use
  `resourceStatus` and `StatusBadge`; do not invent status strings ad hoc.
  Status colour comes from the `--status-*` tokens in `tokens.css` (text, badge
  background/border, and chart `*-fill`); never use raw `emerald`/`red`/`amber`
  Tailwind values for a Kubernetes state. The full contract is in
  `FRONTEND_AUDIT.md`.
  Workloads say **Updating** (warning) while `observedGeneration` lags or
  replicas are still being replaced, **Not ready/Failed** (error) when nothing
  is serving or a condition failed; Pods expose the real blocker — Pending /
  ContainerCreating / PodInitializing / Terminating (warning) and
  CrashLoopBackOff / ImagePullBackOff / Evicted (error). A container waiting
  reason and a running init container win over the pod phase, so a pod already
  in `Running` phase but still initialising is shown as **PodInitializing**, not
  **Running**; readiness counts only app containers. Colours come from the
  tone, never from per-kind classes. The resource table shows status as plain
  coloured text (no pill outline or background); the details header keeps a
  status badge. Generic CRD status uses four tones only: `classifyStatusText`
  (in `lib/status.ts`) gives grey when nothing matches, green for
  ready/running/available words, amber for creating/preparing/terminating-style
  words and red for error/failed/warning. `Available: False` with reason
  `Preparing` must stay amber, never red; `conditionToneFor` applies the same
  rule to tooltip/detail condition dots. Badges and
  condition cards explain themselves through the design-system `Tooltip`:
  `status.conditions` sorted newest-transition first, each with state,
  reason/message, relative age and the exact `lastTransitionTime`.
- Catalog: clusters with a live session (open) sort to the top; Status says
  **Connected**, not the Kubernetes version (version has its own column). A sort
  control offers open/status, name, recent and kubeconfig source; the choice is
  persisted as `settings.catalogSort`, and the Recent view always orders by
  `recentClusters`.
- Sidebar order (Freelens): Favorites, Nodes, Workloads, Config, Network, Storage,
  Access, Cluster, Helm, Custom Resources. Nodes is the only direct top-level row;
  Namespaces and Events live inside **Cluster**. Config = workload configuration
  (ConfigMap/Secret/HPA/VPA/PDB/PodTemplate); Access = ServiceAccounts, RBAC and
  CSR; Cluster = Namespace, Event, Lease, APIService, ControllerRevision,
  FlowSchema, ResourceQuota, LimitRange, webhooks, admission policies and
  Priority/RuntimeClass. Custom Resources contains Definitions + one child per
  API group. Group headers and kind rows are 28 px; counters are 10 px mono with
  tabular-nums.
- **Helm releases are synthetic**: the sidebar group carries
  `HELM_RELEASES_RESOURCE`, and the browser/drawer read them through
  `kube:helm-list` / `kube:helm-get` (release Secrets parsed in main). Never
  send them to the Kubernetes API as a kind, never count them, and never offer
  Create/Delete for them — the `owner=helm` secrets are the source of truth.
  The drawer is read-only except Rollback: revision timeline with View, Compare
  (older→newer Manifest/Values diff), stored Release notes and Hooks, copy
  actions, and the manifest's Resources. `helmDetailRow` must carry
  `revisions`, `resources`, `viewedRevision`, `notes` and `hooks`; dropping them
  silently empties the history/resources sections. `YamlDiffEditor` opens at the
  first changed line (`revealFirstDiff`) and its diff colours come from
  `DIFF_COLORS` in `lib/monaco.ts` — Monaco's stock alpha is nearly invisible.
  Helm stores `hooks[].last_run` as an **object** (`started_at`, `completed_at`,
  `phase`), not a string; map it to `lastRun` and render the phase/timestamp, or
  React throws "Objects are not valid as a React child" and blanks the window.
  Chart upgrade/reinstall is available through the optional Helm CLI described
  in §5; release reading and rollback never need it. There is still no chart
  repository browser or install-from-repo flow.
- Bulk **Labels** and **Annotate** (next to Delete selected) open the same
  `BulkMetadataDialog` checkbox window: every entry of `settings.labelPresets` or
  `settings.annotationPresets`, with filter, selected count and select-visible.
  Tick any number, then one merge patch per resource writes the whole set. The
  lists are edited behind "Manage labels/annotations…" and in **Settings →
  Labels & annotations** (`PresetDialog`), which accepts both `key=value` lines
  and pasted YAML `labels:` / `annotations:` blocks through
  `lib/preset-parse.ts` (quotes stripped, multiple blocks merged, full
  `metadata:` wrappers tolerated). Applying presets **keeps the row selection**,
  so several can be stamped in a row.
- **Diff** (next to Copy names) is enabled only with exactly two selected rows of
  the same kind: a read-only Monaco side-by-side YAML diff, A = first selected
  row in table order, B = second. Both objects are re-read from the API; a toggle
  hides server-managed metadata (`uid`, `resourceVersion`, `generation`,
  `creationTimestamp`, `managedFields`). Never diff Helm releases — they only
  exist as parsed release secrets. The dialog is resizable from its bottom-right
  corner (width and editor height).
- **Compare across clusters** lives in the row ⋮ / context menu: "Select for
  comparison" pins a full `ResourceKey` in `catalogStore.compareSelection` (so it
  survives cluster switches), then another resource's "Compare with selected"
  opens the same diff dialog. A strip above the table names the pinned side and
  offers Clear. The dialog takes two `ResourceKey`s, so the sides may come from
  different clusters and be of different kinds.
- Details → **Labels / Annotations** entries each have a remove (X) button with a
  confirmation dialog; it sends a merge patch with `null` for just that key. Both
  blocks use one hairline-separated list (sorted by key): labels read inline as
  `key=value`, annotations put the value on the next line so long URLs/JSON stay
  readable. The
  `LabelsAnnotationsDialog` infers deletion when a line is removed from the
  textarea (a key present on the object but absent from the edited text becomes
  `key: null`); do not require the old explicit `-key` syntax only.
- Details → **Specification / Status** flat fields stay a property list; expanding
  a nested object/array renders `YamlValue` (the `yaml` serializer, `lineWidth:
  0`), not a JSON pre or a recursive ad-hoc tree. Property values share one
  value type scale: 13px, with `font-mono` only for identifiers/quantities
  (never `text-xs`, which made mono values smaller than sans values). Generic
  CR Overview omits the old "Status details"/"Specification details" sections
  and points nested values to Details/YAML instead.
- The details **YAML tab** hides server-managed metadata by default behind an
  "Ignore server metadata" checkbox (`lib/object-yaml.ts`: `uid`,
  `resourceVersion`, `generation`, `creationTimestamp`, `managedFields`,
  `selfLink`). The toggle is disabled while editing. Apply inherits only those
  server-owned fields (plus `resourceVersion`) from the live object; the
  document is authoritative for user metadata, so deleting `finalizers`,
  labels or annotations in YAML actually removes them. YAML is serialized in a
  display order
  of `apiVersion`, `kind`, `metadata`, **`status`**, `spec`, then the remaining
  keys — status sits above spec, not buried under it.
- Resource YAML opens in the **bottom dock** by default (`settings.yamlInDock`,
  enabled): the header pencil **Edit YAML** creates/activates a resource-scoped
  `YamlDockTab` already in edit mode, so the table stays visible. The right-pane
  YAML tab stays visible and its **Edit** button edits in place (the tab is not
  delegated to the dock). Turning the setting off restores the pencil's in-tab
  `requestYamlEdit` path. The Monaco YAML editor uses a fixed line height
  (`fontSize × 1.5`) and re-measures fonts/layout when the dock becomes visible —
  never `lineHeight: 0`, which offsets the cursor/selection from the text.
  Indentation is fixed to `settings.editorTabSize` with spaces and
  `detectIndentation: false`; format-on-paste/type is off. Dock YAML tabs stay
  mounted while hidden, so switching between two of them must never clear the
  cached object or remount the editor: the unsaved buffer and edit mode survive.
  Monaco also registers the VS Code line/comment contributions
  (`linesOperations`, `comment`): Shift+Alt+↑/↓ duplicates a line, Alt+↑/↓ moves
  it, Ctrl/Cmd+/ toggles a line comment. Pod **Logs** follow
  `settings.logsInDock` the same way
  (`LogsDockTab` with a `ResourceKey`), and the right-pane Logs tab is hidden
  while it is on. Both resource dock tabs wrap their content and apply `hidden`
  when inactive, so Logs and YAML never render on top of each other. Opening any
  dock tab must not auto-minimize the open resource:
  `TerminalDock` is marked `data-terminal-dock` and AppShell excludes it from the
  outside-click minimize handler.
- Custom resources and CRD definitions open on **Details** by default (Freelens
  field order); their Overview is still one click away and uses Radar-style cards.
- **Integration stacks** are first-class CRDs: Istio, Traefik, Contour and
  Knative land in the **Network** group, Kyverno/Trivy in **Access**, Velero in
  **Storage** (see `integrationCategory` in `lib/catalog.ts`), with dedicated
  icons, status mappings and an `IntegrationSummary` card in the generic
  Overview. The summary reads routes/hosts/backends (Istio, Traefik, Contour),
  revisions/traffic (Knative), policy rules and report counts (Kyverno, Trivy)
  and backup/restore phases (Velero); keep the generic Details/Specification/
  Status sections below it. Unknown CRDs stay in Custom Resources.
- Details live in the **editor area** — a resizable column to the right of the
  table, not a modal and not a new window. Each pane has **Overview / Details /
  YAML / Events / Related / Logs (Pods only) / Metrics** tabs (with the
  bottom-dock mode the YAML tab stays as a read-only view); the tabs sit in a
  segmented control with a
  clearly highlighted active pill. Kind actions are
  labelled buttons in a
  right-aligned toolbar strip under the tabs (Logs/Exec/Forward for Pods — Exec
  opens a dialog with container and command; Set image, Scale and Restart for
  workloads; Pause/Resume for Deployments; Suspend/Resume and Trigger for
  Jobs/CronJobs; Cordon/Uncordon, Drain and Debug shell for Nodes; Cordon and
  Uncordon ask for confirmation first). Set image is a normal action button, not
  a More menu, and sits after the primary actions. A chevron button where the
  divider used to be collapses/expands the strip (default expanded); the
  per-kind state is stored in `settings.detailActionsCollapsed`. Kinds without
  any kind action (generic custom resources, Helm releases) render no strip and
  no chevron at all, and the tab strip takes the full row. The tab strip
  keeps priority
  (up to 65% of the row); the action strip takes the rest and scrolls
  horizontally when the pane is narrow, so Overview/Details never scroll away
  before Scale/Restart/Suspend do. The row has a fixed height that already
  reserves space for the horizontal scrollbar, so the bar stays visible and the
  row never grows/jumps when it appears. The header
  starts with previous/next open-resource arrows, then Reload, Edit YAML and
  Delete; Expand, Minimize and Close form one grouped control at the right end. Reload (clockwise
  arrow) only refetches data — Restart uses the counter-clockwise arrow. YAML
  and Related are tabs. Workload Scale also appears in the Overview Status
  section, as in Radar.
- Cluster tabs (open clusters) and editor tabs (open resources) are separate
  rows. Do not turn the app into a browser-style single tab bar. Cluster tabs
  reuse the editor-tab shape (rounded-t chip, top accent when active, close on
  hover) and show a **small cluster-coloured tile** (the same
  `resolveClusterColor` as the hotbar) instead of a green health dot; the
  tooltip carries Connected / Connecting… / Connection error. Cluster tabs are
  draggable: dropping one onto another reorders the strip and persists the order
  in `settings.clusterTabOrder` (closed tabs keep their saved tail position).
  The name takes the free space (`flex-1`), so the close X is always pinned at
  the right edge. Inactive tabs show a tooltip with the cluster name, the
  resource open in the active pane (otherwise the selected kind list, otherwise
  `Overview`; the resource line omits the default `Overview` inner tab but keeps
  YAML/Details/Logs when those are open) and a
  coloured status dot + Connected / Connecting… / Connection error; the active
  tab has no tooltip. The context is not repeated — the tab already carries the
  cluster name.
  Tabs shrink like browser tabs (`flex-1`, 7rem min, 14rem max) and only then
  does the strip scroll, so the home block and the new/split buttons stay put.
  The table
  toolbar (Create, Search, live status, filters) spans the full content width;
  the editor area starts **under it**, aligned with the table header. It holds
  1–4 panes (2×2 max), each with its own VS Code-like tab strip:
  drag to reorder, drop onto another pane to move a tab, middle-click or the
  context menu to close (Close/Close others/Close to the right), Split right /
  Split down, and an overflow menu with every tab plus split actions. Tabs
  shrink like browser tabs before the strip scrolls; **Close all tabs** lives in
  the pane's **⋯** menu, and the minimized tray has a red circled **×** for
  every open resource (shown when more than one tab is open). The area
  resizes on its left edge (down to a 240px table strip, so it can stretch much
  further left than the old drawer), expands over the table, and minimizes into
  the shadow tray above the dock; tabs stay open and clickable.
- The top-bar command palette (`⌘K`) fuzzy-matches cluster entries by name,
  context, kubeconfig path and server — `mskprod`, `msk prod` and even `m-a-p-c`
  find `msk-aaa-preprod-*`; other commands keep substring matching.
- Cross-cluster split: the split button in the cluster tab strip pins a second
  open cluster, either **side by side** (split right) or **stacked** (split
  down) — the same two choices as the editor area. The picker switches direction
  live; the primary cluster is left/top, the secondary right/bottom.
  Workspaces stay in one keyed list; visibility and pane size use CSS (`hidden`,
  flex-grow, `order`, main flex direction) — never unmount one to split. The
  divider is vertical for split-right and horizontal for split-down and drags
  20–80%; clicking the secondary pane's cluster tab swaps roles, and closing
  either pane promotes the survivor. Both visible workspaces poll; hidden ones
  keep watches but stay paused.
- Sidebar collapse: `⌘B` or the **Collapse catalog** button at the bottom of the
  resource sidebar collapses it to a **slim icon rail** (top-level groups +
  Overview/Favorites) with the active entry highlighted; tooltips carry the
  names. The button sits at the right edge while the sidebar is expanded. Groups
  with more than one kind open a **dropdown listing the kinds with
  their icons** (Favorites opens the pinned list); the Catalog page rail has a
  kubeconfig-sources dropdown. The state is global
  (`settings.sidebarCollapsed`) and shared by the Catalog page.
- Hotbar: 10 slots **per page** on a rail that is 75px wide by default with
  40px tiles and 12px spacing (Freelens), favourite clusters only, three-letter
  short names, seeded solid colours, status LED, drag/context-menu
  repositioning; never gradient avatars. The rail **width** is draggable on its
  right edge (pointermove writes `--shell-hotbar-width` straight to the DOM;
  one `hotbarWidth` commit on pointerup, double-click resets to 75) and the tile
  size is `settings.hotbarIconSize` (24–64px) — both are exposed in
  **Settings → Layout**, and both live in CSS vars (`--shell-hotbar-width`,
  `--shell-hotbar-icon`, derived `--shell-hotbar-tile` = min(icon, rail−12)) so
  the cluster-tab strip's home/arrow block above the rail moves with it. The
  rail goes down to 30px; below 60px the `‹ index ›` page picker collapses into
  one button with a tooltip and the page menu, and the tile initials shrink
  progressively (3 → 2 → 1 letter, thresholds 34/24/14px; 0 below that) so a
  narrow rail still identifies the cluster. `settings.hotbarSlotsPerPage`
  (4–20, default 10) sets the page capacity — `slotCount` is derived in the
  component, and pages are trimmed/padded to it when favourites are re-slotted,
  so shrinking the page must not silently drop a favourite. **Show empty slots**
  (`settings.hotbarShowEmptySlots`, default on) draws dashed placeholders for
  free positions; off keeps them invisible until hover. The resize writes only
  `--shell-hotbar-width` on `<html>`: never set `nav.style.width` imperatively,
  because React owns that inline style and the next render would leave the rail
  at its class width. The main settings
  sanitizer must slice `hotbarPages`/`hotbarSlots` to this configured capacity
  (never a hard-coded 10), or contexts beyond ten can never be persisted. The
  tile tooltip repeats the status as a dot plus Connected / Connecting… /
  Connection error / Not connected.
  Tiles are painted by `resolveClusterColor`: a manual colour from the hotbar
  context menu (`settings.clusterColors`) wins, then the first matching regex
  rule (`settings.clusterColorRules`, tested against name + context), then the
  seeded FNV colour. The resource catalog's header avatar uses the same
  resolver, so it never disagrees with the tile. A bare `*prod*` pattern is
  treated as a wildcard when it is not a valid regex. The default list starts with `*dev*` → `#15803d` (green) and
  is reseeded when the stored list is empty.
  Pages are Freelens-style: `‹ N ›` arrows plus a badge menu (switch / new /
  remove page, max 12), overflow favourites flow into later pages, and the tile
  list scrolls with a hover-only scrollbar. A favourite added from the catalog
  lands on the **active page**: Hotbar persists it into that page's first free
  slot instead of deriving it into page one.
- Settings is GNOME 44-style: `SettingsDialog` renders a left category list
  (`SETTINGS_PAGES` / `SettingsPage`) and **one page at a time** on the right,
  inside `Modal` with `bodyClassName` turning the body into a flex row. The
  current pages are Appearance, **Hotbar** (was Layout), **Catalog**, **Sidebar**,
  **Data**, **Tables**, Labels & annotations, Editor, Terminal, Clusters,
  **My permissions**, **Proxy**, **Helm**, Kubeconfig sources, Cluster colors and
  About. Rows live in a `Card` (rounded
  surface, `divide-y`); `Field` is one row — label and hint on the left, control
  on the right. A new group means a new entry in `SETTINGS_PAGES` plus a
  `{page === "…" ? <Card>…</Card> : null}` block; do not bring back the old
  single-scroll list of `Section`s.
- Terminal surface follows `settings.terminalTheme`: **Match app theme** uses
  the light ANSI palette on light shells (Radar light, White, GitHub Light) and
  the theme's dark palette otherwise; **Dark** / **Light** force a palette.
  Each named theme ships its own ANSI palette. GitHub Light and White are the
  forced-light shell themes; the terminal chrome follows the app surface. Pod
  logs follow `settings.logTheme` (`match` / `dark` / `light`) through
  `LogPaletteContext`; the log toolbar's sun/moon menu and **Settings → Terminal
  → Log viewer theme** both write it. The container sets `color-scheme` from the
  chosen palette so ANSI `light-dark()` colours stay readable. Logs are Pod-only.
- Dock: the plus opens a local shell in the active context; the chevron menu and
  `⌘⇧T` open Pod exec and Create-from-YAML (any connected cluster, namespace, pod
  exec, container, shell). Keep the one-click plus behaviour. Terminal tabs are
  larger, the active tab is highlighted across the whole chip in brand blue, and
  its close X is always visible. `settings.dockFontSize` (Settings → Terminal →
  Dock menu font size) scales the tab strip and header controls only; the xterm
  font size stays independent.
- Window dragging: the shell root is `-webkit-app-region: drag`, but the
  content pane (`main`), pane dividers, table rows, scroll areas, terminals and
  editors are `no-drag` so text can be selected/copied and panes resized.
  Dragging the window works from the shell chrome (top bar, hotbar rail,
  cluster tabs, status bar). Chrome labels are `user-select: none`; `main` and
  dialogs allow text selection.
- The status-bar `mLens vX.Y.Z` label is a button: it opens the bundled
  `CHANGELOG.md` in `ChangelogDialog` (scrollable minimal Markdown renderer,
  `current` badge, Close/X/Escape). Keep the changelog in the shipped window in
  sync with `package.json`; never replace it with a dead "About" line.
- The native **File / Edit / View / Help** menu also drives the renderer through
  `app:menu-command`: Add Clusters, Settings (⌘,), Command Palette (⌘K), Toggle
  Sidebar, Changelog, Third-party notices, Kubernetes docs and About. Keep the
  menu and the AppShell listener in sync; renderer shortcuts such as ⌘W and
  ⌘B stay in the renderer (no menu accelerator).
- Global **Corner style** (`settings.cornerStyle`: `square` | `soft` | `round`,
  default soft) lives in Settings → Appearance. It is applied as
  `html[data-corners]`. **Square** is global (`border-radius: 0` on every
  non-SVG element): badges, status pills, kind outlines, dock tabs, dots and
  avatars all become square. **Round** grows the Tailwind radius classes plus
  the design-system primitives that carry their radius in `components.css`
  (`.badge*`, `.kind-outline`, `.btn-*`, `.dialog`, `.menu-surface`,
  `.dock-tab`, …); `rounded-full` circles stay circular. Do not try to rescale
  the `--radius-*` variables instead: `@theme inline` inlines them into the
  generated utilities.
- Smooth mouse wheel is opt-in (`settings.smoothMouseWheel`, default off) via
  `useSmoothWheelScroll` mounted in `AppShell`. It smooths clear wheel clicks
  only; trackpad deltas keep native inertia, and Monaco/xterm/nested scroll
  boundaries are excluded. At a hard edge the wheel event is consumed to avoid
  the native macOS bounce/one-notch rebound. Never implement it as global CSS
  `scroll-behavior: smooth` or an unconditional `preventDefault`.
- The editor area can be minimized without closing it: keep every pane's tabs,
  set `editor.minimized`, and restore from the tray above the dock. `⌘⇧B` /
  `Ctrl+Shift+B` toggles minimize/restore; `⌘B` / `Ctrl+B` remains the
  catalog-sidebar toggle. Clicking anywhere outside the editor area (sidebar,
  table chrome, dock, top bar…) also minimizes it; clicking a resource row is
  excluded and opens/restores the editor as usual. Dialogs, menus and the
  restore tray never trigger the auto-minimize.
- **Motion** follows Freelens' short Animate layer, never a bouncy or long
  animation. Opening the first editor tab is Radar's drawer entrance:
  `translateX(100%) + opacity 0 → 0/1` over `EDITOR_ENTER_MS` (150ms, ease-out).
  Minimizing **folds the panel top-to-bottom into the tray** with a `clip-path:
  inset(0 0 0 0) → inset(100% 0 0 0)` wipe (`EDITOR_LEAVE_DOWN_MS`, 150ms);
  restoring from the tray unfolds it back **bottom-to-top** (150ms). Closing the last
  tab has no tray to fold into, so it slides down and fades over the same
  duration. During the leave the whole pane (including the active resource) is
  frozen from `lastContent`; the `EditorPane` tree stays mounted, so
  `ResourceDetails` does not refetch while it folds/slides out. Dialogs use
  opacity-scale, menus a small pop, toasts and the minimized tray slide up.
  All new motion classes respect `prefers-reduced-motion`.
- No huge components. Split table/controls/filters/dialogs/renderers.
- No dead buttons. If not implemented, label it explicitly.

---

## 7. Themes and design system

- Radar (default light/dark) — `styles/tokens.css` + `theme.css`.
- Dracula — `styles/themes.css` (`html.theme-dracula`), terminal palette in
  `TerminalView.tsx`.
- Freelens — `html.theme-freelens`, teal accent, Freelens terminal palette.
- Proton — `html.theme-proton`, slate/blue palette.
- Synthwave '84, Dark Islands, GitHub, GitHub Light, White, Night Owl, Material,
  One Dark Pro, One Dark, Catppuccin (Mocha), Jellybeans, Adwaita, Copilot, Min,
  Aura, Slack Aubergine, Bluloco Dark, Om Theme, Vim, **T Theme**,
  **T Black**, **TG Theme**, **TG Black**, **M Theme** and **M Black** —
  `html.theme-*` blocks
  in `styles/themes.css`, each with its own `mlens-*` Monaco theme and terminal
  ANSI palette. Every theme except Radar, **GitHub Light**, **White**,
  **T Theme**, **TG Theme** and **M Theme** forces
  dark mode; those five force light.
- Fonts: UI family is `settings.uiFontFamily` and accepts any listed family
  (DM Sans, Ubuntu, Noto Sans, Noto Serif, DejaVu Sans, Liberation Sans,
  FreeSans, Tinos, DM Mono, Ubuntu Mono, Noto Sans Mono, DejaVu Sans Mono,
  Liberation Mono, FreeMono, JetBrains Mono, Fira Code, Source Code Pro) plus
  System UI; it is applied as an inline `--font-sans` override in `AppShell`.
  Ubuntu and Ubuntu Mono are bundled WOFF2 subsets under
  `design-system/fonts/` (`fonts.css`); Noto, DejaVu, Liberation and FreeSans
  resolve to the open-source families shipped with Ubuntu 24 and fall back
  cleanly elsewhere. Terminal and editor families are listed in `lib/fonts.ts`
  (`TERMINAL_FONTS`): DM Mono, Ubuntu Mono, Noto Sans Mono, DejaVu Sans Mono,
  Liberation Mono, FreeMono, **JetBrains Mono**, **Fira Code**,
  **Source Code Pro**, then installed Menlo/Monaco/SF Mono. The three OFL fonts
  are bundled WOFF2 subsets (latin / latin-ext / cyrillic, 400+700) and every
  value must be validated in `settings/store.ts` (`MONO_FONT_FAMILIES`,
  `uiFontFamily`). Any new theme must add a CSS block, a Monaco theme and a
  terminal palette.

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
reports/coverage, manual gaps and future work: `tests/README.md` and
`tests/TEST_BACKLOG.md`. Do not invent a different `test` command.

Required verification is:

1. `pnpm typecheck` after every change.
2. `pnpm build` before declaring work done (it reruns typecheck).
3. `pnpm test:unit` and `pnpm test:e2e` when the change touches Kubernetes, IPC,
   sessions, terminal, logs, settings or the shell. The E2E cluster suite needs
   `MLENS_TEST_KUBECONFIG` (see `tests/README.md`); without it local Playwright
   tests and unit tests still run.
4. The manual smoke checklist in `PROJECT_CONTEXT.md` §9 for UI-only paths that
   the harness deliberately leaves manual.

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
`PROJECT_CONTEXT.md` §10.

Use `window.mlens.app.metrics()` (aggregate CPU/RAM), `performance.memory` (JS
heap) and DOM counts over CDP. The 10k-Pods baseline lives in
`PERFORMANCE_OPTIMIZATION_PROPOSALS.md` §11–12. Never claim a performance win
without a before/after measurement; close the profiled window when done.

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
pnpm debug:cdp "(()=>{const el=[...document.querySelectorAll('div')].find(e=>e.textContent.toLowerCase().includes('fake') && e.className.includes('truncate text-[calc(13px')); el?.closest('.cursor-pointer')?.click(); return Boolean(el);})()"

# expand the Workloads sidebar group and open Pods
pnpm debug:cdp "(()=>{const b=[...document.querySelectorAll('aside button')].find(b=>/workloads/i.test(b.textContent)); b?.click(); return Boolean(b);})()"
pnpm debug:cdp "(()=>{const b=[...document.querySelectorAll('aside button')].find(b=>b.textContent.trim()==='Pods'); b?.click(); return Boolean(b);})()"

# table controls: 1 table, Aa gone, filter chips off, select-all only in the header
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
    `src/main/path.ts` augments `process.env.PATH` before any authentication
    (inherited PATH + `/etc/paths`/`/etc/paths.d` + Homebrew prefixes + the
    login shell's PATH). Do not "fix" such errors by bundling kubectl: extend
    `augmentProcessPath` or surface the hint instead.
12. **TS quirk: a direct `.constructor === Foo` check on a cast object can
    collapse its type to `never`** (aliased-condition narrowing kicks in when
    the result is stored in a const and tested later). Compare through a local
    first: `const ctor = candidate.constructor; if (ctor === http.Agent) …` —
    see `reuseAgent` in `src/main/kubernetes/http.ts`.

---

## 10. Definition of done

- Typecheck + production build pass.
- Feature works against a real cluster, or clearly reports why it cannot.
- No mock data, no dead controls, no placeholder pages.
- Design follows Radar tokens/density; shell follows Freelens structure.
- State survives cluster switching and, where applicable, app restart.
- Docs updated when behaviour/settings/architecture change. **Versioning:**
  `package.json` and the current `CHANGELOG.md` heading belong to the last
  committed/pushed batch. While the working tree still has uncommitted changes,
  append bullets to that existing heading and **do not bump the version again**
  for follow-up requests. Only after the user commits or pushes may the next
  change set bump the patch (`+1`) and add a new `## vX.Y.Z — DD.MM.YYYY, HH:MM`
  heading. There is no `Unreleased` section. Entries are user-facing and short —
  no internal refactors, perf notes, file names or verification logs.
- New IPC is in the shared contract and validated in main.
- Destructive actions confirm and never touch user kubeconfig files.
