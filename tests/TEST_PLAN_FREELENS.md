# План тестов: что взять у Freelens

Сравнение тестового хозяйства Freelens (`~/Projects/freelens`) и mLens.
Цель — закрыть дыры mLens там, где Freelens уже накопил проверенные сценарии,
не копируя чужую архитектуру.

Дата сравнения: 26.11.2026.

## Методика

- Инвентарь Freelens: имена файлов `*.test.ts(x)` (без `.snap`) и содержимое
  `it(...)`, `describe(...)` в `packages/**` и `freelens/integration`.
- Инвентарь mLens: `tests/unit/**` и `tests/e2e/**` плюс ручной чек-лист
  `tests/P1_P2.md`.
- Сравнение по **областям и сценариям**, а не по строкам: архитектуры разные.
- Вердикт `🟢` — переносится почти как есть (чистая функция), `🟡` — полезен
  сценарий, тест переписывается под Zustand/прямые IPC, `🔴` — не нужно.

Счёт: у Freelens **485** тестовых файлов (unit/component) и 4 файла
Playwright-интеграции (8 тестов). У mLens **28** файлов Vitest (333 теста) и
**6 + 18** E2E-тестов.

## Что у mLens уже есть

| Область | Файлы |
|---|---|
| Unit | `catalog`, `command-line`, `delete-modes`, `fuzzy`, `log-parse`, `object-yaml`, `preset-parse`, `resource-search`, `status`, `yaml-editor`, `jsonpath`, `format`, `certificate`, `sorting`, `node-facts`, `cluster-color`, `theme`, `status-resources`, `http`, `kubeconfig`, `settings-sanitize`, `discovery`, `list-reconcile`, `log-buffer`, `metrics-history`, `namespace-picker`, `network-policy`, `rbac` |
| E2E | запуск/настройки 0600, импорт kubeconfig, каталог, connect/cancel, discovery, пагинация/watch, counts, мутации, YAML apply, CRUD через UI, логи, exec, PTY, port-forward, metrics, bulk labels, Helm rollback |
| Нет unit-тестов | весь `src/main/**` (http, kubeconfig, discovery, session, watcher, log-streams, exec, port-forward, helm, metrics-history, settings), хуки и сторы рендерера |

## A. Перенос почти как есть — 🟢

| Freelens | Аналог в mLens | Что проверяет | Ценность |
|---|---|---|---|
| `utilities/jsonPath.test.ts` | `lib/jsonpath.ts` → `readJsonPath` | `$`, `{...}`, предикаты условий, ключи с экранированными точками, индексы | очень высокая: CRD printer columns |
| `convert-memory`, `metricUnitsToNumber`, `formatDuration`, `date` | `lib/format.ts` | `m`/`Mi`/`Gi`, `n`/`u`, округления, возрасты и длительности | высокая |
| `kube-object/specifics/pod.test.ts`, `node.test.ts`, `events.test.ts` | `lib/status.ts`, `columns.tsx` (`nodeRoles`, `nodeTaints`, `nodeConditionSummary`) | блокеры подов, init/ephemeral, readiness gates, роли/taints/условия нод | очень высокая |
| `components/table/getSorted.test.ts` | `columns.tsx` → `sortObjects` | числовая/стабильная/многочастная сортировка | высокая |
| `item-object-list/search-matcher.test.ts` | `lib/resource-search.ts` | регистр, границы, литеральные метасимволы, пустая сторона `key=` | средняя (расширение существующих тестов) |
| `avatar/seeded-color.test.ts`, `cluster-color.test.ts` | `lib/cluster-color.ts` | детерминированный цвет, regex/glob правила, приоритет ручного цвета | средняя |
| `secret-certificates/parse-certificates.test.ts` | `lib/certificate.ts` | DER/PEM, CN, срок, SAN, битые данные | высокая |
| `themes/active-theme.test.ts` | `lib/theme.ts` | forced light/dark матрица, согласованность списка тем и превью | средняя |
| `cluster-sidebar/order-of-sidebar-items.test.ts`, `hidden-in-tree.test.ts` | `lib/catalog.ts` | порядок и видимость видов | средняя |

## B. Полезные сценарии, тесты переписать — 🟡

| Freelens | Куда у нас | Что ценно |
|---|---|---|
| `kube-object.store.test.ts` | `useResourceList`, `main/resource-watcher.ts` | удаление после re-list, abort ≠ failure, event buffer, status-only update, cap до сортировки |
| `kube-watch-api.test.ts` | те же | порядок loadAll → subscribe, abort watch, утечки |
| `metrics.api.test.ts`, `time-ranged-resource-metrics` | `main/metrics-history.ts`, `useResourceMetrics` | нет метрик = `–`, без нулей, разрывы истории |
| `dock/logs/*` (12 файлов) | `use-log-buffer`, `use-log-search`, `log-format`, `LogsViewer` | polling lifecycle, дедупликация, `\r\n`, merge подов, поиск, download |
| `kubeconfig-manager`, `load-config-from-file`, `kubeconfig-sync` | `main/kubernetes/kubeconfig.ts` | импорт любого файла, env-пути, diff/watch, не трогать kubeconfig пользователя |
| `cluster-connection-activation`, `auth-backoff`, `request-non-core-api-versions` | `session.ts`, `http.ts` | стадии connect, cancel, поздние ответы, backoff, discovery |
| `custom-resources/*` (7 файлов) | `discovery.ts`, `columns`, `jsonpath` | served/storage versions, удалённый CRD, лишние printer columns |
| `preferences/*`, `user-preferences/*`, `write-json-file` | `main/settings/store.ts` | sanitize/clamp, миграции, дефолты |
| `hotbar/storage/*` | `settings.hotbarPages`, `Hotbar.tsx` | слоты на страницу, trim/pad, порядок страниц |
| `namespace-select-filter` | namespace picker | multi-select, recent, system, клавиатура |
| `column-resize` | ширины колонок | min/max, перераспределение, reset |
| `details-state-reset-on-object-switch` | details drawer | сброс состояния при смене объекта |
| `keyboard-shortcuts` | app-shell | scopes, конфликты, mac/ctrl |
| `rbac` dialogs | `lib/rbac.ts`, `useRbac` | blast radius, inherited bindings |
| `network-policies/details` | `lib/network-policy.ts` | effective policy types, ports, selectors |

## C. Не брать — 🔴

- Extensions (32 теста + integration): у mLens нет системы расширений.
- freelens-proxy / k8s-proxy / fetch agents / prometheus / router / protocol
  handler: другой транспорт.
- kube-tools / kubectl / helm-service / helm-charts install/upgrade: mLens не
  требует kubectl и не устанавливает чарты.
- application / routing / messaging / technical-features / DI: другая
  архитектура (нет ogre-tools, MobX, RxJS).
- app menu / tray / quit: своя Electron-оболочка; годится только как идея E2E.
- React-снапшоты Freelens: хрупкие и привязаны к их компонентам.
- HPA metric parser, ingress charts, pod volume variants: у нас нет таких
  экранов.

## D. Чего нет ни у Freelens, ни у нас

Писать самим:

- WebSocket-протокол port-forward (handshake, каналы 0/1);
- exec: argv + `ExitCode` из status-frame;
- парсер Helm release Secrets (`hooks[].last_run` — объект);
- per-scope watch и reconnect с `resourceVersion`;
- identity-семантика селекторов Zustand (`sameMapValues`, React #185);
- буфер логов 20k записей и виртуализация;
- CDP-профилирование 10k подов.

## Батчи

| Батч | Состав | Оценка | Статус |
|---|---|---|---|
| **1. Pure logic** | jsonpath, format/units, certificate, pod/node/event status, `sortObjects`, search edge cases, cluster color, theme | ~0.5–1 день | готов |
| **2. Semantics** | list/watch reconciliation, settings, kubeconfig, discovery, metrics, logs, RBAC, network policy, namespace picker | ~2–3 дня | готово, кроме UI/connect (см. ниже) |
| **3. E2E** | Settings UI, порядок сайдбара, палитра, сброс деталей, `⌘F` в логах | ~1–2 дня | не начат |

### Батч 1 — файлы

- [x] `tests/unit/jsonpath.test.ts` — `readJsonPath`
- [x] `tests/unit/format.test.ts` — `parseCpu`, `parseMemory`, `formatMemoryShort`, `formatDurationSeconds`, `formatAge`, `formatBytes`, `parseQuantityCount`
- [x] `tests/unit/certificate.test.ts` — `parseCertificate`, `daysUntil`
- [x] `tests/unit/status-resources.test.ts` — Pod/Node/Workload/Job/CronJob/PVC/PV/Service/CRD/Ingress/HPA/PDB/Event, routing по API group, `cachedResourceStatus`
- [x] `tests/unit/node-facts.test.ts` — `nodeRoles`, `nodeTaints`, `nodeConditionSummary`
- [x] `tests/unit/sorting.test.ts` — `sortObjects`
- [x] `tests/unit/cluster-color.test.ts` — seeded color, regex/glob rules, priority
- [x] `tests/unit/theme.test.ts` — forced modes, `resolveDarkMode`, `themeToggle`, список тем без расхождений
- [x] `tests/unit/resource-search.test.ts` — дополнительные кейсы (регистр, trim, литеральные метасимволы, пустая сторона, ошибки regex)

### Батч 2 — файлы

Новые чистые модули, вынесенные из компонентов и main-процесса:

- `renderer/features/resource-browser/list-reconcile.ts` — `mergeByUid`, `reconcileItems`, `appendPage`, `applyWatchEvents`;
- `main/settings/sanitize.ts` — `sanitizeSettings`, `normalizeSettings`, `mergeSettings`;
- `main/kubernetes/discovery-build.ts` — `categorizeResource`, `buildDiscoveredResources`;
- `renderer/features/resource-details/logs/log-buffer.ts` — кольцевой буфер, frozen window, счётчики;
- `renderer/lib/namespace-picker.ts` — секции chosen/recent/rest, system/search фильтры, label.

Тесты:

- [x] `tests/unit/list-reconcile.test.ts` — list/watch: dedupe по UID, reuse ссылок по resourceVersion, re-list, страницы, ADDED/MODIFIED/DELETED/ERROR/BOOKMARK, пересозданный объект по ns/name
- [x] `tests/unit/settings-sanitize.test.ts` — clamp/enum/font/preset/table/hotbar правила, миграция `hotbarSlots` → page one, зеркало `hotbarSlots`, seed `*dev*`
- [x] `tests/unit/kubeconfig.test.ts` — cluster id round-trip, listClusters/listSources, импорт любого файла + 0600, resolve, терминальный kubeconfig без изменения исходника, removePath
- [x] `tests/unit/discovery.test.ts` — фильтрация subresources/no-list/List, дедупликация, CRD printer columns по served version, CRD с builtin-именем, сортировка каталога
- [x] `tests/unit/metrics-history.test.ts` — Pod/Node серии, отсутствие metrics API, 403 → namespace-scoped fallback, сохранение сэмплов при ошибке, валидация запроса
- [x] `tests/unit/log-buffer.test.ts` — cap 20k (на малом лимите), frozen reading window, pending/retained/missing, resume, clear
- [x] `tests/unit/rbac.test.ts` — permissiveness, blast radius (cluster-admin, verb wildcard, escalation, cluster-wide create pods, resource-only wildcard), дедупликация
- [x] `tests/unit/network-policy.test.ts` — effective policyTypes, ports/ranges, label selectors
- [x] `tests/unit/namespace-picker.test.ts` — system namespaces, поиск, chosen/recent/rest без дублей, label
- [x] `tests/unit/http.test.ts` — `buildApiPath`, `stripServerMetadata`, `KubeApiError`/`errorMessage`

Осталось из батча 2 (UI/сетевые сценарии, лучше в E2E или после отдельного выноса):

- [ ] cluster connect cancel / auth backoff / late replies (`cluster-manager.ts` + `session.ts`);
- [ ] log polling lifecycle и `LogsViewer` search/stop — нужен вынос store из hook;
- [ ] column resize / reset и details reset-on-object-switch — UI-жесты, батч 3;
- [ ] keyboard shortcuts (scopes, конфликты, mac/ctrl) — UI, батч 3.

## Принципы

1. Тест фиксирует **ожидаемое поведение** (Kubernetes/Radar-семантика, правила
   из `AGENTS.md`), а не текущий вывод кода. Если ожидание расходится с кодом —
   чинится код, а не тест.
2. Ожидаемые значения для сертификата берутся из `openssl x509`, для seeded
   цвета — из независимой реализации FNV, для статусов — из продуктовых правил
   (Pod-блокеры, init-контейнеры, `Available: False` + `Preparing` = amber).
3. Чистые тесты не мокают Kubernetes API. В тестах main-логики подменяется
   только транспорт (`kubeRequest`), чтобы проверить сбор/хранение, а не API.
4. Тесты Freelens не копируются дословно: переносятся сценарии и утверждения.
   При дословом копировании нужно обновить `THIRD_PARTY_NOTICES.md`.
