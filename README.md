<div align="center">

<img src="build/icon.png" alt="mLens logo" width="128" height="128" />

# mLens

**A standalone desktop Kubernetes IDE — no kubectl, Helm, Docker, Go backend or separate server required.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platforms: macOS | Windows | Linux](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey.svg)](#build)
[![Electron 45](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![TypeScript + React](https://img.shields.io/badge/TypeScript-React-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

</div>

mLens is an Electron desktop application written entirely in TypeScript and
React. It talks to the Kubernetes API directly over HTTPS and WebSockets — end
users only need a kubeconfig. Each cluster gets an isolated session with its own
client, auth context, namespaces, tables, editor tabs and terminal PTYs.

![mLens cluster catalog](licenses/ide6.png)

![mLens cluster catalog](licenses/ide4.png)

## Table of Contents

- [Download & Install](#download--install)
- [From source](#from-source)
- [Languages](#languages)
- [Highlights](#highlights)
- [FAQ and changelog](#faq-and-changelog)
- [Build and package](#build-and-package)
- [Project layout](#project-layout)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Licensing and credits](#licensing-and-credits)

## Download & Install

Packaged builds are produced for macOS (DMG/ZIP, arm64 and x64), Windows (NSIS,
x64 and arm64) and Linux (AppImage and deb; Linux packages must be built on
Linux or in the electron-builder container). Download the latest artifact from
this repository's **Releases** page.

> [!NOTE]
> macOS builds are unsigned by default. If you run a locally built DMG, use
> right-click → **Open** the first time, or clear the quarantine flag:
>
> ```bash
> xattr -c /Applications/mLens.app
> ```

mLens never needs a local Kubernetes CLI at runtime. A kubeconfig whose `exec`
credential plugin (`kubectl oidc-login`, `aws`, `gke-gcloud-auth-plugin`, …)
references a binary does need that binary on `PATH`; mLens augments `PATH` from
`/etc/paths`, Homebrew and your login shell so GUI launches find it.

## From source

**Requirements:** Node.js 22+, pnpm 12+ and, on macOS, Xcode command line tools
(for the node-pty prebuilt check).

```bash
pnpm install
node node_modules/electron/install.js   # only if the Electron runtime is missing
pnpm dev                                # electron-vite dev server + Electron window
```

`pnpm install` runs `scripts/postinstall.cjs`, which self-heals two common
setup issues: node-pty's bundled `spawn-helper` missing its executable bit (some
installers skip node-pty's postinstall; without it terminals fail with
`posix_spawnp failed`) and a missing Electron runtime.

<details>
<summary>Electron runtime and pnpm install scripts</summary>

`electron` is a dev dependency, but its npm package only contains the launcher —
the ~100 MB platform binary is downloaded by the package's own postinstall into
`node_modules/electron/dist` (plus `path.txt`). pnpm v12 blocks install scripts
by default, so `pnpm-workspace.yaml` lists `electron` under `allowBuilds`.

A missing runtime is healed automatically by `scripts/postinstall.cjs` (it runs
`node node_modules/electron/install.js` when `path.txt` or `dist/` is missing).
If you set `ELECTRON_SKIP_BINARY_DOWNLOAD` or are offline, `pnpm install` fails
with instructions, or `pnpm dev` prints `Error: Electron uninstall`. Fix it
manually with network access:

```bash
node node_modules/electron/install.js
# or
pnpm rebuild electron
# or force a fresh tree
rm -rf node_modules && pnpm install
```

Behind a corporate proxy or offline, set `ELECTRON_MIRROR` /
`ELECTRON_GET_USE_PROXY` before running the installer. A copied `node_modules`
tree is not portable across OSes or CPU architectures — after moving the
project, prefer a fresh `pnpm install`.

</details>

## Languages

The interface ships in **English (default)** and **Russian**. Switch the language
in **Settings → Appearance → Language**.

- Settings, tooltips, dialogs, the Welcome page, resource tabs (except YAML),
  action menus and table headers are localized through a compact source-keyed
  dictionary in [`src/renderer/lib/i18n-ru.ts`](src/renderer/lib/i18n-ru.ts);
  a missing entry falls back to English instead of showing a blank label.
- Only UI chrome is translated. Kubernetes object names, namespaces, fields,
  statuses, YAML/JSON data, labels and annotations stay exactly as the cluster
  returns them.
- The in-app changelog/FAQ dialog and the repository docs remain readable in
  both languages: [`CHANGELOG.md`](CHANGELOG.md) / [`CHANGELOG.en.md`](CHANGELOG.en.md),
  [`FAQ.md`](FAQ.md) / [`FAQ.en.md`](FAQ.en.md).

## Highlights

- **Multi-cluster by design.** Each cluster keeps its own connection, auth
  context, namespaces, table state, editor tabs and terminal sessions. Switching
  cluster tabs never disconnects the previous cluster.
- **Cross-cluster split screen.** Open a second cluster side by side or stacked
  with a draggable 20–80% divider while both workspaces stay live.
- **VS Code-like editor area.** Resources open as tabs in 1–4 panes (2×2 grid),
  with per-pane tab strips, drag-to-reorder, drag between panes, Split right /
  Split down, Back history, minimize to a restore tray and three layout styles
  (Classic above, Classic below, Modern).
- **Dynamic Kubernetes discovery.** CRDs and printer columns are discovered
  automatically, every served API version is walked, and the standard Kubernetes
  1.32 catalog is seeded immediately so the sidebar is usable before discovery
  finishes. Discovery shows live progress next to the cluster version; partial or
  failed discovery opens a details popover with copy and retry.
- **Flexible configuration.** Settings cover themes (built-in and custom YAML
  themes), fonts, accessibility flags, layout positions, hotbar pages/folders,
  shortcuts, table density, details views, terminal/editor options and gzip
  compression per API request category. Show/hide **system namespaces** is on by
  default and the menu still lets you hide `kube-*`.
- **Dense, fast tables.** 36px rows by default (24–52px with Compact/Standard/
  Comfortable presets), virtualized rows, debounced regex search, per-column
  filters, pinned/resizable columns, multiple namespace scopes, lazy sidebar
  counts, live watches with polling fallback and paged loading for large
  inventories.
- **Inspect and operate without leaving the table.** Overview, Details, Events,
  Related, Map, Metrics, YAML, Logs and Pod Files tabs; scale, restart,
  pause/resume, suspend/resume, set image, cordon/drain, evict, delete, force
  finalize, exec/attach, debug containers and port forwarding over the Kubernetes
  WebSocket protocol.
- **YAML with guard rails.** Multi-document apply, server-side dry-run before
  apply, Diff against the baseline or live server object, Revert, optional
  Kubernetes field IntelliSense and an outline.
- **Pod logs and files.** Virtualized streaming logs (up to 20,000 retained
  lines) with search, level filters, stack grouping, timestamps, structured log
  modes and download options; Pod **Files** browses and downloads container files
  through `pods/exec` without kubectl.
- **Helm releases without a Helm binary.** Releases are read from `owner=helm`
  Secrets, with revision history, values/manifests, resource lists and rollback.
  An optional Helm CLI can upgrade/reinstall charts.
- **Themes and accessibility.** Radar, Dracula, Freelens, Proton, Synthwave '84,
  GitHub, Ayu, Solarized, High Contrast and many more themes — each with editor
  and terminal palettes; custom `mlens.app/v1` themes, accent colours, font
  scaling, reduce motion, larger targets, underlined links and high contrast.
- **Honest behavior.** If the API, metrics-server or a permission is unavailable,
  the UI says so; missing metrics render `–`, never invented values. Watches,
  polling, credentials and destructive actions follow strict main/renderer
  boundaries.

## FAQ and changelog

- **In the app:** click the **mLens version** in the status bar to open the
  dialog with **Changelog**, **Changelog (EN)**, **FAQ** and **FAQ (EN)** tabs.
- **Repository:** [`FAQ.md`](FAQ.md) (Russian) · [`FAQ.en.md`](FAQ.en.md)
  (English) · [`CHANGELOG.md`](CHANGELOG.md) (full history) ·
  [`CHANGELOG.en.md`](CHANGELOG.en.md) (English highlights).
- **Developer docs:** [`AGENTS.md`](AGENTS.md) (working rules),
  [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md),
  [`docs/DESIGN_SPEC.md`](docs/DESIGN_SPEC.md),
  [`docs/ui/`](docs/ui/) and [`tests/README.md`](tests/README.md).

## Build and package

```bash
pnpm typecheck     # tsc for main/preload/shared and renderer
pnpm build         # typecheck + electron-vite production build into out/
pnpm test:unit     # Vitest pure utility tests
pnpm test:e2e:local # Playwright local Electron tests
pnpm test:e2e      # Playwright, includes the real cluster suite when configured
pnpm icons         # regenerate build/icon.png + build/icons from build/icon.svg
pnpm dist:mac      # DMG + ZIP (arm64/x64)
pnpm dist:win      # NSIS installer (built on Windows)
pnpm dist:linux    # AppImage + deb (built on Linux)
```

`electron-builder` packs Electron, the renderer, the TypeScript main process
and node-pty prebuilds into a normal desktop installer; nothing else is required
at runtime. The application icon is generated from `build/icon.svg`:
`build/icon.png` is the 1024×1024 transparent source for the Windows `.ico` and
the macOS `.icns`, and `build/icons/<size>x<size>.png` is the set the Linux
targets install into `hicolor`. Edit the SVG and run `pnpm icons`; never paste an
opaque screenshot over `build/icon.png` (white corners show up in the Windows
taskbar).

<details>
<summary><b>Linux packages must be built on Linux</b></summary>

Local terminals use `node-pty`, a native addon. `pnpm install` compiles it for
the machine it runs on, and its published prebuilds only cover macOS and
Windows. A `pnpm dist:linux` run on macOS or Windows cannot produce a usable
AppImage/deb: packaging stops with a `node-pty has no native module for linux-…`
error instead of shipping an app whose terminal tabs cannot open a shell
(`scripts/after-pack.cjs`).

Build on a Linux machine, or in the electron-builder image:

```bash
docker run --rm -v "$PWD":/project -w /project electronuserland/builder:22 \
  bash -c "corepack enable && pnpm install --frozen-lockfile && pnpm dist:linux"
```

The container architecture decides the package architecture (x64 unless you run
on/emulate arm64). Artifacts land in `release/`.

</details>

## Project layout

```
src/main          Electron main: kubeconfig, discovery, watch, logs, exec, pty
src/preload       contextBridge API (window.mlens)
src/shared        types + IPC contract shared by both sides
src/renderer
  app-shell       window chrome, cluster tabs, hotbar, workspace split
  features        catalog, sidebar, browser, editor area, details, terminal, settings
  design-system   tokens and UI primitives
  lib             api, format, status, icons, columns, monaco, i18n
  stores          Zustand catalog + session state
docs              architecture, design spec, UI rules, decisions, notices
tests             Vitest units + Playwright Electron E2E
```

## Security

- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- The renderer gets a fixed, typed API — never `ipcRenderer` or filesystem
  access.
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

## Known limitations

- No extension system, topology, historical metrics or GitOps-specific views.
  CRDs (including Argo/Flux) appear as generic resources under Custom Resources.
- Port forwarding is TCP loopback (127.0.0.1), one port per forward, no UDP.
- A kubeconfig that authenticates through an `exec` plugin (`kubectl oidc-login`,
  `aws`, `gke-gcloud-auth-plugin`, …) needs that binary installed — mLens never
  ships or runs kubectl itself, but it augments `PATH` with `/etc/paths`, Homebrew
  and the login shell so such plugins resolve.
- Metrics are live metrics-server values only; no historical Prometheus charts.
  mLens samples a one-hour rolling buffer itself while a Metrics tab is open.
- Write actions are pre-filtered by RBAC through `SelfSubjectAccessReview`; an
  action the current identity cannot perform is disabled with an explanation
  instead of failing after the click.
- Automated coverage is partial: Vitest covers pure renderer utilities and
  Playwright covers the critical API path against a throwaway minikube (see
  [`tests/README.md`](tests/README.md)); UI gestures outside that scope are
  verified manually. Run `pnpm typecheck`, `pnpm build`, `pnpm test:unit` and
  `pnpm test:e2e:local` before shipping.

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
- Fonts: DM Sans and DM Mono (OFL 1.1) via `@fontsource`; Ubuntu, Ubuntu Mono
  and Atkinson Hyperlegible (OFL 1.1) are bundled under `licenses/`.
- Full third-party notices:
  [`docs/THIRD_PARTY_NOTICES.md`](docs/THIRD_PARTY_NOTICES.md).

<sub>Kubernetes is a registered trademark of The Linux Foundation. macOS, Windows and Linux are trademarks of their respective owners.</sub>
