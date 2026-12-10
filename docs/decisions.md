# Decisions (ADR-lite)

Short, dated decisions that shape the codebase. Each one is expensive to
reverse, so re-open it deliberately rather than by accident. Implementation
detail lives in `ARCHITECTURE.md`; rules live in `../AGENTS.md`.

## D1. One Electron application, no separate backend

- **Decision:** main process (TypeScript/ESM) + sandboxed renderer; no Go
  service, no local HTTP daemon, no Docker.
- **Why:** a desktop Kubernetes IDE must work offline, start fast and never ask
  the user to install Node, kubectl or a server.
- **Consequence:** every privileged operation lives in main and crosses one
  typed IPC bridge. Anything that needs a shell runs as a native addon
  (node-pty) or an explicitly configured kubeconfig exec plugin.

## D2. One React tree, one workspace per visited cluster

- **Decision:** no iframe per cluster (Freelens' model). `AppShell` mounts one
  `ClusterWorkspace` per visited cluster and hides inactive ones with CSS.
- **Why:** sandboxing forbids Node in subframes; a keyed workspace keeps
  terminals, scroll and editor state alive without a second JS realm.
- **Consequence:** cluster isolation lives in main (`KubeConfig` per session) and
  in the keyed renderer state. Never unmount a hidden workspace to save memory.

## D3. Raw authenticated REST + discovery, not generated API clients

- **Decision:** `kubeRequest` + `RequestContext`, paths built from discovery.
- **Why:** every built-in kind and every CRD works without shipping hundreds of
  generated modules; new CRDs appear after a discovery refresh.
- **Consequence:** kind alone is not an identity. Built-in columns, statuses and
  actions are gated by API group (`isBuiltinApiVersion`).

## D4. Watches are the primary update path; polling is the fallback

- **Decision:** one watch per scope, batched in main; list/poll only on watch
  errors, Helm releases and details/counts refresh.
- **Why:** freshness without a request storm on large clusters.
- **Consequence:** `liveWatch` turns streams off (then poll), `reduceApiLoad`
  only stretches intervals. Never replace a watch with polling to simplify code.

## D5. No mock data; unavailable means unavailable

- **Decision:** missing metrics, denied RBAC, absent CRDs and unreachable
  clusters render explicit states (`–`, "not installed", error screens).
- **Why:** a Kubernetes IDE that invents data is dangerous.
- **Consequence:** optional integrations (metrics-server, policy engines,
  Helm CLI) degrade with an explanation, never with zeros or fake rows.

## D6. The user's kubeconfig is read-only for the app

- **Decision:** files are parsed and referenced, never rewritten. Imported
  copies live under `<userData>`. Kubeconfig-sync removes only files it added.
- **Why:** losing or rewriting a production kubeconfig is unacceptable.
- **Consequence:** terminal contexts use a generated, context-pinned copy
  (`KUBECONFIG`, mode 0600); catalog removal only hides a cluster.

## D7. Credentials never reach the renderer

- **Decision:** preload exposes a fixed typed API (`window.mlens`), never
  `ipcRenderer`. Tokens, certificates and exec plugins stay in main.
- **Why:** the renderer runs remote UI code (themes, logs, monaco) and must be
  treated as untrusted.
- **Consequence:** every new capability needs a contract entry in
  `shared/ipc.ts` and validation in `main/ipc/register.ts`.

## D8. The user owns git and version tags

- **Decision:** agents stage changes and update docs, but never create commits,
  tags or version bumps on their own initiative.
- **Why:** the user reviews every batch and decides when a release starts.
- **Consequence:** the changelog rule in `../AGENTS.md` §10 — committed heading →
  new tag; uncommitted heading → append to it.

## D9. Graduated risk composes tones; it never adds colours

- **Decision:** a severity vocabulary (`critical → high → medium → low → info →
  unknown`) maps onto the existing
  `Tone` system — critical is the error red, high the alert orange, medium the
  amber warning, low/info blue, unknown neutral. No new hue enters
  `tokens.css`, so the all-theme AA contrast matrix stays untouched.
- **Why:** measurements like TLS certificate expiry have more than two
  meaningful steps; inventing per-surface colours is exactly what the status
  contract forbids, but a documented vocabulary keeps the graduation
  consistent everywhere it appears.
- **Consequence:** `lib/status.ts` owns the mapping (`severityTone`,
  `certExpirySeverity`); consumers (the Secret Expires column, the
  certificate banner) call it instead of hand-picking tones. A plain
  Kubernetes status never uses the ramp — `resourceStatus` remains the only
  path for it.
