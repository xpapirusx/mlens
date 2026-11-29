# UI: resource table and its toolbar

Table layout, toolbar and font scales, columns and widths, selection and
keyboard model, namespace scope, catalog page, bulk metadata and diffs.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Table: 36px rows by default (configurable 24–52), 36px header, fixed layout,
  always-visible selection checkbox, column resize (72px min), horizontal scroll,
  column visibility and order, filters/search/sort. Rows grow automatically when
  the selected text size/font scale needs more line box, so a large font cannot
  overlap the next row. The row above the table
  (namespace scope, search, kind, Live/poll, filter buttons) has its own
  **Table toolbar font size** (`settings.tableToolbarFontSize`); rows and column
  headers use **Table text size** (`settings.tableTextSize`). Both live in
  Settings → Data & tables and multiply the global `--font-scale` locally.
  Table text size also sets the base of the cluster catalog, the **resource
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
  **Create** is 98px wide. With `settings.guidedCreate` on (default **off**),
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
  `recentClusters`. **Every** cluster-table column is resizable from its header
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
