# mLens features

A practical tour for a first launch. mLens is a desktop Kubernetes IDE: connect
a kubeconfig, open a cluster from the catalog, and work from one window.

## First launch

- Import a kubeconfig from the catalog, paste YAML, or point mLens at a folder.
  Any file is parsed; only files with at least one context are accepted.
- Kubeconfig sources are merged from settings, `KUBECONFIG` and optional sync
  folders. Files added by the scanner are removed when they disappear; your own
  files are never rewritten.
- Connect several clusters at once. Each keeps its own namespaces, table state,
  editor tabs, terminals and watches.
- Press ⌘K / Ctrl+K for the command palette, ⌘B to collapse the sidebar, and ?
  for the full shortcut list. Hints and the overlay spell the keys of your OS:
  ⌘ on macOS, Ctrl on Windows and Linux.

## Clusters and windows

- **Cluster tabs** with status, colour and drag-to-reorder.
- **Cross-cluster split** right or down, with a draggable 20–80% divider.
- A **hotbar** of favourite clusters with pages, folders, custom names, colours,
  status LEDs and a resizable rail.
- The catalog shows connected clusters first and supports status, name, recent
  and kubeconfig-source sorting.

## Resource catalog and tables

- Live watches for resources, with polling as a fallback. Large inventories page
  through continue tokens and keep existing rows visible during a scope change.
- Search by name, label keys/values, annotation keys/values or a regular
  expression; combine Problems and per-column filters in one pass.
- Pinned columns, resizable columns, column visibility, sort persistence and
  compact/standard/comfortable density presets.
- Double-click a column header to fit that column to its title and values, so
  names stop truncating; a second double-click restores the previous width.
  Sorting has its own arrow button next to the column label, so resizing never
  re-sorts.
- Table keyboard model: arrows, Home/End, PageUp/PageDown, Enter, Space, ⌘A and
  Shift range selection.
- Long names, UIDs, paths and image digests truncate in the middle; hover or
  copy for the full value.
- Bulk actions for Delete, Labels and Annotate; Diff for two selected rows and
  cross-cluster Compare.

## Resource details

- The editor area holds resource tabs in 1–4 panes with per-pane history,
  drag-to-move, split right/down, close others and an overflow menu.
- Tabs: **Overview**, **Details**, **Events**, **Related**, **Map**, **Metrics**,
  **YAML**, **Files** (Pods) and **Logs** where applicable.
- Overview surfaces kind-specific facts: workload rollout, Service endpoints,
  Ingress routes, PVC consumers, Node capacity and Pod settings.
- Details includes labels and annotations with safe removal, owner chain,
  conditions, containers, security context and full spec/status properties.
- Overview and Details share one inset; plain values expose a hover **Copy**
  button, and the previous/next open-resource arrows are opt-in in
  Settings → Details. The status badge next to the kind can be hidden there too,
  and the namespace badge can move between the kind and the name. The namespace
  scope is remembered per cluster. **Settings → Resource views** controls the
  Details and Overview section order/visibility and tabs per kind.
- Related follows owners, services, referenced ConfigMaps/Secrets and workloads;
  Map draws the same relationships as a graph.
- Events are fetched for the whole object history and match
  `kubectl get events` ordering/counts.

## Work with resources

- YAML apply with multi-document/List support and a server dry-run first.
- YAML editing in the right pane or bottom dock, with draft-vs-baseline Diff,
  Revert, Compare with server and draft persistence across tab/resource switches.
  Outline with click-to-jump (collapsed by default) and IntelliSense for common
  Kubernetes fields.
- Scale, restart, pause/resume, suspend, CronJob trigger, Set image, Delete with
  propagation/force/finalize modes.
- Create is a menu: **Guided create**, **From snippet** (Deployment, Service,
  Ingress, ConfigMap, Secret, CronJob, Namespace) or blank YAML.
- Labels and annotations presets, bulk stamping, and per-key removal from Details.
- Details → Metadata shows **Controlled By** (`kind/name` links), **Managed
  Fields**, finalizers as chips, a clickable namespace and an Age rel/abs toggle;
  the table highlights the selected row, sorting and watch updates.
- Row actions reveal on hover with an intent delay; protocols and ports use
  dedicated badge tones; Helm values/manifests open in the lightweight
  CodeViewer; Node Capacity marks exact and unavailable values.

## Logs

- Pod logs stream into the bottom dock or the details pane; the level chips,
  badges and text use a vivid ERROR/WARN/INFO/DEBUG ramp while the surface follows
  the selected theme (White, Black, GitHub Light, Dracula and user themes).
- Structured JSON, logfmt and zap-console lines collapse into summaries and
  expand into field trees; values can filter the stream.
- Find in logs with regex, case, only/hide modes; stack traces are grouped and
  expandable; ANSI colours, timestamps and wrap are toggleable.
- Independent log font size (11–18px), previous-container logs, copy and
  download, follow/pause and a frozen reading window.

## Terminal, exec and files

- Local shell tabs with a generated kubeconfig pinned to the active context.
- Pod exec/attach with an argv editor, container picker (app, init, ephemeral),
  shell probe and real exit codes.
- Pod Files: browse, open a read-only Monaco preview (2 MiB cap), download a file
  or a folder as `.tar.gz` through `pods/exec` — no kubectl required.
- Debug a Pod by adding an ephemeral container and opening a shell.

## Networking and cluster operations

- Port forward a Pod or Service; choose a random free local port, open it in
  the browser, and keep Service forwards alive across rollouts.
- Cordon/uncordon, drain and a debug shell for Nodes.
- My permissions: a SelfSubjectRulesReview for the current identity and
  namespace, with wildcard/incomplete warnings.
- Resource actions respect permissions: actions the identity cannot perform
  (Delete, Scale, Restart, Labels, …) are disabled with an explanation instead
  of failing after the click.
- Resource quotas, limit ranges, leases, webhooks and admission policies are
  first-class catalog resources.

## Helm

- Releases are read from the cluster's Helm Secrets — no Helm binary required.
- Revision timeline, manifest/values diff, stored notes, hooks and resources.
- Rollback; optional Helm CLI for chart upgrade/reinstall.

## Metrics

- metrics-server is optional. CPU/Memory columns appear when the API is present;
  missing samples render `–`, never zero.
- Cluster charts (15m/1h), per-Node and per-Pod Metrics tabs, container usage
  bars with requests/limits.
- The Cluster overview combines node history, proportions, quotas and health.

## Appearance and accessibility

- 30+ themes plus user YAML themes with light/dark variants and live reload.
- Accent colour override with contrast-safe labels; theme gallery previews.
- Font scale, font family, editor/terminal/log font sizes and table density.
- Global corner style, squared/soft/round.
- Keyboard focus ring, reduced-motion support, labelled tables and tooltips;
  status is never communicated by colour alone.

## Safety

- Delete and destructive node actions ask for confirmation; force delete and
  finalize have explicit acknowledgement.
- Credentials stay in the main process; the renderer uses a typed preload API.
- mLens never modifies the user's kubeconfig; terminal shells get a pinned copy.
