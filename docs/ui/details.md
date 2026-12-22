# UI: resource details and inner tabs

The details pane, per-kind Overview content, logs, YAML (tab, edit mode, dock
drafts), Files, Events, Related and Map.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Overview and Details share the same `p-3` inset, so switching tabs never
  shifts the content. Plain values carry a Copy button that fades in on hover and
  sits right after the value (a long value keeps it at the row edge, the button
  never reflows the row). It covers property rows, links and summary cards in
  Overview, metadata/owner chain and flat specification fields in Details; it
  copies the value itself, never the label. Labels/annotations copy `key=value`.
- Settings → **Resource views** configures the Details pane per
  `apiVersion|kind` (with `*` as the fallback for other/custom kinds): section
  order, hidden sections, the default expanded/collapsed state and hidden tabs
  (Events, Related, Map, Logs, Metrics, YAML, Files). It also controls the
  **Overview** sections of that kind. Overview layouts differ, so their list is
  discovered per kind while a resource is open and stored in
  `overviewSectionCatalog`. Defaults are "as now": all sections and tabs stay
  visible and keep their component `defaultOpen`. The order is applied by the
  `flex` columns in `DetailsTab`/`OverviewTab`; hiding the active tab falls back
  to Overview.

- Node overview's **Pods on this node** card has a compact hybrid filter:
  one term matches pod name, namespace or `namespace/name`; the count follows
  the matches and "Show all" expands the filtered list. While the section is
  open it leads with the **segment bar** — one segment per pod
  status tone with the count inside (healthy / warning / failed / other),
  tooltips per segment; the component is the shared `SegmentBar`
  (`design-system/components/SegmentBar.tsx`) also used by the cluster
  overview's Nodes-ready card.
  The header also carries **View pods on node**: it selects the Pods kind and
  pins a `Node` column filter for this node (`filters: { node: [name] }`),
  clearing the Pod search and Problems toggle first and unhiding the Node
  column, so the table scope is exactly the node. The chip stays in the table
  toolbar and can be removed to see every pod; a toast confirms the scope.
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

- Pod and workload **Environment** rows size the key column to the longest name
  (capped at 82% of the card): a long variable stays on one line while it fits,
  and only a pathologically long name wraps. The value keeps the remaining space.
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
  `⌘F`/`Ctrl+F` focuses **Find in logs** (the table search yields that
  shortcut); Enter/Shift+Enter walk the matches. All search controls live on
  one dedicated row under the toolbar: the timestamp toggle and the icon-only
  format picker, the modes (Highlight / Only matching / Hide matching), the
  search field (about 60% of the row, capped so the match arrows never wrap),
  then the `N / M` counter with ↑/↓. Regex and case are buttons **inside** the
  field, like the resource-list search; the three mode buttons are icon-only.
  Timestamps are off by default. The field takes focus when the Logs surface
  opens (first activation only), so the reader can type immediately. Search
  matches are highlighted inside the **active** structured format
  (compact/expanded/raw) instead of forcing the line back to raw text, and the
  raw format keeps the same scheme as the expanded tree: keys take the row's
  level tone, numbers and booleans keep their type colours, and string values
  stay plain white (`RawStructuredLine`). Hiding ANSI
  colours also drops the viewer's own text
  highlighting: tokens and the level tint go to the plain text colour (the
  level badges stay semantic). Match navigation scrolls
  instantly and reads the current index from a ref, so rapid ↑/↓ presses never
  drop a step. The search row leads with **Display**, then the structured-mode
  group and a small tone-coloured stream-state icon (`Live`, view paused,
  `Stream stopped/ended/error`, tooltip explains each); the source stays in the
  tab title and the container selector, so there is no extra source strip. The Follow toggle reads
  **Following / Paused** and the footer keeps counts without repeating the
  state. A stream error (or an unexpected end) raises an inline banner with the
  reason and **Reconnect**; a previous-instance snapshot only reports that it
  ended. The **Display** menu holds **Show timestamps**, the timestamp format,
  the reading switches (stack grouping, ANSI, **line numbers**, off by default)
  and the **font size** stepper (−/+, 11–18, shared with Settings); its icon
  shows a dot when a non-default option is on. **Word wrap** keeps its own
  button right after the stream-state icon. Next to **Tail lines** the **Time
  range** picker (All time / 5m / 15m / 1h) maps to Kubernetes `sinceSeconds`
  and reopens the stream. **Alt+click** on a level chip shows only that level;
  Alt+click again restores every level. The download button is a menu:
  **Download shown** vs **Download all buffered**. The log area is `role="log"`
  with a source label and a screen-reader hint for ⌘F/F3; the match counter is a
  polite live region. Structured keys take the row's level colour (error red,
  warn amber, info blue, debug/unknown muted) in raw and expanded alike, and
  string values stay plain white in both. Right-clicking a line opens
  copy/search actions (copy line, copy with timestamp, search or only-match a
  selection, copy all shown).
  `F3`/`Shift+F3` walk the matches, the search row adds **Clear filters** and a
  **Recent searches** menu, and a literal query is split into include terms
  (all must match) and `-excluded` terms — quoted phrases stay together, only
  include terms are highlighted, and `-excluded` lines are hidden from the
  rendered set (grep -v / Stern semantics). Every logs toolbar control uses the
  shared `Tooltip`, not a native `title`. The viewer is Radar's: level chips with
  counts, structured JSON/logfmt/zap-console summaries (level, logger, message,
  expandable JSON fields), ANSI, timestamp formats, stack grouping (including
  blank-line-separated Go frames), and a frozen reading window when the user
  scrolls away from live output. Rows are measured by the virtualizer's
  `measureElement` ref; do not call `measure()` on a font-size change — it
  resets starts and makes expanded structured/stack rows overlap neighbouring
  rows. The font-size `lineHeight` on the scroll container is enough for
  `ResizeObserver` to remeasure. Compact/Expanded is a global mode: a per-line
  expand override resets when `defaultExpanded` changes, so the dock and the
  right pane behave the same after a mode switch. The log palette is
  `LOG_PALETTE_THEME`, built from `--bg-*`, `--text-*`, `--status-*` and ANSI
  tokens, so White, Black, GitHub Light, named and user themes recolour the
  console. The **level ramp** (ERROR/WARN/INFO/DEBUG text, badges and filter
  chips) is overlaid from `LOG_PALETTE_DARK/LIGHT` so it stays vivid
  red/amber/blue; do not use the muted status text tokens for level colours.
  **Settings → Logs → Theme override** can render the whole log surface with
  another colour theme: the root carries `.theme-<name>` (+ `.dark` for dark
  themes), so its token block applies locally while portal menus stay on the app
  theme.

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
  `DIFF_COLORS_LIGHT` / `DIFF_COLORS_DARK` in `lib/monaco.ts` — Monaco's stock
  alpha is nearly invisible, and the two palettes keep the same alphas readable
  on light and dark canvases. The palettes also set `diffEditor.diagonalFill`
  and `diffEditor.border`: Monaco's stock grey hatch on the deleted-lines side
  ignored the theme and read as a stray stripe. The editor keeps
  `useInlineViewWhenSpaceIsLimited: false`, so a comparison is always
  side-by-side and scrolls instead of silently collapsing to one column.
  Helm stores `hooks[].last_run` as an **object** (`started_at`, `completed_at`,
  `phase`), not a string; map it to `lastRun` and render the phase/timestamp, or
  React throws "Objects are not valid as a React child" and blanks the window.
  Chart upgrade/reinstall is available through the optional Helm CLI described
  in AGENTS.md §5; release reading and rollback never need it. There is still no chart
  repository browser or install-from-repo flow. Release notes, values and
  rendered manifests render through the lightweight `CodeViewer` (pinned line
  numbers, copy, horizontal scroll) instead of Monaco, so large text opens
  instantly.

- Details → **Labels / Annotations** entries each have a remove (X) button with a
  confirmation dialog; it sends a merge patch with `null` for just that key. Both
  blocks are one **Related-style bordered list** (sorted by key): labels read
  inline as `key=value`, annotations put the value on the next line so long
  URLs/JSON stay readable, rows share a hairline and a hover tint, and Copy/
  Remove appear on hover. The
  `LabelsAnnotationsDialog` infers deletion when a line is removed from the
  textarea (a key present on the object but absent from the edited text becomes
  `key: null`); do not require the old explicit `-key` syntax only.

- Details → Metadata includes a **Controlled By** row: every
  `metadata.ownerReferences` entry renders as a `kind/name` link (Freelens uses
  the same label). The **Owner chain** section below still resolves the full
  ancestor path and follows Related's anatomy: a **This resource** panel followed
  by one **owned by** panel per level, each a bordered list with kind icon/column,
  name link, namespace and status on hairline rows. The same block shows
  **Managed Fields**
  (`manager: operation (subresource)`, timestamp on hover), finalizers as chips,
  a clickable **Namespace** (opens the Namespace details) and an **Age** toggle
  between relative and absolute time.
- Details → **Specification / Status** fields render as rows in one bordered
  Related-style list (key column, value, hover, copy); the shared primitive is
  `PropertyList`/`Property` in `DetailSections.tsx` — a rounded container with
  hairline dividers and a hover tint, used by every Overview (Pods, workloads,
  Nodes, custom resources) so key/value content reads identically across kinds.
  A nested object/array
  expands into a `card-inner` with `YamlValue` (the `yaml` serializer,
  `lineWidth: 0`), not a JSON pre or a recursive ad-hoc tree. Status values in
  Related rows, the details header and Overview status properties render
  through the shared **`StatusPill`** (badge + solid tone circle with a
  `--status-on-fill` glyph); Related rows use the `sm` size. Property values
  share one
  value type scale: 14px, with `font-mono` only for identifiers/quantities
  (never `text-xs`, which made mono values smaller than sans values). A
  `MiddleEllipsis` value takes the row's remaining width (`flex-1`), so widening
  the card reveals more of it instead of leaving a fixed "3…". Generic
  CR Overview omits the old "Status details"/"Specification details" sections
  and points nested values to Details/YAML instead.

- Workload Overviews (Deployment, StatefulSet, DaemonSet and **ReplicaSet**)
  show **Owner** in the Status block, next to the replica counts, as a
  `ResourceLink` when `metadata.ownerReferences[0]` exists. This keeps the
  Pod → ReplicaSet → Deployment path clickable from each overview; the old
  collapsed "Ownership" section was easy to miss. The Status card opens with
  the replica **segment bar** (Ready / Unavailable, counts inside) whenever the
  split is real; the same `SplitSummary` shows container readiness on a Pod and
  Succeeded/Active/Failed pods on a Job, and hides itself when everything is
  healthy so the property list stays quiet.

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
- Open Details sections use `content-visibility: auto` with
  `contain-intrinsic-size: auto 220px` (`.cv-auto`), so off-screen sections are
  not laid out or painted. An expanded menu inside a section forces
  `content-visibility: visible` so popovers are never clipped. Large
  multi-document diffs are progressive: over two documents and 80 KB the
  diff dialog lists documents with a changed dot and mounts Monaco only for the
  selected one; **Full diff** shows everything. Small manifests keep the familiar
  full diff.
- The YAML editor has an **Outline** panel (`YamlOutline`, toolbar toggle,
  **collapsed by default**; Settings → Editor → **YAML outline** opens it
  automatically) built from the document's mapping keys; clicking a row moves
  the cursor to that line. The outline is deferred (`useDeferredValue`) so
  typing a large manifest stays responsive. Monaco's stock YAML mode is only a
  tokenizer, so `lib/yaml-intellisense.ts` registers a completion provider with
  the common built-in keys/values and the keys already used at the same path.
  `lib/monaco.ts` must import the **suggest controller** and snippet
  contributions (`editor/contrib/suggest/...`, `snippetController2`) — the
  `features/suggest` entry point alone only registers inline completions and
  the widget never appears.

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
  tab clear the entry; closing a resource tab discards its pane draft
  (`discardYamlDraft`, ignoring the editor's unmount flush) and disconnect clears
  the cluster's entries. Never persist drafts in settings or main.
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
  row never grows/jumps when it appears. The first header row holds the kind
  badge, status and apiVersion; with
  Settings → Details → **Previous/next resource arrows** on (off by default) the
  two arrows sit between the status and the apiVersion. **Status badge next to
  kind** hides the status badge in that row (it is shown by default).
  **Namespace badge position** puts the namespace next to the kind (top,
  default) or next to the resource name (bottom). In the top position the row
  reads kind → apiVersion → namespace → status; in the bottom position
  apiVersion stays after the arrows and the namespace moves to the name row.
  The right
  end starts with Reload, the warm-yellow **Edit YAML** pencil and Delete;
  Expand, Minimize and Close form one grouped control. The whole icon group
  (`shrink-0`) never compresses when the pane narrows: the identity text
  truncates instead (apiVersion first, then the namespace badge, and the resource
  name last; kind and the icons keep their size), so
  Reload/Edit YAML/Delete/Expand/Minimize/Close stay clickable down to the
  editor's 320px minimum. Reload (clockwise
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
