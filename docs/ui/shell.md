# UI: application shell

Window chrome: connecting screen, cluster tabs, editor panes, command palette,
cross-cluster split, sidebar collapse, hotbar, settings dialog, dock, menus,
corner style, smooth wheel and motion.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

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
  Tabs are content-sized (`flex-auto`, `max-w-[max-content]`): with one or two
  open clusters the full name is visible (no hard 14rem cap), and as more tabs
  open they shrink like browser tabs toward the 7rem minimum before the strip
  scrolls. The **new-cluster plus and the split menu sit right
  after the last cluster tab** (not pinned at the far right); the open-count
  stays right-aligned.
  **Settings → Layout → Layout style** chooses between **Classic** (default) and
  **Modern**. Classic puts the open resource tabs in a strip above the table
  toolbar, starting at the table's left edge (the resource catalog sidebar now
  reaches up to the cluster tabs). A hairline border divides the strip from the
  toolbar; it is always present (it keeps its height with no tabs) and stays
  visible when the details pane is minimized. Classic switches resources and
  hides/shows the details **instantly** — no drawer/fold animation; the
  resource-card minimize chevron points up. The
  close-all **×** sits next to the pane overflow menu, and hovering a resource
  tab shows a tooltip with kind/name/namespace. With split panes a small 1/2
  switcher chooses which pane's tabs the strip shows. Resource tabs use a
  slightly rounder chip, a theme-elevated row, a thin outline on inactive tabs
  and a fainter transparent hover silhouette than cluster tabs; the minimize
  chevron is flipped only here. Modern keeps the current per-pane tab strips inside the details
  pane and the restore tray above the dock.
  The table
  toolbar (Create, Search, live status, filters) spans the full content width;
  the editor area starts **under it**, aligned with the table header. It holds
  1–4 panes (2×2 max), each with its own VS Code-like tab strip (hidden in
  Classic, where the top strip replaces it):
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
  (never a hard-coded 10), or contexts beyond ten can never be persisted.
  **Folders**: a tile's context menu creates a folder or moves the cluster into
  an existing one; the folder tile opens its members (click to connect), rename
  and ungroup. A left click still opens the folder after a small pointer wobble:
  hotbar reordering uses the custom pointer drag (no HTML5 `draggable`), so only
  a drop on another slot suppresses the click. **Remove from hotbar** sits near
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
  current pages are Appearance, **Hotbar** (was Layout), **Catalog**, **Sidebar**,
  **Data**, **Tables**, **Details**, Labels & annotations, Editor, Terminal, **PATH**,
  Clusters, **My permissions**, **Proxy**, **Helm**, Kubeconfig sources,
  Cluster colors and About. Rows live in a `Card` (rounded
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

- Dock: the **Terminal +** control always sits on the **right** of the header,
  after the tabs — including when every tab is closed (the empty `flex-1` tab
  strip keeps it there). Clicking it opens a local shell in the active context;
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
  "open the changelog and the features tour"): it opens `ChangelogDialog`
  with four tabs — **Changelog** (full `../../CHANGELOG.md`), **Changelog (EN)**
  (recent `../../CHANGELOG.en.md` highlights), **Features** (`../../FEATURES.md`, Russian
  first-launch tour) and **Features (EN)** (`../../FEATURES_ENG.md`). The minimal
  Markdown renderer keeps the `current` badge, Close/X/Escape and only the
  active list scrolls; the tab strip is outside that scroll region and must not
  be positioned with negative margins (it overlapped the text). Every
  user-facing batch must update `../../CHANGELOG.md`, `../../CHANGELOG.en.md`,
  `../../FEATURES.md` and `../../FEATURES_ENG.md` when a capability changes, and the README
  highlights; keep the version in the shipped changelogs in sync with
  `package.json`. Never replace it with a dead "About" line.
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
  before unmount; one `--ease-shell` curve drives all of them, and the
  disclosure panel/caret share `--duration-disclosure` (300ms). All new motion
  classes respect `prefers-reduced-motion`.
- Row hover actions (the table's ⋮ menu) use Radar's hover reveal: 60ms intent
  delay, 200ms in / 120ms out and 3px travel (`.row-hover-action`). Selected and
  keyboard-focused rows reveal it immediately; touch devices show it always.
  Primary brand buttons add `--shadow-glow-brand-sm/md` on hover/active.
