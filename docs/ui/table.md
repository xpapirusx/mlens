# UI: resource table and its toolbar

Table layout, toolbar and font scales, columns and widths, selection and
keyboard model, namespace scope, catalog page, bulk metadata and diffs.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Table: 36px rows by default (configurable 24–52), 36px header, fixed layout,
  always-visible selection checkbox, column resize (72px min), horizontal scroll,
  column visibility and order, filters/search/sort. **Double-clicking a column
  header** fits that column to its header title and its values: rendered cells
  are measured through a hidden clone (full `MiddleEllipsis` text restored,
  clamped spans unclamped) and off-screen rows through their string value, so
  names stop truncating without the column collapsing to the title. The fit
  never goes below 72px and is capped at 600px. Sorting works from the whole
  header (label and empty space) and from the arrow button / Enter / Space:
  a plain click schedules the sort after 200 ms so a second click can cancel it,
  while a double-click fits the column and never sorts; the arrow and keyboard
  sort immediately. The resize handle and filter button keep their own clicks.
  A second double-click restores the width that was there before (the column
  default when it had no saved width), and the header edge keeps drag-to-resize
  plus double-click-to-reset; a manual drag ends the "fitted" memory so the next
  double-click fits again. Narrowing a column truncates text on the right by
  default; **Settings → Tables → Middle truncation**
  (`settings.tableMiddleEllipsis`, off by default) keeps both ends of long
  names, UIDs, images and paths (`prod-…a1b2`) instead. The drag snapshot uses the **rendered** track widths,
  so the flexible Name column no longer snaps to 240px and makes a CRD table
  jump on the first resize. The drag preview stays in place until the saved
  widths arrive, so releasing the pointer never flashes the old layout for a
  settings round-trip. Rows grow
  automatically when
  the selected text size/font scale needs more line box, so a large font cannot
  overlap the next row. The **search box** (`settings.tableSearchWidth`,
  160–640px, default 300) and **namespace picker** (`settings.tableNamespaceWidth`,
  0 = content width, otherwise 120–420px) have a left-edge grip (the toolbar
  group is right-aligned, so the left edge is the one that moves); dragging writes
  the width straight to the DOM, commits once on pointerup and applies to every
  cluster. Double-click resets to 300 / auto. The row above the table
  (namespace scope, search, kind, Live/poll, filter buttons) has its own
  **Table toolbar font size** (`settings.tableToolbarFontSize`); rows and column
  headers use **Table text size** (`settings.tableTextSize`). Both live in
  Settings → Data & tables and multiply the global `--font-scale` locally.
  While the first page is in flight the empty table shows **Loading
  resources…** as a spinner with an animated percentage capped at 99% (an
  indeterminate indicator — the list API has no progress events). Table text
  size also sets the base of the cluster catalog, the **resource
  catalog sidebar**, the browser toolbar and the **open resource page content**
  (`lib/font-size.ts`, `contentFontScale`), so those surfaces read at the row
  size; the toolbar control adjusts its scale relative to the table (14 =
  identical). The resource details header and tab strip stay on the global
  scale so they keep their room. The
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
  borderless table. Settings → Tables leads with **Compact / Standard /
  Comfortable** presets that set row height, table text and toolbar text
  together; the individual controls remain for a Custom combination. The grid
  keyboard model is Home/End, PageUp/PageDown, ⌘A/Ctrl+A, Shift+click and
  Shift+Space range selection (the anchor lives in `ResourceTable`).

- Table motion follows Freelens: an inactive sort arrow is hidden and fades in
  on header hover (150ms), the details/bulk-selected row gets a 4px brand bar on
  the left, the column resize handle shows a thin line on hover, cell links
  transition their colour (150ms), and a row flashes for ~1.2s when a watch
  update changes its `resourceVersion` (the first render never flashes).
- **Custom columns** read a label or annotation into a sortable table column
  (`settings.customColumns`: `id`, `apiVersion`, `kind`, `source`, `key`,
  optional `name`). They are created from **Choose columns → Custom columns**,
  bound to the current kind (`apiVersion` + `kind`) and shared by every cluster;
  the default header is the last key segment (`minihub.mms.ru/tags` → `tags`),
  the tooltip carries the full key. `getColumnsForKind(resource, showNamespace,
  customColumns)` appends them before Status/Age; sorting compares the raw
  string and missing values render `–`. Settings → Labels & annotations lists
  them per source and removes them.

- The **Status** cell's hover card is lazy: the badge comes from the list row, but
  conditions and the long status detail are read with `resources.get` only when
  the tooltip opens. While the read runs the card shows a spinner and the row
  snapshot; the compact result is cached for ~20 s and dropped when the cluster
  tab closes. At most **10 newest conditions** are rendered, each message
  clamped; a `+N more — open the resource to see all conditions` footer points
  at the Details pane. This applies to built-in and custom resources alike, so
  scrolling a large inventory never fetches statuses in the background.

- The Pod table's **Security** column summarises the container `securityContext`
  in one word — `Privileged`, `Root`, `Escalation`, `Custom`, `Non-root`,
  `Read-only` — and leaves unconfigured pods a quiet `–`. It is `defaultHidden`
  (enable it in the column picker), so it never widens a first-open table. Sort
  order is a risk ramp (first click brings privileged pods up); the column
  filter uses the same labels; the tooltip lists pod-level and per-container
  settings. The logic and the shared posture cache live in
  `lib/pod-security.tsx`; the Pod overview ends its container block with a
  collapsed **Security context** section built from the same facts.

- Table rows are a memoized `TableRow` (`ResourceTable.tsx`): layout values
  (`gridTemplate`, `stickyOffsets`, `effectiveWidths`) are memoized and
  row-level callbacks go through stable `latest`-ref wrappers — fresh inline
  closures handed to rows defeat the memo. The sidebar drag writes the width
  straight to the DOM (`rootRef` on the `<aside>`) and commits to the store
  once on `pointerup`; never call `setSidebarWidth` per pointermove.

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
  **Create** is 112px wide. It opens a menu with **Guided create…**, **From
  snippet…** and **Blank YAML**; `settings.guidedCreate` only chooses whether the
  guided form or the blank YAML editor is listed first (`Guided create first`,
  off by default). The snippet dialog generates a starting manifest for
  Deployment, Service, Ingress, ConfigMap, Secret, CronJob or Namespace and
  opens it in the dock's Create-from-YAML tab. Switching the scope keeps the current rows visible
  (silent refresh, no central spinner). Returning to **All namespaces** restores
  the cached all-namespace view for that kind (at most 4 kinds / 6000 rows); a
  restore younger than 15s skips the re-list and continues from the resumed
  watch, an older one refreshes silently. Per-namespace scopes are not cached.
  With `settings.guidedCreate` on (default **off**),
  **Create** opens `GuidedCreateDialog`
  (Deployment/Service/ConfigMap/Secret/Job/CronJob/PVC/Namespace) and preselects
  the kind of the open resource; off, it goes straight to the dock's
  Create-from-YAML tab. The dialog's YAML editor action seeds that tab with the
  generated manifest. Guided manifests
  are sent through `resources.apply({createOnly:true})`, so the server remains
  the validator and an existing name is rejected. Hide the column
  through the column picker if it is noise. A namespace-scope change fetches
  **silently** — current rows stay until the new scope's page arrives, no spinner;
  only a kind/cluster change or the first load shows the loading state.

- Catalog: clusters with a live session (open) sort to the top; Status says
  **Connected**, not the Kubernetes version (version has its own column). A sort
  control offers open/status, name, recent and kubeconfig source; the choice is
  persisted as `settings.catalogSort`, and the Recent view always orders by
  `recentClusters`. Rows hover with the solid `--bg-hover` tint (not a
  whisper-thin alpha) and a ticked row keeps
  the `selection` brand tint underneath the cursor, so a hovered or checked
  cluster is unmistakable. Hovering a row also sweeps a 3px brand bar in on the
  left (`[data-catalog-row]::before`, scaleY 0→1 over the reveal duration; stays
  for a selected row), tints the row with the same `--bg-hover` token as a
  resource-table row (`hover:bg-theme-hover`, colours animate in) and
  fades+slides the actions in. Row actions (favourite star, more menu) use the same
  `row-hover-action` reveal as the resource table (fade + 3px slide with hover
  intent), except a favourite's star stays visible; the actions header and row
  trigger are an ellipsis (`…`), with tooltips on the checkbox, star and menu.
  There is no Namespace column (most kubeconfigs default to `default`); the
  Version column keeps the last reported Kubernetes version per cluster after
  disconnect (`settings.clusterVersions`, written on connect). **Every** cluster-table column is resizable from its header
  edge (72–600px). The first drag snapshots the measured width of all seven
  tracks, so the flexible Cluster/Kubeconfig columns cannot absorb the change
  and the edge follows the cursor 1:1; the snapshot is written to
  `settings.catalogColumnWidths` once on `pointerup` (keyed by column id), which
  turns every track into a pixel value — the same model as the resource table's
  `settings.tableColumnWidths`. Double-clicking an edge forgets that column's
  width and returns it to its default (`minmax(...)` for the two flexible
  columns).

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
