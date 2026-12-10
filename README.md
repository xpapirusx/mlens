# mLens

**mLens is an open-source desktop Kubernetes IDE.** One Electron app written
entirely in TypeScript and React — **no kubectl, Helm, Docker, Go backend or
separate server is required**. End users only need a kubeconfig: mLens talks to
the Kubernetes API itself.

![mLens cluster catalog](licenses/ide3.png)

**pods view**
![mLens pods view](licenses/ide2.png)


Some conventions of desktop Kubernetes tooling (a cluster hotbar, tabbed
resources, a bottom terminal dock) are common to the category; mLens implements
its own shell, data layer and UI. See
[Licensing and credits](#licensing-and-credits).

- Full rules: [`docs/DESIGN_SPEC.md`](docs/DESIGN_SPEC.md) · internals:
  [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · project map and data flows:
  [`docs/PROJECT_CONTEXT.md`](docs/PROJECT_CONTEXT.md) · release history:
  [`CHANGELOG.md`](CHANGELOG.md) · English highlights:
  [`CHANGELOG.en.md`](CHANGELOG.en.md) · newcomer FAQ:
  [`FEATURES.md`](FEATURES.md) / [`FEATURES_ENG.md`](FEATURES_ENG.md) ·
  test harness: [`tests/README.md`](tests/README.md) ·
  contributor rules: [`AGENTS.md`](AGENTS.md).

---

## Highlights

- **Multi-cluster by design.** Each cluster gets an isolated session with its own
  Kubernetes client, auth context, namespaces, table state, editor tabs and
  terminal PTYs. Switching clusters never disconnects the previous one.
- **Nothing to install beside it.** Kubernetes API calls, watches, logs, exec and
  port forwarding are implemented in the app over the HTTPS/WebSocket API, so a
  day-one user needs only a kubeconfig. kubectl and Helm are optional and matter
  only for their own workflows in the terminal.
- **Cross-cluster split screen.** The split button in the cluster strip opens a
  picker: **Split right** shows the second open cluster side by side (vertical
  divider), **Split down** stacks it below (horizontal divider). Both keep two
  full workspaces with a draggable 20–80% divider.
- **VS Code-like editor area.** Resources open as tabs in a resizable area to the
  right of the table: 1–4 panes in a 2×2 grid, per-pane tab strips with
  drag-to-reorder, drag between panes, middle-click close, Close others / Close
  to the right, Split right / Split down, and a per-pane overflow menu.
- **Inspect and move fast.** The status-bar CPU/RAM opens a **Performance**
  panel with User Timing and the per-cluster request governor; every shortcut is
  rebindable in Settings.
- **Dense tables.** 36px rows by default (24–52px, with Compact/Standard/
  Comfortable presets), uppercase 12px headers, status language,
  per-column filters, regex search, pinned columns, virtualised rows and paged
  loading for very large inventories.
- **Real Kubernetes, directly.** Discovery, CRDs and printer columns, watches,
  logs, exec, port forwarding over the Kubernetes WebSocket protocol, YAML
  apply, scale/restart/pause/suspend, Node drain and debug shells.
- **No mock data.** If the API, metrics-server or a permission is unavailable,
  the UI says so; missing metric samples render `–`, never invented values.

New here? Click the **mLens version** in the status bar: the dialog opens the
changelog, an English release summary, and a **Features** FAQ (Russian and
English) covering what the app can do and how to use it.

---

## Getting started

### Requirements (development)

- Node.js 22+
- pnpm 12+ (the workspace relies on `allowBuilds`; the lockfile is pnpm)
- Xcode command line tools on macOS (for the node-pty prebuilt check)

```bash
pnpm install
node node_modules/electron/install.js
pnpm dev
```

### macOS sign

```bash
xattr -c /Applications/mLens.app
```

`pnpm install` runs `scripts/postinstall.cjs`, which self-heals two known issues:
node-pty's bundled `spawn-helper` missing its executable bit (some installers
skip node-pty's own postinstall; without it terminals fail with
`posix_spawnp failed`) and a missing Electron runtime (see below).

#### Electron runtime

`electron` is a dev dependency, but its npm package only contains the launcher —
the ~100 MB platform binary is downloaded by the package's own postinstall into
`node_modules/electron/dist` (plus `path.txt`). pnpm v12 blocks install scripts
by default, so `pnpm-workspace.yaml` lists `electron` under `allowBuilds`.

A missing runtime is healed automatically: `pnpm install` runs
`scripts/postinstall.cjs`, which checks `node_modules/electron/path.txt` and
`dist/` and, if either is missing, runs `node node_modules/electron/install.js`
for you (~100 MB, cached in `~/Library/Caches/electron` on macOS after the first
download). A fresh clone + `pnpm install` therefore no longer ends in the
cryptic `Error: Electron uninstall` from electron-vite.

The failure can still happen — set `ELECTRON_SKIP_BINARY_DOWNLOAD` to skip the
heal, or run it offline. In that case `pnpm install` fails loudly with
instructions, or `pnpm dev` dies with:

```
Error: Electron uninstall
    at getElectronPath (... electron-vite/dist/chunks/lib-*.js ...)
```

Fix it manually (needs network):

```bash
node node_modules/electron/install.js   # downloads the runtime for this platform
pnpm dev
```

Or force the whole install/rebuild path:

```bash
pnpm rebuild electron
# or
rm -rf node_modules && pnpm install
```

Check the result: `node_modules/electron/path.txt` must exist and point at the
platform binary (on macOS `Electron.app/Contents/MacOS/Electron`). Behind a
corporate proxy or offline, set `ELECTRON_MIRROR` / `ELECTRON_GET_USE_PROXY`
before running the installer. A copied `node_modules` tree is not portable across
OSes or CPU architectures — after moving the project, prefer a fresh
`pnpm install`.

### Build

```bash
pnpm typecheck     # tsc for main/preload/shared and renderer
pnpm build         # typecheck + electron-vite production build
pnpm icons         # regenerate build/icon.png + build/icons from build/icon.svg
pnpm dist:mac      # DMG + ZIP (arm64/x64)
pnpm dist:win      # NSIS installer
pnpm dist:linux    # AppImage + deb
```

`electron-builder` packs Electron, the renderer, the TypeScript main process and
node-pty prebuilds into a normal desktop installer. Nothing else is required at
runtime. macOS builds are unsigned by default; when running a locally built DMG,
use right-click → Open the first time.

The application icon is generated from `build/icon.svg`: `build/icon.png` is the
1024×1024 transparent source for the Windows `.ico` and the macOS `.icns`, and
`build/icons/<size>x<size>.png` is the set the Linux targets install into
`hicolor`. Edit the SVG and run `pnpm icons`; never paste an opaque screenshot
over `build/icon.png` (the white corners show up in the Windows taskbar).

### Linux packages must be built on Linux

Local terminals use `node-pty`, a native addon. `pnpm install` compiles it for
the machine it runs on, and its published prebuilds only cover macOS and
Windows. A `pnpm dist:linux` run on macOS or Windows therefore cannot produce a
usable AppImage/deb: packaging stops with a `node-pty has no native module for
linux-…` error instead of shipping an app whose terminal tabs cannot open a
shell (`scripts/after-pack.cjs`).

Build on a Linux machine, or in the electron-builder image:

```bash
docker run --rm -v "$PWD":/project -w /project electronuserland/builder:22 \
  bash -c "corepack enable && pnpm install --frozen-lockfile && pnpm dist:linux"
```

The container architecture decides the package architecture (x64 unless you run
on/emulate arm64). Artifacts land in `release/`.

### GitLab CI and Nexus releases

`.gitlab-ci.yml` builds the installers only from **manually started**
pipelines (CI/CD → Pipelines → Run pipeline): a branch ref builds artifacts for
testing, a semver tag ref also publishes to the Nexus raw repository and creates
the release. Pushing to master, a branch or a tag does not start a pipeline.
Linux and Windows run in Docker on the `dind-vm` runners with
`electronuserland/builder:22` and `electronuserland/builder:wine` (Windows NSIS
is cross-built with Wine). macOS is the only native job because electron-builder
needs macOS tools for the `.app`/DMG; it needs a macOS runner (or run the two
commands on a Mac and copy the artifacts to the same Nexus directory).

Local `make dist-linux` / `make dist-win` use the same images through the
Harbor mirror; run `docker login harbor.mws-team.ru` once with a token that can
read `hub.docker.com/electronuserland/*`.

Project settings to fill in before the first tag:

- runner tags in `.gitlab-ci.yml` (`dind-vm`, `macos` — replace with the ones
  this project actually has);
- `NEXUS_USER` / `NEXUS_PASSWORD` CI variables (mask the password);
- `NEXUS_HOST`, `NEXUS_REPOSITORY`, `NEXUS_PATH` at the top of the pipeline
  (defaults: `https://nexus.mws-team.ru`, `repository/kore-public`, `mlens`);
- if the runners cannot reach GitHub releases, populate the Electron mirror once
  from a machine that can (`NEXUS_USER`/`NEXUS_PASSWORD` in the environment):

  ```bash
  make publish-electron
  ```

  then set `ELECTRON_MIRROR` in GitLab CI/CD variables to
  `https://nexus.mws-team.ru/repository/kore-public/electron/`.

Run the pipeline from the `v3.1.0` tag with **Run pipeline**: it builds all
platforms, uploads the DMGs/ZIPs, the Windows installer and the Linux
AppImage/deb plus `SHA256SUMS` to
`<NEXUS_HOST>/<NEXUS_REPOSITORY>/<NEXUS_PATH>/v3.1.0/`, and creates the GitLab
release. A manual pipeline from a branch builds the artifacts but never
publishes.

### Project layout

```
src/main          Electron main: kubeconfig, discovery, watch, logs, exec, pty
src/preload       contextBridge API (window.mlens)
src/shared        types + IPC contract shared by both sides
src/renderer
  app-shell       window chrome, cluster tabs, hotbar, workspace split
  features        catalog, sidebar, browser, editor area, details, terminal, settings
  design-system   tokens and UI primitives
  stores          Zustand catalog + session state
```

---

## Features

### Clusters and catalog

- Discovers contexts from `~/.kube/config` and the `KUBECONFIG` environment
  variable; env-provided files are re-merged into the source list on every start.
  Additional sources can be imported at any time.
- Catalog customization: hide kinds or whole groups, pin the Custom Resources
  (CRD) folder to the top, and drag kinds or CRD folders into another group
  (e.g. Istio into Network).
- **Import any kubeconfig file**, not just files named `.kubeconfig`: the picker
  offers *All files*, then the content is parsed and validated. Files with
  invalid YAML or no Kubernetes contexts are rejected, and each skipped file is
  reported with its own error while valid files are still added.
- Paste a kubeconfig as YAML; it is validated, written with `0600` permissions
  under the app data directory and added to the catalog.
- Catalog views: All clusters, Favorites, Recent, Removed, and one entry per
  kubeconfig source. Multi-select supports adding favourites and non-destructive
  removal (kubeconfig files are never modified); removed clusters can be restored.
- The catalog sort (open/status, name, recent, source) is remembered across
  restarts. The **Recent** view always lists the most recently opened clusters.
- Cluster colours: pick a colour from the hotbar context menu, or define regex
  rules in Settings → Cluster colors (`*prod*` → red, `*test*` → yellow). A
  default `*dev*` → green rule is included. Manual colours win; without a match
  the original seeded colour is kept.
- Cluster tabs, concurrent sessions, and a connecting screen with a real
  three-step checklist (API → namespaces → discovery), percentage and Cancel.
- Per-cluster **Overview**: nodes ready (with a Ready/Not ready segment bar),
  pod/workload counts, warning events, CPU/memory capacity with used/free bars,
  API/CRD surface and quick links into kinds.

### Workspace, tabs and hotbar

- **Cross-cluster split screen** (the split button next to the cluster tabs):
  choose **Split right** (side by side) or **Split down** (stacked), drag the
  divider (20–80%), close the split from the chip. Closing either pane promotes
  the other.
- **Editor area** beside the table, starting under the full-width toolbar:
  - Three layouts (Settings → Layout & position → **Layout style**): *Classic —
    above* (one strip over the table, default), *Classic — below* (the same strip
    under the table, above the dock) and *Modern* (per-pane strips + restore
    tray).
  - 1–4 panes in a 2×2 grid, resizable on the left edge (down to a 240px table).
  - Per-pane tab strips: drag to reorder, drop onto another pane to move,
    middle-click or context menu to close, Close others/right, Split
    right/down, overflow menu.
  - Per-pane inner tabs (Overview/Details/Events/Related/Map/Logs/Metrics/YAML/Files)
    and a 25-entry Back history.
  - Expand over the table, or minimize to the shadow tray above the terminal —
    every tab stays open.
- Cluster tabs use the same tab shape as editor tabs and keep a health LED;
  the hotbar tooltip repeats the status (Connected / Connecting… / Connection
  error / Not connected).
- Hotbar with 10 slots per page, multiple pages (up to 12), drag/context-menu
  repositioning, seeded solid colours and three-letter short names. A favourite
  added from the catalog lands on the **active page**. Tiles can be grouped into
  **folders** (click the folder to open its members) and given a separate
  hotbar name from the same context menu.
- Command palette (`⌘K`/`Ctrl+K`) for clusters, resources and actions, `g`-prefix
  letter navigation, and a `?` shortcut overlay (also a keyboard button in the
  top bar and a palette action).
- Keyboard: `⌘N` opens a new cluster tab (catalog), `⌘⇧]` / `⌘⇧[` switch cluster
  tabs, `Ctrl+Tab` / `Ctrl+Shift+Tab` switch editor tabs, `⌘F` focuses search.
- Bottom terminal dock: local shells and pod exec/attach, plus the multi-document
  YAML editor.

### Resource browser

- Dynamic API discovery including CRDs and their printer columns. Default
  columns end with **Status** then **Age** (a CRD's own Age column is dropped,
  never duplicated).
- Tables support live watches and polling with a freshness indicator, counts,
  debounced search with regex, sorting, per-column filters, namespace scope,
  pinned columns, drag-to-resize columns (double-click the edge to reset,
  double-click the header to fit the title and its values), sorting from the
  arrow button next to each column label, column
  visibility/order, keyboard navigation, and optional borderless tables
  (Settings → Data & tables).
- Column widths and sorting are remembered **per kind tab**
  (`<apiVersion>|<kind>`), so each resource view keeps its own layout across
  clusters and restarts. On a kind's first open the **Name** column is capped at
  half of the table; resizing stores its own width. Legacy widths from earlier
  versions are still honoured.
- Large inventories are paged: the footer shows `N of M loaded` and an accent
  **Load 2000 more (N left)** chip; the table renders only visible rows
  (virtualised). Search or a column filter auto-loads the remaining pages, so a
  name beyond the first page is still found. Sidebar counts are lazy.
- Kubernetes-aware cells: Pod container squares, Node CPU/Memory bars against
  allocatable, all Node capacity/allocatable resources (GPU, hugepages,
  extended), node pod counts, condition/taint tooltips, live
  Service endpoints, ConfigMap size, Secret type/TLS expiry, Role subjects,
  CRD kind/status, warning-event counts, and exact age tooltips everywhere.
- Multi-select with bulk actions: delete, saved labels/annotations (selection is
  kept after applying), copy names, and **Diff** — a side-by-side Monaco YAML
  comparison of two resources of the same kind.
- **Compare across clusters**: pin a resource from the row menu, then choose
  "Compare with selected" on a resource in another cluster; the pinned side
  survives cluster switches.
- Row actions: details, edit YAML, logs, exec/attach (Pods; **Exec** opens a
  dialog to choose the container — app, init or ephemeral — and command, e.g.
  `/bin/sh` or `/bin/bash`),
  scale, restart,
  pause/resume rollout, suspend/resume and trigger (Jobs/CronJobs), set image,
  cordon/uncordon, drain and debug shell (Nodes), copy kubectl command, delete
  and force delete.
- Custom resources are first-class: sidebar group per API group, printer
  columns, and create/edit from YAML with server-side dry-run. With **Settings →
  Tables → Guided create forms** on (off by default), **Create** opens a guided
  form for Deployment, Service, ConfigMap, Secret, Job, CronJob, PVC and
  Namespace, preselecting the open resource's kind, with a YAML preview. Its
  **YAML editor** action opens the dock's **Create from YAML** tab with that
  manifest already loaded; with the setting off, **Create** goes straight to the
  YAML tab. The header pencil opens YAML straight in edit mode.

### Resource details

- Each editor pane shows Overview / Details / Events / Related / Map / Logs /
  Metrics / YAML / Files, with kind actions in a right-aligned row under the resource name. Pod Overview includes **Volume
  mounts** — per container
  (init marked) mount path, volume, `subPath` and read-only flag. Overview and
  Details share the same inset, plain values reveal a **Copy** button on hover
  (it copies the value, not the label), and the previous/next open-resource
  arrows are opt-in in Settings → **Details** (off by default).
- **Files** (Pods) browses the container filesystem through `pods/exec`.
  Settings → **Details → Files tab** controls it (on by default); it is shown
  only while the Pod is Running and at least one app or ephemeral container is
  running, so CrashLoopBackOff pods do not offer a broken browser. It has
  breadcrumbs, path field and name filter; with more than one app container the
  header offers a container picker (init containers are excluded). Each row has
  **Open** (read-only Monaco preview up to 2 MiB; binary files get a
  placeholder; a folder opens) and **Download** (save dialog, then the file is
  shown in Finder; a folder is saved as `.tar.gz`). Long downloads have a
  Cancel strip. No kubectl, no upload/edit/delete yet.
- **YAML** hides server-managed metadata by default (`uid`, `resourceVersion`,
  `generation`, `creationTimestamp`, `managedFields`, `selfLink`) behind an
  "Ignore server metadata" toggle; Apply still merges live metadata and the
  correct resourceVersion. In edit mode **Diff** compares the draft with the
  baseline (and can reload it from the server), with added/removed line counts
  and **Revert**. The editor has syntax highlighting, an optional outline with
  click-to-jump and IntelliSense for the common Kubernetes fields.
- **Events** are real Kubernetes events for the object and follow every page;
  timestamps/counts fold `events.k8s.io/v1` (`series`, `eventTime`) and core
  `v1` like `kubectl get events`. The tab is hidden while the object has no
  events (one-page `limit=100` probe, re-checked every 60s). **Related** lists owners,
  selectors, services, mounted config, node pods and volumes, with clickable
  references; the tab is hidden when there are none and its badge shows the total.
  **Map** turns the same relations into a pannable/zoomable
  root-centric graph with the owner chain (Ancestors → Owners → Selected) and
  group filters; it is enabled in Settings → **Details** (off by default), and
  clicking a node opens it and stays on the Map tab.
- Status badges and condition cards explain themselves through tooltips with
  conditions sorted newest-first, reason/message, relative age and the exact
  `lastTransitionTime`. Status surfaces use a pill with a solid status circle
  (check / warning / cross), and measurements with more than two steps —
  TLS certificate expiry, policy findings — follow a three-step severity ramp
  (red → orange → amber). Pod container readiness, workload replicas and Job
  pods open their Status card with a stacked segment bar when the counts split.
- **Helm releases** are synthetic rows parsed from `owner=helm` Secrets — no Helm
  binary required. The drawer shows the revision timeline (view any revision,
  compare manifests/values as a Monaco diff, rollback), stored release notes,
  hooks and the resources a manifest creates. Install/upgrade from a chart is
  intentionally absent (it needs Helm's Go template engine).

### Terminal, logs and port forwarding

- Logs are Pod-only, virtualised (up to 20,000 lines) with streaming, container
  picker and follow mode. `⌘F` / `Ctrl+F` opens **Find in logs** while the Logs
  tab is active; Enter/Shift+Enter walk the matches.
- xterm.js terminal with real pod exec over the exec WebSocket, TTY resize,
  search, copy/paste and per-theme ANSI palettes.
- Port forwarding over the Kubernetes WebSocket protocol (no kubectl process),
  one loopback port per forward. The start dialog has **Open in browser after
  starting** (on by default); the one-click Forward action honours the same
  preference. A **Service** target retargets a new ready pod after a rolling
  update without restarting the listener. The Port forwards panel lists and
  stops active forwards.

### Themes and settings

- Themes: Default (light/dark/system), Dracula, Teal, Proton, Synthwave '84, Dark
  Islands, GitHub, GitHub Light, White, Night Owl, Material, One Dark Pro, One
  Dark, Catppuccin, Jellybeans, Ayu, Ayu Mirage, Graphite, Solarized, High
  Contrast, Adwaita, Copilot, Min, Aura, Slack, Bluloco Dark, Om Theme, Vim,
  T Theme / T Black, TG Theme / TG Black and M Theme / M Black — each with its
  own editor theme and terminal palette. The theme picker applies a theme
  immediately on click.
- **Your own themes**: YAML/JSON files in the `themes` folder of the app data
  directory (`mlens.app/v1`, light/dark variants, live reload), imported and
  exported from the Appearance gallery. Colour tokens only — fonts, spacing and
  shell geometry stay fixed.
- Per-surface overrides: YAML, the terminal and logs can each use a different
  theme from the app; the accent colour, font scale, UI/terminal/editor fonts,
  editor minimap/tab size, log font size, local or UTC time, table row height
  (24–52px) and the global corner style are all configurable.
- **Reset to defaults** in Settings restores all preferences; imported
  kubeconfig sources are kept so the catalog is not emptied.

---

## Security

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- The renderer gets a fixed, typed API — never `ipcRenderer` or filesystem access.
- Kubeconfig credentials, exec plugins, TLS material and PTYs stay in the main
  process.
- Strict CSP; popups are denied; HTTP(S) links open in the OS browser.
- Pasted and imported kubeconfigs are validated; pasted copies are written with
  `0600` permissions under the app data directory.
- Cluster removal only hides entries from the catalog; it never rewrites or
  deletes a kubeconfig file.
- Settings → **My permissions** runs a `SelfSubjectRulesReview` for the current
  identity and namespace and warns about wildcard or incomplete results, so you
  can see what the kubeconfig actually allows.

---

## Known limitations

- No extension system, topology, historical metrics or GitOps-specific views.
  CRDs (including Argo/Flux) appear as generic resources under Custom Resources.
- Port forwarding is TCP loopback (127.0.0.1), one port per forward, no UDP.
- A kubeconfig that authenticates through an `exec` plugin (`kubectl oidc-login`,
  `aws`, `gke-gcloud-auth-plugin`, …) needs that binary installed — mLens never
  ships or runs kubectl itself, but it augments PATH with `/etc/paths`, Homebrew
  and the login shell so such plugins resolve.
- Metrics are live metrics-server values only; no historical Prometheus charts.
- Write actions are pre-filtered by RBAC through `SelfSubjectAccessReview`; an
  action the current identity cannot perform is disabled with an explanation
  instead of failing after the click.
- Automated coverage is partial: Vitest covers pure renderer utilities and
  Playwright covers the critical API path against a throwaway minikube
  (see [`tests/README.md`](tests/README.md)); UI gestures outside that scope are
  verified manually. Run `pnpm typecheck`, `pnpm build`, `pnpm test:unit` and
  `pnpm test:e2e:local` before shipping.

---

## Licensing and credits

mLens is MIT licensed — see [`LICENSE`](LICENSE).

mLens is an independent project. It is **not affiliated with, endorsed by, or a
fork of Freelens, Lens, Skyhook or the Cloud Native Computing Foundation**, and
it contains no source files from those projects.

- Workflow conventions common to desktop Kubernetes IDEs (cluster hotbar, tabbed
  resources, details drawer, bottom dock) are reimplemented from scratch.
- **Freelens** (MIT) is mentioned only as a design reference for desktop-IDE
  conventions; its licence text is in
  [`licenses/Freelens-MIT.txt`](licenses/Freelens-MIT.txt).
- Fonts: DM Sans and DM Mono (OFL 1.1) via `@fontsource`; Ubuntu and Ubuntu Mono
  (Ubuntu Font Licence 1.0) are bundled under `licenses/`.
- Full third-party notices: [`docs/THIRD_PARTY_NOTICES.md`](docs/THIRD_PARTY_NOTICES.md).
