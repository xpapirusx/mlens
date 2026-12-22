# mLens — frequently asked questions

A short newcomer's guide: what mLens can do and how to use it. mLens is a
desktop Kubernetes IDE — one kubeconfig, one cluster catalog, tables, details,
logs and terminals in a single window.

## Getting started

- **What do I need to start?** A kubeconfig file. No kubectl, helm or mLens
  server is required — the app talks to the API itself.
- **How do I connect a cluster?** Open **Catalog** → **Paste kubeconfig** (paste
  YAML) or **Import kubeconfig** (a file), then click the cluster in the table.
- **Why did my file not appear?** mLens accepts any file but parses it: it needs
  valid YAML and at least one context. Invalid files are rejected with a reason
  while the other selections are still imported.
- **Where do clusters come from?** Configured paths, the `KUBECONFIG`
  environment variable and optional sync folders (Settings → Kubeconfig
  sources).
- **What is the Welcome screen?** **Browse Clusters in Catalog** opens the
  cluster list; **Open a Terminal** starts a local shell with no cluster context.
- **Can I change the interface language?** Yes: Settings → **Appearance** →
  **Language** — **English** (default) or **Russian**. Settings, tooltips,
  dialogs, the Welcome page, resource tabs (except YAML) and table headers are
  translated; Kubernetes object names and fields stay as the cluster returns
  them.
- **Can I keep several clusters open?** Yes. Each has its own namespaces, table
  state, tabs, terminals and watches.
- **Why is the resource catalog already filled when a cluster opens?** The
  standard Kubernetes 1.32 set (Pods, Deployments, Services, Nodes and more) is
  shown immediately so you do not wait for discovery. The cluster's real
  inventory and CRDs then load in the background and replace it. Progress is an
  animated icon with a percentage next to the cluster version; if some requests
  fail, an exclamation icon opens the details with smaller/larger text, Copy
  and Retry.
- **Can I turn off gzip?** Yes: Settings → **Data** → **Gzip API responses**. It
  is on by default; turn it off if a proxy or API server mishandles compressed
  responses, and requests are sent as ordinary uncompressed calls. While gzip is
  on, **Gzip request types** checkboxes choose which request categories are
  compressed: Discovery, Lists & counts, Details & checks, Metrics and
  Mutations.
- **What happens if the network drops or the laptop sleeps?** The data stays on
  screen, a "No network connection" banner appears, polling pauses and then
  retries with growing delays. mLens refreshes by itself once the connection
  returns. A deleted resource (404) is marked removed and no longer polled.

## Window and clusters

- **How do I switch clusters?** The tab strip under the top bar, the **hotbar**
  on the left, or `⌘K` / `Ctrl+K`.
- **How do I pin favourites?** Star a cluster in the catalog to put it in the
  hotbar. Right-click a tile to rename it, colour it or move it into a folder.
- **How do I compare two clusters side by side?** The split button in the tab
  strip → pick a cluster; direction (right/down) and the divider are in the same
  menu.
- **How do I get more screen space?** `⌘B` / `Ctrl+B` collapses the resource
  catalog; the eye button in the tab strip hides the hotbar.
- **Where do I move panels?** Settings → **Layout & position**: cluster tabs,
  hotbar and resource catalog placement, plus the resource-tab layout style.
- **A cluster disappeared from the catalog — was it deleted?** No. Removing from
  the catalog only hides it; the **Removed** view restores it, and mLens never
  edits your kubeconfig.

## Tables and search

- **How do I find a pod by name, IP or label?** The search box above the table.
  **All fields** matches name, namespace, UID, labels and kind-specific fields;
  the **labels**/**annotations** toggles search keys and `key=value`.
- **Is there a regex?** Yes — the `.*` button next to the search box. An invalid
  expression is highlighted in red.
- **How do I show only unhealthy resources?** The **Problems** toggle keeps
  warning/error rows.
- **How do I filter a single column?** The funnel in the column header (or the
  **Filter by** buttons, if enabled in Settings → Tables).
- **This column is too wide.** Double-click its header to fit the title and the
  values; a second double-click restores the previous width.
- **How is long text cut in a narrow column?** On the right with an ellipsis by
  default. Settings → **Tables** → **Middle truncation** keeps both the start
  and the end of a name (for example `prod-…a1b2`) instead.
- **How do I change density?** Settings → **Tables** → Compact / Standard /
  Comfortable (or a custom combination).
- **How do I select many rows?** The header checkbox selects visible rows, `⌘A` /
  `Ctrl+A` selects all, Shift selects a range. A bulk-action bar appears below.
- **What can I do with the selection?** Delete, Labels, Annotate, Copy names,
  Diff (exactly two rows of the same kind) and Compare across clusters.
- **How do I narrow the list to a namespace?** The namespace picker in the
  toolbar (several at once work too). Clicking a namespace cell scopes the table
  to it. System namespaces (`kube-*`, including `kube-system`) are shown by
  default; **Hide system namespaces** in the picker menu or Settings → Sidebar
  hides them.

## Looking at a resource

- **Where does a resource open?** In the editor area on the right: 1–4 panes,
  each with its own tabs and history. The table stays visible.
- **Which tabs exist?** **Overview**, **Details**, **Events**, **Related**,
  **Metrics**, **YAML**; Pods add **Logs** and **Files**, and **Map** can be
  enabled in settings.
- **What is in Overview?** The facts that matter for the kind: workload rollout
  and replicas, Service endpoints and ports, Ingress routes, PVC consumers, Node
  capacity, Pod settings.
- **Where is the YAML?** The **YAML** tab (Monaco). The pencil in the header
  opens it in the bottom dock when Settings → Editor → YAML in dock is on.
- **How do I hide sections I don't need?** Settings → **Resource views**:
  order, visibility and enabled tabs per kind.
- **Who owns this resource?** Details → **Controlled By** and the **Owner chain**
  (Pod → ReplicaSet → Deployment); every level is clickable.
- **What do Related and Map show?** Owners, Services, ConfigMaps/Secrets, volumes
  and node pods. Related lists them, Map draws the same relationships as a graph.
- **Why is Events empty?** The tab stays hidden until the object has events; it
  re-checks in the background and appears once something happens.

## Changing resources

- **How do I edit YAML?** The **YAML** tab → **Edit**, or the pencil in the
  header (bottom dock). **Diff** compares the draft with the baseline and
  **Revert** restores it; Apply runs a server-side dry run first.
- **How do I create something?** **Create** in the toolbar: **Guided create**
  (a form), **From snippet** (Deployment, Service, Ingress, ConfigMap, Secret,
  CronJob, Namespace) or blank YAML in the dock.
- **How do I scale, restart or pause?** The header buttons or the row menu:
  Scale, Restart, Pause/Resume, Suspend/Resume, Trigger (CronJob), Set image.
- **Is deleting safe?** Delete always asks for confirmation. Force delete
  (grace 0) and Force finalize need an explicit acknowledgement.
- **A button is disabled — is that a bug?** No: mLens checks permissions and
  disables the action with an explanation instead of failing after the click.
- **Can I label many resources at once?** Yes: select rows → **Labels** /
  **Annotate**. Presets (`key=value`) are managed in Settings → Labels &
  annotations.

## Logs

- **Where are pod logs?** The **Logs** action in the pod header (or the Logs tab)
  — in the bottom dock or the details pane.
- **How do I search them?** `⌘F` / `Ctrl+F` inside logs: regex, case sensitivity
  and three modes — highlight, only matches, hide matches.
- **Are JSON logs readable?** Yes: structured lines collapse into a summary and
  expand into a field tree; clicking a value filters the stream.
- **How do I keep my place while new lines arrive?** Scroll up — the window
  freezes and shows "N new lines"; scrolling down resumes follow.
- **Can I copy or download?** Yes — Copy and Download in the log toolbar.
- **Previous container logs?** The Previous toggle covers the previous instance.

## Terminal, exec and files

- **How do I open a local shell?** `⌘T` / `Ctrl+T` (or `+` in the dock header;
  the adjacent dropdown adds pod exec and YAML). Settings → **Terminal** →
  **Terminal button position** offers always left (default), end of tabs (just
  after the last tab) or always right (as before). The shell gets its own
  kubeconfig pinned to the active context and namespace.
- **A shell for a specific cluster/namespace?** `⌘⇧T` / `Ctrl+Shift+T` — the
  launcher offers a local shell or pod exec with an explicit context.
- **How do I get into a container?** Pod → **Exec**: container (app, init,
  ephemeral) and command (bash → ash → sh by default). The real exit code is
  reported.
- **Can I browse files in a pod?** Pod → **Files**: navigate, Open (read-only, up
  to 2 MiB), Download a file or a folder as `.tar.gz`. It needs `sh`, `base64`,
  `stat` and `tar` in the container — like `kubectl cp`; distroless images won't
  work.
- **What if the pod has no shell?** **Debug** adds an ephemeral container and
  opens a console in the dock.

## Networking and nodes

- **How do I forward a port?** Pod or Service → **Forward**: a free local port is
  chosen automatically and the address opens in the browser. Service forwards
  survive rolling updates.
- **Where is the list of forwards?** The **Port forwards** panel in the top bar —
  across clusters, with one-click stop.
- **How do I take a node out of rotation?** Node → **Cordon**, and **Uncordon**
  to return it. **Drain** previews the eviction plan before it runs.
- **What am I allowed to do here?** Settings → **My permissions**
  (`SelfSubjectRulesReview`) for the current identity and namespace, with
  wildcard and incomplete-review warnings.

## Helm, metrics, appearance

- **Do I need the Helm CLI?** Not for reading: releases come from Helm Secrets —
  revision history, manifest/values diff, notes, hooks, rollback. The CLI is only
  needed for upgrade/reinstall (Settings → Helm).
- **Why is there no CPU/Memory?** It is the optional `metrics-server`. Without
  it, columns and charts show `–`, never zeros — nothing is invented.
- **Is there metric history?** Only what mLens collects itself (about an hour on
  the 15m/1h charts). There is no Prometheus history.
- **How do I change the theme?** Settings → **Appearance**: 30+ themes, a
  gallery with previews, and your own YAML themes. YAML, the terminal and logs
  can each use a different theme.
- **Bigger text for reading?** Settings → Appearance → **Font size** (0.5–2.0).
  Log size has its own setting.
- **Are there accessibility options?** Settings → **Accessibility**: reduce
  motion, larger targets, underlined links and high contrast — independent of
  the OS. The UI font list includes **Atkinson Hyperlegible** (Latin; Cyrillic
  stays on DM Sans).
- **A tooltip hid under a dialog?** It no longer can: tooltips render in the top
  layer, above dialogs, the dock and the terminal.
- **What do the status colours mean?** Meaning only: green is healthy, amber is a
  warning, red is an error, blue is information, plus orange for intermediate
  risk (certificate expiry, policy findings).

## Keyboard shortcuts

- `⌘K` / `Ctrl+K` — command palette (clusters, resources, actions).
- `⌘T` — new local terminal; `⌘⇧T` — context launcher.
- `⌘B` — collapse the resource catalog; `⌘⇧B` — minimise the details area.
- `⌘W` — close the resource tab (or the cluster tab when none is open).
- `⌘F` — search: catalog, table, logs or terminal.
- `?` — every shortcut; any combo can be rebound in Settings → **Shortcuts**.

## Safety and limits

- **Where do credentials go?** Nowhere: they stay in the main process and the
  renderer only gets a typed API. Tokens and certificates never reach the UI.
- **Does mLens modify my kubeconfig?** No. Terminal shells get a separate 0600
  copy, and sync only removes files it added itself.
- **What does mLens not do?** No extensions, no Prometheus history, no
  multi-window, no GitOps or audit views, no cluster topology. When an
  integration is missing (metrics-server, policy engine, Helm CLI) the UI says so
  and offers the action instead of drawing zeros.
- **Do I need the CLIs?** No. kubectl and helm matter only for your own terminal
  workflows.
