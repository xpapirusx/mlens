# mLens test harness

The suite now uses **Playwright** for Electron E2E and **Vitest** for pure
renderer utilities. P0 and P1 both run against a **real minikube cluster**;
there are no Kubernetes API mocks. Local tests use a real temporary kubeconfig
pointing at an unreachable endpoint.

Open gaps are tracked in [`TEST_BACKLOG.md`](./TEST_BACKLOG.md). The P2 manual
checklist is [`P1_P2.md`](./P1_P2.md). The Freelens test-parity plan (what to
port and why) is [`TEST_PLAN_FREELENS.md`](./TEST_PLAN_FREELENS.md).

## Commands

```bash
pnpm install
pnpm build

# E2E: Playwright Electron, local + cluster when kubeconfig exists
pnpm test:e2e
pnpm test:e2e:local

# Unit: Vitest, pure libs (preset parser, command line, object YAML, status)
pnpm test:unit

# Coverage: unit (Vitest V8) + Electron main (V8 NODE_V8_COVERAGE)
pnpm coverage

# Real cluster lifecycle
pnpm test:cluster:up
export MLENS_TEST_KUBECONFIG="$PWD/tests/.tmp/kubeconfig"
pnpm test:cluster:down
```

Makefile wrappers:

```bash
make help
make test-unit
make test-e2e
make test-all
make coverage
make sonar
make cluster-up
make cluster-down
make clean
```

## Test stack decisions

| Choice | Why |
|---|---|
| **Playwright Test** (`@playwright/test` `_electron`) | Top-level Electron support, built-in JUnit/HTML/trace/screenshots, one worker for live-cluster tests |
| **Vitest + @vitest/coverage-v8** | Fast pure-function tests and renderer utility coverage with LCOV output |
| Real minikube (Docker) | TLS, discovery, CRDs, watches, logs, exec, port-forward and metrics against a real API |
| Temp `HOME`, `KUBECONFIG`, `--user-data-dir` | Never touches the developer's kubeconfig/settings; unique profile avoids single-instance collisions |
| V8 main-process coverage + source-map remap | Sonar-readable LCOV for `src/main/**` even though the app is launched as Electron |
| No Playwright browser download | Electron is the browser; `@playwright/test` is used with the installed Electron binary |

## What is automated

`tests/e2e/local.spec.ts` (6 tests):

- L-01 launch, kubeconfig seeding, settings 0600, restart persistence;
- CAT-01 pasted kubeconfig import and invalid input;
- CAT-02 source removal without deleting the file;
- CAT-03/CAT-04 stable IDs + 25 contexts + favorites/hidden/recent;
- SET-01/SET-02 sanitisation, persistence, reset keeping kubeconfig paths;
- SEC-01 renderer isolation, CSP, token absence, popup denial.

`tests/e2e/cluster.spec.ts` (18 tests, skipped without
`MLENS_TEST_KUBECONFIG`):

- CON-01 connect/health/idempotent/disconnect;
- CON-02 unreachable/bad auth/cancel;
- DISC-01 core/apps/CRD printer columns;
- LST-01/LST-03 pagination, namespace scope, selectors, live watch;
- LST-02 counts;
- MUT-01 scale/restart/pause/resume/suspend/force delete;
- MUT-02 dry-run + multi-doc apply;
- MUT-04 YAML finalizer removal + force finalize of a stuck CR;
- MUT-05 YAML apply updates labels, annotations and spec on built-in and CR;
- UI-CRUD-01 Create from YAML, scale and delete through the UI;
- UI-YAML-01 YAML editor cursor alignment and edit location;
- LOG-01/LOG-02 live logs, timestamps, previous container, stop/restart;
- EXEC-01/EXEC-02 argv, exit code, missing command;
- TERM-01 local PTY + cluster terminal generated kubeconfig;
- PF-01/PF-02 loopback forward + occupied port;
- MET-01/MET-02 real metrics contract;
- MUT-03 (P1) bulk Labels UI with selection retention;
- HELM-01/P1 release detail + rollback.

`tests/unit/**` (361 tests) covers pure renderer logic and the extracted
main-process helpers:

- `command-line.ts`, `preset-parse.ts`, `object-yaml.ts`, `status.ts`;
- `catalog.ts` (groups, order, moves), `resource-search.ts`, `namespace-picker.ts`, `fuzzy.ts`;
- `jsonpath.ts` (CRD printer columns), `certificate.ts` (DER/PEM parse, expiry);
- `format.ts` (CPU/memory quantities, ages, durations, bytes), `cluster-color.ts`, `theme.ts`;
- `columns.tsx` helpers (`sortObjects`, `nodeRoles`, `nodeTaints`, `nodeConditionSummary`), `delete-modes.ts`, `log-parse` level/format, `yaml-editor.ts`;
- `list-reconcile.ts` (list/watch merge, page append, event batches), `log-buffer.ts` (cap, frozen window);
- `rbac.ts`, `network-policy.ts`;
- main: `settings/sanitize.ts`, `kubernetes/kubeconfig.ts` (real temp files, no user kubeconfig), `kubernetes/kubeconfig-sync.ts`, `kubernetes/discovery-build.ts`, `kubernetes/http.ts`, `kubernetes/helm-cli.ts`, `kubernetes/metrics-history.ts` (transport mocked), `proxy.ts`.

## Reports and Sonar

- Playwright: `test-results/junit.xml`, `playwright-report/index.html`,
  screenshots/traces on failure.
- Vitest: `coverage/unit/junit.xml`, coverage HTML in
  `coverage/unit/index.html`, LCOV in `coverage/unit/lcov.info`.
- E2E main coverage: `coverage/lcov.info`, summary `coverage/summary.json`.
- Sonar reads:
  - `sonar.javascript.lcov.reportPaths=coverage/lcov.info,coverage/unit/lcov.info`;
  - `sonar.testExecutionReportPaths=test-results/sonar-test-execution.xml`
    (converted from both JUnit files);
  - `sonar.junit.reportPaths=test-results/junit.xml,coverage/unit/junit.xml`.

`pnpm coverage` prints the main-process line percentage; `make sonar` runs
coverage and then `sonar-scanner` when the CLI is installed.

The current E2E coverage is **main-process only**. Renderer/preload
instrumentation is an explicit backlog item; do not report it as covered.

## Cluster fixture

`tests/fixtures/p0.yaml` creates namespaces, Deployment/Service/HPA,
ConfigMap/Secret, logging and crash-loop Pods and a CronJob.
`vstask-crd.yaml` + `vstask-cr.yaml` add a CRD with printer columns.
When `helm` is installed, `up.sh` installs `p0-chart` as `p0-release`.

`tests/cluster/up.sh` uses minikube's Docker driver and writes
`tests/.tmp/kubeconfig` with mode 0600. `down.sh` removes the profile and
`tests/.tmp`.

## Requirements and caveats

- Docker must be running for minikube. mLens runs on the **host**, not inside
  the cluster: Electron needs a display and node-pty needs the host native
  module. Linux CI should run Electron under `xvfb-run`.
- The app is single-instance; Playwright uses a unique `--user-data-dir`.
- `HOME`/`USERPROFILE` are redirected to a temporary home; never remove this
  isolation.
- Metrics tests wait for metrics-server; absent metrics must be explicit and
  must never become synthetic zeros.
- Fixture Pods must be Ready before logs/exec/port-forward; `up.sh` waits.
- No test writes to the user's kubeconfig.
