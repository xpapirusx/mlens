# Quality gates (P0 / P1)

Self-review before reporting work as done. **P0 blocks "done"** — fix or stop and
report the blocker. **P1 is fixed in the same batch or listed explicitly** with
the reason it was deferred. Each gate names the evidence that proves it.

This document owns the gate definitions; `../AGENTS.md` §10 only lists their names.
Product identity and hard constraints stay in `../AGENTS.md` §1.

## 1. Feature preservation — **P0**

- Never remove, simplify away or weaken an existing feature to make a change
  easier. A refactor must keep the user-visible contract.
- Touch the neighbours on purpose: other clusters, open tabs in other panes, the
  dock, the settings dialog, the catalog.
- **Evidence:** the affected flow still works (e2e or the manual smoke in
  `PROJECT_CONTEXT.md` §9) and the report says what was intentionally unchanged.

## 2. Real Kubernetes behaviour — **P0**

- No mock data, no synthetic success, no invented metrics, statuses or events.
- A missing API, a denied permission or an unreachable cluster renders an
  explicit state (`–`, "metrics.k8s.io not installed", the RBAC note, the retry
  screen). Never zeros, never empty tables pretending there is nothing.
- No dead buttons or placeholder pages: if an action is not implemented, say so.
- **Evidence:** the state is visible in the UI and the report names the API call
  that backs it.

## 3. Electron and IPC security — **P0**

- The renderer never imports Electron/Node and never sees credentials: tokens,
  client certificates, kubeconfig contents and exec-plugin output stay in main.
- Preload exposes only the fixed typed surface (`window.mlens`); it never exposes
  `ipcRenderer` or a generic `invoke`.
- Every new capability is a channel in `src/shared/ipc.ts`, a typed payload in
  `src/shared/types.ts`, and a handler in `src/main/ipc/register.ts` that
  validates the payload (`assertString`, `assertObject` plus shape checks)
  before doing anything.
- The renderer cannot name a local filesystem path: writes go through a native
  dialog (`PodFiles` save, theme export). Paths received from Kubernetes are
  normalized in main and passed as positional arguments, never interpolated into
  a shell command.
- `shell.openExternal` accepts `http(s)` only; navigation and popups stay
  denied; `sandbox`, `contextIsolation`, `nodeIntegration: false` and the CSP are
  not relaxed.
- Never log secrets, tokens or full kubeconfig bodies (including error dumps).
- **Evidence:** the channel is validated in main, the renderer has no new
  privilege, and `tests/e2e/local.spec.ts` SEC-01 still passes.

## 4. Side-effect control — **P1**

- A change must not disturb other clusters, sessions, tabs or subscriptions.
- Watches, log streams, exec sessions and PTYs stop on disconnect and on close;
  intervals and listeners are cleaned up in the effect's return.
- Hidden workspaces stay mounted; polling pauses, watches continue. Switching
  clusters or panes must preserve tables, drafts, terminals and scroll.
- Per-cluster and per-resource state is keyed (drafts by cluster + resource,
  terminal sessions by id) so one object's state never appears on another.
- **Evidence:** with two clusters (or two tabs) open, the change was exercised on
  both and the other one kept its state.

## 5. Production-ready async code — **P1**

- No floating promises: fire-and-forget work is `void promise.catch(...)`, and
  user-visible failures produce an inline error or a toast — never a silent
  swallow.
- Every `addEventListener`, `setInterval`, `setTimeout`, observer and IPC
  subscription is removed on unmount/dispose.
- Effects have complete, stable dependencies; selectors return stable slices or
  primitives (never a fresh array/object — React #185).
- Cancellable work uses `AbortController`/tokens, and late replies from a
  cancelled or disposed operation are ignored.
- No unbounded retry loops; reconnect delays are bounded and visible.
- **Evidence:** the report names the cleanup and the failure path that was
  exercised.

## 6. Performance by default — **P1**

- Assume large clusters: thousands of resources, many namespaces, several open
  clusters.
- Keep the established mechanisms instead of re-inventing them: virtualized
  tables and logs, memoized rows and layout values, batched watch events,
  debounced search, lazy filter options, bounded fan-out, no full inventory in
  the renderer.
- Avoid new per-keystroke O(rows × columns) work, repeated sorting of unchanged
  data, deep clones and unnecessary IPC payloads.
- **Evidence:** for a hot path, a before/after measurement from the CDP recipe
  (`../AGENTS.md` §8); otherwise label the change as "no benchmark".

## 7. UX and accessibility — **P1**

- Keyboard: every action is reachable, focus is visible and restored after a
  dialog closes, the table keeps its grid keyboard model.
- States: loading, empty, error and disabled are all designed; a destructive
  action asks for confirmation (force modes additionally ask for the checkbox).
- Icon-only controls have `aria-label`/`title`; status is not conveyed by colour
  alone.
- Long identifiers truncate in the middle with the full value available; text
  uses tokens and scales with `--font-scale`.
- Motion respects `prefers-reduced-motion`.

## 8. Evidence and reporting — **P1**

- State which commands were run (`pnpm typecheck`, `pnpm build`, unit, e2e) and
  their result; if a suite could not run (no `MLENS_TEST_KUBECONFIG`), say so.
- UI changes: a screenshot or a CDP probe, not "looks fine".
- Performance claims: numbers before and после of the same scenario.
- List what was **not** verified and why. A report that hides a gap is worse than
  a smaller change.
