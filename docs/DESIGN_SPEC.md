# mLens — Design Specification

> Canonical for the visual language and shell anatomy: tokens, density, colours,
> typography and the Freelens/Radar split. Working rules live in `../AGENTS.md`;
> per-surface detail in `docs/ui/*.md`. Keep this document about "why", not a
> second copy of implementation rules.

**Status:** implemented prototype (v0.1.0). This document describes the rules the
interface follows today, not an aspirational future design.

mLens is a desktop Kubernetes IDE with two explicit visual parents:

- **Freelens defines the application shell** — window chrome, cluster rail,
  catalog, sidebar, page tabs, bottom dock, details panel, button placement and
  the mechanics of opening things.
- **Skyhook Radar defines the Kubernetes tooling** — design tokens, typography,
  icons, table density, filters, status language, resource details, logs and the
  terminal surface.

The two must not be mixed randomly. A control's **position and behaviour** comes
from Freelens; its **size, colour, font and internal composition** comes from
Radar.

---

## 1. Research summary and source mapping

Both reference repositories were studied at source level before implementation.

| Component | Source | Notes |
|---|---|---|
| Application shell / window layout | **Freelens** | `packages/core/src/renderer/components/cluster-manager`, `layout/main-layout.tsx` |
| Top bar | **Freelens** | 39px drag region; home/back/forward on the left, window controls on Win/Linux |
| Hotbar (cluster rail) | **Freelens** | 75px, 40px cells with 12px margins; curated cells, not a raw context dump |
| Cluster catalog | **Freelens** | `Catalog` page with its own menu sidebar and list layout |
| Welcome screen | **Freelens** | Centered welcome column + action rows; mLens opens it as the catalog's default view (logo, text, Browse Clusters / Open a Terminal) |
| Sidebar layout | **Freelens** | Cluster header + ordered/collapsible resource groups, 150–400px |
| Window management | **Freelens** | One desktop window; cluster views stay alive when switching |
| Tabs and navigation | **Freelens** | `SiblingsInTabLayout` (resource-kind tabs) + dock tabs |
| Details panel | **Freelens** | Right-side, resizable, inside the cluster frame |
| Resource Browser | **Radar** | `packages/k8s-ui/src/components/resources/ResourcesView.tsx`, `ResourcesSidebar.tsx` |
| Resource tables | **Radar** | `TableVirtuoso`, fixed layout, colgroup, 44px rows, 12px uppercase headers |
| Resource filters | **Radar** | `ActiveFilterBar`, per-column filter popovers, `/` search, regex mode |
| Resource Details content | **Radar** | Overview / Details / Events / Related / Map / Logs (Pods) / Metrics / YAML / Files (Pods) tabs |
| Typography | **Radar** | DM Sans Variable + DM Mono |
| Icons | **Radar** | `lucide-react` + kind→icon map |
| Colors | **Radar** | cool blue-gray surfaces, brand `#4A7CC9`/`#6A9FE0` |
| Terminal appearance | **Radar** | `#0F172A` console, 13px, Radar ANSI palette |
| Terminal integration | **Freelens + Radar UX** | Freelens-style bottom dock; Radar-style toolbar and surface |

### License constraints

| Project | License | What mLens uses |
|---|---|---|
| Freelens | MIT | Shell structure and interaction concepts; no source files copied |
| Radar | Apache-2.0 | Design-token values and component recipes adapted; attribution in `THIRD_PARTY_NOTICES.md` and `../licenses/Apache-2.0.txt` |
| luci-theme-proton2025 | Apache-2.0 | Colour palette of the Proton theme adapted to mLens tokens; attribution in `THIRD_PARTY_NOTICES.md` |
| DM Sans / DM Mono | SIL OFL 1.1 | Bundled through `@fontsource` packages; fonts are not sold separately |
| lucide icons | ISC | Icon components |

mLens does not use the Radar or Skyhook names/logos as product marks, and does
not ship a Go backend.

---

## 2. Shell specification (Freelens)

### 2.1 Window anatomy

```
┌──────────────────────────────────────────────────────────────────────┐
│ Top bar · 39px · drag region · home/back · cluster pill · search · ⚙ │
├──────────────────────────────────────────────────────────────────────┤
│ Cluster tabs · 36px · open clusters, close = disconnect              │
├──────┬───────────────────────────────────────────────────────────────┤
│      │ Cluster frame                                                 │
│ Hot  │ ┌────────────┬──────────────────────────────────────────────┐ │
│      │ │            │ Sibling resource tabs (36px)                 │ │
│ bar  │ │ Sidebar    │ Create · Search · live · filters (48px)      │ │
│ 75px │ │ 236px      │ ┌─────────────────────────┬──────────────────┐ │ │
│      │ │ resizable  │ │ Resource browser        │ Editor area      │ │ │
│      │ │ 170–420    │ │ (Radar table)           │ panes 1–4, 2×2   │ │ │
│      │ │            │ │                         │ tab strip/pane   │ │ │
│      │ │            │ └─────────────────────────┴──────────────────┘ │ │
│      │ │            │ Terminal dock (34px collapsed / 340px open)  │ │
│      │ └────────────┴──────────────────────────────────────────────┘ │
├──────┴───────────────────────────────────────────────────────────────┤
│ Status bar · 24px                                                    │
└──────────────────────────────────────────────────────────────────────┘
```

Dimensions are CSS pixels. Freelens uses 40/75/21px chrome; mLens keeps the same
structure at Radar's slightly larger control scale (44/54/24px).

**What is deliberately identical to Freelens**

- A **single application window**, never one browser window per resource.
- The **hotbar is the cluster switcher** on the far left; the catalog is the
  home view.
- The **cluster name lives in the sidebar header**, not in the page title.
- Resource **kinds are chosen in the sidebar**; a page-level tab strip shows the
  **sibling kinds** of the active group (e.g. Pods / Deployments / StatefulSets),
  mirroring Freelens' `SiblingsInTabLayout`.
- Clicking a resource **opens a right-side details panel** (Freelens drawer
  mechanic) rather than navigating away from the list.
- **Logs and terminals live in the bottom dock**; terminal tabs stay mounted when
  switching tabs.
- Top-bar home/back, window controls and the drag region follow Freelens
  placement.
- Details panel has no backdrop and does not unmount the list.

**Where mLens intentionally differs**

Freelens implements cluster isolation with one `<iframe>` per cluster (separate
origin, DI container, MobX graph). mLens runs one React tree and keeps **one
isolated Kubernetes session per cluster in the main process** (`KubeConfig`
instance + watchers + PTYs) plus a **keyed renderer session** holding namespace,
selected kind, filters, open details and terminal tabs. The user-visible
contract is the same: switching clusters preserves navigation and open tabs;
disconnecting a cluster tears down only that cluster's watchers and streams. The
trade-off is documented in `ARCHITECTURE.md` §10.

### 2.2 Top bar

Left → right:

1. Home (catalog).
2. Back — when the editor area has an active tab, returns to the previously
   opened resource; otherwise returns to the catalog.
3. No Forward history by design; the cluster strip carries previous/next
   cluster-tab arrows instead.
4. Active cluster pill: health dot, cluster name, Kubernetes version.
5. Command trigger (“Search clusters, resources and actions…”, `⌘K`).
6. New terminal, theme toggle, settings.
7. Window controls on Windows/Linux (minimise, maximise/restore, close). macOS
   keeps native traffic lights (`hiddenInset`).

The **whole shell** is a window drag region (any chrome or background area moves
the window); interactive controls, table rows, scroll areas, terminals and
editors are `no-drag`, so selection, scrolling and editing keep working.

### 2.3 Hotbar

- 75px rail, deepest surface token (`--bg-sidebar`); cells are 40×40px with
  12px margins, like Freelens. Settings → Layout & position → **Hotbar position** can pin
  the rail left (default) or right, or turn it into a horizontal bar above the
  status bar; the bottom bar keeps the page/folder model and scales its tiles as
  `min(hotbarIconSize, height − 16)`, so the top-edge height drag (40–200px)
  shrinks the icons with the bar; side rails keep the width drag on their inner
  edge. The eye button in the cluster tab strip hides/shows the whole hotbar
  (Eye while visible, EyeOff while hidden), and every hotbar field lives in
  **Layout & position** with the other layout choices.
- The rail has **10 slots per page** and shows favourite clusters only, like
  Freelens. Open clusters live in the top cluster-tab strip. Favourite tiles can
  be dragged to reorder them (persisted in `hotbarOrder`). Clicking an **empty
  slot** opens a picker of currently open cluster tabs — one click puts that
  cluster into the slot (and marks it favourite), and the last item is **Open
  cluster catalog**; if no cluster tab is open it opens the catalog instead.
  The picker is a `ContextMenu` anchored beside the
  slot, with each tab's cluster colour.
- **Pages** follow Freelens' multiple hotbars: favourites that do not fit flow
  into the following pages automatically, so no favourite is ever lost. A
  favourite added from the catalog is placed on the **active page** (first free
  slot there, then the following pages), so a newly created page accepts tiles.
  A selector under the tiles shows `‹ N ›` — arrows switch page, and the number
  badge opens the page list with *New page* / *Remove this page* (up to twelve
  pages, each persisted in `settings.hotbarPages`). The visible page index lives
  in `settings.hotbarPageIndex`.
- The tile area scrolls vertically when the window is short: the scrollbar
  gutter is reserved on both edges and the thumb only appears on hover, so
  tiles never shift sideways (Freelens' `.HotbarItems` behaviour).
- **Folders** group favourite tiles: a cluster's context menu creates a folder
  or moves it into one; the folder tile opens a menu with its members, rename
  and ungroup; dropping a cluster onto a folder tile adds it. Folders persist in
  `settings.hotbarFolders` and occupy a slot as `folder:<id>`. **Rename hotbar
  name…** in the same menu gives a tile its own label (tile initials + tooltip),
  independent of the cluster name; clearing the field restores the derived name.
- Each cell: a solid seeded-colour tile (`hsl(FNV1a(name) , 60%, 27%)`) with the
  Freelens three-letter short name (`msk-aaa-dev…` → `MAD`), a status LED at the
  top-left with a glow when connected, a press animation on click (empty slots
  shake), hover/active ring shadows, and a tooltip with context/server/state.
- Tile colours are configurable: the context menu offers a palette and
  "Use automatic color" (manual colours live in `settings.clusterColors` and are
  remembered per cluster). Settings → **Cluster colors** holds top-to-bottom
  regex rules (`settings.clusterColorRules`, tested against the cluster name and
  context); the first match wins, otherwise the seeded colour is used. A bare
  `*prod*` pattern works as a wildcard. The catalog avatar uses the same
  resolution. A fresh install ships one starter rule, `*dev*` → green; the rule
  is reseeded if the stored list is empty.
- Bottom: import kubeconfig, settings.

### 2.3a Cluster tabs and editor tabs

- A 36px cluster tab strip sits directly under the top bar by default (Settings
  → Layout → **Cluster tabs position** can move it to the bottom, above a bottom
  hotbar), with Home, the hotbar show/hide eye and previous/next cluster-tab
  arrows at its left (the old top-bar navigation was moved here). Each visited cluster
  keeps a tab with a health dot; the close button disconnects that cluster and
  removes its workspace. Cluster tabs share the editor-area tab shape (rounded-t,
  top accent when active, close on hover). `+` returns to the catalog. The strip
  is hidden when no session exists.
- Inside a cluster, the **editor area** appears to the right of the resource
  table, starting under the table toolbar row (Create / Search / live status),
  so that toolbar spans the full content width. It holds 1–4 panes in a 2×2
  grid. Every resource opened from a table,
  relation or command palette becomes a tab in the focused pane. Each pane has
  its own VS Code-like tab strip (drag to reorder, drop onto another pane to
  move, middle-click / context menu to close, overflow menu), its inner
  Overview/Details/YAML/… tabs and a 25-entry back stack.
- Inactive cluster workspaces stay mounted (CSS-hidden), exactly like Freelens'
  hidden cluster frames, so scroll, editor layout and live PTYs survive switching.
- The editor area resizes on its left edge and can be expanded over the table.
  Minimizing it collapses every tab into a slim shadow tray directly above the
  terminal dock; the tabs stay rendered and clickable, and a chevron restores
  the editor.

### 2.3b Cluster catalog selection

The catalog opens on **Welcome** (a row at the top of its sidebar), following
Freelens: the centered mLens mark, a short explanation of where clusters come
from and two action rows. **Browse Clusters in Catalog** switches the same page
to the All clusters view; **Open a Terminal** opens a 340px local shell at the
bottom of the welcome area. That shell is a real PTY without a cluster context —
no `KUBECONFIG` is generated — and the terminal header carries its close button.
The Welcome view is a catalog state, not a modal, so the catalog sidebar and the
hotbar stay usable. It lives in `catalog-store.catalogView`: **Home** and the
first launch show Welcome, while `+` / New cluster tab (`⌘N`), the hotbar
catalog tile and Back to catalog set the **All clusters** view directly.

Open clusters (a live session exists) sort to the top of the catalog; the Status
column reads **Connected** and the Kubernetes version lives in the Version column.
A sort control switches between open/status, name, recently opened and kubeconfig
source. The choice is stored in `settings.catalogSort` and survives restarts; the
**Recent** view always lists the most recently opened clusters first.

Catalog rows have an always-visible checkbox. A selection bar can add the
selected contexts to favourites or remove them from the catalog. Removal is
non-destructive: kubeconfig files are never modified. Removed clusters appear in
a **Removed** catalog view and can be restored; the hotbar, cluster tabs, command
palette and settings only see visible clusters.

Kubeconfig files are imported through a picker that defaults to **All files** —
any file name or extension is accepted, then validated by parsing: a file with
invalid YAML or no contexts is rejected with its own message, and the other
selected files are still imported. Pasting YAML applies the same check.

### 2.3c Cross-cluster split screen

- The split button beside the cluster tabs opens a picker of other open
  clusters and pins one next to the active one. **Layout** in the same menu
  offers **Split right** (side by side) and **Split down** (stacked), matching
  the editor area's split actions; the choice applies live and the trigger/chip
  icon follows it. Both panes are full cluster workspaces (sidebar, table,
  editor area, dock). A chip next to the button names the pinned cluster and
  closes the split.
- The divider follows the direction — vertical for split-right (drag by width),
  horizontal for split-down (drag by height), both limited to 20–80%. The
  primary cluster is left/top. Clicking the secondary pane's cluster tab swaps
  the two roles; closing either pane keeps the other (the survivor becomes
  active).
- Every cluster workspace stays mounted and keyed; the split only toggles CSS
  visibility/width, so PTYs, scroll and editor panes survive.
- Both visible workspaces poll; workspaces hidden behind the split keep their
  watches but pause polling, like inactive cluster tabs.

### 2.4 Cluster sidebar

- Settings → Layout & position → **Resource catalog position** moves the sidebar to the
  right edge of the cluster frame; the divider and its drag direction follow.
- The sidebar can be collapsed to a slim **icon rail** with the **Collapse
  catalog** button at the bottom (or `⌘B`): top-level group icons stay visible,
  the active group (or Overview/Favorites) is highlighted and tooltips carry the
  names. Group icons open a dropdown of their kinds (with kind icons; the active
  one gets a checkmark); Favorites has its own list. The Catalog page rail also
  gets a kubeconfig-sources dropdown. The expand button restores the full tree.
  The state is global (`settings.sidebarCollapsed`) and shared with the Catalog
  page.
- The sidebar has a **Customize catalog** dialog (sliders button in the header):
  untick any kind or group to hide it (`settings.hiddenCatalogItems`), pin a
  top-level group to keep it above the rest (`settings.pinnedCatalogGroups`), or
  reset accidental moves. Drag a kind or a CRD API-group folder onto any group
  (a top-level header or a Custom Resources API folder) in the sidebar **or in
  this dialog** to move it there (`settings.catalogMoves`, e.g. Istio CRDs →
  Network); the dialog's "Reset moves" undoes all moves. Use the ↑/↓ buttons on
  a kind row to reorder kinds inside its folder (`settings.catalogKindOrder`).
  The tree is one folder level deep, so folders themselves only move to
  top-level groups. **Favorites** reorder by dragging one pinned kind onto
  another; dropping a non-favorite kind onto a favorite pins it there.
- Cluster header: cluster avatar (`.cluster-avatar-32`, the hotbar tile's
  rounded square) + health dot
  (`.status-led`, a ring cut from the carrier surface), cluster name, Kubernetes
  version and
  context, overflow menu (favourite, copy context, refresh namespaces, settings,
  catalog, disconnect).
- Resource filter input.
- Groups follow the desktop order: **Favorites, Nodes, Workloads, Config,
  Network, Storage, Access, Cluster, Helm, Custom Resources**. Nodes is the only
  direct top-level row; Namespaces and Events live inside Cluster. Config keeps
  workload configuration (ConfigMap, Secret, HPA/VPA, PDB, PodTemplate);
  **Access** holds ServiceAccounts, RBAC and CertificateSigningRequest;
  **Cluster** holds Namespace, Event, Lease, APIService, ControllerRevision,
  FlowSchema, ResourceQuota, LimitRange, webhooks and admission policies plus
  PriorityClass / PriorityLevelConfiguration / RuntimeClass. A category an update
  adds appears at its default position, not after everything the user already
  reordered (`mergeGroupOrder`).
- **Favorites has its own chevron**: pinned kinds start expanded (they were
  pinned on purpose), collapse like any group into `expandedGroups["__favorites"]`,
  and a hairline separates them from the ordered menu below. Expanded pinned
  kinds are child rows like any other group's (`pl-6`), so they sit one indent
  deeper than the Favorites header instead of flush with it.
- Custom Resources is a parent group with a **Definitions** child and one child
  per CRD API group; both levels collapse independently. A CR row inside an
  API-group folder is one step deeper (`pl-8`) than the folder header (`pl-4`),
  matching the 16px header→row step of the other groups.
- Groups start collapsed by default (settings toggle), and the expanded state is
  remembered per cluster. Child rows are indented three spaces deeper than their
  group header.
- Hovering a kind shows a pin; pinned kinds appear in a Favorites section at the
  top and are stored globally.
- Group rows are collapsible and show the number of kinds; kind rows show icon,
  display name and a server count.
- **Level-1 alignment**: every top-level header — Favorites, Nodes, Workloads,
  Config, Network, Storage, Access, Cluster, Helm, Custom Resources — lays out
  `16px icon + name` from `pl-2`, so all names start at the same x as a kind row
  (32px). The count, the disclosure chevron and the drag grip sit on the
  **right**, so revealing the grip on hover never nudges the label. Child groups
  (depth > 0) keep the indented `chevron + name` form. Group headers and kind
  rows are 28 px.
- Counts are lower-bound-aware and never invented: unavailable counts are blank;
  the sidebar reports when counts cannot be read.
- Bottom strip: namespace count + API server host.
- Width is draggable 170–420px and persisted.

### 2.5 Sibling resource tabs

A 36px strip above the table lists the other listable kinds in the active
sidebar group. It is the Freelens “resource tabs” mechanic: selecting a tab
changes the active kind without leaving the page. It is hidden when the group
contains a single kind.

### 2.6 Dock

- Collapsed height 34px, default open height 340px, minimum 140px, drag handle on
  the top edge.
- Tab strip: launcher has three settings (Settings → Terminal → Terminal button
  position): always left (default), at the end of the tabs (follows the last
  tab), or always right (as before). It is the labelled “Terminal” control until
  a tab exists, then a compact plus + chevron. Tabs stay in the middle with the
  terminal icon + title + close; maximise and collapse stay on the right.
- The plus button opens a local shell immediately in the current context, keeping
  Lens' one-click behaviour. The adjacent chevron and `⌘⇧T` open the **terminal
  context launcher**: local shell or pod exec, with an explicit cluster context,
  namespace (or the context default), and — for pod exec — pod, container and
  shell command. The launcher is also offered from the empty dock state.
- A `FileCode` button in the dock header (and in the empty dock state) opens the
  **Create from YAML** tab: a multi-document Monaco editor that accepts one
  manifest or several separated by `---`, counts the documents live, and applies
  them through the server-side-checked path (Dry run / Apply). Apply creates a
  missing object or replaces an existing kind/name, so a pasted manifest can be
  used to fix a live resource. This
  is the primary create flow: with `settings.guidedCreate` on (default off) the
  **Create** button in the
  resource-browser toolbar opens a **guided create** dialog first (Deployment,
  Service, ConfigMap, Secret, Job, CronJob, PVC, Namespace) and preselects the
  kind of the open resource. The dialog builds the manifest from the form, shows
  a YAML preview, and applies it with `createOnly` so an existing name is
  rejected; **YAML editor** in its footer opens the dock tab with that manifest
  already loaded. Off, **Create** opens the dock tab directly. A successful apply makes every mounted table refetch
  (`mlens:resources-applied`). A rejected manifest (parse error, dry-run or
  apply failure) opens a **scrollable error dialog** with the full server message
  and a **Copy error** button instead of a toast: validation output is often many
  lines and is meant to be pasted elsewhere. Closing the dialog keeps the editor
  buffer untouched, so the YAML can be fixed and re-applied.
- Large multi-document drafts diff progressively: over two documents and 80 KB
  the dialog lists documents and mounts Monaco only for the selected one.
- All terminal tabs stay mounted; only the active one is visible, so scrollback
  and PTY state survive switching.
- Local shells and pod exec share the same dock, visually identical to Radar's
  console. The per-tab header shows the cluster context and namespace so a
  cross-cluster session is never ambiguous.
- The pod exec **shell command is a command line**: it is split into argv with
  quote support (`lib/command-line.ts`), so `sh -c "clear; (bash || ash || sh)"`
  behaves exactly as in kubectl. The dialog is pre-filled with a bash → ash → sh
  probe (`command -v … && exec …`) instead of a fixed `/bin/sh`. The container
  picker includes init and **ephemeral** debug containers (marked `(init)` /
  `(ephemeral)`); only app containers feed port-forward. The terminal
  reports the command's real exit code, and a container without a shell at all
  gets a hint instead of a bare OCI error.
- Double-clicking the dock header collapses/expands it.

### 2.7 Editor area

- Right edge, inside the cluster frame, **not** a modal and **not** a new window.
- A resizable column to the right of the table, starting under the toolbar row
  (Create / Search / live status), which spans the full width. Holds one to four
  panes (2×2 grid). Default width 560px, dragged on the left edge down to a
  240px table strip; Expand takes the full width over the table.
- Settings → Layout & position → **Layout style** offers *Classic — tabs above
  the table* (default), *Classic — tabs below the table* (the same strip under
  the resource table, above the dock) and *Modern* (per-pane strips + tray).
- Each pane has a VS Code-like tab strip: drag to reorder, drop onto another
  pane to move a tab, middle-click or right-click for Close / Close others /
  Close to the right / Split right / Split down / Move to pane. The overflow
  `…` menu lists every tab and the split actions. A new split opens the same
  resource in the new pane.
- Header per pane: kind outline pill, status badge, API version,
  **previous/next open-resource arrows**, Reload, **Edit YAML** (pencil: with
  `settings.yamlInDock` on, opens the bottom-dock YAML editor in edit mode;
  otherwise the YAML tab already in edit mode), Delete, then a single grouped
  control
  with **Expand / Minimize / Close**. Minimize (`⌘⇧B` / `Ctrl+Shift+B`)
  hides the whole editor area without closing anything — tabs stay and the
  shadow tray above the dock restores it (no floating pill). A primary click
  outside the editor area (table chrome, sidebar, dock, top bar) minimizes it
  too; clicking a resource row is excluded and opens/restores the editor.
  Dialogs, menus and the tray do not trigger auto-minimize. Delete sits next
  to Close and always asks for confirmation.
  A right-aligned kind-action toolbar strip sits under the tabs: Logs / Exec /
  Forward (Pods; Exec opens a dialog with container and command),
  Set image / Scale / Restart (Deployments, StatefulSets,
  ReplicaSets where applicable), Restart / Set image (DaemonSets), Pause/Resume
  rollout (Deployments), Suspend/Resume / Trigger / Set image (Jobs, CronJobs),
  Cordon/Uncordon, Drain and Debug shell (Nodes). Set image is a normal action
  button after the primary actions, not a More menu. A chevron where the divider
  used to be collapses/expands the strip (default expanded; per-kind state in
  `settings.detailActionsCollapsed`). When the kind has no actions at all
  (generic custom resources, Helm releases), the strip and the chevron are not
  rendered and the tabs take the whole row. The tab strip keeps
  priority (up to 65% of the row); the action strip takes the rest and scrolls
  horizontally when the pane is narrow, so Overview/Details stay put while
  Scale/Restart/Suspend scroll. The row has a fixed height that already reserves
  space for the horizontal scrollbar; the bar stays visible and the row never
  grows/jumps when it appears. Reload (clockwise arrow)
  refetches data;
  Restart uses the counter-clockwise arrow.
- Tabs: **Overview, Details, Events, Related, Map, Logs (Pods only), Metrics, YAML, Files (Pods only)**. Related is shown for every kind and lists owners, selectors, services, mounted config, node pods and bound volumes when they exist; the list uses Freelens-style rows (kind, name, namespace, relation, status).
- **Files** (Pods only) is the container file browser, shown only when
  `settings.filesTab` is on (default on) and the Pod is Running with at least
  one app or ephemeral container running; a CrashLoopBackOff pod with no running
  container hides the tab. It has a container picker for
  pods with more than one app container (init containers are excluded),
  parent button, breadcrumb, editable absolute path and a name filter; rows show
  name, size, modified, mode and a symlink target. Each row has **Open** (a
  file opens in a read-only Monaco preview capped at 2 MiB, a binary file shows
  a placeholder, a folder descends) and **Download** (native save dialog, then
  the saved item is revealed in the OS file manager; a folder becomes
  `.tar.gz`). Clicking the file name is the same as Open. Long downloads expose
  a Cancel strip. Read-only in this version (no upload/edit/delete); a missing
  shell/tar or a denied `pods/exec` is explained in place instead of showing a
  bare OCI error.
- `Escape`, `⌘W`/`Ctrl+W` close the active editor tab; with no open tab, `⌘W`
  closes the active cluster tab (never the application window).
- Opening another row replaces the content of the focused pane and pushes the
  previous resource onto that pane's 25-entry back stack. Related-resource
  navigation stays inside the same pane.

### 2.8 Keyboard

The `?` overlay lists every shortcut; the same sheet opens from the keyboard
button in the top bar and from the command palette ("Keyboard shortcuts").
Tooltips on shortcut-bearing controls include the key combo (new cluster tab,
settings, new terminal, close tab). The `⌘K` palette fuzzy-matches cluster
entries by name, context, kubeconfig path and server (`mskprod`, `msk prod`,
`m-a-p-c`); non-cluster commands keep substring matching.

Shortcuts are OS-aware. `src/renderer/lib/shortcuts.ts` is the single source:
`SHORTCUTS` / `GO_TO` hold the combos in `Mod+Shift+B` notation,
`shortcutText` / `shortcutTokens` spell them for the current platform (⌘⇧B on
macOS, Ctrl+Shift+B on Windows/Linux) and `matchesShortcut` matches the event
strictly — `Mod` is ⌘ on macOS and Ctrl elsewhere, and a combo with extra
modifiers does not fire. No component hard-codes ⌘: tooltips, `kbd` hints, the
command palette, the `?` overlay and the log/YAML search buttons all read the
same table. Letters match on the physical key, so the `G` chords work on a
Cyrillic layout. The table below shows the defaults: **Settings → Shortcuts**
can rebind any command by pressing a new combo, flags duplicates, and unassigns
a command when the override is empty. The same overrides drive `matchesShortcut`,
tooltips and the `?` overlay through the `SHORTCUTS` proxy.

With **CPU/RAM** enabled in Settings → Data, the status-bar readout is a button
that opens the **Performance** panel: renderer User Timing (`list.fetch`,
`table.filter`), JS heap and the per-server request governor (running/queued,
429 count, latency, Retry-After pause).

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Command palette |
| `⌘B` / `Ctrl+B` | Collapse or expand the resource catalog |
| `⌘⇧B` / `Ctrl+Shift+B` | Minimize or restore the editor area (open tabs stay) |
| `⌘N` / `Ctrl+N` | New cluster tab (opens the catalog to pick a cluster) |
| `⌘⇧]` / `Ctrl+Shift+]` | Next cluster tab |
| `⌘⇧[` / `Ctrl+Shift+[` | Previous cluster tab |
| `⌃Tab` / `Ctrl+Tab` | Next editor tab in the focused pane |
| `⌃⇧Tab` / `Ctrl+Shift+Tab` | Previous editor tab in the focused pane |
| `⌘,` / `Ctrl+,` | Settings |
| `⌘T` / `Ctrl+T` | New local terminal in the current context |
| `⌘⇧T` / `Ctrl+Shift+T` | New terminal in a chosen cluster/namespace context |
| `⌘W` / `Ctrl+W` | Close the active editor tab, else the active cluster tab |
| `⌘F` / `Ctrl+F` | Focus search: catalog or table (terminal search inside a terminal) |
| `Escape` | Close the active editor tab |
| `/` | Focus table search (when not typing) |
| `↑` / `↓` / `Enter` | Move row highlight / open resource |
| `⌘A` / `Ctrl+A` | Select every row |
| `G` then `P` `D` `S` `J` `C` `N` `X` `I` `O` | Go to a kind / cluster overview |
| `⌘C` / `Ctrl+Shift+C` | Copy terminal selection (Ctrl+C stays ^C on Windows/Linux) |
| `⌘V` / `Ctrl+V` | Paste into terminal |
| `⌘F` / `Ctrl+F` | Terminal search (when the terminal is focused) |

---

## 3. Design system (Radar)

### 3.0 Colour themes

Radar is the default contract (light/dark/system). The named themes override
tokens globally:

- **Dracula** — `#282A36` base, `#21222C` surfaces, `#44475A` elevated,
  `#BD93F9` accent, `#F8F8F2` text; terminal palette from the Dracula ANSI scheme.
- **Freelens** — `#1E2124` base, `#262B2F` surface, `#36393E` sidebar, teal
  `#00A7A0` accent, Freelens terminal palette.
- **Proton** — adapted from *luci-theme-proton2025* (Apache-2.0,
  ChesterGoodiny): `#0F1419` slate base, `#161C26` cards, `#1A1F2E` elevated,
  `#23293D` active, blue accent `#5E9EFF` (hover `#7DB2FF`), text
  `#F5F7FA / #C5CAD5 / #9299A8`, status hues `#6BCF7F / #FFD93D / #FF6B6B`,
  hairlines `rgba(255,255,255,…)`; matching Monaco (`mlens-proton`) and
  terminal palettes.
- **Copilot** — adapted from *benjaminbenais/copilot-theme*: `#232A2F` canvas,
  `#1A2023` chrome, cyan `#89DDFF` accent, yellow `#FFEA6B` highlight; Monaco
  and ANSI palette follow.
- **Min** — adapted from *miguelsolorio/min-theme* (MIT), min-dark: near-black
  grays (`#1A1A1A / #1F1F1F / #2A2A2A`) with the blue `#79B8FF` accent.
- **Aura** — adapted from *daltonmenezes/aura-theme* (MIT): ink `#15141B`,
  purple `#A277FF`, mint `#61FFCA`.
- **Slack Aubergine** — adapted from *slack-theme/visual-studio-code* (MIT):
  aubergine `#3E313C / #4F384A`, Slack red `#F44C5E`, teal `#3E9689`.
- **Bluloco Dark** — adapted from *uloco/theme-bluloco-dark* (LGPL-3.0, colour
  values only): slate `#282C34`, blue `#3691FF`.
- **GitHub Light** — adapted from *yunlingz/vscode-theme-github-light*
  (BSD-2-Clause): white canvas, GitHub red `#D73A49` accent, classic
  blue/green/purple syntax. This is one of the forced-light themes, with its own
  light Monaco and terminal palettes.
- **White** — mLens' own clean light shell: white canvas, grey chrome and a blue
  accent, paired with a white terminal palette.
- **Om Theme** — adapted from *luizomf/omtheme* (MIT): Dracula's palette on the
  darker ink `#13141F`.
- **Vim** — adapted from *Harry-Hopkinson/vim-vscode-theme* (MIT),
  vim-dark-medium (Gruvbox): `#282828` canvas, `#EBDBB2` text, yellow `#FABD2F`,
  green/red/blue Gruvbox ANSI.
- **T Theme** — light ink-and-signal shell: white canvas, near-black text,
  crisp grey borders and a high-visibility yellow `#FFDD2D` accent; matching
  light Monaco and terminal palettes.
- **T Black** — the same yellow signal on an inverted ink canvas
  (`#17181A / #1D1E20`), with a dark Monaco and terminal palette.
- **TG Theme** — light air-blue shell: white canvas, blue-grey borders and an
  azure `#3390EC` accent; matching light Monaco and terminal palettes.
- **TG Black** — the azure accent on a cool night canvas
  (`#0E1621 / #17212B`), with a dark Monaco and terminal palette.
- **M Theme** — light neutral shell: white canvas, cool grey borders and a red
  `#EC022E` accent; matching light Monaco and terminal palettes.
- **M Black** — the same red signal on the neutral night palette
  (`#1D2023 / #2C3135`), with a dark Monaco and terminal palette.
- Synthwave '84, Dark Islands, GitHub, Night Owl, Material, One Dark Pro,
  One Dark, Catppuccin (Mocha), Jellybeans, Adwaita, Copilot, Min, Aura,
  Slack Aubergine, Bluloco Dark, Om Theme, T Theme, T Black, TG Theme,
  TG Black, M Theme and M Black keep their own token blocks, Monaco themes and
  terminal palettes.

Theme classes live in `design-system/styles/themes.css`; no component-specific
theme hacks. Every named theme except GitHub Light, White, T Theme, TG Theme and
M Theme forces dark mode; those five force light. Radar follows the
Light/Dark/System control.
The terminal palette follows the app theme: the light ANSI palette on light
shells, the theme's dark palette otherwise.

YAML, terminals and logs can override the app theme independently:
`settings.yamlThemeOverride`, `terminalThemeOverride` and `logThemeOverride`
(empty = app theme). Monaco switches to the chosen `mlens-<theme>`, the terminal
uses that theme's ANSI palette, and the log surface applies the theme's token
block locally (`.theme-<name>` plus `.dark` for dark themes). Picking the
Default (`radar`) override follows the shell's light/dark mode.

### 3.1 Type

| Role | Family | Usage |
|---|---|---|
| UI | **DM Sans Variable** (`@fontsource-variable/dm-sans`) | everything except code |
| Code / terminal | **DM Mono** (`@fontsource/dm-mono`) | YAML, logs, terminal, identifiers, ages |

Alternative UI fonts: Ubuntu (bundled), Noto Sans, Noto Serif, DejaVu Sans,
Liberation Sans and FreeSans (the open-source families shipped with Ubuntu 24,
resolved from the system), Tinos, and the mono families. Alternative terminal/
editor fonts: Ubuntu Mono (bundled), Noto Sans Mono, DejaVu Sans Mono,
Liberation Mono, FreeMono, JetBrains Mono, Fira Code, Source Code Pro, then
installed Menlo/Monaco/SF Mono. System families are listed by name only; a
missing family falls through the stack instead of breaking the UI.

Base 14px, line-height 1.5. Table body cells 14px; table headers 12px, 500,
uppercase, letter-spacing wide. Detail section titles 13px/500; drawer title
18px/600; dock tabs 12px; terminal 13px/1.2; logs 11px/20px.

The user-adjustable **Font size** setting (Settings → Appearance) multiplies
every size above by a scale entered as a free numeric value, clamped to
0.5–2.0 (default 1.0, persisted as `fontScale`); the px values in this section
are the 100% defaults, and interface geometry (spacing, row heights,
sidebar/dock sizes) does not scale.

### 3.2 Colour tokens

Dark is the default in mLens because the product is used next to terminals and
dashboards; light mode is fully supported.

| Token | Light | Dark |
|---|---|---|
| `--bg-sidebar` | `#E7ECF5` | `#080B16` |
| `--bg-base` | `#F0F3F9` | `#0B0F1E` |
| `--bg-surface` | `#F8FBFE` | `#14192A` |
| `--bg-elevated` | `#E6ECF5` | `#1E2338` |
| `--bg-hover` | `#DDE5F2` | `#282E48` |
| `--bg-active` | `#D3DCEC` | `#1C2840` |
| `--text-primary` | `#1A1C20` | `#F5F6F8` |
| `--text-secondary` | `#555860` | `#D8DAE0` |
| `--text-tertiary` | `#6B7080` | `#B0B5C0` |
| `--text-disabled` | `#A0A4AC` | `#6A7080` |
| `--border-default` | `#D8E0EE` | `#222840` |
| `--border-light` | `#CDD6E8` | `#2C324A` |
| brand / accent | `#4A7CC9` | `#6A9FE0` |
| success | `#22C55E` | `#22C55E` |
| warning | `#F59E0B` | `#F59E0B` |
| alert | `#F97316` | `#F97316` |
| error | `#EF4444` | `#EF4444` |
| info | `#3B82F6` | `#3B82F6` |
| terminal surface | `#0F172A` | `#0F172A` |

Rules:

- Never use raw Tailwind greys/blue for surfaces or text; use `bg-theme-*`,
  `text-theme-*`, `border-theme-*`.
- One brand hue only. Status hues are semantic and never used decoratively.
- Terminal/log surfaces stay dark in both themes.
- Selection uses `--selection-bg` / `selection-strong`; selected rows must also
  carry a ring (`selection-ring`) in keyboard navigation.

### 3.3 Geometry

| Token | Value | Use |
|---|---|---|
| `rounded` | 6px | badges, chips, inline elements |
| `rounded-md` | 8px | inputs, small containers |
| `rounded-lg` | 10px | buttons, dropdowns, panels |
| `rounded-xl` | 14px | dialogs, hero cards |
| table row | **44px** | natural Radar density (`px-4 py-3`, 14px text) |
| table header | 40px | `px-4`, 12px uppercase |
| badge | 24px | 12px, 0.5px border, 20px line-height |
| terminal dock tab strip | 34px | compact |
| top bar / status bar | 39 / 24px | shell chrome |

Shadows: `shadow-theme-sm/md/lg`, drawer shadow for the details panel. No
gradients except the catalog hero background and cluster avatar tiles.

### 3.4 Component contracts

- **Buttons**: `.btn-brand` primary, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, icon buttons
  28px. No floating action buttons. Every category's hover/active reads through
  the `--btn-*` state tokens (`tokens.css`), and a disabled button carries
  explicit disabled tokens (`--bg-disabled` + `--text-disabled`, opacity 1) —
  never a faded hover. Ghost buttons hover with the ink-alpha
  `--overlay-hover` so they tint whatever surface they sit on. A button whose
  menu is open keeps the hover look via `data-menu-open="true"` (Menu marks its
  anchor; `Button menuOpen` sets it directly). `Button loading` overlays a
  three-dot spinner, hides the label and blocks click/Enter/Space without
  switching to the disabled palette. An icon-only `Button` (`size="icon"`) is
  typed to require `aria-label` or `aria-labelledby`. Outline icons use one
  stroke weight (`--icon-stroke: 1.75`, applied by `svg.lucide`); status glyphs
  keep an inline thicker stroke. Keycaps (`.kbd`) invert on light themes:
  dark key, light legend.
- **Segmented control** (`Segmented`): an inset track with equal buttons and
  one sliding thumb (measured from the real DOM) under the active option; the
  thumb transition is disabled under reduced motion. Use it for
  two-to-four mutually exclusive display choices
  (usage range); use `ChoiceCards` only where each option needs a description.
- **Segment bars** (`SegmentBar`): a stacked status split with the value inside
  each segment. Segments are strictly proportional to their value
  (`flex-basis: 0`, grow = value — 1 : 3 is 25% / 75%); a slice narrower than
  ~12% hides its number instead of widening the slice. Render only a real split
  (two or more non-zero segments) — one
  segment repeats what the card already says and reads as decoration.
- **Badges**: `.badge` / `.badge-sm` + a status class. Never hand-roll status
  colours in JSX. Kind identity uses `.kind-outline` (coloured text + outline,
  no fill). Status surfaces that need the status-circle look use the shared
  `StatusPill` (badge + solid tone circle with a `--status-on-fill` glyph);
  neutral keeps the plain badge.
- **Cluster avatars**: one `.cluster-avatar` scale (16/20/24/32/40) with a
  per-step glyph size — the hotbar tile's rounded square all the way up
  (4/5/6/6/8px), never a circle, because the coloured square is the cluster's
  identity in the shell. Hotbar tiles and cluster-tab tiles keep the Freelens
  rounded square independently. The glyph is **fixed px and does not follow
  `--font-scale`** (the tile is fixed geometry; a scaled 20px letter in a 24px
  tile overflowed), the tile clips whatever still does not fit, and
  `clusterInitials(name, size)` keeps the full three-letter short name from
  24px up (catalog and sidebar), two at 20px and one at 16px. Status dots that
  float on tiles, avatars or tabs use `.status-led` (a 2px ring cut from the
  carrier surface via `--led-ring`, sidebar by default).
- **Tables**: fixed layout, explicit column widths, hairline 0.5px row dividers,
  sticky header, hover row tint, `selection-strong` for the open resource.
- **Sections**: `.card-inner` / `.card-inner-lg` are Radar's nested cards (base
  background, subtle border, 6/10px radius, 8/12px padding); use `.card-row` for
  flat sequences (owner chain, option rows), never for nested objects.
  Top-level sections are flat (a single bottom hairline) and every section keeps
  the same header/content rhythm; cards are reserved for nested objects, so a
  card never sits directly on the page surface.
  Collapsible sections use the grid-rows disclosure primitive, not native
  `<details>`.
- **Menus/dialogs**: `.menu-surface`, `.dialog`; portal, focus return on close,
  Escape closes. A modal never scrolls its own backdrop: with the 2rem overlay
  padding the dialog is capped at `100vh - 4.25rem`, so wheeling over the title,
  tabs or footer cannot slide the whole dialog up (the content scrolls instead).
  Do not put `backdrop-filter` on the scrolling overlay or on a sticky header
  inside a dialog scroller: the backdrop is re-snapshotted on every scroll frame
  and can show the page behind for a frame. The scrim (`bg-black/40`) and an
  opaque sticky header are enough. Use **`overflow-clip`, not `overflow-hidden`**
  on a rounded dialog: Chromium can drop the masked layer when the native colour
  chooser opens over it, which leaves an empty dialog until it closes.
- **Tooltips**: top-layer panel (Popover API) with anchored flip/clamp, 260ms
  cold delay, 60ms warm delay for 400ms after a tooltip just closed, 11px, max
  320px. Keyboard focus opens immediately; `aria-describedby` is added only
  while visible.
- **Toasts**: tone per outcome, Copy for errors, and one optional inline action
  (Open/Retry) that stays reachable for 8s; errors wait for dismissal.
- **Accessibility**: Settings → Accessibility toggles app-level reduce motion,
  larger chrome targets, underlined links and high contrast through `data-*`
  attributes on `<html>`; they compose with the OS `prefers-reduced-motion` /
  `forced-colors` support rather than replacing it.
- **Empty/error states**: honest text, retry action where possible.

### 3.5 Resource browser composition

```
toolbar 48px : [kind icon] Kind  count  freshness | namespace · search · filters · columns · refresh · Create
filter bar 32px (only when filters active)
table      : fixed header + virtualised rows (add/remove animates the shift, 150ms)
footer 28px : loaded count · apiVersion/kind · CRD/built-in · visible / accent "Load 2000 more" chip
```

- The toolbar search box and namespace picker have a **left-edge** grip: the
  right-aligned toolbar keeps their right end fixed, so the grip lives where
  width changes move the edge (drag right to narrow, left to widen).
  `settings.tableSearchWidth` (160–640, default 300) and
  `settings.tableNamespaceWidth` (0 = auto, otherwise 120–420) are global
  settings, so a width chosen in one cluster applies everywhere. Double-click
  resets to 300 / auto.
- Search is case-insensitive. The default **All fields** mode (its button is
  pressed on first open) matches name, namespace, UID and labels (`key=value`)
  plus kind-specific extras —
  Pods match node, IP, ports, phase and container reasons; Services match
  selector, ports and IPs; Nodes match addresses, versions and conditions;
  Events match message/reason; ConfigMaps match their `data`/`binaryData` keys,
  Secrets their `data`/`stringData` keys; workloads match selectors and
  conditions.
  Extras are built-in only (a CRD named `Pod` stays generic). The two toggles
  inside the field switch to label or annotation keys, where `key=value` and
  `key: value` narrow the value and `=value` matches any key (an empty side
  matches everything); regex mode applies to both sides and, without a
  separator, spans the whole `key=value` pair (`salt.*gamma`), flagged red when
  invalid. Everything is read from already-loaded objects — no extra API
  request. Clicking the All fields button switches it off and searches names
  only; the label and annotation toggles leave it off (clicking it again turns
  it back on). Other cells are narrowed with the per-column filters.
- Per-column filters open from the funnel in the header or the toolbar. A column
  is filterable when it has 2–60 distinct values. Filters are include-only
  multi-select with value counts.
- Column widths are draggable from the header divider (minimum 72px, double-click
  resets). The table keeps a horizontal scroll range when the sum exceeds the
  viewport.
- Columns can be pinned from the column picker; pinned columns are frozen at the
  left edge while the rest scrolls horizontally.
- Open-resource tabs can be collapsed to a one-line count and expanded again.
- A checkbox column is always present: header selects all visible rows; the
  selection bar sits at the bottom of the resource browser, directly above the
  terminal dock, and carries **Labels** and **Annotate** (menus of saved
  `key=value` presets from settings, editable behind "Manage …", each applied
  through a confirm), **Copy names** (dialog with line-break / comma /
  semicolon separators and an optional `namespace/name` form) and bulk delete.
  A second, always-visible leading column opens the row action menu (open, edit
  YAML, labels/annotations, logs, attach, exec shell, scale, restart, pause,
  suspend, cordon, copy kubectl, delete, force delete) — the same menu as
  right-click.
- Delete actions follow Freelens: **Delete** is always available; **Force
  delete** (grace period 0) is offered for running Pods; **Force finalize**
  clears `metadata.finalizers` on a terminating object so Kubernetes can finish
  the deletion. Generic resources show only Delete until they are terminating.
- Discovered custom kinds show the kind name as-is in the sidebar; the tooltip
  carries `<apiVersion> <Kind> (CRD)`. Built-in kinds win over same-named CRDs
  (e.g. `v1 Node` is the Nodes row, a CRD called Node lives in its API group).
- Pod Containers cells are Radar's container squares: one 10px tile per
  container centred in the cell, coloured by state (green ready, yellow running
  but not ready, red waiting/terminated, grey-with-border completed, dashed
  unknown), an orange ring while `restartCount > 0`, and a hairline separator
  between the init block and the main containers. The tooltip carries the full
  story — `init · name`, state, reason, message, exit code, uptime/duration and
  the last termination (reason + exit code) that explains a CrashLoopBackOff.
  The Pod Overview keeps its dedicated **Init containers** section with
  numbered, amber-edged cards.
- Node columns follow Radar: CPU and Memory are usage ÷ allocatable bullet bars
  from `metrics.k8s.io` (falling back to allocatable for sorting when metrics
  are absent), plus **Conditions** (green `Healthy`, otherwise the actual
  problems — Disk/Memory/PID pressure, NetworkUnavailable, NotReady) and
  **Taints** (`key=value:effect`, amber, with the count in the tooltip). Pods
  stays a plain capacity number because a per-node running count would need a
  cluster-wide pod list per table render.
- The Config/Access Control/Service kinds follow Radar's column sets:
  Services show **Type** (badge: violet for LoadBalancer/NodePort, sky for
  ClusterIP), **Selector**, **Endpoints** (Active / No endpoints / None /
  External — resolved from the core `Endpoints` object, one list per scope,
  `–` while not fetched), **Ports** and **External** load-balancer addresses;
  ConfigMaps add **Size**; Secrets show a coloured **Type** badge and
  **Expires** (days until the `tls.crt` certificate expires — the severity
  ramp: red past due or ≤7 days, orange ≤30 days, amber under 90 days, green
  beyond, `!` when the certificate cannot be parsed);
  ServiceAccounts lead with **Automount** (green No / amber Yes); Roles show
  **Rules** with Resources folded away; RoleBindings show a **Role** badge
  (`R`/`CR` + name) and a `sa:`/`grp:` **Subjects** preview with `+N`;
  CRDs add **Kind** and **Status** (Established / Terminating / Not
  established). Certificate parsing is a pure DER walk in `lib/certificate.ts`,
  verified against real certificates.
- A **Warnings** column appears for Pods, workloads and Nodes: an amber warning
  icon with the event count, a tooltip carrying the latest Warning event's
  reason and message, and the reason as its filter value. It is fed by one
  `type=Warning` event list per namespace scope (`useWarningEvents`), fetched
  only while a kind that has the column is on screen — Freelens' pods-warning
  column, generalised. Like Freelens, a Pod's warning disappears once
  `podHasIssues()` is false (Running + Ready with healthy containers), so a
  readiness probe that failed once does not keep the warning lit; events are
  keyed by `involvedObject.uid` so a recreated pod does not inherit old ones.
- The cluster catalog uses the same selection language: checkboxes, select all,
  bulk favourite, remove-from-catalog and a Removed view with restore.
- Status is surfaced three ways: the plain coloured status text column (no pill
  outline/background), per-column status
  filters, and a **Problems** toggle that keeps only warning/error resources
  across any kind.
- Namespace cells are clickable: clicking one scopes the table to that namespace.
- Reference cells are clickable too: Controlled by, PVC Pods/Volume/Storage
  class, and every reference field in Details (`volumeName`, `claimRef`,
  `storageClassName`, `imagePullSecrets`, HPA `scaleTargetRef`, owner refs…).
  Pod **Volumes** link straight to the referenced ConfigMap or Secret (direct
  volumes and projected sources alike); a **PVC** volume opens the
  PersistentVolumeClaim and shows its live phase badge and capacity next to the
  link (loading / read-denied / not-found states included). The separate **Volume mounts** section
  lists each container's `volumeMounts` (init containers marked): mount path,
  volume name, `subPath` and read-only flag.
- Workload actions (row context menu and drawer action row): Scale for
  Deployment/StatefulSet/ReplicaSet (merge patch `spec.replicas`, refused when an
  HPA owns the replica count), Restart for Deployment/StatefulSet/DaemonSet,
  Pause/Resume rollout for Deployment, Suspend/Resume for Job/CronJob. Radar does
  not offer Restart on ReplicaSets: their pod template is owned by the Deployment,
  which reconciles the patch away, so a "restart" there is not a real rollout.
- Pod CPU and Memory columns use Radar's bullet-bar pattern: usage / limit,
  request marker, percentage, and a per-container tooltip; Node CPU/Memory use
  usage ÷ allocatable. Without metrics the cell shows “–”; there are no
  synthetic values. Row height is configurable (24–52px).
- Resource kind favorites are pinned in a Favorites section; the pin appears on
  row hover and is stored in settings.
- Column order is editable up/down in the column picker and stored per kind, so
  it survives cluster switches. Column widths are stored globally per
  kind+column, so resizing Name in Pods applies to Pods in every cluster while
  Deployment keeps its own widths.
- Top-level sidebar groups can be dragged to reorder them; the order is global.
- Groups start collapsed when the setting is enabled (on by default); the
  session remembers each cluster's expanded state, and every toggle is also
  written to `settings.sidebarExpandedGroups`, so a newly opened cluster starts
  with the last arrangement.
- Sorting cycles ascending → descending → none; default is name ascending.
- Namespaces: all, one, or **several** at once. Multi-selection merges lists and
  watches per namespace, sums sidebar counts, and shows the Namespace column.
  System namespaces are hidden by default and toggleable in the picker or settings.
  Pressing **Enter** in the picker's filter selects the exact match (or the first
  unselected result).
- Tables can be made borderless: Settings → Data & tables → **Table borders**
  hides row separators and column dividers.
- Column visibility is per kind, persisted in the session; default-hidden
  columns (Pod IP, QoS, images…) are declared per kind.
- Rows open details on click and a context menu on right click (details, YAML,
  logs, exec, scale, restart, pause/resume rollout, suspend/resume, copy kubectl
  command, delete).
- Auto-update: live watch stream plus polling at the configured interval
  (10/30/60/120s or manual). The freshness indicator is explicit: `Live`,
  `Polling`, `Paused`, `Loading`, plus “Ns ago”. The Wifi/WifiOff button beside
  it and Settings → Data → **Live watches** turn watch streams off and poll at
  the interval; the separate **Reduce API load** option (leaf button, off by
  default) only stretches the intervals — fallback polls to 5 minutes, details
  to 60s and events/counts/warnings to 120–300s — without changing the watch
  choice.

### 3.6 Resource details content

- **Custom resources / CRDs** — the drawer opens on **Details** (Freelens field
  order: name, namespace, created, labels, annotations, owner). The Overview tab
  uses Radar-style cards: CRD definitions show Group, Kind, Scope and version
  count plus versions/printer columns/conditions; CR instances show kind, API
  version, namespace, age, printer-column values, conditions, status and spec.
  A CRD may reuse a built-in kind name (`metalmonk.pinata.mms.cloud/v1beta1`
  serves `Node`): such instances take the CRD's own printer columns, the generic
  status, overview and actions — never the built-in Node columns, Drain, or
  Metrics/Logs tabs.
- **Overview** — kind-specific summary. Pods: phase, node, IPs, QoS, service
  account, containers (image, readiness, restarts, requests/limits, ports),
  a **Ports** list (container · port · protocol · name · Forward) where clicking
  the port number starts an automatic local
  forward (random local port 30000–65355) and the Forward button opens the custom-port dialog, conditions, volumes, **volume mounts** and scheduling
  (node selector and affinity rendered as aligned rows, not raw
  overflowing JSON; **Tolerations** use the same Related-style list as the
  node's Taints — effect badge, `key=value`/`*` in mono, operator on the right
  and one explanatory line). Volumes, volume mounts and ports render as that
  same one-container/hairline-row list (never as a stack of separate cards), and
  key/value blocks (`PropertyList`/`Property`) follow it across every kind,
  custom resources included. A volume row shows its type once, on the right;
  a volume-mount chip opens the backing ConfigMap/Secret/PVC (never scrolls the
  drawer), and volumes that nothing mounts say so in place. Workloads: replicas, rollout state, conditions, container
  template, and a Scale + Pause/Resume action row (Radar places Scale in the
  Status section). Node: see the Node bullet below. Plus Services, Ingresses,
  ConfigMap/Secret (with explicit reveal), storage, CRDs, HPA, Jobs (with
  Suspend/Resume), events, generic CRDs.
  The Status section of a Pod, a workload and a Job leads with a
  **segment bar** when the counts actually split: container
  readiness (Ready / Not ready), workload replicas (Ready / Unavailable) and
  Job pods (Succeeded / Active / Failed), values inside the segments. A fully
  healthy object renders no bar — one segment repeats the property list below.
- **Node** — Radar's node composition: an **Issues** banner when a condition is
  genuinely failing (NotReady, Disk/Memory/PID pressure, NetworkUnavailable — a
  cordoned node is not an error and gets its own calm **Cordoned** banner
  instead), then Status (pill, schedulable, roles, age), Node info (OS,
  architecture, kernel, container runtime, kubelet), Addresses, **Conditions**
  (immediately after Addresses), Resource usage (live metrics.k8s.io CPU and
  memory against allocatable, or the exact reason the API is absent), a
  **Capacity** section collapsed by default (Pods, Ephemeral storage and every
  other capacity/allocatable key — GPU, hugepages, extended resources — in the
  same card design as Resource usage; **In use** is the primary value with a
  green/amber/red fill bar when a sample exists, allocatable and capacity
  follow; CPU/memory are not repeated there),
  **Pods on this node** (collapsed by default; live `spec.nodeName` list with
  status badges, first 30 then “Show all”, click opens the Pod, count in the
  header; the filter input appears only when the section is open; the header’s
  **View pods on node** button switches to the Pods table with a clearable
  `Node` filter for this node),
  **Taints** and Platform (instance type, zone, region, node pool, machine
  family — only when those labels exist). Taints sit directly after the
  pods-on-node block and render as a visible Related-style list (never behind a
  tooltip): one row per taint with an
  effect badge (`NoSchedule` amber, `NoExecute` red, `PreferNoSchedule`
  neutral), `key` + `=value` in mono, the `timeAdded` age on the right and one
  explanatory line under the list. Cordon/Uncordon, Drain and
  **Debug shell** stay in the drawer's kind-action row (and the row menu).
- **Permissions via ServiceAccount** — Radar's reverse-lookup section at the
  bottom of Pod and workload Overviews: `Permissions via ServiceAccount: <name>`
  with the one-line summary (`N direct bindings · N inherited via groups · N
  distinct rules`, `(truncated)` past 500), the five most permissive rules as
  verb/resource/api-group chips, and a **Blast radius** banner (cluster-admin,
  cluster-wide verb wildcard, escalation verbs, cluster-wide `create pods`)
  that auto-expands the section only when something is actually risky. Data
  comes from the `kube:rbac-subject` IPC (Role/ClusterRole/RoleBinding/
  ClusterRoleBinding lists behind a 10s per-cluster snapshot, implicit
  `system:authenticated` / `system:serviceaccounts[:ns]` groups folded in); a
  denied read is a calm note, not an error.
- **Service** — Radar's composition: a **Load balancer pending** warning while
  a LoadBalancer has no ingress yet, an info banner when the Service has **no
  pod selector**, then Service (type, IPs, load balancer, session affinity,
  external/internal traffic policy, IP families) and Ports as cards with
  `port → targetPort` and NodePort. Each TCP port exposes a clickable
  port-forward pill (starts a forward to the first ready endpoint Pod and opens
  it in the browser when that preference is on) and a **Forward** button for
  the start dialog; the resolved EndpointSlice port is used for named
  targetPorts. The **EndpointSlices** section lists every slice with its
  clickable name, address type, `ready/total` badge and address count, and falls
  back to the live `Endpoints` addresses when the slice inventory is unavailable
  or empty.
- **NetworkPolicy** — Radar's policy view: an effective **Policy flow** diagram
  (ingress from peers → target, target → egress destinations, ports on the
  arrow, `Deny all` rows for empty rule lists), the target pod selector and
  effective policy types (including Kubernetes' defaulting when
  `policyTypes` is omitted), then **Ingress rules** and **Egress rules** as
  per-rule cards listing podSelector/namespaceSelector (AND), ipBlock with
  exceptions, and formatted `PROTO/port[-endPort]` values.
- **Storage** — PVCs show phase (Bound/Pending/Lost colours), capacity,
  request, access modes in RWO/ROX/RWX/RWOP form, volume mode, StorageClass and
  bound volume links, a **Used by Pods** section (live pod list in the claim's
  namespace, each name opens the Pod and carries its live status/node), the
  provisioner/selected-node/bind-completed annotations that explain a Pending
  claim, an Unused note and conditions. PVs add the claim reference, the full
  **CSI** block (driver, volume handle, fs type, attributes) and node affinity.
  StorageClasses show provisioner, reclaim policy, volume binding mode with its
  meaning, volume expansion, parameters, mount options and allowed topologies.
- **Access Control** — Radar's reverse-lookup sections, all from the same RBAC
  snapshot as the Permissions section: a ServiceAccount shows **Permissive
  grant detected**, **Direct bindings**, **Inherited via &lt;group&gt;**,
  **Effective permissions** (flat rule chips, capped), **Used by Pods**
  (live `spec.serviceAccountName` list), **Configuration**, **Workload
  identity**, **Secrets** and **Image pull secrets**; a Role/ClusterRole shows
  **Wildcard permissions**, **Bindings** (who is bound, subject chips with
  clickable ServiceAccounts) and **Rules** as cards (verbs / resources / API
  groups / resource names / non-resource URLs) plus the aggregation rule; a
  RoleBinding shows **No subjects** and **Wide grant** banners, the cluster
  scope note, **Role reference**, **Rules granted** (resolved live, with
  orphan-binding and 403 states) and **Subjects** cards.
- **Policy** — Radar's per-resource policy section on Pod and workload
  Overviews: findings come from the cluster's `PolicyReport` /
  `ClusterPolicyReport` families (whichever discovery finds), so a cluster
  without a policy engine renders nothing at all. Failures open the section
  with `Fail`/`Warn`/`Error`/`Skipped` badges, policy · rule and message, plus
  `N other checks passing`; "no policy applies", "not checked yet" and denied
  report families each say so in their own words instead of looking clean.
- **Secret / ConfigMap** — Secrets add a **Certificate** section (subject,
  SANs, issuer, key type, serial, not-before, coloured expiry) with an
  expired/expiring banner on the severity ramp (red at ≤7 days or past due,
  orange at ≤30, amber under 90 — the same graduation as the table's Expires
  column), and both kinds show
  an **Immutable** banner when the flag is set.
- **Custom resources** — the Overview leads with the live status badge, reads
  `status` in Radar's fixed order (phase, state, replicas, … then
  alphabetically) as flat rows, then **Conditions**, a collapsed **Status
  details** block for nested objects, **Specification** in the same flat style
  and a collapsed **Specification details** tree. A CR with neither spec nor
  status keeps the metadata cards and explains that only the YAML tab has more.
- **Helm** — the Helm group's releases open a dedicated Overview: status badge
  (deployed/failed/pending/…), revision, chart and app version, deployed time,
  the owning Secret, then the deployed **Values** and rendered **Manifests** in
  scrollable blocks (capped at 200k characters). There is no API resource
  behind a release, so the other tabs, Create and Delete are not offered.
  - **Revisions** — Radar's timeline: a numbered circle (current = green),
    status badge, `Current` chip, deployed time/age and description, with
    **View** (swaps values/manifests to that revision behind a "Viewing
    revision N" banner) and an amber **Rollback** (non-current revisions only)
    behind a confirm.
  - **Resources** — every object the manifest creates, as clickable rows that
    open in the drawer.
  - **Rollback** re-applies the target revision's stored manifest and then
    appends a new revision record (append-only history, Helm's own model); the
    secret keeps Helm's `…<name>.v<N>` naming and labels.
  - **No upgrade**: rendering a chart needs Helm's template engine, which mLens
    does not ship — values are read-only here by design, not by omission.
- **Details** — metadata, owner references, labels, annotations, raw spec/status.
  The **Owner chain** walks owner references upward (owner → its owner → …,
  eight levels, cycle- and fetch-capped) and renders the whole path as one
  scrollable column: every level is a clickable row with its live status badge,
  and an owner that no longer exists (or cannot be read) is marked instead of
  silently dropped. **Labels** and **Annotations** each carry an *Edit* button
  (also in the row menu): a `key=value`-per-line editor where `-key` removes a
  key, followed by a confirm step that spells out `+N set / −N removed` before
  the merge patch is sent.
- **YAML** — Monaco, read-only by default, edit + dry-run + apply. The tab's
  **Edit** button always edits in place. With `settings.yamlInDock` the header
  pencil opens the bottom-dock editor instead (the tab stays available for
  in-place edits). The editor uses an explicit line height (`fontSize × 1.5`)
  and re-measures fonts/layout when the dock becomes visible; never set
  `lineHeight: 0` (it offsets the cursor/selection from the rendered text).
  Indentation is fixed to `settings.editorTabSize` with spaces
  (`detectIndentation: false`), and format-on-paste/type is off. Search is
  Monaco's own find widget (the contribution is registered in `lib/monaco.ts`,
  exactly as Radar registers it): `Ctrl/Cmd+F` opens it with match case, whole
  word, **regex**, the `n of m` counter, next/previous and replace; replace is
  disabled while the editor is read-only. The toolbar's Find/Replace buttons
  trigger the same widget, and `lib/monaco.ts` also bundles the codicon font
  the widget draws its chevrons and arrows with. **Indentation folding** is
  registered as well: the gutter chevrons (and `Ctrl+Shift+[` / `]`) collapse
  and expand YAML blocks.
  In edit mode the toolbar adds **Diff** (draft vs baseline), **Revert** and,
  inside the diff, **Compare with server** (refetch the live object and re-diff);
  the dialog shows Monaco's added/removed line counts.
- **Events** — live event list, warning filter, search, added/removed counts
  from `series.count`/`count`, and kubectl-style timestamps from
  `series.lastObservedTime`/`eventTime`/`lastTimestamp`; the tab follows every
  continue page for the object's UID. The tab is hidden while the object has no
  events (a one-page `limit=100` probe re-checks every 60s; the open tab stays visible).
- **Related** — owners/selectors/config/node/volume relationships, refreshed
  from the live API; empty state says when nothing is related. The tab is hidden
  when no relations exist and shows the total on its badge while closed. When
  ancestors
  exist, direct owners are replaced by an **Owner chain** group with every level
  (Pod → ReplicaSet → Deployment → …), using the same `useOwnerChain` as Details.
  Owner references
  are opened with their own apiVersion and without a namespace, so cluster-scoped
  owners (e.g. CAPI `PinataHost`) resolve correctly. A sticky filter bar narrows
  the list — substring or regex over kind/name/namespace/relation/status — with
  kind chips as facets and `visible / total` counts in every group header. The
  bar renders whenever there is anything to filter, including single-group
  kinds such as a Node's Pods-on-node list.
- **Map** — hidden unless `settings.mapTab` is on (default off). It graphs the
  same relationships as a Radar-styled graph: the owner chain as Ancestors /
  Owners columns on the left, the selected object in the middle, dependent
  groups in columns to the right.
  Group chips toggle groups, the canvas pans by dragging and zooms with the
  wheel or the +/−/fit controls, and each group is capped at 30 nodes (the
  Related tab keeps the full list). Clicking a node opens it and keeps the Map
  tab open for the next hop. This is a resource-scoped map, not a cluster-wide
  topology.
- **Logs** — available for **Pods only**; container, tail, follow, previous,
  timestamps, search, copy, download, clear. Search occupies its own row under
  the toolbar: the timestamp toggle and an icon-only format picker, the three
  modes, then the Radar `SearchInput` field (magnifier + `⌘F` keycap, about 60%
  of the row, not stretched to the edge), with regex and case as buttons inside
  it, then the `N / M` counter with the match arrows. Timestamps are off by
  default. The three mode buttons are icon-only. The field takes focus when the
  Logs surface opens, so typing narrows the stream at once. Search highlights
  stay inside the chosen structured format, and **Raw** is token-coloured like
  Compact instead of one flat level colour (string values stay plain), and
  error/fatal lines tint their keys and structural tokens with the theme's
  error colour.
  **Hide ANSI colours** also drops that text highlighting — tokens and the
  level tint become the plain text colour, while level badges stay semantic.
  Match arrows jump instantly and never drop a rapid press. The search row
  leads with **Display**, then the structured-mode group and a tone-coloured
  stream-state icon (tooltip explains Live / paused / stopped / ended / error);
  a stream error or unexpected end raises a banner with **Reconnect**. The
  Follow toggle reads Following/Paused. The Display menu holds Show timestamps,
  the timestamp format, stack grouping, ANSI, line numbers (off by default) and
  the log font size stepper; word wrap is a dedicated button after the
  stream-state icon. A **Time range** picker (All time / 5m / 15m / 1h) sits by
  Tail lines (Kubernetes `sinceSeconds`); Alt+click solos a level; the download
  action offers shown vs all buffered lines. The log area is `role="log"`, and
  the match counter is announced politely. Structured keys take the row's level colour in raw and expanded
  alike (error red, warn amber, info blue, debug muted) and string values stay
  plain in both. Right-clicking a line copies or searches, `F3` walks matches,
  and literal search accepts several terms plus `-exclusions` that remove those
  lines from the view. Every toolbar control carries a shared
  `Tooltip`.
  The INFO level is mixed a little toward the theme accent (`.log-info-*`), so
  the ramp belongs to the palette while errors/warnings stay vivid. The viewer
  follows Radar's log
  surface: each line is parsed into an RFC3339 timestamp (hidden behind a
  timestamp toggle with Local/UTC/ISO/Relative/Epoch formats), the message, and
  a level. Level chips (`ERR`, `WARN`, `INFO`, `DBG`, `OTHER`) carry record
  counts and toggle severity visibility; line text is coloured by level, and
  structured JSON/logfmt lines collapse into a summary with a level badge,
  message, error and `{N fields}`, expanding into a syntax-coloured tree whose
  values filter the view on click. ANSI colours render by default and can be
  switched off; word wrap and stack-trace grouping have toolbar toggles.
  `Ctrl/Cmd+F` opens search with regex, case-sensitivity and three modes —
  highlight, only-matching and hide-matching — and the bar shows an `N / M`
  counter with **↑/↓ buttons** (Enter / Shift+Enter) that walk the matches,
  scroll the line into the centre and pause auto-follow. Scrolling up freezes
  the visible window and shows a **Scroll to bottom · N new lines** pill, so
  incoming logs never move text under the reader; selecting text also pauses.
  A hover button copies a single line, and the toolbar copies or downloads the
  lines currently shown.
- **Environment** — Pod containers and init containers, env vars, `envFrom`,
  secret/configMap/field references. Ref badges have an eye that fetches the
  referenced ConfigMap/Secret and shows the decoded value inline (no navigation).
- **ConfigMap / Secret** — the resource name and key count sit above the value
  list, each key is stacked over its value (not side by side) inside one
  bordered Related-style list (a hairline row per key, not a card per key),
  values render in
  a line-number gutter, and a type header shows `type`/`kind`, key counts and
  size. Secret values
  are decoded for editing and encoded back on save; add/remove keys with a merge
  patch.
- Specification/Status fields are sorted; complex objects/arrays are collapsed
  JSON blocks so the drawer never grows to a multi-thousand-pixel page.
- **Metrics** — real metrics.k8s.io usage for **Pods and Nodes**, with Radar's
  mini charts: a CPU and a memory sparkline over the samples mLens collected
  in the main process (one per 30s, last hour), pod request/limit lines, node
  allocatable in each card's footer, plus per-container charts for Pods. The
  charts are live collection, not Prometheus history: a freshly opened tab
  starts with a short line instead of an invented past, and when the API is
  absent the panel says exactly that. No synthetic numbers.

### 3.6a Port forwarding

- A Pod action opens a start dialog (random local port 30000–65355 by default, pod port), creates a
  loopback listener and tunnels through the Kubernetes WebSocket
  port-forward protocol. The ports list exposes one-click Forward buttons.
- The start dialog has an **Open in browser** checkbox (on by default, stored as
  `settings.portForwardOpenBrowser`): on start the system browser opens
  `http://127.0.0.1:<localPort>`. The one-click Forward action honours the same
  preference.
- A **Port forwards** panel in the top bar lists every active forward across
  clusters with local/remote ports, start time, open-in-browser and stop.
- Stops automatically when the cluster is disconnected or the app quits.
- A **Service** can be the forward target. The loopback listener stays up; on
  each new connection main verifies the current pod, then picks a ready
  EndpointSlice/selector pod if it is gone, so a rolling update retargets
  automatically. The panel shows `service/<name>` and the current pod.

### 3.7 Terminal and logs

- xterm.js surface `#0F172A`, foreground `#E2E8F0`, cursor `#60A5FA`, Radar ANSI
  palette, 13px DM Mono, line-height 1.2, 5000-line scrollback.
- Local shells are real PTYs via node-pty and receive a per-cluster KUBECONFIG
  (context + selected namespace) generated with 0600 permissions, so kubectl and
  Helm clients inside the shell target the open cluster. Pod shells are real
  Kubernetes exec over WebSocket with resize frames.
- The terminal context launcher can target any connected cluster session, not
  just the active workspace. For pod exec it lists pods in the chosen namespace
  (limit 1000, alphabetical) and their containers through the same live API, so
  no terminal feature depends on kubectl.
- The terminal palette follows the app theme (light ANSI on light shells, the
  theme's dark palette otherwise); **Settings → Terminal → Theme override** can
  use another theme's ANSI palette.
- Logs are DOM text (not xterm), DM Mono 11px, on the log palette: the app
  theme by default, or the theme chosen in **Settings → Logs → Theme
  override** (its token block is applied locally), matching Radar's
  “console is not chrome” rule: timestamps form the left
  gutter, level colours tint the message, and ANSI colour, wrapping and
  structured-record rendering are viewer controls rather than theme choices.

---

## 4. State and navigation model (as seen by the user)

mLens keeps one mounted workspace per visited cluster and hides inactive ones
with CSS, mirroring Freelens' hidden cluster frames. This means table scroll and
positions, open drawers and live terminal processes survive switching — not just
serialized navigation state.

Per cluster, the following survive switching clusters:

- namespace scope (all / one / several), selected kind, sibling tab position;
- per-kind search text, regex flag, sort, column filters, hidden columns and
  column widths (keyed per kind tab so each resource tab keeps its own);
- sidebar group expansion (including nested CRD groups) and sidebar width;
- the editor area (panes, tabs, active resource, per-pane details tab and back
  stack, split sizes and width);
- dock open state, height, terminal tabs and their live PTYs.

Connections themselves also survive: switching clusters does not disconnect the
previous cluster, and its watchers continue to keep data fresh. Hidden workspaces
stop their polling loops but keep their watch streams, so returning to a cluster
shows current data without refetching everything.

A per-cluster **Overview** page (the first entry in the sidebar, and the default
landing view after connecting) mirrors Radar's home: nodes ready, pod and
workload counts, warning events, CPU/memory capacity totals, API-kind/CRD
surface, and quick links into resource kinds. Counts use the cheap
`limit=1` + `remainingItemCount` path and refresh at the normal polling interval
while the page is visible.

Drain (Nodes) previews a live plan before acting: pods on the node, DaemonSet and
mirror pods kept, emptyDir/hostPath and unmanaged pods flagged, optional cordon,
then eviction through the `policy/v1` Eviction API (falling back to delete on
clusters without it). `Set image` edits container and init-container images of the
pod template; CronJob `Trigger` creates a one-off Job from `jobTemplate`.

A per-cluster **Overview** page (first entry in the sidebar, default landing view
after connecting) mirrors Radar's home: nodes ready, pod/workload counts, recent
warning events, CPU/memory capacity totals, API-kind/CRD surface and quick links
into resource kinds. The Nodes-ready card carries a stacked
**segment bar** (Ready / Not ready with the counts inside; the same component
opens the Node overview's pods-on-node distribution and the Capacity cards'
used/free CPU and memory). Counts use `limit=1` +
`remainingItemCount` and refresh at the normal polling interval while the page
is visible.

Switching is done from the cluster tab strip, the hotbar, catalog, command
palette or settings. Open resources switch from the resource tab strip. The
catalog remains one click away (`Home`).

Opening a cluster switches to its tab **immediately**, before the API answers:
the workspace mounts with an `idle` session and plays the connecting animation
(ringed tile, sweep, staged steps — "Contacting the API server / Loading
namespaces / Discovering API resources") for the whole connect + discovery.
Failures land on the workspace's error screen with Retry / Back to catalog
rather than leaving the catalog up with only a toast.

A **Node debug shell** starts from the drawer's action row or the row menu: a
dialog shows an editable manifest (privileged pod pinned to the node, host
PID/network/IPC, host root at `/host`, `sleep infinity`) so image, namespace,
command or security context can be reassigned first, then Apply waits for the
pod to reach Running and attaches an exec console in the bottom dock. The pod
is labelled `mlens.io/debug-node` and is deleted when that tab closes.

---

## 5. Explicit non-goals / present limitations

These are stated so they are not mistaken for finished features:

- **No extension system** (Freelens extensions are out of scope).
- **No route-level back/forward history** across resource kinds; the forward
  button is disabled, and back covers details history → catalog.
- **No Helm, topology, timeline, GitOps or audit views** yet.
- **No Prometheus history charts**; only live metrics-server values, plus the
  one-hour rolling buffer mLens samples itself while a Metrics tab is open.
- **No multi-window** support; Freelens also assumes one main window.
- **No iframe-per-cluster** isolation; sessions are isolated in the main process
  and in keyed renderer state instead.
- **No synthetic data anywhere.** If an integration is unavailable, the UI says
  so and offers the relevant action.
