# Changelog (English)

Recent English release highlights. The complete, detailed version history
remains in `CHANGELOG.md` (Russian); every new user-facing batch should update
both files.

## v3.3.3 — 21.12.2026, 16:12

- The terminal launcher moved to the left of the bottom dock header by default;
  Settings → **Terminal** → **Terminal button position** offers always left,
  end of tabs (just after the last tab) or always right, as before. Once a YAML
  or terminal tab is open it collapses to a compact **+** button with its
  dropdown menu beside it.

## v3.3.2 — 18.12.2026, 16:08

- Narrow resource-table columns now truncate long text on the right with an
  ellipsis by default. Settings → **Tables** → **Middle truncation** turns the
  previous middle-ellipsis behaviour back on, keeping both the start and end of
  a name.

## v3.3.1 — 17.12.2026, 23:08

- Inside the **CRD** catalog group the definitions folder is now called
  **Definition** instead of repeating «CRD».
- The resource card now also overlays the table toolbar (**Create**, **Reload
  data**, search and status), not just the table, so resizing it never shifts
  anything.

## v3.3.0 — 17.12.2026, 23:03

- The app now supports a Russian interface: **Settings → Appearance →
  Language** switches between **English** (default) and **Russian**. Settings,
  tooltips, dialogs and shell chrome are localized while Kubernetes object
  names and fields stay exactly as the cluster returns them.
- The **Features** tab in the version dialog is now **FAQ** (it was already a
  FAQ); the repository files are now `FAQ.md` and `FAQ.en.md`.
- The README was redesigned for GitHub with a logo, badges, table of contents,
  install, language, build, security and licensing sections.
- Also translated tooltips in the catalog, cluster tabs, hotbar, quick filters
  and search (including dynamic shortcut hints), plus catalog column and group
  headers.
- Expanded the Russian UI: Welcome page, resource tabs (Overview, Details,
  Events, Related, Map, Logs, Metrics, Files; YAML stays YAML), action buttons
  and menus (Create, Delete, Labels, Annotate, terminal), table column headers,
  relative dates and statuses, command palette, dialogs and most tooltips.
- Fixed remaining gaps: table search placeholders, catalog connection statuses,
  Node overview labels (Pods on node, View pods on node, Usage is not
  reported…), Nodes now reads «Ноды», and the Pod Forward action is now
  «Порты» with its intended colour preserved.
- Translated the **Cluster overview** page, Overview/Details property labels,
  the Related tab (including the live API note), the «No open resources» empty
  state and remaining resource dialog/card text; Pods stays «Pods».
- The resource card now opens **over** the table: resizing it no longer reflows
  the table, toolbar or the «loaded … · Live» footer.
- Settings → **About** gained a **Release notes & FAQ** button — the same window
  as clicking the version in the status bar.
- CRDs are labelled **CRD** in the catalog in both English and Russian.
- Translated «Permissions via ServiceAccount» and blast-radius reasons, the
  port-forward explanation, and log states (Following / Paused / Live / Stream…).

## v3.2.6 — 17.12.2026, 13:14

- **Show system namespaces** is now on by default: `kube-*` namespaces
  (including `kube-system`) appear in the namespace picker immediately. The
  switch in Settings → Sidebar and the namespace menu still hides them.

## v3.2.5 — 17.12.2026, 12:59

- Settings → **Data** gained a **Gzip API responses** switch: Kubernetes API
  requests can use gzip or be sent plain and uncompressed. Gzip stays on by
  default, as before.
- While gzip is on, **Gzip request types** checkboxes pick which request
  categories are compressed: Discovery, Lists & counts, Details & checks,
  Metrics and Mutations; unchecked categories use plain requests.

## v3.2.4 — 16.12.2026, 18:22

- Discovery status is compact now: an animated icon with a live percentage sits
  next to the cluster version in the catalog header. If some requests fail or
  discovery errors out, a banner is replaced by an exclamation icon whose
  hover/click tooltip lists the failures and offers smaller/larger text, Copy
  and Retry discovery.

## v3.2.3 — 15.12.2026, 22:00

- Discovery shows every CRD again: it now walks every served version of each API
  group, not only the preferred one. Labelify in
  `addons.cluster.x-k8s.io` (v1beta1 only while the group prefers v1) is back in
  the catalog.

## v3.2.2 — 15.12.2026, 16:31

- The resource catalog is no longer empty when a cluster opens: the standard
  Kubernetes 1.32 set (Pods, Deployments, Services, Nodes and more) is shown
  immediately while live discovery and CRDs load in the background and replace
  it.
- Kubernetes API responses are requested with gzip: large custom resource lists
  and the CRD inventory transfer much faster, so big pages (such as Host in
  `mgmt`) open noticeably sooner.
- Built-in discovery no longer waits for the full CRD inventory, and request
  concurrency is higher, so the catalog and CRDs appear faster.
- Closing a cluster now frees more memory: background discovery and namespace
  loading are aborted, watch reconnect timers are cleared, connection pools are
  destroyed, and RBAC snapshots and the decoded Helm release cache are dropped.
- Closing a resource tab discards its YAML draft instead of keeping it in memory.
- Large custom-resource lists (such as Host) drop their heavy `spec` before IPC,
  keeping metadata, status and printer-column fields; main explicitly releases
  its heap after big responses and cluster teardown, so memory actually drops
  after closing.

## v3.2.1 — 14.12.2026, 17:22

- The toolbar gained a **time range** picker (All time / 5 min / 15 min /
  1 hour) that limits the stream through Kubernetes `sinceSeconds`, alongside
  tail lines.
- **Display** gained a log font size stepper (−/+, 11–18) shared with Settings.
- **Alt+click** a level chip to show only that level; Alt+click again restores
  every level.
- Download is now a menu: **Download shown** or **Download all buffered**.
- Accessibility: the log area is `role="log"` with a source label and a
  screen-reader shortcut hint; the match counter is announced through
  `aria-live`.

## v3.2.0 — 14.12.2026, 17:01

- Stream state is a small icon next to the Compact/Expanded/Raw control with a
  tooltip: Live, view paused, stopped / ended / error. The mode control and the
  icon moved to the search row right after **Display**.
- A stream error or unexpected end raises a banner with the reason and
  **Reconnect**; the Follow toggle now reads **Following / Paused**.
- The **Display** menu on the search row (where the timestamp toggle used to be)
  holds **Show timestamps**, the timestamp format, stack grouping, ANSI and line
  numbers (off by default); **Word wrap** is a dedicated button right after the
  stream-state icon.
- Right-clicking a line offers copy line, copy with timestamp, search or
  only-match the selection, and copy all shown.
- `F3` / `Shift+F3` walk the matches; the search row gained **Clear filters**
  and a recent-searches history.
- Search accepts several terms (all must match) and `-excluded` terms that
  hide those lines; quoted phrases stay together and only include terms are
  highlighted.
- The INFO level colour is brighter — less theme-accent mixing, so it no longer
  looks washed out on dark or unusual themes.
- Structured keys follow the row's level (error red, warn amber, info blue,
  debug grey) the same way in raw and expanded; string values stay plain white
  in both.

## v3.1.9 — 14.12.2026, 15:19

- Log search is more compact: the field takes about 60% of the row (it no longer
  stretches to the edge) and regex/case are buttons inside it, like the
  resource-list search. The counter and ↑/↓ arrows stay on the same line.
- Timestamps are off by default; a clock button on the search row turns them on
  and an icon-only calendar button next to it picks the format.
- The INFO level colour is mixed slightly toward the theme accent; error and
  warning levels keep their vivid colours.
- Raw mode of structured logs is now coloured like compact: keys, strings,
  numbers and booleans are coloured while the rest stays plain; search
  highlights matches inside the chosen format (compact/expanded/raw) instead of
  falling back to raw text.
- The Highlight / Only matching / Hide matching buttons are icon-only with
  tooltips, so the search row takes less space.
- Match navigation jumps instantly (no smooth-scroll lag) and rapid ↑/↓ presses
  no longer drop a step.
- **Hide ANSI colours** now really turns the highlighting off: all log text
  falls back to the plain colour (no level tint, no key/value colours) while
  the level badges stay semantic.
- In raw mode string values are plain white like in compact; the level, keys,
  numbers and booleans keep their colours — no wall of green.
- In raw mode error/fatal lines tint their structural tokens (keys, numbers,
  booleans) with the theme's error colour; string values stay white.

## v3.1.8 — 14.12.2026, 14:49

- All log search controls now sit on one row under the toolbar: the three modes
  (highlight / only matching / hide matching), the search field, regex and case,
  then the match counter with the ↑/↓ arrows. The field takes focus as soon as
  the Logs surface opens, so typing works without a click; ⌘F/⌘Ctrl+F focuses
  and selects it.
- Every logs button now shows a shared tooltip instead of a native title —
  levels, container, tail lines, follow/stop, timestamp format and the search
  strip.

## v3.1.7 — 14.12.2026, 13:50

- The node overview has a **View pods on node** button that opens the Pods table
  with a Node filter for that node (the chip can be removed in the toolbar); it
  clears the previous Pod search and unhides the Node column first.

## v3.1.6 — 14.12.2026, 12:37

- The plus on an empty hotbar slot lists the **open cluster tabs** — one click
  adds that cluster to the slot (and to favourites); with no open tabs it opens
  the catalog. The list ends with **Open cluster catalog**.
- The catalog remembers a cluster's Kubernetes version after disconnect and keeps
  showing it in the Version column.
- The catalog is cleaner: the Namespace column is gone; the actions header and
  row trigger are an ellipsis (`…`), the checkbox, favourite star and menu have
  tooltips, and a hovered row animates a brand bar in on the left, tints with the
  same colour as a resource-table row and reveals the actions on hover (a
  favourite's star stays visible).

## v3.1.5 — 14.12.2026, 12:13

- A hotbar folder now shows a 2×2 mini-grid of its clusters' colours instead of
  a generic folder icon; its count badge got a cut-from-surface ring.
- Dragging on the hotbar is clearer: the tile lifts off and smoothly follows
  the pointer (slight lag, lift and shadow like a Dock; no inertia under reduced
  motion), slot gaps stretch, an insertion line appears, and a folder target is
  outlined.
- A button whose menu is open stays in its active look while the menu is shown.
- Buttons gained a loading state (dots over the label), used by confirm dialogs
  and port-forward; an icon-only button must now carry `aria-label` or
  `aria-labelledby` at the type level.
- One outline-icon stroke weight app-wide (1.75); status glyphs stay thicker.
- Keyboard hints on light themes are dark keys with a light legend.
- The 15m/1h switch in the cluster overview has a sliding thumb.
- Disabled `<Button>` no longer fades on top of the explicit disabled tokens.

## v3.1.4 — 13.12.2026, 22:40

- Overviews now follow the Related style: properties (Status, Pod settings,
  Scheduling, CR Specification/Status), Ports, Volumes, Volume mounts and
  ConfigMap/Secret data are one bordered container with hairline rows and hover
  instead of scattered cards and tables. A volume shows its type once, on the
  right; a mount chip opens the backing ConfigMap/Secret/PVC; Environment keeps
  its dark background but uses related-style rows.
- The Copy button no longer jumps to the far edge for short values: it sits
  right after the text, and middle truncation only kicks in for long
  identifiers.

## v3.1.3 — 13.12.2026, 22:05

- Losing the network or putting the machine to sleep no longer destabilises the
  app: table, details and events polling pauses, a calm "No network connection"
  banner appears, and data refreshes as soon as the connection returns.
- Failures stretch the next poll (15s → … → 5 minutes with jitter) instead of
  retrying every 15 seconds — most visible with exec authentication plugins,
  which are no longer spawned for nothing.
- A deleted object (404) stops polling: the tab is marked as removed, with no
  endless retries and no error spam in the log.

## v3.1.2 — 13.12.2026, 21:07

- **Settings → Accessibility**: reduce motion, larger targets, underlined links
  and high contrast — independent of the operating system settings.
- A readable UI font, **Atkinson Hyperlegible** (OFL), joins the font list;
  Latin uses it, Cyrillic falls back cleanly to DM Sans.
- Settings are grouped (Interface, Catalog, Data & tables, Details, Editors,
  Cluster, About) and long labels wrap instead of being truncated.
- Tooltips moved to the top layer through the Popover API: they no longer hide
  under dialogs or the dock, and the next tooltip opens faster (60ms) after one
  was just shown.
- Toasts can carry an action: **Open** for an applied YAML manifest and
  **Open** for a started port forward.
- The active resource-catalog entry now shows a calm 3px inset bar instead of a
  full-height line.

## v3.1.1 — 11.12.2026, 13:40

- A node's taints are visible immediately in Overview, no tooltip wait: instead
  of an "N taints" badge they render as a Related-style list (effect,
  `key=value`, added-at time and a short note), placed right after
  "Pods on this node".
- Pod tolerations use the same shape: effect, `key=value` (or `*`), the operator
  on the right and a one-line explanation instead of the old colour grid.

## v3.1.0 — 10.12.2026, 00:21

- The **Features** tab (in the release-notes window) is now a newcomer FAQ:
  what mLens can do and how to use it — from connecting a kubeconfig and
  searching tables to logs, the terminal, Helm and the app's limits.
- Cluster avatar letters no longer grow with the font-size setting or spill
  outside the tile: the glyph keeps a fixed size, the initials stay as before
  (three letters in the catalog and sidebar header), and unusually wide
  combinations are clipped inside the tile.
- YAML and Helm diffs no longer look foreign: the hatched block on the
  deleted-lines side follows the theme (instead of Monaco's stock grey), and a
  Helm revision comparison always stays side-by-side — a narrow window no longer
  switches it silently to the one-column view.
- A node's taints are visible immediately in Overview: instead of an
  "N taints" badge whose contents hid in a tooltip, they render as a
  Related-style list (effect, `key=value`, added-at time and a short note).

## v3.0.12 — 09.12.2026, 01:05

- Statuses gained pills with a status circle: the details header badge, the
  Overview status, Related rows and the node status now carry a solid coloured
  circle with a glyph (check/warning/cross) on the same-tone tinted background.
- TLS certificate expiry in Secrets is now three-stepped: red when expired or
  ≤7 days, orange at ≤30, amber under 90; the Overview banner shows the same
  graduation.
- Toolbar icons and sidebar/catalog/tab rows use a translucent hover overlay
  — one consistent tint on every theme, user themes included.
- Cluster avatars are back to the hotbar's rounded tile shape and follow one
  size scale; status dots (hotbar LED, sidebar header health, tabs) gained a
  ring cut from the surface they sit on.
- The cluster overview and the "Pods on this node" section show a stacked
  segment bar with counts inside (Ready/Not ready, pod statuses); the Capacity
  cards show used/free CPU and memory; the 15m/1h range is a segmented control.
- A resource Overview's Status section shows the same stacked bar for Pod
  container readiness, workload replicas (Ready/Unavailable) and Job pods
  (Succeeded/Active/Failed) — only when the counts actually split.
- The catalog hovers clearly: the whole row takes a solid tint and
  ticked rows stay highlighted under the cursor.
- Disabled buttons read as disabled (explicit tokens, not a faded hover);
  kbd chips gained the pressed-key relief.
- YAML diffs are easier to see on dark themes: light and dark themes use
  their own added/removed line tints.
- Settings: Layout style, Resource counts, table density and every position
  picker (cluster tabs, hotbar, resource catalog) are chosen from description
  cards instead of a dropdown; the cards take the full width and wrap instead
  of squeezing into a narrow column.
- Windows High Contrast (forced-colors): menus, dialogs, badges and status
  dots get explicit system outlines.

## v3.0.11 — 09.12.2026, 00:34

- Calmer, quicker motion: hover/buttons use 100ms linear; menus, dialogs,
  tooltips and toasts enter over 200ms and leave over 100ms with
  `ease-out-cubic` and `@starting-style` (no first-frame flash). All of it is
  `prefers-reduced-motion` guarded.
- Hidden tabs/panes stop doing background work: Logs does not open the stream,
  Metrics does not wake the collector, and Files does not run `pods/exec` until
  the surface is on screen. Off-screen Details sections are not rendered
  (`content-visibility`).
- Error copy uses the calmer `Could not …` wording instead of `Cannot …`.

## v3.0.10 — 09.12.2026, 00:03

- Shortcuts are rebindable in **Settings → Shortcuts** with duplicate warnings
  and one/all reset.
- With CPU/RAM enabled, clicking the status-bar readout opens **Performance**:
  User Timing (`list.fetch`, `table.filter`), JS heap and the request governor
  queue, 429 count and `Retry-After` pause.
- Kubernetes requests are rate/concurrency-limited per cluster; a 429 pauses the
  queue. Hidden cluster tabs and a hidden window pause fallback polling, errors
  stretch the interval, and watch reconnects back off with jitter.
- Large multi-document YAML diffs render progressively: a document list plus
  Monaco for the selected document, with a **Full diff** toggle.

## v3.0.9 — 07.12.2026, 21:56

- **All fields** search now works against real clusters: Kubernetes list/watch
  items often omit `apiVersion`/`kind`, so ConfigMap/Secret keys and Pod
  node/IP/ports, Service, Node and Event fields were not matching. The kind now
  comes from the selected table.

## v3.0.8 — 07.12.2026, 21:41

- **All fields** now matches ConfigMap `data`/`binaryData` keys and Secret
  `data`/`stringData` keys (values are not scanned).

## v3.0.7 — 07.12.2026, 16:10

- The **Loading resources…** empty state brings the spinner back, with a very
  light gradient, a neutral thin progress line at the bottom and a smoothly
  climbing percentage (an indicator, not server-reported progress).
- **YAML**, the **terminal** and **logs** can now override the app theme on
  their own: Settings → Editor / Terminal / Logs offers any colour theme. The
  separate light/dark switch is gone — the chosen theme decides the variant.

## v3.0.6 — 07.12.2026, 15:53

- The toolbar search box and namespace picker resize from their left edge (the
  right-aligned group keeps the right end fixed): drag right to narrow, left to
  widen. Double-click restores the default. The width is a setting and applies
  to every cluster (also editable in Settings → Data & tables).

## v3.0.5 — 07.12.2026, 15:39

- **All fields** starts enabled but can be switched off to search names only;
  choosing labels or annotations turns it off automatically, as before.

## v3.0.4 — 07.12.2026, 15:33

- Table search now defaults to **All fields**: name, namespace, UID, labels and
  kind-specific values. Pods match node, IP, container ports and status reasons;
  Services match selector/ports/IPs; Nodes match addresses and versions; Events
  match message/reason. Label/annotation modes and regex remain; a CRD that
  reuses a built-in kind name only gets the generic fields.

## v3.0.3 — 07.12.2026, 15:08

- The **Hide / Show hotbar** eye now sits in the tab strip's left control group,
  after **Catalog (home)** and before the previous/next arrows.

## v3.0.2 — 07.12.2026, 14:49

- The top bar is 3px taller (39px), so the macOS window buttons and the cluster
  search no longer feel cramped; the tab strip keeps its normal left edge.
- Home, previous and next cluster tabs now have tooltips.

## v3.0.1 — 07.12.2026, 13:31

- Settings → **Layout & position** now holds every layout choice in grouped
  sections (**Resource tabs / Cluster tabs / Clusters & hotbar / Panels**); the
  separate Hotbar page is gone.
- Open resource tabs: **Classic** (above the table), the new **Classic down**
  (below the table, above the dock) and **Modern**. The open-cluster tab strip
  can move to the bottom; with a bottom hotbar the tabs sit above it, then the
  status bar.
- The hotbar can sit on the left, right or as a bottom bar, and the resource
  catalog on either side. The bottom bar's height drag (40–200px, double-click
  resets to 56px) also scales its tiles and icons.
- The eye button in the cluster tab strip hides the hotbar (Eye) and shows
  EyeOff to bring it back; the eye and the new-cluster plus now have tooltips.

## v3.0.0 — 07.12.2026, 13:21

- The catalog opens on a **Welcome to mLens!** screen again: the mark, a short
  explanation and two rows — **Browse Clusters in Catalog** and
  **Open a Terminal**. Welcome is the first catalog sidebar row (also in the
  collapsed rail); Browse switches to the cluster list.
- The **Home** button opens Welcome, while the new-cluster plus (`⌘N`, the
  hotbar catalog tile, **Back to catalog**) goes straight to the cluster list.
- **Open a Terminal** starts a real local shell at the bottom of the Welcome
  screen, with no cluster and no generated kubeconfig; the terminal header's X
  closes it.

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
