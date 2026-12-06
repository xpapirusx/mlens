# Changelog (English)

Recent English release highlights. The complete, detailed version history
remains in `CHANGELOG.md` (Russian); every new user-facing batch should update
both files.

## v2.9.13 — 04.12.2026, 13:57

- Long mono values in the card (for example Node Deletion Timeout) take the
  row's full width again and reveal more when the card is widened;
  `MiddleEllipsis` no longer freezes at "3…".

## v2.9.12 — 04.12.2026, 01:35

- The resource card restores Radar's card anatomy: `.card-inner`/`.card-inner-lg`
  are nested cards again (base background, subtle border, 6/10px radius), while
  flat sequences (owner chain) use `.card-row`.
- Overview and Details now share one rhythm: 24px section indent, 8px property
  list gap, 160px label column; raw `rounded-* border` blocks in the main
  surfaces were replaced with the shared primitives.
- Long environment variable names size the key column to fit on one line while
  there is room (up to 82% of the card).
- Generic/CRD summary cards now live in a **Summary** section, and a container's
  CPU/Memory/Ports/Environment are a `PropertyList` inside its card, without a
  card inside a card.
- Details Labels/Annotations use Related's bordered-list rows with hover and
  Copy/Remove on the right.
- Owner chain, Specification and Status now follow the same Related-looking
  anatomy: group headers, bordered lists, hairline rows and hover; nested
  objects expand into a `card-inner`.

## v2.9.11 — 04.12.2026, 01:27

- Table row actions (⋮) reveal on hover after a 60ms intent delay with 3px
  travel; primary buttons get a soft brand glow.
- New badge tones: **protocol** (TCP/UDP), **structural** (ports/paths) and
  **note**; protocols in Service/Pod no longer borrow status colours.
- Helm values/notes/manifests open in the lightweight **CodeViewer** with line
  numbers and copy.
- Node Capacity/Usage shows **CertaintyGlyph** (`= ≥ ≤ ?`) so an unavailable
  value never reads as an exact zero.

## v2.9.10 — 04.12.2026, 01:10

- Details → Metadata now has a **Controlled By** row (`kind/name` link, like
  Freelens); the Owner chain section stays.
- Metadata also shows **Managed Fields** (`manager: operation`), finalizers as
  chips, a clickable namespace and an Age toggle between relative and absolute
  time.
- Resource table: a 4px accent bar on the selected row, the sort icon fades in on
  hover, the resize handle gets a hover line, cell links transition colour, and
  a row briefly flashes when a watch update changes it.

## v2.9.9 — 04.12.2026, 00:35

- The YAML editor has an **Outline** panel with click-to-jump navigation
  (toolbar toggle).
- YAML IntelliSense: common Kubernetes keys and values, plus the keys already
  used in the document.
- **Create** is now a menu: **Guided create**, **From snippet** and **Blank
  YAML**. The snippet library covers Deployment, Service, Ingress, ConfigMap,
  Secret, CronJob and Namespace.
- The outline is collapsed by default; Settings → Editor → **YAML outline** can
  open it automatically.

## v2.9.8 — 03.12.2026, 23:31

- Settings → **Resource views** now also controls Overview sections: order,
  visibility and the state used when the resource opens. The section list is
  specific to each kind and fills in when you open a resource of that kind.

## v2.9.7 — 03.12.2026, 14:19

- When the resource card narrows, the text truncates in the order apiVersion →
  namespace → resource name; kind and the buttons keep their size.

## v2.9.6 — 03.12.2026, 13:40

- New Settings → **Resource views**: per kind, reorder or hide Details sections,
  choose expanded/collapsed by default, and hide Events, Related, Map, Logs,
  Metrics, YAML and Files. Everything stays as before by default; other/custom
  resources share a fallback profile.

## v2.9.5 — 03.12.2026, 13:11

- The selected namespace is remembered per cluster and restored on the next
  connect: Pods, DaemonSets and every other kind reopen in the same scope you
  used last time.
- The namespace badge in the resource header sits next to the kind by default;
  Settings → Details → **Namespace badge position** moves it back to the name.
- In the top position apiVersion and the namespace swapped: the row now reads
  kind → apiVersion → namespace → status.
- When the resource card narrows, Reload, Edit YAML, Delete and the
  expand/minimize/close buttons keep their size and stay on the right; the text
  (name, namespace, apiVersion) truncates instead.

## v2.9.4 — 02.12.2026, 22:25

- A cluster opens as soon as `/version` answers: the namespace list and API
  discovery load in the background and no longer hold the tab.
- Connecting through an exec credential plugin (`kubectl oidc-login`) no longer
  hangs: the plugin runs non-interactively with a timeout, so the token refreshes
  silently, and a stuck process is killed instead of holding the cache lock.
- A dropped keep-alive connection is retried once, and every API request has an
  overall deadline instead of only a socket timeout.
- On quit mLens removes its temporary files (terminal kubeconfigs,
  `mlens-helm-*` and `mlens-pod-files-*`, including leftovers from a crash) and
  kills credential plugins that are still running. Imported kubeconfigs,
  including ones pasted as text, are kept.

## v2.9.3 — 02.12.2026, 21:41

- The previous/next open-resource arrows moved to the left, right after the
  resource status; Reload, Edit YAML, Delete and the window controls stay on
  the right.
- A new Settings → Details → **Status badge next to kind** switch hides the status
  badge next to the kind in the resource header; it is shown by default.

## v2.9.2 — 02.12.2026, 15:52

- Overview and Details in the resource card now start at the same left and right
  padding, so switching tabs no longer shifts the content.
- Values have a **Copy** button at the value's edge: in Overview (properties,
  links and cards) and in Details (metadata, owner chain, specification).
  Labels/annotations copy the key and the value. The icon appears on hover and
  never reflows the content.
- The previous/next open-resource arrows moved to Settings → Details and are off
  by default.
- The **Edit YAML** pencil in the card header got a warm yellow accent.

## v2.9.1 — 01.12.2026, 21:41

- Classic no longer plays the fold/slide animation when switching open
  resources: the details change instantly. The animation stays in Modern only.
- Clicking the Classic top tab strip no longer auto-minimizes the details, so the
  resource table cannot flash between switches.
- A hotbar folder opens on left click even after a tiny pointer wobble, and
  **Remove from hotbar** is no longer lost at the bottom of a folder-extended
  context menu.

## v2.9.0 — 01.12.2026, 20:48

- Cluster and resource tabs are no longer cut to a fixed width when there are
  few: the full name is shown first, and tabs shrink like browser tabs as more
  are opened.
- **Classic** layout (default): open resources live in one strip above the table
  toolbar, starting at the table's left edge; the catalog now reaches higher.
  The strip keeps its height with no tabs and stays visible when details are
  minimized; the content folds upward and the resource-card minimize chevron
  points up. Inactive tabs have a thin outline so they do not blend into the row.
  A close-all **×** sits next to the pane menu, and hovering a tab shows its
  kind/name/namespace. The previous layout is **Modern**, switchable in
  Settings → Layout.

## v2.8.3 — 30.11.2026, 22:31

- GitLab release builds run only from **Run pipeline**: pushes to master,
  branches and tags no longer create a pipeline. A tag ref publishes the
  installers to Nexus and creates the release; a branch ref only builds them.
- CI tests no longer download Electron, and the packaging jobs use the internal
  Electron mirror (Nexus) when it is configured.

## v2.8.2 — 30.11.2026, 22:20

- Switching a namespace back to **All namespaces** no longer looks like reopening
  the table: the last all-namespace list for that kind paints immediately and the
  watch resumes from its saved resourceVersion. A return within 15 seconds skips
  the full re-list.

## v2.8.1 — 30.11.2026, 18:39

- Tables now support **custom label/annotation columns**: Choose columns →
  Custom columns, pick the kind, source and key. The column is remembered for
  that kind (`apiVersion` + `kind`) across every cluster, sorts by value, and
  shows `–` when the label/annotation is absent.
- Added columns are listed and removable in Settings → Labels & annotations,
  next to the saved labels and annotations.

## v2.7.27 — 30.11.2026, 18:21

- Catalog search is fuzzy now: a matching group or CR API folder expands, the
  hits are highlighted, and the other kinds in that group stay visible but
  dimmed.
- Connecting a cluster loads the standard Kubernetes kinds first and CRDs right
  after, so the normal catalog is ready sooner.
- Tooltips no longer take half the screen: a tooltip or long status text is
  capped at 400 characters. The full text stays in Details.

## v2.7.26 — 30.11.2026, 18:10

- A ReplicaSet (and other workload) Overview shows its owner in the Status block
  again, as a link: Pod → ReplicaSet → Deployment is one click each.
- Collapsed resource tabs highlight on hover as a whole, not only their close
  button.
- Clicking a column header (including the empty space next to its label) sorts
  again. The single click waits 200 ms, so a double-click still fits the column
  and never changes the sort.
- CR column widths no longer jump on the first drag (the rendered widths are
  used) and a second double-click restores the previous width.

## v2.7.25 — 30.11.2026, 17:51

- A hotbar folder no longer disappears when several clusters are put into it:
  reordering tiles and auto-placing a new favourite keep the folder slot.
- The table's Status tooltip loads only when hovered (with a loading indicator)
  and shows at most 10 conditions; beyond that it points at the resource. Scrolling
  a list no longer pulls the status of every row.

## v2.7.24 — 30.11.2026, 16:57

- Tables with very long values (for example Fleet `Bundle` and
  `BundleDeployment`) no longer consume gigabytes of memory: scrolling stays
  responsive, while Details and YAML still show the complete object.
- Closing a cluster tab now releases that cluster's caches — access checks, Pod
  file history, YAML drafts and comparison selections.

## v2.7.23 — 30.11.2026, 14:47

- Settings and the changelog no longer jump while scrolling: a wheel over the
  title, the tab strip or the footer scrolls the content instead of sliding the
  whole dialog up, and the dimmed backdrop no longer flashes the page behind.
- A custom accent no longer hides text: the active settings row and links pick a
  readable accent shade for the theme, even with black on a dark theme or white
  on a light one.
- Opening the system colour picker for a custom accent no longer blanks the
  settings dialog: its content stays visible while the picker is open.
- The **Custom** accent control opens the picker again, anchored at the control
  instead of outside the window.

## v2.7.22 — 30.11.2026, 14:23

- Sorting moved to its own arrow button next to the column label. Clicking the
  rest of the header no longer sorts, so resizing the column or double-clicking
  to fit its width never changes the sort. Keyboard users keep Enter/Space on
  the focused header.
- Releasing a column resize no longer makes the table jump: the old width is
  not re-applied for a moment while the new one is saved.

## v2.7.21 — 30.11.2026, 13:55

- The **mLens version** in the status bar now has a tooltip explaining that it
  opens the changelog and the features tour.

## v2.7.20 — 30.11.2026, 13:33

- Double-clicking a column header fits that column to its title and its values,
  so names and statuses stop truncating. A single click still sorts, a second
  double-click restores the previous width, and dragging or double-clicking the
  column edge is unchanged.
- The cluster actions button next to **Customize catalog** now has a tooltip.
- The dock's **Terminal** tooltip opens above the dock instead of covering the
  terminal output.

## v2.7.19 — 30.11.2026, 00:50

- Shortcut hints and the `?` overlay now use your OS: ⌘ on macOS, Ctrl on
  Windows and Linux (the Windows build used to show ⌘ everywhere).
- Ctrl+K no longer opens the palette on macOS — only ⌘K does, so Ctrl+K keeps
  its shell meaning. A combo with an extra modifier no longer fires either.
- In a terminal on Windows and Linux the selection is copied with
  Ctrl+Shift+C; Ctrl+C still sends ^C to the shell.
- The G chords (Pods, Deployments, …) work on a Cyrillic layout.
- Every column of the cluster catalog is resizable now (only four were
  draggable before). The edge follows the cursor one-to-one instead of letting
  the flexible Cluster/Kubeconfig columns absorb the drag, and a double-click on
  an edge restores that column's default width.

## v2.7.18 — 30.11.2026, 00:26

- The application icon no longer carries a white background: the Windows taskbar
  and Explorer show it with transparent corners.
- The Linux `.deb` ships an application icon, so the menu and the dock show the
  mLens logo instead of an empty tile.

## v2.7.17 — 29.11.2026, 22:17

- Expanded **Favorites** in the sidebar now uses the same indent as pinned rows
  inside the other groups, so the list no longer starts flush with its header.
- CR rows inside a **Custom Resources** API-group folder sit one step closer to
  their folder, matching the indent of the other groups.

## v2.7.16 — 29.11.2026, 19:41

- Switching between cluster tabs no longer recomputes long-name truncation:
  inactive workspaces keep their layout, so “…” is already in place when the tab
  becomes visible.

## v2.7.15 — 29.11.2026, 19:31

- Cluster-table columns are resizable and the widths are remembered; rows are
  4px taller.
- Switching between cluster tabs is smooth: a short fade-in replaces the hard
  re-layout of a large table.
- The search regex button and the bottom-dock **collapse/expand** buttons now
  have descriptive tooltips.
- Favorites and pins use a dedicated token, and shell layers, switches and
  hover transitions use the shared theme tokens.

## v2.7.14 — 29.11.2026, 17:26

- Controls now share one geometry: the same radius and focus ring for inputs,
  search and buttons; table toolbar elements have one height.
- The table reads more evenly: status matches the other data, metrics are
  larger, and column headers are calmer; catalog secondary columns are larger
  too.
- Details show a visible keyboard focus on copy and section toggles, and
  unavailable actions explain why.
- Settings now has a separate **Logs** group — theme, font size and dock
  behaviour are no longer hidden inside **Terminal**.

## v2.7.13 — 29.11.2026, 17:02

- Typography now uses one `--type-*` ramp: text sizes are no longer expressed
  two different ways and follow the font-size setting consistently.
- Values in details and YAML blocks are larger (12px instead of 11px), and
  dialog titles are 16px.
- The **Table text size** setting now scales every table cell, including
  statuses and metrics.

## v2.7.12 — 29.11.2026, 16:32

- **Problems only** no longer resets when switching views or clusters.
- The catalog **Select all** checkbox shows a partial selection, matching the
  resource table.
- The cluster list scrolls horizontally on narrow windows instead of clipping
  columns.
- Tooltips are announced for composite elements too; neutral indicators and
  info banners follow the theme.
- YAML drafts save without stuttering on every keystroke, and a trailing
  newline no longer counts as a change.
- The **Comfortable** density uses 16px, staying on the shared type ramp.
- Bulk actions (**Labels**, **Annotate**, **Diff**, **Delete**) now show
  descriptive tooltips explaining what they do and why an action is unavailable.
- Descriptive tooltips added to **Quick filters**, **Create**, **Terminal** and
  **Customize catalog**.

## v2.7.11 — 29.11.2026, 16:23

- Resource actions respect the current identity's permissions: **Delete**,
  **Scale**, **Restart**, **Labels** and other unavailable operations are
  disabled with an explanation instead of failing after the click.
- **⌘K / Ctrl+K** no longer opens the command palette while you type in an
  input, the log search or the editor.
- Copying from logs, the terminal, the catalog and resource cards shows a
  consistent confirmation and reports an unavailable clipboard.
- Window controls, the table row menu and icon buttons now have a visible
  keyboard focus ring and accessible names.
- The bulk-selection toolbar stays put while the table scrolls.
- Column-width and bottom-dock resizing are smoother.

## v2.7.10 — 29.11.2026, 00:44

- IP addresses in resource details (**Pod IP**, **Host IP**, Cluster/External IP,
  Node and load-balancer addresses) use the same font as the rest of the text and
  follow the **UI font** setting. UIDs, images and paths stay monospaced.

## v2.7.9 — 29.11.2026, 00:24

- The container image reference in the Pod **Overview** no longer stays clipped:
  it fills the card, grows with the panel and only shows an ellipsis when it
  genuinely does not fit.

## v2.7.8 — 29.11.2026, 00:08

- The catalog (clusters and the resource list on the left) and the toolbar above
  the table now read at the same size as table rows. **Table text size** sets the
  shared base; **Table toolbar font size** adjusts the toolbar relative to the
  table.
- The open resource page (**Overview**, **Details** and the other tabs) also
  reads at the table's size: card values and property rows are larger.
- In the **Related** tab the rows are readable too: the resource name uses the
  table's size and the kind/namespace are larger. On a narrow panel the extra
  columns drop out, so the name no longer collapses to an ellipsis.

## v2.7.7 — 28.11.2026, 22:57

- In the Overview of a custom resource and a CRD the **Kind**, **API version**,
  **Namespace** and **Age** labels and values no longer stick to the panel edge;
  they use the same inset as the sections below.
- The custom resource Overview no longer repeats the status and
  `apiVersion · kind` line above the cards; the panel header already shows them.

## v2.7.6 — 28.11.2026, 22:26

- Clicking empty space in the table minimizes the resource panel and no longer
  closes the last open tab on a second click.

## v2.7.5 — 28.11.2026, 22:10

- In large clusters the **CPU** and **Memory** columns no longer lose values past
  the first page of metrics.
- **Service → Pods** and **workload → Pods** relations in the Related tab are
  found across the whole namespace, not only among the first 1000 pods.

## v2.7.4 — 28.11.2026, 15:37

- In **all-counts** mode the sidebar no longer reloads the counts of every kind
  each time you select a kind; the numbers stay in place.

## v2.7.3 — 28.11.2026, 14:34

- Log levels are vivid again: ERROR red, WARN amber, INFO blue and DEBUG grey,
  in the line text, level badges and filter chips. The log surface and body
  still follow the selected theme.

## v2.7.2 — 28.11.2026, 13:35

- **Theme gallery** with preview cards, search, Light/Dark/Custom badges and a
  clear current-theme marker.
- **User themes** as importable/exportable `mlens.app/v1` YAML or JSON files:
  light and dark variants, shell and terminal colours, JSON Schema, a watched
  `themes` folder, live reload, conflict handling and invalid-file reporting.
- **Accent colour** presets and a custom colour, with automatic contrast for
  labels and links.
- Separate **log font size** (11–18px); the virtual list remeasures rows.
- **Tooltips** flip and clamp to the viewport and use 12px text.
- **Middle ellipsis** for long names, UIDs, paths and image digests, with the
  full value in the tooltip and Copy action.
- **Density presets** Compact / Standard / Comfortable set row height, table
  text and toolbar text together.
- Table keyboard support: Home/End, PageUp/PageDown, ⌘A/Ctrl+A, Shift-click and
  Shift+Space range selection.
- Exit animations for menus, dialogs and toasts; one motion curve and a shared
  300ms disclosure clock.
- One two-layer keyboard focus ring across custom controls.
- Logs follow the selected theme, including White, Black and GitHub Light.

## v2.7.1 — 28.11.2026, 12:28

- Unsaved YAML drafts survive inner-tab, resource and cluster switches; they are
  scoped to one resource and cleared by Apply, Cancel or closing the dock tab.
- Readability pass: a standard 16px rem anchor, 12px `text-xs`, 14px `text-sm`,
  an 11px metadata floor, token-sized controls and rows that grow with the
  selected font size.
- Primary buttons, hotbar tiles and cluster avatars pick a readable black or
  white label; secondary/tertiary text meets AA in 19 themes.
- The all-theme contrast matrix runs in the local E2E suite.

## v2.6.37 — 28.11.2026, 11:16

- **Map** details tab: a pan/zoom graph of the selected object, owners and
  dependants, with group filters and fit-to-view.
- **Files** and **Map** moved to Settings → Details.
- The Events tab is hidden until the object has events; Related is hidden until
  relationships are found. Both show their count before being opened.

## v2.6.36 — 28.11.2026, 10:43

- **Port forward a Service**: the forward follows a new ready pod across a
  rolling update and shows both the Service and the current pod.
- Node **Capacity** is collapsed by default and follows the Resource usage card
  design: in use first, allocatable below, capacity in the header and a
  green/amber/red fill bar.
- **Ephemeral containers** appear in Exec, terminal and the Pod overview.
- Optional **Guided create** forms for common resources, with a YAML handoff.
- Memory quantities understand `m`, `u`/`µ`, `n` and exponent notation.

## v2.6.35 — 28.11.2026, 09:35

- **Events** follows every page and queries `involvedObject.uid`; time, count,
  source and object match `kubectl get events`, including `events.k8s.io/v1`.
- YAML edit mode gained **Diff**, **Revert** and **Compare with server**.
- Hotbar **folders**, rename and ungroup.

## v2.6.34 — 28.11.2026, 01:45

- Pod **Files** rows have Open and Download; folders download as `.tar.gz`.
- Tooltips on every resource-header button.
- The active tab scrolls into view in tight tab strips.

## v2.6.33 — 28.11.2026, 01:01

- Pod **Files** tab: container browser with breadcrumbs, path field, name filter,
  size, modified time, mode and symlink target.
- Multi-container pods get a container picker; the last path is remembered per
  container.
- Files work over `pods/exec` with no kubectl dependency and explain missing
  shell/tar or denied exec permissions.

## v2.6.32 — 28.11.2026, 00:29

- Pod overview **Pod settings**: `dnsPolicy`, `hostNetwork`,
  `enableServiceLinks`, `preemptionPolicy` and
  `terminationGracePeriodSeconds`, with defaults labelled.

## v2.6.31 — 28.11.2026, 00:08

- Stronger hover states across the shell, tables and catalog.
- Consistent mono styling for container names, including init and ephemeral.
- Launch parameters and neighbouring values share one 11px scale.
- Theme changes apply immediately and are confirmed with a toast.

## Earlier highlights

- Multi-cluster sessions, a cluster hotbar, cluster tabs, cross-cluster split
  screen and a catalog with favourites.
- A 1–4 pane, VS Code-like editor area with per-pane tabs, history, drag and
  split actions.
- Live watches and dense resource tables with regex search, label/annotation
  search, column filters, pinned columns, column widths and keyboard selection.
- Resource details with Overview, Details, Events, Related, owner chain, Map,
  Metrics, YAML and Pod Files, plus logs and terminal surfaces.
- Kubernetes operations: YAML apply, scale, restart, pause/suspend, CronJob
  trigger, delete modes, cordon/drain, debug shells, exec and port forwarding.
- Helm releases with history, rollback and optional CLI upgrade/reinstall.
- Optional metrics-server support, cluster CPU/memory charts and per-Pod/Node
  metrics; missing samples are always shown as `–`.
