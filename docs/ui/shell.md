# UI: application shell

Window chrome: connecting screen, cluster tabs, editor panes, command palette,
cross-cluster split, sidebar collapse, hotbar, settings dialog, dock, menus,
corner style, smooth wheel and motion.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Welcome (catalog home, Freelens): the catalog opens on **Welcome**, a centered
  column with the mLens mark, the **Welcome to mLens!** accent heading, one short
  paragraph about kubeconfig-sourced clusters and two action rows —
  **Browse Clusters in Catalog** (switches to All clusters) and **Open a
  Terminal**. Welcome is a catalog view selected by the first sidebar row (also
  in the collapsed icon rail), not a modal; Browse is one click away. The
  terminal is a real local shell at the bottom of the welcome area (340px,
  `TerminalView`), opened without a cluster context so no terminal kubeconfig is
  written; its header X closes the panel and unmounts the PTY. The view lives in
  `catalog-store` (`catalogView`). **Home** and the first launch show Welcome;
  the **+** new-cluster button, `⌘N`, the hotbar catalog tile and **Back to
  catalog** open the **All clusters** view directly, so adding a cluster never
  costs an extra Welcome→Browse click. Do not fake the terminal with static
  text, and do not make Welcome the only way to the catalog.

- Connecting screen: a **circular** spinner (never a rounded square) over the
  cluster tile, a real three-step checklist driven by `ClusterSession.connectStage`
  (`api` → `namespaces` → `discovery` → `done`) with checkmarks/spinner/pending
  dots, a progress bar fed by `connectPercent`, and the percentage in the bottom
  row next to Cancel. Steps are set by `session-store.initialize()`, not faked in
  the component.

- Sidebar order (Freelens): Favorites, Nodes, Workloads, Config, Network, Storage,
  Access, Cluster, Helm, Custom Resources. Nodes is the only direct top-level row;
  Namespaces and Events live inside **Cluster**. Config = workload configuration
  (ConfigMap/Secret/HPA/VPA/PDB/PodTemplate); Access = ServiceAccounts, RBAC and
  CSR; Cluster = Namespace, Event, Lease, APIService, ControllerRevision,
  FlowSchema, ResourceQuota, LimitRange, webhooks, admission policies and
  Priority/RuntimeClass. Custom Resources contains Definitions + one child per
  API group. Group headers and kind rows are 28 px; counters are 10 px mono with
  tabular-nums. The catalog search is **fuzzy** (case-insensitive substring plus
  subsequence: `rs` → ReplicaSets) and keeps context: a group or CR API folder
  with a hit stays expanded with **all** its kinds, matched rows get the accent
  background and the rest are dimmed; folders without a hit are hidden. A new
  term expands hits even if the group was collapsed earlier; collapsing it during
  the search is local to that search and is reset on the next term.
- Sidebar chrome details: the cluster header avatar is a circle on the shared
  `.cluster-avatar` scale and its health dot uses `.status-led` (a ring cut
  from the carrier surface); kind/group rows hover with the `--overlay-hover`
  ink alpha; the active kind row keeps the accent tint and renders its label
  in medium weight; the Favorites separator is the blend-mode
  `.hairline-blend` line, which adapts to themed sidebar backgrounds.
  Discovery state is a compact indicator next to the cluster version in that
  header, never a banner in the sidebar body: while discovery runs it is an
  animated spinner with the live percentage from main (`resourcesDiscoverProgress`),
  and a partial/failed discovery is an amber/red exclamation icon. Hovering or
  clicking the icon opens a tooltip-style popover with the failing requests and
  buttons for smaller/larger text, Copy, Retry discovery and Close.

- Cluster tabs (open clusters) and editor tabs (open resources) are separate
  rows. **Settings → Layout & position → Cluster tabs position** keeps the strip above the
  cluster frame (default) or moves it to the bottom; when the hotbar is also at
  the bottom the tabs sit directly **above** the hotbar, then the status bar.
  Do not turn the app into a browser-style single tab bar. Cluster tabs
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
  tab has no tooltip. Home, hide-hotbar, previous and next carry their own
  tooltips. The 39px top bar keeps the macOS traffic lights vertically clear of
  this strip, which keeps its normal left edge (no extra gutter). The
  context is not repeated — the tab already carries the cluster name.
  Tabs are content-sized (`flex-auto`, `max-w-[max-content]`): with one or two
  open clusters the full name is visible (no hard 14rem cap), and as more tabs
  open they shrink like browser tabs toward the 7rem minimum before the strip
  scrolls. The **new-cluster plus and the split menu sit right
  after the last cluster tab** (not pinned at the far right); the open-count
  stays right-aligned.
  **Settings → Layout & position → Layout style** chooses **Classic — tabs
  above the table** (default), **Classic — tabs below the table** and
  **Modern**. Classic up puts the open resource tabs in a strip above the table
  toolbar, starting at the table's left edge (the resource catalog sidebar now
  reaches up to the cluster tabs). Classic down keeps the same strip but renders
  it below the table, directly above the terminal dock. A hairline border on the
  inner edge divides the strip; it is always present (it keeps its height with
  no tabs) and stays visible when the details pane is minimized. Classic
  switches resources and hides/shows the details **instantly** — no drawer/fold
  animation; the resource-card minimize chevron points up. The
  close-all **×** sits next to the pane overflow menu, and hovering a resource
  tab shows a tooltip with kind/name/namespace. With split panes a small 1/2
  switcher chooses which pane's tabs the strip shows. Resource tabs use a
  slightly rounder chip, a theme-elevated row, a thin outline on inactive tabs
  and a fainter transparent hover silhouette than cluster tabs; the minimize
  chevron is flipped only here. Modern keeps the current per-pane tab strips inside the details
  pane and the restore tray above the dock.
  The table
  toolbar (Create, Reload data, Search, live status, filters) spans the full
  content width; the editor area is a root-level **overlay** (absolute
  right-hand card with its own shadow) that paints **above both the toolbar and
  the table** rather than shrinking them — resizing the card never reflows
  Create / Reload data / the table or the footer (`loaded … · Live`), and the
  toolbar/table stay at full width underneath. It holds 1–4 panes (2×2 max),
  each with its own VS Code-like tab strip (hidden in Classic, where the top
  strip replaces it):
  drag to reorder, drop onto another pane to move a tab, middle-click or the
  context menu to close (Close/Close others/Close to the right), Split right /
  Split down, and an overflow menu with every tab plus split actions. Tabs use
  the same content-sized flex rule as cluster tabs: full names while there is
  room, then browser-like shrinking toward 6.5rem before the strip scrolls;
  **Close all tabs** lives in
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

- Resource catalog side: **Settings → Layout & position → Resource catalog position** puts
  the cluster sidebar on the left (default) or the right of the cluster frame.
  The resize handle moves to the inner edge and its drag is mirrored, so
  dragging toward the window edge widens the sidebar on both sides. Session
  `sidebarWidth` and the collapsed icon rail keep working unchanged.

- Status bar: with **Settings → Data → CPU/RAM** enabled, the CPU/RAM readout is
  a button that opens **Performance** — live renderer User Timing samples
  (`list.fetch`, `table.filter`), JS heap, and the main-process request-governor
  table (running/queued, completed, 429s, last/avg/max latency, Retry-After
  pause). **Clear samples** and **Copy report** live in its footer. The readout
  stays a plain label when the setting is off.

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
  repositioning; never gradient avatars. **Settings → Layout & position → Hotbar position**
  places it as a **left** rail (default), a **right** rail, or a horizontal
  **bottom** bar above the status bar; the bottom bar keeps the same tiles/flows
  but ignores the rail width. Side rails keep the **width** drag on their inner
  edge (pointermove writes `--shell-hotbar-width` straight to the DOM; one
  `hotbarWidth` commit on pointerup, double-click resets to 75). The bottom bar
  has its own **height** drag on the top edge (`settings.hotbarHeight`,
  40–200px, default 56, double-click resets): tiles are
  `min(hotbarIconSize, height − 16)`, so shortening the bar shrinks the icons
  and lettering live instead of clipping them. The **eye button** sits in the
  cluster tab strip's left control group, directly after **Home** and before
  the previous/next arrows, and hides/shows the hotbar
  (`settings.hotbarVisible`; Eye while visible, EyeOff while hidden) with the
  same tooltip; the new-cluster plus carries its own shortcut tooltip. All hotbar settings live in
  **Layout & position** together with the tab and panel positions. The tile size
  is `settings.hotbarIconSize` (24–64px). Both live in CSS vars
  (`--shell-hotbar-width`, `--shell-hotbar-icon`, derived
  `--shell-hotbar-tile` = min(icon, rail−12)) so the cluster-tab strip's
  home/arrow block above the left rail moves with it. The rail goes down to
  30px; below 60px the `‹ index ›` page picker collapses into
  one button with a tooltip and the page menu, and the tile initials shrink
  progressively (3 → 2 → 1 letter, thresholds 34/24/14px; 0 below that) so a
  narrow rail still identifies the cluster. `settings.hotbarSlotsPerPage`
  (4–20, default 10) sets the page capacity — `slotCount` is derived in the
  component, and pages are trimmed/padded to it when favourites are re-slotted,
  so shrinking the page must not silently drop a favourite. **Show empty slots**
  (`settings.hotbarShowEmptySlots`, default on) draws dashed placeholders for
  free positions; off keeps them invisible until hover. Clicking a plus/empty
  slot lists the **open cluster tabs** (`useChromeSessions`): clicking one moves
  it into that slot and adds it to favourites, reusing no-second-slot rule;
  with no open tabs the plus opens the **catalog**. The picker ends with **Open
  cluster catalog** (`MenuItem` after a separator). The resize writes only
  `--shell-hotbar-width` on `<html>`: never set `nav.style.width` imperatively,
  because React owns that inline style and the next render would leave the rail
  at its class width. The main settings
  sanitizer must slice `hotbarPages`/`hotbarSlots` to this configured capacity
  (never a hard-coded 10), or contexts beyond ten can never be persisted.
  **Folders**: a tile's context menu creates a folder or moves the cluster into
  an existing one; the folder tile opens its members (click to connect), rename
  and ungroup. A folder tile shows a **2×2 mini-grid of its clusters' colours**
  (a single-member folder shows that cluster's tile), not a folder glyph; its
  count badge carries a cut-from-surface ring (`.hotbar-badge`) so it reads on
  the tile. A left click still opens the folder after a small pointer wobble:
  hotbar reordering uses the custom pointer drag (no HTML5 `draggable`), so only
  a drop on another slot suppresses the click. While an item is dragged a
  floating ghost tile (`.hotbar-drag-ghost`, body portal, `pointer-events: none`)
  follows the pointer via a rAF loop with a soft lag (lerp 0.32, snapped when
  motion is reduced), scaled 1.06 with a drop shadow; the source tile stays
  dimmed in place. The slot gap stretches from 12px to
  18px and a 2px insertion line (`.hotbar-drop-line`) renders on the target's
  leading/trailing edge by drag direction; dropping on a folder keeps its ring
  (the drop means "group into folder"). **Remove from hotbar** sits near
  the top of the cluster menu, not after the folder/colour/connect sections, so
  adding folders cannot push it out of view. A folder slot is stored as
  `folder:<id>` in `hotbarPages`, the
  folder itself in `settings.hotbarFolders`; members stay favourites and are
  never auto-placed as separate tiles. `sanitizeSettings` validates
  `folder:<id>` slots only when the same patch changes `hotbarFolders`; a
  pages-only write (page add/remove, reorder, auto-placement of a new favourite)
  must leave existing folder slots alone, otherwise folders vanish from the
  hotbar. **Custom tile names** live in
  `settings.hotbarNames` (context menu → Rename hotbar name…); they change the
  tile initials and tooltip only, never the cluster name, and an empty value
  resets to the derived short name. The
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
  current pages are grouped in the nav: **Interface** (Appearance,
  **Accessibility**, **Layout & position**, **Shortcuts**), **Catalog**
  (Catalog, Sidebar, Cluster colors), **Data & tables** (Data, Tables),
  **Details** (Details, Resource views, Labels & annotations), **Editors**
  (Editor, Terminal, Logs) and **Cluster** (Clusters, Kubeconfig sources,
  Helm, Proxy, PATH, My permissions) plus About. Group labels disappear while
  the page filter is active; instead of an ellipsis, nav labels wrap so a long
  localized name is never unrecoverable. **Appearance** starts with the
  **Language** choice (`settings.language`: English default, Russian): the
  renderer dictionary (`lib/i18n.ts` + `lib/i18n-ru.ts`) translates settings,
  tooltips, dialogs and shell chrome, never Kubernetes object data; missing
  entries fall back to English and `AppShell` marks `<html lang>`. **Accessibility**
  holds the app-level reduce-motion, larger-targets, underline-links and
  high-contrast flags.
  **Shortcuts** records a new combo per command, flags duplicates, and resets
  one or all; the stored map is `settings.shortcutOverrides` and an empty value
  unassigns the command. **Data** holds auto-refresh, Live watches, Reduce API
  load and **Gzip API responses**; while gzip is on, a stacked **Gzip request
  types** field shows checkboxes for Discovery, Lists & counts, Details &
  checks, Metrics and Mutations (`settings.kubeGzipKinds`, all on by default).
  Rows live in a `Card` (rounded
  surface, `divide-y`); `Field` is one row — label and hint on the left, control
  on the right, or `layout="stack"` when the control is a multi-card choice that
  needs the full width. Choices where each option deserves a description —
  **Layout style**, **Resource counts**, table **Density**, and every position
  picker (cluster tabs, hotbar, resource catalog) — use the
  `ChoiceCards` radiogroup (small cards, accent tint + check on the selected
  one, wrapping when the body is narrow)
  instead of a `Select`. A new group means a new entry in `SETTINGS_PAGES` plus a
  `{page === "…" ? <Card>…</Card> : null}` block; do not bring back the old
  single-scroll list of `Section`s.

- Terminal surface follows the app theme's ANSI palette (light on light
  shells, the theme's dark palette otherwise); **Settings → Terminal → Theme
  override** can use another colour theme's palette. Each named theme ships its
  own ANSI palette. GitHub Light and White are the forced-light shell themes;
  the terminal chrome follows the app surface. Pod logs follow
  `settings.logThemeOverride` through `LogPaletteContext` (empty = app theme;
  the override applies the chosen theme's token block locally). The container
  sets `color-scheme` from the chosen palette so ANSI `light-dark()` colours
  stay readable. Logs are Pod-only.

- Dock: the **Terminal +** launcher sits on the **left** of the header by
  default, before the tabs, including when every tab is closed. **Settings →
  Terminal → Terminal button position** (`settings.dockLauncherPosition`) offers
  three placements: `left` — always before the tabs (default); `tabs-end` — right
  after the last tab (the tab strip sizes to its tabs and the launcher moves with
  them, with the remaining free space before the window controls); `right` —
  always pinned before maximize/collapse, restoring the earlier arrangement.
  With no tabs it is the labelled Terminal split control; once any YAML, terminal
  or log tab is open it collapses to a compact **+** plus the adjacent **▾**
  menu in every position (tabs still scroll/drag normally). Clicking
  **Terminal +** or the compact **+** opens a local shell in the active context
  immediately;
  the adjacent chevron menu plus `⌘⇧T` open Pod exec and Create-from-YAML (any
  connected cluster, namespace, pod exec, container, shell). Keep the one-click
  plus behaviour. Dock tabs (terminals, YAML and Pod logs) are **draggable**:
  dropping one onto another reorders `dock.tabs` and keeps the active tab; the
  same id-keyed panes keep their Monaco/xterm state. Terminal tabs are
  larger, the active tab is highlighted across the whole chip in brand blue, and
  its close X is always visible. `settings.dockFontSize` (Settings → Terminal →
  Dock menu font size) scales the tab strip and header controls only; the xterm
  font size stays independent. Dock header tooltips open **above** the dock, so
  hovering the Terminal + control never covers the terminal output.

- Window dragging: the shell root is `-webkit-app-region: drag`, but the
  content pane (`main`), pane dividers, table rows, scroll areas, terminals and
  editors are `no-drag` so text can be selected/copied and panes resized.
  Dragging the window works from the shell chrome (top bar, hotbar rail,
  cluster tabs, status bar). Chrome labels are `user-select: none`; `main` and
  dialogs allow text selection.

- The status-bar `mLens vX.Y.Z` label is a button with a **tooltip** (version plus
  "open the changelog and the FAQ"): it opens `ChangelogDialog`
  with four tabs — **Changelog** (full `../../CHANGELOG.md`), **Changelog (EN)**
  (recent `../../CHANGELOG.en.md` highlights), **FAQ** (`../../FAQ.md`, Russian
  newcomer FAQ) and **FAQ (EN)** (`../../FAQ.en.md`). The minimal
  Markdown renderer keeps the `current` badge, Close/X/Escape and only the
  active list scrolls; the tab strip is outside that scroll region and must not
  be positioned with negative margins (it overlapped the text). The renderer
  understands `## ` headings, `- ` bullets and inline `**bold**`/`` `code` `` only —
  the FAQ uses those three, never `###`, tables or links. Every
  user-facing batch must update `../../CHANGELOG.md`, `../../CHANGELOG.en.md`,
  `../../FAQ.md` and `../../FAQ.en.md` when a capability changes, and the README
  highlights; keep the version in the shipped changelogs in sync with
  `package.json`. Never replace it with a dead "About" line. Settings → **About**
  also offers **Release notes & FAQ**, which closes Settings and opens the same
  `ChangelogDialog` (so the version click does not need to be discovered).
- The native **File / Edit / View / Help** menu also drives the renderer through
  `app:menu-command`: Add Clusters, Settings (⌘,), Command Palette (⌘K), Toggle
  Sidebar, Changelog, Third-party notices, Kubernetes docs and About. Keep the
  menu and the AppShell listener in sync; renderer shortcuts such as ⌘W and
  ⌘B stay in the renderer (no menu accelerator).

- **Shortcut labels follow the OS.** `src/renderer/lib/shortcuts.ts` owns every
  combo and its per-platform spelling: `shortcutText` / `shortcutTokens` render
  ⌘⇧B on macOS and Ctrl+Shift+B on Windows/Linux, `matchesShortcut` matches the
  event strictly (`Mod` = ⌘ on macOS, Ctrl elsewhere), `terminalCopySpec` gives
  ⌘C on macOS and Ctrl+Shift+C on Windows/Linux where Ctrl+C stays the interrupt
  key. The `?` overlay is generated from that table, and tooltips / `kbd` hints
  / the command palette read the same source — never write a literal ⌘ into a
  component, or the Windows and Linux builds show a Mac key.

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

- **Overview style** (`settings.clusterOverviewStyle`: `cards` | `compact`,
  default cards) changes the cluster overview's top count grid. Compact rows
  keep the same values/hints without the card surface. Value changes use the
  short `motion-count` rise.

- The editor area can be minimized without closing it: keep every pane's tabs,
  set `editor.minimized`, and restore from the tray above the dock. `⌘⇧B` /
  `Ctrl+Shift+B` toggles minimize/restore; `⌘B` / `Ctrl+B` remains the
  catalog-sidebar toggle. Clicking anywhere outside the editor area (sidebar,
  table chrome, dock, top bar…) also minimizes it; clicking a resource row is
  excluded and opens/restores the editor as usual. Switching clusters from the
  cluster tab strip or the hotbar is also excluded, so the previous cluster's
  open resource stays restored when you come back. Dialogs, menus and the
  restore tray and the Classic resource-tab bar never trigger the auto-minimize
  (clicking a top resource tab must not minimize the pane it is switching).
  Tray tabs themselves highlight
  on hover (surface + border + text), not only their close button, so the
  collapsed strip reads as clickable on every tab.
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
  Menus, dialogs and toasts use `useAnimatedPresence` so the exit class runs
  before unmount. Hover/control transitions are **100ms linear**
  (`--duration-hover`); panels enter over **200ms** and leave over **100ms**
  with `--ease-out-cubic`, and use `@starting-style` so the first painted frame
  starts from opacity 0 / scale 0.96 rather than flashing the final state.
  Tooltips reuse the same 100ms fade/translate. The disclosure panel/caret keep
  `--duration-disclosure` (300ms). Every motion class is guarded by
  `prefers-reduced-motion`.
- Row hover actions (the table's ⋮ menu) use Radar's hover reveal: 60ms intent
  delay, 200ms in / 120ms out and 3px travel (`.row-hover-action`). Selected and
  keyboard-focused rows reveal it immediately; touch devices show it always.
  Primary brand buttons add `--shadow-glow-brand-sm/md` on hover/active.
