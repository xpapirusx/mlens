# Test backlog — what is NOT done yet

P0/P1 run under Playwright/Vitest. This is the explicit gap list. Nothing below
is covered.

## Coverage

- [ ] **Renderer coverage is not instrumented.** `pnpm coverage` combines
  Vitest coverage for four pure renderer libs with Electron main V8 coverage.
  React components under `src/renderer/features/**` are not measured. Next step:
  CDP `Profiler.startPreciseCoverage` + source-map remapping.
- [ ] **Preload coverage is not claimed.** It is exercised by E2E but not
  collected/remapped.
- [ ] **Branch/function coverage in Sonar** comes only from Vitest; the E2E LCOV
  writer emits line data for main.
- [ ] **Coverage thresholds/quality gate** are not configured. Sonar reads the
  LCOV files but there is no fail-on-decrease gate.
- [ ] **CI upload** to SonarQube is not configured (scanner/server/token).
- [ ] **Full-cluster coverage number** should be recorded after `make coverage`
  with `MLENS_TEST_KUBECONFIG`; local-only runs cover less.

## P1 gaps

- [ ] DISC-02 — CRD with a built-in kind name (`Node`) must not inherit Node
  overview/status/actions.
- [ ] CON-04 — real network loss/reconnect; only bad endpoint/cancel are tested.
- [ ] Terminal survival across cluster switches and split panes.
- [ ] RBAC-01 — reverse lookup with a real read-only ServiceAccount.
- [ ] POL-01 — policy-engine absent/deferred/RBAC-denied/no-policy states.
- [ ] SEC-02 — exec-plugin `ENOENT` PATH hint in the renderer.
- [ ] FAIL-01 — inline list error + Retry and watch-error downgrade to polling.
- [ ] MUT-03 – bulk Delete/Annotate dialogs; bulk Labels is automated.
- [ ] HELM-02 — hooks/notes/compare; HELM-01 detail+rollback is automated.

## P2 / UI automation

- [ ] HPA-driven manual-scale refusal.
- [ ] Force-delete acknowledgement and Cordon/Uncordon confirmation dialogs.
- [ ] Logs reading mode, level/search chips, buffer cap, virtualization feel.
- [ ] Exec attach; resize proof.
- [ ] Port-forward disconnect isolation between two clusters.
- [ ] Metrics history pause/gap/reset across disconnect; fetch only visible columns.
- [ ] Helm hooks `last_run`, notes, compare at first changed line.
- [ ] Settings **UI** flows (API persistence is covered).
- [ ] External `window.open`/OS-browser behavior (only denial is asserted).
- [ ] Single-instance focus and quit process cleanup.
- [ ] Terminal spawn-helper failure.

## Infrastructure

- [ ] Playwright UI locators/test IDs for dialogs and editor/dock gestures.
- [ ] Two-cluster fixture for split/compare/terminal survival.
- [ ] Read-only RBAC fixture + namespace-scoped context.
- [ ] Managed-cluster job (EKS/GKE/AKS) for exec auth/cloud TLS/403.
- [ ] Network fault proxy for deterministic timeout/reconnect.
- [ ] Windows/Linux CI (`xvfb-run`; platform-specific PTY syntax).
- [ ] Flake retries/reporting and failure bundles (screenshots/traces/stdout).
- [ ] SonarScanner in CI and quality gate/thresholds.
- [ ] Parallel-safe namespaces if the cluster suite grows beyond one worker.

## Explicitly not planned as product tests

- Mock Kubernetes APIs, synthetic metrics/logs, or fake clusters.
- Real Helm install/upgrade-from-chart inside mLens (not implemented).
- UDP port-forward (TCP-only by design).
- A dedicated per-CRD UI (generic overview is intentional).
