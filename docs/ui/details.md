# UI: resource details and inner tabs

The details pane, per-kind Overview content, logs, YAML (tab, edit mode, dock
drafts), Files, Events, Related and Map.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Node overview's **Pods on this node** card has a compact hybrid filter:
  one term matches pod name, namespace or `namespace/name`; the count follows
  the matches and "Show all" expands the filtered list.
- Node **Capacity** is collapsed by default and sits after **Resource usage**.
  It lists Pods, Ephemeral storage and every other
  `status.capacity`/`status.allocatable` key (GPU and other extended resources,
  `hugepages-*`) in `card-inner-lg` cards shaped like Resource usage: **In use**
  is the primary value, allocatable follows, capacity sits in the header, and a
  green/amber/red fill bar tracks used/allocatable when a usage sample exists.
  CPU and memory live only in Resource usage, so the two blocks do not duplicate;
  resources without a sample say so instead of drawing a fake bar.
  Friendly labels for the two common GPU keys and hugepages; unknown keys stay
  verbatim. **Pods on this node** is also collapsed by default; its filter input
  renders only while the section is open. Node **Conditions** follow
  **Addresses** (before Resource usage).

- Pod overview has a collapsed **Pod settings** section for `dnsPolicy`,
  `hostNetwork`, `enableServiceLinks` (Enabled/Disabled/default), 
  `preemptionPolicy` and `terminationGracePeriodSeconds`; defaults are labelled
  instead of shown as blank.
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
- Pod and workload **image volumes** (`spec.volumes[].image.reference`) show an
  OCI-reference badge; the node-reported `volumeStatus.image.imageRef` from a
  container status is its tooltip digest.
- The Pod overview hides **Service account** when `spec.serviceAccountName` is
  absent (no invented `default` row).
- The Pod action strip's **Logs** button is a menu when the Pod has more than
  one container: each row shows the container name, `(init)`/`(ephemeral)` and
  its current state, and opens that container in the dock or pane. With one
  container the click opens it directly and the tooltip names it. The choice
  travels through `LogsDockTab.container` / `EditorPaneState.logsContainer` to
  `LogsViewer` without remounting the other tabs.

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
  scrolls away from live output. Rows are measured by the virtualizer's
  `measureElement` ref; do not call `measure()` on a font-size change — it
  resets starts and makes expanded structured/stack rows overlap neighbouring
  rows. The font-size `lineHeight` on the scroll container is enough for
  `ResizeObserver` to remeasure. Compact/Expanded is a global mode: a per-line
  expand override resets when `defaultExpanded` changes, so the dock and the
  right pane behave the same after a mode switch. With `logTheme: "match"` the
  log palette is `LOG_PALETTE_THEME`, built from `--bg-*`, `--text-*`,
  `--status-*` and ANSI tokens, so White, Black, GitHub Light, named and user
  themes recolour the console. The **level ramp** (ERROR/WARN/INFO/DEBUG text,
  badges and filter chips) is overlaid from `LOG_PALETTE_DARK/LIGHT` so it stays
  vivid red/amber/blue; do not use the muted status text tokens for level
  colours. `dark`/`light` remain forced slate palettes.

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
  in AGENTS.md §5; release reading and rollback never need it. There is still no chart
  repository browser or install-from-repo flow.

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
  value type scale: 14px, with `font-mono` only for identifiers/quantities
  (never `text-xs`, which made mono values smaller than sans values). Generic
  CR Overview omits the old "Status details"/"Specification details" sections
  and points nested values to Details/YAML instead.

- Workload Overviews (Deployment, StatefulSet, DaemonSet and **ReplicaSet**)
  show **Owner** in the Status block, next to the replica counts, as a
  `ResourceLink` when `metadata.ownerReferences[0]` exists. This keeps the
  Pod → ReplicaSet → Deployment path clickable from each overview; the old
  collapsed "Ownership" section was easy to miss.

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
- In YAML **edit mode** the toolbar has **Diff**, **Revert** and **Reload
  baseline**. The diff dialog compares the draft against the baseline (the
  object as loaded when editing started), shows Monaco's added/removed line
  counts, and offers **Compare with server** (refetch the live object, replace
  the baseline, diff again) and **Revert** (draft → baseline); the toolbar's
  Reload baseline does the fetch without opening the diff. `YamlDiffEditor`
  reports stats without ever calling `revealFirstDiff` from `onDidUpdateDiff`
  (that combination loops).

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
  The **details** YAML tab is unmounted on every inner-tab or resource switch,
  so its unsaved buffer lives in `lib/yaml-drafts.ts` (keyed by cluster +
  resource for the pane, by tab id for the dock) and is restored on mount — a
  switch must not re-read the live object over the draft or show one resource's
  draft in another, including another cluster. Apply, Cancel and closing a dock
  tab clear the entry; disconnect clears the cluster's entries. Never persist
  drafts in settings or main.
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
  table, not a modal and not a new window. It stays mounted beside the **Cluster
  overview** as well (the overview takes the table pane's place; the editor is
  still `side`), so switching clusters never replays its opening animation for
  tabs that were already open. Each pane has **Overview / Details /
  Events / Related / Map / Logs (Pods only) / Metrics / YAML / Files (Pods)** tabs (with the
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

- **Files** (Pods only) is the container file browser. It is only available when
  `settings.filesTab` is on (default **on**) and the Pod is actually usable:
  phase **Running** and at least one app or ephemeral container in `running`
  state. A CrashLoopBackOff pod with a Running phase but no running container is
  hidden. For pods with more than
  one app container the header offers a container picker (init containers are
  excluded — pods/exec cannot open them), plus a parent
  button, breadcrumb, editable absolute path and a name filter. Rows show
  name/size/modified/mode and symlink targets, plus two actions: **Open** (a
  file opens in a read-only Monaco preview capped at 2 MiB; a binary file gets
  a placeholder; a folder descends) and **Download** (native save dialog, then
  the saved item is revealed in the OS file manager; a folder becomes
  `.tar.gz`). Clicking the file name is the same as Open. Downloads have a
  Cancel strip; the last directory is
  remembered per container. This version is intentionally read-only (no
  upload/edit/delete). Missing shell/tar or a denied `pods/exec` gets an
  explicit explanation instead of a bare OCI error.

- **Events** filters by `involvedObject.uid` (fallback kind/name), follows every
  continue page (500 per page, 20 pages), and folds core `v1` and
  `events.k8s.io/v1` through `lib/events.ts` (`series.lastObservedTime` /
  `eventTime` / `lastTimestamp`, `series.count` / `count` / `deprecatedCount`,
  `regarding` vs `involvedObject`, `note` as the message). The Event table,
  overview and warning poll use the same helper, so Last seen/Count match
  `kubectl get events`. The **Events tab is hidden while the object has none**:
  a one-page (`limit=100`) probe runs on open and every 60s (the full page only
  loads when the tab is open), and the active tab stays visible even if events expire
  underneath it.

- **Related** replaces the direct "Owners" group with an **Owner chain** group
  built by `useOwnerChain` when ancestors exist: every level (Pod → ReplicaSet
  → Deployment → …) appears as clickable rows, not just the immediate owner.
  The tab is **hidden when the scan finds no relations**; its badge shows the
  total while the tab is closed. The scan runs for the active details pane, not
  only while Related is open, so it is one bounded scan per object version —
  do not turn it into a poll.
- **Map** (behind `settings.mapTab`, default **off**) is a root-centric,
  pan/zoomable graph of the selected object. It uses the same owner chain as
  columns (Ancestors → Owners → Selected) and `useRelatedResources` groups to the
  right. Group chips toggle groups, each group is capped at 30 nodes (the
  Related tab has the full list), and clicking a node opens it while keeping the
  Map tab. It is deliberately resource-scoped, not a cluster-wide graph.
