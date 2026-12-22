# MLens → Rust: Deep Architecture Audit & Rewrite Feasibility Study

**Дата:** 15.12.2026  
**Аудируемая версия MLens:** `ab72074` (`v3.2.1`), рабочее дерево содержит 5 незакоммиченных изменений (`src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/features/resource-details/logs/LogsViewer.tsx`, `src/shared/ipc.ts`, `src/shared/types.ts`).  
**Исследованный RSCode:** `rokartur/rscode`, `main` на `2e21cfc` (клон от 15.12.2026).  
**Режим исследования:** только чтение исходников и документации; код MLens не изменялся. Создан только этот отчёт. Динамические замеры ниже не выполнялись — раздел «Performance» описывает ожидания и план измерений, а не полученные числа.

---

## 1. Executive Summary

**Главный вывод:** MLens можно перенести на Rust, но полный одномоментный rewrite на GPUI сейчас **не является рациональным первым шагом**. Наиболее выгодный путь — **постепенная гибридная миграция**: сначала перенести Kubernetes/системное ядро (~8 тыс. строк TypeScript в `src/main`) на Rust за стабильным контрактом, сохранив текущий React/Electron UI, и только после измеримого PoC решать, стоит ли менять UI-стек на GPUI.

Ключевые факты:

1. **Масштаб MLens.** В `src/` 231 исходный файл TS/TSX/CSS и 72 870 строк: `src/main` — 8 042, `src/preload` — 245, `src/shared` — 1 695, `src/renderer` — 62 888 (включая 4 321 строку CSS). Основная масса — UI (`src/renderer/features` — 89 файлов / 38 769 строк, `src/renderer/lib` — 56 файлов / 10 662 строки). Контракт IPC — 85 каналов в `src/shared/ipc.ts`, 74 `ipcMain.handle` в `src/main/ipc/register.ts`; `AppSettings` содержит 115 полей (`src/shared/types.ts`).
2. **RSCode — это не «переписывание своего приложения», а 1:1 порт огромного апстрима VS Code на GPUI.** В `native/crates` 11 крейтов и около 382 тыс. строк Rust (`app` — 346 596 строк). Расширения не переписаны: они работают в оригинальном extension host на Bun и общаются с Rust по RPC-протоколу VS Code. Webview остались на WKWebView / WebKitGTK / WebView2. Терминальный экран — `libghostty-vt` (Zig). Это подтверждает реалистичность GPUI для IDE-класса UI, но не делает такой перенос автоматическим для MLens.
3. **Kubernetes-ядро MLens в Rust переносится хорошо.** `kube-rs` (актуальная версия `kube` 5.3.0 на crates.io), `k8s-openapi` 0.29.0, `rustls`, `tokio`, `tungstenite`/`ws`, `portable-pty`, `flate2`, `tar`, `serde_json` покрывают почти все возможности: kubeconfig, exec-плагины, discovery, watch, lists, mutations, logs, exec/attach, port-forward, pod files, metrics, RBAC, Helm-секреты. Главные риски — не API-клиент, а точная совместимость поведения (exec-auth, proxy/PAC, watch/reconnect, framing WebSocket-протоколов) и отсутствие готовых «IDE-компонентов» для UI.
4. **Основная сложность — UI и редакторы.** В MLens 62,9 тыс. строк браузерного UI, включая Monaco (YAML-редактор, diff, outline, IntelliSense, прогрессивный diff), xterm.js (поиск, ANSI-палитры, addons), 33 темы оформления, Tailwind-токены, виртуализированные таблицы и логи, 1–4 панели редактора, dock, hotbar, 115 настроек, Map-граф, графики. В GPUI это придётся писать или существенно перестраивать; готового «Monaco для Rust» и «xterm-компонента для GPUI» нет.
5. **У MLens нет апстрима и слабее автоматическая проверка паритета.** У RSCode эталон — исходники и тесты VS Code: ledger из 631/633 пунктов (440 из 442 покрытых частей совпадают 1:1, 156 намеренно исключены), ~4000 Rust-тестов, pixel-check/ui-pair против VS Code, API-тесты расширений, performance gates. У MLens — 53 unit-файла (в `tests/README.md` зафиксировано 361 тест), 2 E2E-спеки (6 локальных тестов + кластерные), часть UI-жестов проверяется вручную. Для полного rewrite сначала придётся создать такой «эталонный контур» самим.
6. **RSCode стоил дорого и делался агентной машинерией:** 145 096 вызовов моделей, 18,7 млрд токенов, $10 434, 1 997 сессий за ~3 недели (README RSCode). Это ориентир по организации работ, а не прогноз для MLens: у MLens меньше кода, но UI пишется с нуля, а не портируется файл-в-файл.

**Рекомендация:** сначала Rust-ядро (вариант 2/3), затем отдельный GPUI PoC на 2–3 самых рискованных сценариях; полный переход UI на GPUI — только после прохождения критериев PoC и при наличии ресурса на 6–12+ месяцев разработки.

---

## 2. Current MLens Architecture

### 2.1 Application Architecture

| Аспект | Текущее состояние MLens | Доказательства / пути |
|---|---|---|
| Основной язык | TypeScript/TSX (strict), React 19, Tailwind CSS v4; main/preload/shared — TypeScript | `package.json`, `tsconfig.node.json`, `tsconfig.web.json` |
| Desktop framework | Electron 45 (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, CSP в `index.html`) | `src/main/index.ts`, `src/renderer/index.html` |
| Процессная модель | Один Electron main (ESM) владеет kubeconfig, Kubernetes-клиентами, discovery, watch, logs, exec, PTY, port-forward, настройками; renderer — sandboxed React; preload — CJS (`out/preload/index.cjs`) | `electron.vite.config.ts`, `src/main/index.ts`, `src/preload/index.ts` |
| Backend architecture | В одном main-процессе: `KubeconfigManager`, `ClusterManager`, `ClusterConnection`, `ResourceWatcher`, `LogStreams`, `ExecSessions`, `PodFiles`, `PortForwardManager`, `MetricsHistoryStore`, `PtyManager`, `SettingsStore`, `ThemeStore`, `KubeconfigSync` | `src/main/kubernetes/*`, `src/main/settings/*`, `src/main/theme/*`, `src/main/terminal/pty-manager.ts` |
| IPC / Communication | `ipcMain.handle` + `webContents.send`; типизированный allow-list `IPC` (85 каналов) и `MlensApi` в `src/shared/ipc.ts`; preload через `contextBridge.exposeInMainWorld("mlens", api)`; события потоков коррелируются `subscriptionId` / `streamId` / `sessionId` | `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc/register.ts`, `src/renderer/lib/api.ts` |
| Process management | Main создаёт `BrowserWindow`, меню, single-instance lock; PTY через `node-pty`; exec-плагины kubeconfig — дочерние процессы с очередью и убийством по таймауту/выходу; temp-каталоги `mlens-*` подчищаются | `src/main/index.ts`, `src/main/kubernetes/http.ts`, `src/main/terminal/pty-manager.ts`, `src/main/temp-files.ts` |
| State management | Zustand: `catalog-store` (настройки, кластеры, active cluster, split, health) и `session-store` (по одному `ClusterSession` на кластер: namespace scope, discovery, per-kind UI state, editor panes, dock). UI-компоненты подписываются на стабильные поля, не на новые массивы | `src/renderer/stores/catalog-store.ts`, `src/renderer/stores/session-store.ts`, `src/renderer/lib/stable.ts` |
| Application lifecycle | Запуск: settings → kubeconfig seeding (`~/.kube/config` + `KUBECONFIG`) → окно → IPC → catalog; single-instance lock; закрытие окна останавливает watchers/logs/exec/port-forwards/PTY и чистит temp; окно скрывается/показывается после `ready-to-show` | `src/main/index.ts`, `src/main/kubernetes/cluster-manager.ts`, `src/main/temp-files.ts` |
| Plugin architecture | Отсутствует. Расширяемость — через discovery CRD и внешние CLI (exec-плагины kubeconfig, опциональный Helm CLI для upgrade) | `README.md` «Known limitations», `src/main/kubernetes/discovery.ts`, `src/main/kubernetes/helm-cli.ts` |
| Configuration management | `settings.json` в `userData`, mode 0600; дефолты `defaultSettings()`, санитайзер `sanitizeSettings`/`normalizeSettings`; пользовательские темы — YAML/JSON в `<userData>/themes` (`mlens.app/v1`), schema `schemas/mlens-theme-v1.schema.json` | `src/main/settings/store.ts`, `src/main/settings/sanitize.ts`, `src/main/theme/store.ts`, `src/main/theme/parse.ts` |
| Storage | JSON-файл настроек; kubeconfig-файлы только читаются, импортированные копии пишутся в `<userData>/kubeconfigs` с 0600; сгенерированные terminal kubeconfig — в `<userData>/terminal-kubeconfigs`; SQLite/БД нет. Небольшое UI-состояние логов хранится в `localStorage` | `src/main/settings/store.ts`, `src/main/kubernetes/kubeconfig.ts`, `src/renderer/features/resource-details/logs/LogsViewer.tsx` |
| Logging | Нет выделенной подсистемы логирования: `console.error/warn` в main (~10 мест), toast-уведомления и `ErrorBoundary` в renderer; счётчики производительности — `app.perfStats` для request governor | `src/main/index.ts`, `src/main/kubernetes/*`, `src/renderer/design-system/components/ErrorBoundary.tsx`, `src/renderer/lib/perf.ts` |
| Error handling | `KubeApiError` с `statusCode/reason/code/retryAfterMs`; `lib/api.ts::errorText` чистит Electron-префикс и добавляет подсказки про PATH/exec-плагины; ошибки мутаций показываются диалогом с копированием; retry/reconnect с backoff; 404 в details — терминальное «removed» | `src/main/kubernetes/http.ts`, `src/renderer/lib/api.ts`, `docs/ARCHITECTURE.md` §9, `docs/quality-gates.md` |

### 2.2 UI Architecture

| Область | Реализация MLens | Пути / объём |
|---|---|---|
| Component architecture | Функциональные React-компоненты, разбитые по фичам: `app-shell`, `catalog`, `navigation`, `overview`, `resource-browser`, `resource-details`, `editor`, `terminal`, `settings`, `port-forward`; локальные примитивы в `design-system/components` | `src/renderer/features` — 89 файлов / 38 769 строк; крупнейшие: `resource-details` 47 файлов / 19 814 строк, `resource-browser` 20 / 8 024, `settings` 3 / 3 061, `terminal` 6 / 2 770 |
| Design system | Radar-токены (CSS custom properties, `light-dark()`), `.theme-*` классы; примитивы `Button`, `Badge`, `Tooltip`, `Menu`, `Modal`, `ContextMenu`, `Collapse`, `Tabs`, `SearchInput`, `Toast`, `EmptyState`, `MetricsChart`, `MiddleEllipsis`, `StatusPill`-подобные компоненты | `src/renderer/design-system/components` — 26 файлов / 2 941 строка; `styles` — 5 файлов / 4 125 строк |
| CSS architecture | Tailwind CSS v4 + CSS-first токены (`tokens.css`, `theme.css`, `themes.css`, `components.css`, `index.css`); 33 `.theme-*` класса; масштаб шрифта, radius/corner style, accessibility data-атрибуты на `<html>` | `src/renderer/design-system/styles/*` |
| Window management | Одно окно Electron с native menu (macOS hiddenInset, Windows/Linux frameless), drag-region; single-instance; настройки позиции/видимости shell-панелей | `src/main/index.ts`, `src/renderer/app-shell/AppShell.tsx`, `TopBar.tsx` |
| Tabs | Cluster tabs (открытые кластеры), editor area 1–4 панели в сетке 2×2, per-pane tab strips + history 25, classic/classic-down/modern layouts, sibling resource tabs, tray при сворачивании | `src/renderer/app-shell/ClusterTabs.tsx`, `src/renderer/features/editor/*`, `src/renderer/features/resource-details/ResourceTabs.tsx`, `src/renderer/stores/session-store.ts` |
| Panels / dock | Bottom dock: terminal, YAML editor, logs; resizable; панели ресурсов и деталей перетаскиваемые | `src/renderer/features/terminal/TerminalDock.tsx`, `YamlDockTab.tsx`, `LogsDockTab.tsx` |
| Navigation | Catalog (Welcome/All/Favorites/Recent/Removed/sources), command palette ⌘K, resource sidebar с группами/поиском/счётчиками/кастомными колонками, hotbar с папками и страницами, shortcuts overlay, g-навигация | `src/renderer/features/catalog/CatalogPage.tsx`, `navigation/ResourceSidebar.tsx`, `app-shell/Hotbar.tsx`, `CommandPalette.tsx`, `lib/shortcuts.ts`, `lib/catalog.ts` |
| Editors | Monaco YAML-редактор и diff (вкладка YAML, dock, preview Pod Files), outline, IntelliSense для Kubernetes-полей, прогрессивный diff больших multi-doc манифестов; read-only Monaco preview файлов | `src/renderer/lib/monaco.ts` (901), `monaco-loader.ts`, `yaml-editor.ts`, `yaml-intellisense.ts`, `design-system/components/YamlEditor.tsx`, `YamlDiffEditor.tsx`, `resource-details/YamlTab.tsx`, `YamlDraftDiffDialog.tsx` |
| Terminal | xterm.js + Fit/Search/WebLinks addons; per-theme ANSI palettes; локальный PTY и pod exec/attach; поиск, copy/paste, resize | `src/renderer/features/terminal/TerminalView.tsx` (1 277), `TerminalDock.tsx`, `TerminalLauncher.tsx`, `ExecDialog.tsx` |
| Log Viewer | Виртуализированный лог-вьюер с буфером 20 000 записей, парсинг JSON/logfmt, уровни, поиск (термы, исключения, regex, case, режимы highlight/only/hide), structured tree, stack grouping, ANSI, timestamps, follow/paused, скачивание | `src/renderer/features/resource-details/logs/LogsViewer.tsx` (1 141), `LogsToolbar.tsx`, `StructuredLogLine.tsx`, `log-buffer.ts`, `log-format.ts`, `use-log-search.ts` |
| Tables | Виртуализированная таблица (`@tanstack/react-virtual`), resizable/reorderable/hideable/pinned columns, сортировка, поиск по всем полям/метаданным, regex, column filters, problems-only, multi-select, bulk actions, load-more, diff, compare across clusters | `src/renderer/features/resource-browser/ResourceBrowser.tsx` (2 834), `ResourceTable.tsx` (1 130), `TableControls.tsx`, `FilterPopover.tsx`, `useResourceList.ts`, `lib/resource-search.ts`, `lib/columns.tsx` (2 643) |
| Forms / dialogs | `SettingsDialog` (2 472 строки, 115 настроек), guided create, apply error, scale/restart/set-image/drain/debug/port-forward/exec/labels/annotations/copy names/helm upgrade/theme import и др.; общие `Modal`, `Form`, `Menu`, `ContextMenu`, `Tooltip` | `src/renderer/features/settings/SettingsDialog.tsx`, `resource-browser/ResourceDialogs.tsx`, `GuidedCreateDialog.tsx`, `resource-details/*Dialog.tsx`, `design-system/components/*` |
| Notifications | Toast-система в renderer; нативные диалоги save/open; диалоги ошибок с Copy; `ErrorBoundary` вокруг приложения | `src/renderer/design-system/components/Toast.tsx`, `ApplyErrorDialog.tsx`, `ErrorBoundary.tsx` |

### 2.3 Kubernetes Integration

| Возможность | Реализация MLens | Ключевые файлы |
|---|---|---|
| Kubernetes API client | Собственный слой `kubeRequest` поверх `@kubernetes/client-node` `RequestContext` + `https/http`; динамические пути из discovery; список/получение/мутации/счётчики; governor на сервер | `src/main/kubernetes/http.ts`, `request-governor.ts`, `cluster-manager.ts` |
| Kubeconfig handling | Пути из settings + `KUBECONFIG` на старте; импорт файла/вставленного YAML в `userData/kubeconfigs` 0600; sync-папки со сканированием/наблюдением; `ClusterId = <abs path>::<context>`; пользовательский файл никогда не изменяется; для терминала экспортируется копия с закреплённым context/namespace | `src/main/kubernetes/kubeconfig.ts`, `kubeconfig-sync.ts`, `src/main/path.ts`, `src/main/temp-files.ts` |
| Cluster contexts | Каждый контекст — отдельная запись каталога; подключение создаёт изолированный `KubeConfig` c `setCurrentContext`; кэш `ClusterManager.sessions`; disconnect закрывает только ресурсы этого кластера | `src/main/kubernetes/kubeconfig.ts`, `cluster-manager.ts`, `session.ts` |
| Authentication | Bearer, basic, client certificates, exec credential plugins через `applySecurityAuthentication`; глобальная очередь exec-auth, патч `KUBERNETES_EXEC_INFO` с `interactive:false`, таймаут и kill дочерних процессов, PATH augmentation для GUI-запуска | `src/main/kubernetes/http.ts`, `src/main/path.ts`, `docs/ARCHITECTURE.md` §4.3 |
| Namespaces | Выбор scope (один/несколько/все), несколько watch/списков с merge по UID, lastNamespaces/recentNamespaces, namespace picker | `src/main/kubernetes/cluster-manager.ts::namespaces`, `src/renderer/features/resource-browser/useResourceList.ts`, `lib/namespace-picker.ts` |
| Pods / Deployments / Services / Nodes и др. | Не захардкоженный список: discovery `/api`, `/apis`, CRD + printer columns; встроенные колонки/статусы/действия только при `isBuiltinApiVersion`; специальные Overview/Related для Pods/Workloads/Nodes/Services/Ingress/PVC/Storage/RBAC/Policy/NetworkPolicy/Helm | `src/main/kubernetes/discovery.ts`, `discovery-build.ts`, `src/renderer/lib/columns.tsx`, `status.ts`, `src/renderer/features/resource-details/*Overview.tsx` |
| Events | Core v1 + events.k8s.io/v1 folding, пагинация до 20 страниц по 500, series/count, скрытие вкладки при отсутствии событий с периодической проверкой | `src/main/kubernetes/cluster-manager.ts`, `src/renderer/lib/events.ts`, `resource-details/EventsTab.tsx`, `lib/use-*` |
| Logs | HTTP stream через `Log.log`, UTF-8 decoder, abort, follow/previous/tail/sinceSeconds/timestamps, рендер-буфер 20k, поиск/фильтры/structured/JSON, скачивание через native save dialog | `src/main/kubernetes/log-streams.ts`, `src/shared/types.ts::LogRequest`, `src/renderer/features/resource-details/logs/*` |
| Terminal / Exec | WebSocket `pods/exec` и attach через `@kubernetes/client-node`; argv-массив; resize frames `v4.channel.k8s.io`; exit code из status frame (`details.causes[reason=ExitCode]`); поддержка app/init/ephemeral containers; debug pod (ephemeral container) | `src/main/kubernetes/exec-sessions.ts`, `exec-status.ts`, `cluster-manager.ts::debugPod`, `src/renderer/features/terminal/*` |
| Port forwarding | Собственная реализация Kubernetes WebSocket port-forward (`v4.channel.k8s.io`): loopback TCP listener, handshake-префикс 2 байта, каналы 0/1, per-connection туннель, service target re-resolve по EndpointSlice/selector; браузер открывается опционально | `src/main/kubernetes/port-forwards.ts` |
| Resource watching | `Watch` на scope, bookmarks, reconnect с resourceVersion, 410 Gone → re-list, backoff с jitter (cap 30s), batched IPC-события ~150 мс (до 250 событий), `liveWatch` on/off | `src/main/kubernetes/resource-watcher.ts`, `src/main/ipc/register.ts::WatchEventBatcher`, `src/renderer/features/resource-browser/useResourceList.ts`, `list-reconcile.ts` |
| Списки, пагинация, counts | `limit=2000` + `continue`, multi-namespace merge, loadAll до 20 страниц; counts `limit=1` + `remainingItemCount` (параллельно, bounded concurrency); nodePodCounts агрегируются в main с TTL 30s; обрезка строк >4 KiB в list/watch (`boundListPayload`) и удаление `managedFields` | `src/main/kubernetes/cluster-manager.ts`, `http.ts`, `resource-watcher.ts`, `src/renderer/lib/list-all.ts` |
| YAML editing / create / delete | Multi-doc parse/List flatten, discovery-resolve, POST/PUT с resourceVersion, dry-run, strip status/managedFields, merge live metadata; delete с foreground/background/grace 0/force finalize; scale/restart/pause/suspend/cordon/evict; apply YAML из details и dock | `src/main/kubernetes/cluster-manager.ts::apply/remove/scale/restart/evict`, `src/renderer/features/resource-details/YamlTab.tsx`, `resource-browser/ResourceDialogs.tsx`, `GuidedCreateDialog.tsx` |
| WebSocket / streaming | K8s WebSocket для exec/attach/port-forward; HTTP chunked stream для logs; `ws` package; TLS/proxy из kubeconfig/настроек; генерация/закрытие сессий по `sessionId`/`requestId` | `src/main/kubernetes/exec-sessions.ts`, `log-streams.ts`, `port-forwards.ts`, `src/main/proxy.ts` |
| TLS / Proxy | `KubeConfig` + node `https.Agent` с keep-alive (кэш агентов по TLS/proxy опциям), CA data, `skipTLSVerify`, serverName; proxy `none/manual/system` (системный PAC через `electron.session.resolveProxy`), per-cluster override, SOCKS/HTTP/HTTPS | `src/main/kubernetes/http.ts`, `src/main/proxy.ts`, `src/shared/types.ts::ProxySettings` |
| Reconnection / offline | Watch reconnect backoff+jitter; fallback polling с exponential backoff+jitter (cap 5 минут), пауза для hidden workspace/окна и `navigator.onLine === false`, 404 в details терминален, manual reload сбрасывает backoff | `src/main/kubernetes/resource-watcher.ts`, `src/renderer/features/resource-browser/useResourceList.ts`, `src/renderer/lib/online.ts`, `docs/ARCHITECTURE.md` §9 |
| Дополнительно | Request governor (30 rps / burst 60 / 8 concurrent / FIFO / 429 Retry-After), metrics history ring (30s × 120 сэмплов на pod/node), RBAC (`SubjectRulesReview`, `SelfSubjectAccessReview`, reverse lookup с кэшем 10s), policy reports (`PolicyReport`/`ClusterPolicyReport`), Helm releases из `owner=helm` Secrets + rollback, опциональный `helm upgrade`, pod file browser через `pods/exec` (POSIX-скрипты, tar.gz, atomic download), containers picker, shell path check | `src/main/kubernetes/request-governor.ts`, `metrics-history.ts`, `rbac.ts`, `policy.ts`, `helm.ts`, `helm-cli.ts`, `pod-files.ts`, `pod-files-parse.ts`, `session.ts` (ResourceCatalog) |

### 2.4 Карта модулей MLens (реальные пути, объём, сложность переноса)

Оценка сложности: **низкая / средняя / высокая / очень высокая**. «Строк» — ориентировочно по текущим файлам. Стратегия: **A** — полный Rust rewrite, **B** — Rust core + текущий UI, **C** — Rust UI + существующие сервисы, **D** — гибрид, **E** — оставить как есть.

#### Main / shared / preload (всего ~9 982 строки TS)

| Модуль / пути | Назначение | Язык | Зависимости | Входы → выходы | Строк | Сложность Rust | Стратегия |
|---|---|---|---|---:|---|---|---|---|
| `src/shared/types.ts`, `src/shared/ipc.ts`, `pod-path.ts`, `keys.ts`, `detail-views.ts` | Доменные типы, 85 IPC-каналов, контракт `MlensApi`, path/keys helpers | TS | нет runtime-зависимостей | типы/константы для main, preload, renderer | 1 695 | низкая (serde + схема) | B/D |
| `src/main/index.ts` | Lifecycle Electron, окно, меню, single-instance, wiring менеджеров | TS | Electron, все сервисы main | OS/CLI → окно, жизненный цикл | 312 | средняя (GPUI/window) | B (тонкая TS-оболочка) / A |
| `src/main/ipc/register.ts` | 74 обработчика, валидация payload, streaming events, батчинг watch | TS | сервисы main | IPC → сервисы, сервисы → события | 613 | средняя (тонкий адаптер) | B/D |
| `src/preload/index.ts` | contextBridge `window.mlens` | TS/CJS | Electron IPC | renderer ↔ main | 236 | низкая (не нужен при нативном UI) | B |
| `src/main/settings/store.ts`, `sanitize.ts` | JSON-настройки 0600, defaults, sanitize/normalize, merge, reset, change events | TS | fs, Electron userData | patch → sanitized settings | 1 019 | низкая (serde + валидация) | A/B |
| `src/main/kubernetes/http.ts` | Auth через kubeconfig, keep-alive agents, in-flight GET join, payload bounding, exec-auth patch/очередь, таймауты, retry | TS | `@kubernetes/client-node`, node http/https, child_process | запрос/ответ K8s, auth | 488 | высокая (совместимость exec-auth/proxy/TLS) | A (Rust core) |
| `request-governor.ts` | Per-server token bucket, concurrency 8, FIFO, 429 Retry-After, perf stats | TS | — | request → очередь/статистика | 159 | низкая | A |
| `kubeconfig.ts`, `kubeconfig-sync.ts`, `path.ts`, `temp-files.ts`, `proxy.ts` | Kubeconfig catalog/import/export, sync watcher, PATH для GUI, temp cleanup, proxy/PAC | TS | fs, path, Electron session | кластеры/файлы → sources/clusters; proxy URL | 213+217+222+58+116 = 826 | средняя (PAC system proxy, fs watch, process env) | A |
| `session.ts`, `discovery.ts`, `discovery-build.ts` | `ClusterConnection`, `ResourceCatalog`, two-phase discovery (`base`/`full`), CRD printer columns, categories | TS | kubeRequest | cluster → catalog ресурсов | 73+238+223 = 534 | средняя | A |
| `cluster-manager.ts` | Connect/disconnect, health, namespaces, list/get/counts, node pod counts, apply/delete/scale/restart/evict, pod containers/debug, RBAC/policy/Helm entry points, metrics history | TS | все kube-модули | 30+ операций ↔ K8s | 807 | средняя-высокая (много поведения) | A |
| `resource-watcher.ts` | Watch loop с bookmarks, 410 re-list, backoff/jitter, stopCluster | TS | `@kubernetes/client-node` Watch, http.ts | watch request → батч событий | 178 | средняя (нужно точно повторить семантику) | A |
| `log-streams.ts` | Follow/previous/tail/since/timestamps logs, abort, UTF-8 decode | TS | `Log.log`, http.ts | LogRequest → chunk/end | 90 | средняя | A |
| `exec-sessions.ts`, `exec-status.ts` | Exec/attach WebSocket, resize, input, exit status parsing | TS | `Exec`, `Attach`, ws | ExecRequest/input/resize/close → data/exit | 149+41 = 190 | средняя-высокая (protocol framing/resize) | A |
| `pod-files.ts`, `pod-files-parse.ts`, `pod-files-local.ts` | Pod file browser via `pods/exec`, POSIX listing, preview, streaming tar.gz/cat download, temp + atomic replace, cancel | TS | Exec, streams, zlib, fs | запросы файлов → entries/text/download | 348+90+8 = 446 | средняя (binary streams, tar/gzip, shell argv) | A |
| `port-forwards.ts` | Loopback TCP listener + K8s WS port-forward, service target re-resolve, handshake, stop | TS | net, ws, http.ts | start/stop/list/suggest → forwards | 323 | средняя-высокая (WS binary framing) | A |
| `metrics-history.ts` | Ring buffers pod/node metrics, 30s×120, idle stop, namespace fallback | TS | http.ts | MetricsHistoryRequest → history | 501 | низкая-средняя | A |
| `rbac.ts`, `policy.ts` | RBAC reverse lookup + self reviews; PolicyReport findings | TS | http.ts | запросы → права/findings | 305+141 = 446 | средняя | A |
| `helm.ts`, `helm-cli.ts` | Чтение Helm Secrets (base64+gzip), rollback, опциональный CLI upgrade | TS | kubeRequest, child_process, zlib, yaml | запросы → release/detail | 423+153 = 576 | средняя (gzip/base64, child process) | A |
| `theme/store.ts`, `theme/parse.ts` | Пользовательские темы YAML/JSON, validate `mlens.app/v1`, watch папки, import/export | TS | fs, yaml, Electron dialog | файлы → ThemeList | 414 | низкая-средняя | A/B |
| `terminal/pty-manager.ts` | Локальный PTY, shell resolution, env, resize, kill | TS | node-pty | LocalTerminalRequest → data/exit | 103 | низкая (`portable-pty`) | A |

#### Renderer (62 888 строк, 192 файла)

| Модуль / пути | Назначение | Строк | Сложность Rust | Стратегия |
|---|---|---:|---|---|
| `src/renderer/app-shell/*` (11 файлов) | AppShell, TopBar, ClusterTabs, ClusterWorkspace, Hotbar (1 683), CommandPalette, StatusBar, PerformanceDialog, Shortcuts/Notices/Changelog | 4 472 | высокая (shell, drag/drop, multi-window-подобное состояние, темы) | C/A после PoC |
| `src/renderer/stores/*` | Zustand catalog/session: вся UI-модель на кластер, panes, dock, kind state | 1 704 | средняя (модель переносима, паттерны подписки — нет) | A (модель) / E (сейчас) |
| `src/renderer/features/resource-details/*` (47 файлов) | ResourceDetails, 11+ per-kind Overview, Details/Events/Related/Map/Metrics/YAML/Files/Logs, RBAC/Policy/Integrations, диалоги, YAML diff | 19 814 | очень высокая (Monaco, diff, overview-диспетчеры, графики, Map SVG) | A для данных/логики, UI — после PoC |
| `src/renderer/features/resource-browser/*` (20 файлов) | ResourceBrowser/Table/Toolbar/Filters/Guided create/Bulk metadata/Diff/Copy names/Preset/PageTabs, хуки list/metrics/endpoints/warnings/claims/pods | 8 024 | очень высокая (виртуализированная таблица со сложным UX) | A для чистых helpers, UI — после PoC |
| `src/renderer/features/settings/*` (3 файла) | SettingsDialog на 115 настроек, ResourceViewsSettings, MyPermissionsPanel | 3 061 | высокая (много форм, accessibility, кастомные контролы) | после PoC |
| `src/renderer/features/terminal/*` (6 файлов) | xterm.js TerminalView, TerminalDock, TerminalLauncher, ExecDialog, LogsDockTab, YamlDockTab | 2 770 | высокая (xterm → libghostty-vt/alacritty_terminal + свой вид) | A (терминал) |
| `src/renderer/features/navigation/*` (3) | ResourceSidebar (1 155), CatalogCustomizeDialog, useResourceCounts | 1 626 | высокая (tree DnD, virtual/lazy counts) | после PoC |
| `src/renderer/features/catalog/*` (3) | CatalogPage (1 237), WelcomePage, ClusterProxyDialog | 1 487 | средняя-высокая | после PoC |
| `src/renderer/features/editor/*` (4) | EditorArea/Pane/Tabs/ResourceTabsBar (pane grid, split, drag) | 871 | высокая | после PoC |
| `src/renderer/features/overview/*` (2) | ClusterOverview, useClusterUsage | 708 | средняя | после PoC |
| `src/renderer/features/port-forward/*` (1) | PortForwardDialog | 410 | средняя | после PoC |
| `src/renderer/lib/*` (56 файлов) | Форматирование, статусы (721), колонки (2 643), поиск (385), сортировка, YAML/JSONPath, парсер логов, события, Helm, RBAC, темы, Monaco loader/темы (901), shortcuts, perf, online и др. | 10 662 | средняя (чистые функции легко портируются, но их много) | A постепенно / E для UI-слоя |
| `src/renderer/design-system/components/*` (26) | UI-примитивы, включая Monaco-обёртки, MetricsChart, MiddleEllipsis | 2 941 | высокая в GPUI (нужно писать заново) | A после PoC |
| `src/renderer/design-system/styles/*` (5) | Токены, темы, компоненты, fonts.css | 4 125 | средняя (токены → данные; CSS-селекторы/каскад → Rust-стили) | A (данные тем) |

**Связность и разделимость.** Хорошая новость: main-слой уже изолирован от renderer типизированным IPC-контрактом `MlensApi`; `shared/` не содержит Node/Electron импортов. Это делает реалистичным сначала заменить реализацию контракта на Rust, не трогая UI. Плохая новость: значительная часть предметной логики «о виде» находится в renderer (`lib/status.ts`, `lib/columns.tsx`, `lib/resource-search.ts`, `lib/resource-events`, `yaml-*`, форматирование, Helm shaping) и должна быть либо перенесена в Rust-ядро (чтобы UI был тоньше), либо переписана вместе с UI. Вторая связность — `session-store` и React-паттерны (селекторы, memo, virtualization, Monaco/xterm CSS) глубоко встроены в UI-стек и не переносятся механически в GPUI.

---

## 3. RSCode Architecture Analysis

### 3.1 Что реально переписано на Rust

По `ARCHITECTURE.md` и коду RSCode:

- **Rust/GPUI:** workbench, editor (модель, курсоры, folding, word wrap, syntax/tokenization, diff), терминал (PTY + libghostty-vt экран), explorer, search UI, SCM, debug, testing, notebooks, settings UI, keybindings/commands/context keys, layout, palette/widgets, workbench-side части extension API, обновление/упаковка, platform glue.
- **Не переписано:** расширения VS Code (Extension Host на Bun 1.4.5 с патчами к upstream), built-in extensions, часть Node/native модулей в `node_modules` (copy в пакет), upstream-код VS Code, который собирается и читается как эталон/ресурс. Webview остаются на системных web engine: WKWebView (macOS), WebKitGTK (Linux), WebView2 (Windows). Terminal backend использует `libghostty-vt` (Zig-сборка). TextMate-грамматики идут через `onig` (Oniguruma), tree-sitter — через `tree-sitter` + wasmtime.
- **Где Rust:** один базовый процесс `rscode`; у каждого окна дочерний Bun-процесс extension host; PTY-шеллы, ripgrep-поиск, webview content-процессы ОС.

### 3.2 Rust workspace и распределение ответственности

`native/Cargo.toml`: workspace edition 2024, 11 крейтов в `native/crates/*`, зависимость строго в одну сторону: `app` использует все; `exthost` использует `config`, `files`, `search`, `storage`; `search` использует `files`; `files` использует `config`. Только `app` зависит от GPUI. Это важнейший архитектурный урок: **UI-крейт не должен быть единственным местом, где живёт логика; данные/IO-крейты тестируются без окна.**

Фактический объём (подсчёт по `.rs` на клоне `2e21cfc`):

| Крейт | Файлов `.rs` | Строк | Ответственность |
|---|---:|---:|---|
| `app` | 875 | 346 596 | бинарь, workbench, editor view/model, terminal view, webviews, platform glue, update |
| `exthost` | 45 | 11 631 | parent-сторона extension host, framing, RPC, MainThread calls без окна, extension management, stores |
| `config` | 19 | 7 883 | реестр/слои настроек, JSONC, URI, edits |
| `files` | 12 | 6 117 | filesystem providers, диск, watcher, кодировки, glob, operations |
| `search` | 9 | 3 421 | ripgrep поиск, query builder |
| `storage` | 5 | 1 325 | SQLite KV (`state.vscdb`), storage.json, profiles |
| `textmate` | 8 | 2 325 | TextMate-грамматики на Oniguruma, токены |
| `treesitter` | 13 | 4 508 | tree-sitter wasm грамматики, parse trees |
| `diff` | 11 | 2 745 | line/char diff |
| `ghostty_vt` | 3 | 1 352 | обёртка libghostty-vt (VT screen) |
| `pixeldiff` | 2 | 204 | сравнение скриншотов для инструментов порта |

### 3.3 GPUI, окна, состояние, события

- **GPUI fork:** `gpui-fast` (Zed fork с Retained Mode), pinned commit `c606fa619ddeed9fb6b2635a9a3ecba31b70f99e`, частично вендорен в `native/vendor/gpui-fast` (исправления фреймворка). Не используют GPUI actions/keymap: перехватывают все клавиши в `Workbench::dispatch_key` и резолвят собственными командами/context keys, как upstream VS Code. Crate `gpui` на crates.io — 0.3.0 (09.12.2026), что подчёркивает нестабильность публичного API и необходимость пина/вендоринга.
- **Одно окно = один `Workbench` entity** (`app/src/workbench.rs`), владеющий всеми моделями окна. Файлы в `app/src/workbench/*.rs` — это `impl Workbench` для частей/фич, без собственного состояния (инвариант: никаких копий состояния). Отдельные entities только для auxiliary windows и кэширующих `PartView`.
- **Модели отделены от вида:** большинство моделей (`editor.rs`, `terminal.rs`, `keybindings.rs`, `explorer.rs`, `scm.rs`) — plain data + функции, часто без импорта GPUI, юнит-тесты быстрые. Вид рисует `render`, изменение — `cx.notify()`; есть частичное обновление (`part_view`), чтобы не перерисовывать всё окно.
- **Команды как единая точка входа:** клавиша/меню/палитра/extension API → `commands.execute_command`; меню — данные (`menus.rs`); context keys и `when`-clauses — свой резолвер.
- **Focus:** `FocusHandle` на focusable части + context keys; accessibility через AccessKit-дерево из GPUI, роли/id/aria-билдеры, live region, screen-reader mode (подробно в `docs/accessibility.md`).

### 3.4 Async, фоновые задачи, процессы

- В Rust-workspace **нет Tokio**: GPUI даёт main executor (`cx.spawn`) и background executor (`cx.background_spawn`), плюс обычные потоки; результат в main-поток возвращается через каналы. `exthost` использует `futures` и `oo7` (async-std feature). Инвариант: GPUI main thread никогда не ждёт другой процесс; I/O/диски/ожидания — в фоне.
- Процессы: Bun extension host на окно (поток `exthost-session`), shell per terminal (два потока pty: read/wait, ConPTY на Windows), ripgrep на поиск, webviews в процессах ОС. Всё, что требует ожидания, уходит с main-потока.
- **IPC Rust ↔ Bun:** Unix socket (named pipe на Windows), формат upstream: `PersistentProtocol` (13-байтный заголовок: type/id/ack) + `rpcProtocol` (requests/replies/errors/cancel, JSON и бинарные буферы). Прокси-ids сгенерированы из upstream (`exthost/src/proxy_ids.rs`, `port/tools/gen-proxy-ids.ts`). Один упорядоченный queue (`HostSync`) — инвариант порядка сообщений; UTF-16 конверсия только на границе.
- **Extension Host:** не переписан. `port/tools/build-exthost` копирует upstream `src/workbench/api/node`, применяет патчи из `port/patches` (в основном Bun-совместимость, UNC guard, inert telemetry) и бандлит в `out-exthost`; запускается на Bun 1.4.5 (Node — контрольный режим `--node`). Host можно перезапустить; state регистраций очищается в `extension_host_restart.rs`.
- **Startup:** main находит user data/app root, читает `product.json`/NLS/скан расширений, стартует GPUI, открывает окно; `Workbench` восстанавливает state и открывает файлы **до** первого кадра; extension host стартует в фоне и не блокирует первый кадр/сеть. Это прямо применимо к MLens: catalog/UI должны рисоваться без ожидания discovery/сети (в MLens уже есть двухфазный connect/discovery — сохранить).

### 3.5 Память, ошибки, тестирование, производительность

- **Память/unsafe:** `#![forbid(unsafe_code)]` в 9 «чистых» крейтах; `unsafe` только в platform glue `app`/`exthost`, каждый блок с `// SAFETY:` и строкой в inventory `docs/memory-safety.md`; clippy `undocumented_unsafe_blocks = deny`, `unsafe_op_in_unsafe_fn = deny`. Это хороший шаблон для Rust-ядра MLens.
- **Ошибки:** `anyhow::Result`/типизированные ошибки; пользовательские ошибки превращаются в notifications; «невозможное» значение паникует в тесте, а не прячется за default.
- **State/persistence:** settings registry/layers (`config`), SQLite `state.vscdb` (`rusqlite` 0.44), `storage.json`, profiles, hot-exit backups, OS secret storage (Keychain/Secret Service/Credential Manager), keybindings defaults генерируются по ОС, user keybindings.json. Для MLens достаточно JSON settings с миграцией схемы; SQLite не обязателен.
- **Тесты и проверка соответствия (главный урок):**
  - ~4 840 `#[test]`/`#[gpui::test]` атрибутов по грубому подсчёту; `cargo test --workspace` в CI (macOS arm64, Linux x64/arm64; Windows workflow запускается вручную/на паузе).
  - `#[gpui::test]` с `TestAppContext`, детерминированным scheduler/fake clock, `simulate_keystrokes`/`simulate_click`, `debug_bounds`, проверка render counts (`part_view/tests.rs`).
  - `port/tools/ledger-check.ts`, `docs-check.ts`, `check-licenses`; ledger — единственный источник статуса (units по upstream-папкам с evidence и открытыми gaps).
  - `ui-pair`/`pixel-check`/`ref-dom`/`a11y-check` против настоящего VS Code; `api-tests`/`extension-tests` — upstream-наборы расширений; `bench`/`bench-check` и `memory-soak` — бюджеты производительности.
  - `docs/performance.md`: бюджеты whole-app и frame-time гейты (typing <16ms p95, scroll <8ms median/p95, terminal typing <16ms), правила hot paths (no I/O на main, работа пропорционально видимому, не аллоцировать на кадр, мерить до/после).
- **Платформенная зрелость RSCode:** macOS — основной, Linux — есть пакет/предпросмотр (webview в X11/WebKitGTK, без self-update, часть ограничений), Windows-тесты/сборки — ручной workflow, хотя README заявляет сборки для трёх ОС. Это показывает реальную стоимость кроссплатформенного GPUI: platform glue (NSAlert/NSOpenPanel, GTK/XDG portal, Win32/COM), webviews, pty/ConPTY, подпись/обновления сильно различаются.
- **Упаковка:** релизный бинарь ~70 MB (fat LTO, stripped 59.5 MB по notes), рядом bun, `out-exthost`, `product.json`, extensions, `node_modules`; Mac: подпись/нотаризация/update helper с повторной проверкой подписи; Windows/Linux — свои скрипты; CI проверяет ledger/docs/licenses/SAFETY.

---

## 4. Architecture Comparison

| Область | MLens сейчас | RSCode | Возможный Rust-аналог для MLens |
|---|---|---|---|
| Desktop runtime | Electron 45 + Chromium/Node, один main + renderer | Один нативный Rust-процесс на окно, GPUI; Bun только для extension host | GPUI-приложение (только UI); Rust-процесс ядра; native menus/dialogs; без Node |
| UI framework | React 19 + Tailwind v4 + CSS tokens | GPUI (gpui-fast fork) + собственные widgets/parts | GPUI + собственный design system; либо оставить React (гибрид) |
| Backend | TypeScript main: `@kubernetes/client-node`, node http/https, ws, node-pty | Rust; для MLens аналог — Rust-ядро | Tokio + `kube-rs`/raw REST + ws + `portable-pty` + `rustls` |
| Async | Node event loop, `AbortController`, promises; JS single thread для main-логики; воркеры Monaco | GPUI executor + background_spawn + threads, channels; `futures` | Tokio runtime для сети/потоков; мост в UI executor через каналы; UI не блокируется I/O |
| Kubernetes API | `@kubernetes/client-node` + собственный `kubeRequest` | Не применимо | `kube-rs` (`kube-client` features `ws`, `rustls-tls`, `proxy`/`socks5`, `oauth`/`oidc`) + raw discovery; `k8s-openapi` для типизированных core-объектов/при желании |
| State management | Zustand stores (`catalog-store`, `session-store`) + React selectors; per-cluster sessions | Один `Workbench` entity на окно + plain-data models + render/notify; settings layers + SQLite storage | Один `AppState`/`Workspace` с per-cluster `ClusterSession` в Rust (Arc/RwLock или actored message loop); сериализуемые снимки для UI; никаких дублирующих копий |
| IPC | Electron ipcMain/ipcRenderer, typed allow-list 85 каналов | Unix socket/named pipe Bun ↔ Rust, PersistentProtocol + RPC; внутри Rust — прямые вызовы | Фаза 1: N-API addon или local stdio/JSON-RPC для текущего renderer; фаза 2 (GPUI): прямые вызовы, IPC не нужен; контракт версионировать |
| Terminal | xterm.js + node-pty | PTY + libghostty-vt + собственный view, xterm-совместимые key/mouse encodings | `portable-pty`/нативный PTY + `ghostty_vt`/`alacritty_terminal` + свой view (или оставить xterm в гибриде) |
| Logs streaming | HTTP stream + main decode + IPC chunks + React virtualized viewer (20k) | Встроенный Output/terminal logs как часть workbench (GPUI virtualized list) | Tokio stream → bounded channel → UI model (ring 20k) с виртуализированным списком; парсинг/поиск в Rust или UI |
| YAML editor | Monaco + собственный YAML IntelliSense/outline/diff/progressive diff | Собственный Rust-редактор (модель/вид), tree-sitter/TextMate, diff crate; Monaco не используется | Свой или адаптированный редактор (очень дорого), либо временно embed Monaco/WebView (компромисс); PoC обязателен |
| Storage | `settings.json` 0600, themes YAML/JSON, no DB; localStorage для мелочей | SQLite `state.vscdb` + storage.json + файлы настроек | Оставить JSON settings (совместимость!), опционально SQLite для UI-кэшей/history; миграция схемы настроек |
| Packaging | electron-builder: macOS DMG/ZIP, Windows NSIS, Linux AppImage/deb; node-pty prebuilds; Chromium/Node внутри | Cargo build + bun/exthost/extensions; macOS sign/notarize/update helper; Linux archive/AppImage; Windows setup/zip; CI с ledger/docs/licenses | Rust workspace + per-OS bundling (DMG/NSIS/AppImage), подпись/нотаризация/обновление; без Node/Chromium; если гибрид с Electron — существующая схема |

---

## 5. Rust Ecosystem Evaluation

Проверено по crates.io/исходникам на 15.12.2026; версии — ориентир, фиксировать в Cargo.lock.

### 5.1 Desktop UI

| Фреймворк | Производительность | Зрелость | Кроссплатформенность | Кастомизация | Сложность разработки | Экосистема | Accessibility | Таблицы/сложный UI | Редактор/терминал | Стабильность API |
|---|---|---|---|---|---|---|---|---|---|---|
| **GPUI** (`gpui` 0.3.0, Zed; RSCode — `gpui-fast` fork) | GPU-рендер, retained mode у RSCode; отличный потенциал для IDE | Средняя-низкая как библиотека (молодой API, fork/пины), но доказан Zed и RSCode на огромном объёме | macOS/Linux/Windows, но много platform glue, Linux-нюансы (X11/GTK), Windows-тесты RSCode ручные | Полная (свой рендер/стили, но всё рисуешь сам) | Высокая: widgets, text input/IME, accessibility, DnD, таблицы с нуля | Молодая; компонентные библиотеки ограничены | Через AccessKit; нужно явно задавать роли/id/aria и проверять; RSCode пишет свои a11y слои | Таблицы/деревья нужно строить на виртуализации вручную | Готового Monaco/xterm нет; RSCode пишет редактор и терминал (libghostty-vt) | Низкая как публичный API, RSCode пинит коммит и вендорит fork |
| **Tauri 2** (`tauri` 2.13.1 stable; 3.0 alpha) | WebView-рендер = Chromium/WebKit/WebView2; Rust-хост лёгкий, но UI-стек браузерный; меньше памяти, чем у Electron (без Chromium-бандла на macOS/Windows), но не нативный рендер | Высокая зрелость 2.x, большое сообщество | macOS (WKWebView), Windows (WebView2), Linux (WebKitGTK; зависимость от системных пакетов) | Полная для web-UI; Rust-команды/плагины | Средняя: можно переиспользовать React/CSS/Monaco/xterm | Сильная | Наследуется от WebView (обычно хорошо, но различается между движками) | Web-таблицы/виртуализация сохраняются | Monaco/xterm сохраняются | Высокая стабильность 2.x |
| **egui** | Immediate mode, быстрый, но перерисовка/аллокации требуют дисциплины | Зрелый, много примеров | Хорошая (wgpu/glow) | Средняя-высокая; стилизация ограниченнее | Ниже для инструментов, выше для сложных IDE-паттернов | Большая | Ограниченная/базовая | Таблицы есть, но сложные IDE-таблицы/редактор придётся строить | Есть code editor widgets сообщества, качество разное | Средняя |
| **iced** | Retained/Elm-style, GPU; хорошая | Средняя | Хорошая (wgpu) | Средняя | Средняя; больше архитектурных церемоний | Средняя | Ограниченная | Списки/таблицы требуют кастома | Готового Monaco-класса нет | Средняя |
| **Slint** | Лёгкий, декларативный DSL, embedded/desktop | Средняя-высокая для embedded/desktop | Хорошая | Средняя (DSL ограничивает) | Средняя | Средняя | Есть | Сложные таблицы/IDE виджеты ограничены | Нет | Средняя |

**Вывод по UI:** если цель — по-настоящему нативный IDE-класс, **GPUI — наиболее убедительный кандидат** (Zed + RSCode как доказательство), но это самый дорогой путь. **Tauri 2** — рациональный компромисс, если нужно «Rust-хост + сохранить React/Monaco/xterm», но это не замена UI-стека и не решит проблему поколения UI с нуля. egui/iced/Slint нельзя рекомендовать для полного переноса такого сложного UI без отдельного крупного PoC; они годятся для утилит/внутренних инструментов.

### 5.2 Kubernetes

- **`kube` / `kube-client` 5.3.0** (05.12.2026): фичи `client`, `config`, `runtime`, `ws`, `rustls-tls`/`openssl-tls`, `proxy`, `socks5`, `http-proxy`, `oauth`, `oidc`, `gzip`. В `kube-client/src/config/file_config.rs` есть `ExecConfig` (command/args/env/apiVersion/interactiveMode/provideClusterInfo/cluster extension), то есть exec-плагины поддерживаются на уровне конфига. **Но** нужно в PoC проверить: поведение `interactiveMode: IfAvailable` и инъекция `KUBERNETES_EXEC_INFO` (`interactive:false`), сериализацию конкурентных refresh (токен-кэш), таймауты/убийство зависших плагинов, работу kubeconfig с несколькими auth-info, относительным путём команды и PATH, а также совместимость с oidc-login/aws/gke-gcloud. В MLens это уже исправлено вручную в `http.ts::patchExecAuth` и очереди `authQueue` — переносить нужно как контракт, а не «довериться библиотеке».
- **`k8s-openapi` 0.29.0** (Kubernetes v1_33…v1_37): удобен для типизированных core/apps/batch объектов, но MLens работает discovery-driven с произвольными CRD и raw JSON. Рекомендуется гибрид: `serde_json::Value`/свои лёгкие типы для динамики и при необходимости `k8s-openapi` для ограниченного набора core-типов при разборе. Не тащить 500k строк API-модулей ради того, что и так делается через discovery.
- **Watch/relist:** `kube-runtime::watcher` умеет автоматические relist/переподключения (README), но семантика MLens (один watch на scope, 410 → re-list, backoff cap 30s, BOOKMARK не пробрасывается в UI, батчинг 150 мс, несколько namespace scopes с merge) должна быть реализована явно и покрыта тестами. Не полагаться на «библиотека сама сделает».
- **Exec/attach/port-forward:** нужен feature `ws`; протоколы `v4.channel.k8s.io` (каналы, resize-фреймы, exit-status `details.causes[reason=ExitCode]`, 2-байтный port handshake) придётся реализовать/проверить поверх WebSocket-клиента (`tokio-tungstenite`/`kube-client` ws). Это средняя по сложности, но хорошо специфицированная работа; текущий TS-код (`exec-status.ts`, `port-forwards.ts`) — готовый эталон поведения.
- **HTTP/TLS/Proxy:** `reqwest`/`kube-client` + `rustls`; proxy manual HTTP/SOCKS5 supported в `kube` features, но системный PAC в MLens решается через Electron `resolveProxy`. В нативном приложении нужен platform-specific PAC resolver (macOS CFNetwork/SystemConfiguration, Windows WinHTTP/WPAD, Linux libproxy/environment) или явный отказ от system PAC в первой версии с честным сообщением. Это отдельный риск.
- **Streams/async:** Tokio — естественный выбор для ядра (HTTP, watch, WebSocket, каналы, таймеры). Важно: GPUI имеет собственный executor; не блокировать UI-поток, общаться через `tokio::sync::mpsc`/`oneshot` и `cx.spawn` (как RSCode с обычными каналами из фоновых потоков).
- **Pod files/Helm:** `tar` + `flate2` + `base64` + `serde_json`/`serde_yaml` покрывают 100%; shell POSIX-скрипты остаются теми же, аргументы передаются позиционно (без интерполяции команд).
- **PTY/терминал:** `portable-pty` 0.9.0 (2025) кроссплатформенный (Unix PTY, ConPTY на Windows), либо нативные обвязки как в RSCode. Для экрана терминала: `libghostty-vt` (как RSCode; требует Zig/сборочную цепочку) или `alacritty_terminal` (Rust-native; RSCode мигрировал с него на ghostty ради производительности/совместимости). Для MLens на первом этапе можно сохранить xterm.js (гибрид) и не трогать терминал до фазы UI.

### 5.3 Дополнительные компоненты

| Потребность | Кандидаты | Оценка для MLens |
|---|---|---|
| YAML/JSON editor | Свой редактор на GPUI (как RSCode), либо Monaco в WebView/Electron | Свой — месяцы работы; Monaco — проверенный путь, сохраняет diff/IntelliSense/outline/прогрессивный diff |
| JSON/YAML parsing | `serde`, `serde_json`, `serde_yaml`/`serde_yml`, `yaml-rust2` | Хорошо; multi-doc и сохранение форматирования для diff — аккуратно, есть проверенные Rust-крейты, но тесты нужны |
| Terminal emulator | `libghostty-vt` (через ghostty_vt-обёртки), `alacritty_terminal`, `vt100` | ghostty/alacritty пригодны; VT100 недостаточен для интерактива |
| Code editor | Готового drop-in нет; RSCode `app/src/editor*` (Apache-2.0, но связан с Workbench/upstream) | Копировать куски нельзя без адаптации и лицензионного/архитектурного анализа; свой редактор — отдельный крупный проект |
| Search | `regex`, `memchr`, `aho-corasick`, `fuzzy-matcher`/свой fuzzy | Чистые функции MLens (`resource-search.ts`, `fuzzy.ts`, `format.ts`) легко переносятся |
| SQLite | `rusqlite` 0.44.0 (bundled на Windows) | Не обязателен: JSON settings достаточно; полезен для кэшей/истории при желании |
| HTTP/WebSocket | `reqwest`, `hyper`, `tokio-tungstenite`, `rustls`, `tokio` | Отлично; для kube — `kube-client` |
| gRPC | `tonic` | MLens не нужен (Kubernetes REST/WebSocket) |
| Notifications/диалоги | GPUI/OS APIs, `rfd` (если не GPUI) | Нужны нативные open/save/message dialogs; на GPUI придётся писать platform glue (RSCode так и делает) |
| Logging/tracing | `tracing`, `tracing-subscriber`, `anyhow`/`thiserror` | Улучшение по сравнению с текущими `console.*`; заложить в Rust-ядро с самого начала |
| Plugin system | Extism/wasmtime? | MLens не имеет плагинов; не добавлять ради rewrite |
| Иконки/шрифты | SVG/шрифты как ресурсы; lucide-иконки можно взять data/SVG (ISC) | Лицензии проверить; DM Sans/Mono OFL уже в репо |

---

## 6. Kubernetes Integration Feasibility

**Вердикт: полностью реализуемо на Rust.** Ниже — по возможностям и степени риска.

| Возможность MLens | Реализуемость в Rust | Подход | Риск / что проверить в PoC |
|---|---|---|---|
| Kubeconfig catalog/contexts/import/sync | Высокая | `kube::config::KubeConfig` или свой парсер + `serde_yaml`; fs watcher `notify`; `ClusterId = path::context`; 0600 через `std::os::unix::fs::PermissionsExt`/Windows ACL; те же файлы/формат | Низкий. Требуется побайтовая/семантическая совместимость с текущим `settings.json` (`kubeconfigPaths`, `kubeconfigSyncPaths`, `kubeconfigSyncManaged`) |
| Auth: token/basic/client cert/exec plugin | Высокая, но чувствительная | `kube` config auth; exec plugin: свой менеджер процессов (PATH env, `KUBERNETES_EXEC_INFO`, очередь, таймаут, kill) | **Средний-высокий.** Проверить kube-rs ExecAuth: interactiveMode, кэш токена, конкурентные вызовы, EKS/GKE/AKS/oidc-login, PATH augmented как в `src/main/path.ts`; не допускать параллельных refresh-плагинов |
| TLS/insecure/SNI/CA/proxy | Высокая | rustls + native roots, reqwest proxy; per-cluster overrides | Средний: system PAC отсутствует в kube-rs; либо platform resolver, либо явное ограничение в первой фазе |
| Discovery / CRDs / printer columns | Высокая | raw `/api`, `/apis`, CRD list, two-phase base/full, JSONPath для printer columns, categories/iscr | Низкий-средний; повторить epoch/abort и кэш 5 минут |
| REST governor | Высокая | tower/очередь per-server: token bucket, semaphore 8, FIFO, 429 Retry-After, метрики в perfStats | Низкий |
| List/pagination/multi-ns/counts/nodePodCounts/bounded payload | Высокая | те же лимиты/семантика; `serde_json` обход строк >4 KiB; strip managedFields; bounded concurrency | Низкий-средний; тесты на большие списки и память |
| Watch/reconnect/bookmarks/410/batching | Высокая | `kube-runtime` watcher или свой цикл на `reqwest` stream; state machine как `resource-watcher.ts`; батчи 150 мс; liveWatch toggle | Средний: точное поведение resourceVersion/410/таймауты/ошибки; тесты с реальным API |
| Logs | Высокая | HTTP stream (`GET /pods/{name}/log` через kube-client `Api::logs`/raw), abort, UTF-8 decoder, follow/previous/tail/since/timestamps | Низкий-средний |
| Exec/attach/debug pod | Высокая | `kube-client` ws feature + собственные кадры v4, resize, tty, argv, status parsing; ephemeralcontainers PUT + poll | Средний-высокий: протокол и кодировки; тесты на реальном minikube |
| Port forwarding | Высокая | tokio TCP listener + WS туннели, 2-байтный handshake, service target re-resolve (EndpointSlice/selector) | Средний-высокий: бинарные кадры, rolling updates, отмена |
| Pod files | Высокая | exec tty=false, POSIX-скрипты, base64, tar/gzip (`tar`, `flate2`), atomic temp→target, cancel, preview limits | Средний: binary safety, лимиты, права/окружение контейнера |
| Mutations/apply/YAML | Высокая | raw REST POST/PUT/PATCH/DELETE; multi-doc YAML через `serde_yaml`/свой document splitter; dryRun; merge metadata | Средний: сохранение форматирования/порядка, List flatten, resourceVersion, force finalize |
| Events | Высокая | list по involvedObject.uid с пагинацией; fold v1 + events.k8s.io/v1 | Низкий-средний |
| Metrics + history | Высокая | list metrics.k8s.io, ring buffers 120×30s, idle stop, namespace fallback; финансовые формулы CPU/memory quantity | Низкий-средний (нужны unit-тесты quantity-парсеров) |
| RBAC/policy | Высокая | POST SelfSubjectRulesReview/SelfSubjectAccessReview; list roles/bindings/reports | Средний (много логики в `rbac.ts`, `policy.ts`, но она чистая) |
| Helm secrets/rollback/CLI upgrade | Высокая | base64+gzip JSON, secret create, multi-doc apply; child process `helm` с context kubeconfig | Средний; CLI остаётся внешним и опциональным |
| Local terminals | Высокая | `portable-pty`, shell resolution, env, context-pinned kubeconfig 0600, cleanup temp | Низкий-средний (ConPTY/Unix отличия) |
| Settings/themes/path/sync | Высокая | `serde` + валидация; `notify` для sync/темы; PATH augmentation; те же ключи и файлы | Низкий; главное — не сломать существующие настройки пользователей |

**Критично:** переносить нужно не только успешные пути, но и «контракт честности» MLens: отсутствие metrics-server → `–`/«not installed»; 403/404 → явные состояния; kubeconfig никогда не переписывается; payload bounds; credentials не покидают ядро. В Rust-ядре эти инварианты должны быть типами/тестами, а не соглашениями.

---

## 7. UI Framework Comparison (применительно к MLens)

| Критерий | GPUI (+ свой design system) | Tauri 2 + React | Electron + React (текущее) | egui/iced/Slint |
|---|---|---|---|---|
| Производительность | Потенциально лучшая (GPU, нет DOM/GC/Chromium); но зависит от дисциплины виртуализации/retained mode | Близко к Electron по renderer; меньше памяти за счёт системного WebView; старт быстрее | Привычная; Chromium+Node ~сотни MB; оптимизировано в MLens (virtualization, batching, bounded payloads) | Высокая для простых экранов, сложные IDE-виджеты делать тяжело |
| Масштаб MLens UI | 1–4 панели, таблицы 5–50k строк, виртуализированные логи 20k, терминал, Monaco-замена, 115 настроек, 33 темы, DnD, тултипы, command palette, графики, Map — всё писать под GPUI | Почти весь UI и темы переиспользуются; меняется в основном shell/host и IPC | Уже работает; риск только в поддержке Electron/размере | Очень высокий риск/затраты на кастомные виджеты |
| Monaco/xterm | Нет готовых; RSCode пишет редактор сам (месяцы). Возможен временный WebView-компромисс, но ломает «чистый native» | Сохраняются как есть (если webview справляется с worker/шрифтами) | Сохраняются | Нет |
| Accessibility | AccessKit есть, но нужно строить дерево ролей/id/aria вручную (RSCode делает это и проверяет отдельно) | Наследуется от WebView (различия движков) | Зрелая, уже есть aria/focus/tooltips | Нужно проверять по каждому фреймворку |
| Кроссплатформенность | Работает, но platform glue объёмный (macOS AppKit, Windows Win32/COM, Linux GTK/X11/Wayland); у RSCode Windows/Linux догоняют macOS | WKWebView/WebView2/WebKitGTK; Linux требует системных пакетов | Chromium одинаков везде (самый предсказуемый UI) | Свой рендер, но меньше нативных API |
| Стабильность API/стоимость поддержки | GPUI 0.3, форки/пины, много кастомного кода; высокая стоимость поддержки | Tauri 2 стабилен, JS-экосистема жива | Electron 45 + web-стек, но известные ограничения памяти/размера | Зависит от фреймворка |
| Совместимость с текущими темами/токенами | Токены можно перенести как данные, но CSS-каскад/Tailwind переписываются | 100% CSS/Tailwind/темы | 100% | Только ручной перенос |
| Рекомендация | Только после PoC; основной кандидат для «полностью нативно» | Реалистичный компромисс, если Electron мешает | Оставить на время миграции ядра | Не для полного MLens |

---

## 8. Module-by-Module Migration Matrix

Формат стратегии: **A** Full Rust Rewrite · **B** Rust Core + Existing UI · **C** Rust UI + Existing Services · **D** Hybrid · **E** Keep Existing.  
Трудозатраты — грубая оценка в **человеко-неделях (pw)** для инженера, знакомого с Rust и предметной областью; включают тесты, но не включают менеджмент/ревью. Диапазоны широкие намеренно.

| # | Модуль (пути) | Текущая реализация | Предлагаемая | Причина миграции | Переиспользование | Сложность | Риски | Оценка (pw) | Зависимости |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | Shared-контракт (`shared/types.ts`, `ipc.ts`) | TS-типы + 85 каналов | Rust-типы (`serde`) + JSON-схема/версия контракта; при N-API — генерация TS-типов | Один источник истины, безопасная сериализация | Схема полей, имена каналов как спецификация | Низкая | Рассинхрон версий протокола | 1–2 | — |
| 2 | Settings store + sanitize (`main/settings/*`) | JSON 0600, 115 полей, defaults/sanitize | Rust `SettingsStore` (serde + ручная валидация/миграции), те же ключи и файл | Надёжность, тестируемость, совместимость | Все defaults/правила из `store.ts`/`sanitize.ts` | Низкая | Потеря пользовательских настроек/несовместимость | 2–3 | 1 |
| 3 | Theme store/parser (`main/theme/*`) | YAML/JSON, schema, watcher | Rust парсер/валидатор + `notify`, те же файлы/ошибки | Единый бэкенд, меньше Node | Schema/правила | Низкая-средняя | Разные сообщения об ошибках | 1–2 | 2 |
| 4 | Path/temp/proxy helpers (`main/path.ts`, `temp-files.ts`, `proxy.ts`) | PATH augmentation, temp cleanup, PAC via Electron | Rust PATH/log-in-sher эквивалент, temp guard, PAC per-OS (или ограничение) | Изоляция платформенной логики; ядро без Electron | Тесты/правила `path.ts` | Средняя | PAC/system proxy, Windows PATH, cleanup | 2–3 | 1 |
| 5 | Kubeconfig catalog/sync (`kubeconfig*.ts`) | fs parsing, sync watcher, terminal kubeconfig | Rust `KubeconfigManager` + `notify`; те же форматы/пути | Скорость/надёжность, тесты без Electron | ID-схема, правила sync | Средняя | Секреты/0600, sync-удаление только своих | 3–4 | 1,2,4 |
| 6 | Kubernetes HTTP/auth/governor (`http.ts`, `request-governor.ts`) | client-node RequestContext, patched ExecAuth, agents, governor | Rust client: TLS/rustls, auth providers (token/cert/basic/exec), own exec queue, governor, keep-alive, retries | Главный выигрыш: производительность/контроль, меньше Node-зависимостей | Семантика/governor/тесты из `http.test.ts` | Высокая | Exec-auth совместимость, прокси, TLS, таймауты | 5–8 | 4,5 |
| 7 | Discovery/catalog (`discovery*.ts`, `session.ts`) | 2-phase discovery, CRD, printer columns | Rust discovery + cache + epoch/abort + catalog | Скорость больших кластеров, тесты headless | Правила категорий/колонок | Средняя | CRD edge cases, stale results | 3–5 | 6 |
| 8 | ClusterManager operations (`cluster-manager.ts`) | connect/health/namespaces/lists/get/counts/mutations/pod ops | Rust `ClusterManager` + per-cluster session; сохранить все лимиты/ошибки | Централизация логики, typed errors | Тесты E2E cluster spec как эталон | Средняя-высокая | 30+ операций, тонкие различия | 6–9 | 6,7,9–17 |
| 9 | Resource watcher (`resource-watcher.ts`) | reconnect/bookmark/410/backoff, batching | Rust watch loop + токио-стримы + батчи | Надёжность, меньше нагрузка на renderer/IPC | State machine и константы | Средняя | 410/ошибки/несколько scope | 3–4 | 6,7 |
| 10 | Logs (`log-streams.ts`) | HTTP stream, abort, decoder | Rust stream + bounded channel + cancel | Эффективность, backpressure | Формат payloads/константы | Средняя | UTF-8 разрывы, отмена | 2–3 | 6 |
| 11 | Exec/attach (`exec-sessions.ts`, `exec-status.ts`) | K8s WS, resize, exit status | Rust WS exec/attach + v4-кадры + resize | Контроль протокола, меньше Node | Эталон поведения/тесты | Средняя-высокая | Терминальный протокол | 3–5 | 6 |
| 12 | Pod files (`pod-files*.ts`) | exec non-tty, POSIX scripts, tar/gzip, temp save | Rust exec + tar/flate2 + atomic replace + cancel | Binary safety, память | Скрипты/лимиты/тесты | Средняя | Distroless, большие файлы, cancel | 3–4 | 11 |
| 13 | Port forwarding (`port-forwards.ts`) | TCP listener + K8s WS, handshake, service re-resolve | Rust tokio TCP+WS, тот же протокол | Контроль сокетов, тестируемость | Алгоритм service target | Средняя-высокая | Бинарные кадры, отмена, порты | 3–5 | 6 |
| 14 | Metrics history (`metrics-history.ts`) | ring buffers, list every 30s | Rust ring buffers + Tokio interval + idle stop | Память/CPU, тесты | Константы/формулы | Низкая-средняя | Расчёт количеств, RBAC fallback | 2–3 | 6 |
| 15 | RBAC/policy (`rbac.ts`, `policy.ts`) | reviews, role/binding lookup, reports | Rust raw REST + кэш 10s | Чистые данные/тесты | Логика из TS/unit-тестов | Средняя | Пейджинг/ошибки прав | 2–4 | 6 |
| 16 | Helm (`helm.ts`, `helm-cli.ts`) | secrets decode, rollback, CLI upgrade | Rust decode/rollback + child process optional helm | Единый backend | Формат/ограничения | Средняя | gzip/base64, CLI env | 2–4 | 6,8 |
| 17 | Local terminal backend (`pty-manager.ts`) | node-pty spawn/env/resize | Rust `portable-pty` + shell resolution/env | Убрать node-pty (или оставить в гибриде) | Поведение/константы | Низкая-средняя | Windows ConPTY, cleanup | 2–3 | 4 |
| 18 | IPC-адаптер для текущего UI (`main/ipc/register.ts`, preload) | Electron handlers/events | Фаза 1: N-API addon (или stdio JSON-RPC) с тем же `MlensApi`; фаза 2: прямой вызов | Постепенная миграция без остановки UI | Полный контракт `shared/ipc.ts` | Средняя | Streaming/backpressure, упаковка addon | 1–3 (адаптер) + 3–5 (мост событий) | 1–17 |
| 19 | Design tokens/themes (`styles/*`, `theme/*`) | CSS tokens, 33 темы, Tailwind | GPUI: темы как данные (Rust) + свой style engine; гибрид: оставить CSS | Нужно только при смене UI | Значения токенов/палитр переносимы | Средняя | Пиксель-в-пиксель паритет, пользовательские темы | 4–7 (GPUI) | — |
| 20 | Shell (AppShell/TopBar/ClusterTabs/Hotbar/StatusBar/CommandPalette) | React + CSS, DnD, меню, окно | GPUI виджеты/панели, команды/клавиши/фокус; или оставить React | Нативный UI/память | Визуальные правила `DESIGN_SPEC`/`docs/ui/*` | Высокая | DnD, меню, окна, a11y, темы | 8–12 | 19,44 |
| 21 | Resource browser/table | Virtualized React table, фильтры/поиск/сортировка/колонки/выделение | GPUI virtualized table + модели поиска/сортировки (можно портировать чистые lib на Rust) | Главный UX/производительность | Алгоритмы из `lib/*`, `ResourceTable` | Очень высокая | Виртуализация, колонки, bulk UX, клавиатура | 10–16 | 20 |
| 22 | Resource details/overviews | 47 файлов React, Monaco, графики, Map SVG | GPUI табы/секции; графики/Map на GPUI canvas; редактор — отдельно | Основной объём UI | Диспетчеры/данные | Очень высокая | Паритет 11+ overview, Monaco, progressive diff | 18–28 | 20,23,24 |
| 23 | YAML editor/diff | Monaco + IntelliSense/outline/diff | Свой Rust-редактор или временный WebView/Monaco; diff crate | Риск №1 полного rewrite | `monaco.ts`, `yaml-*` как спецификация | Очень высокая | IME, undo/redo, folding, find/replace, diff, производительность на больших манифестах | 12–20 | 19,20 |
| 24 | Logs viewer | Virtualized React, парсинг, поиск, structured UI | GPUI virtualized list + Rust/GPUI парсер/поиск | Большие потоки/память | `log-buffer`, `log-format`, `log-level`, `log-palette` | Высокая | 20k строк, regex, ANSI, structured tree, copy/download | 6–9 | 20 |
| 25 | Terminal UI | xterm.js + addons | libghostty-vt/alacritty_terminal + свой view | Нативный терминал | `TerminalView` как эталон UX; palette data | Высокая | Клавиатуры, IME, selection, search, copy/paste, resize | 6–10 | 17,19,20 |
| 26 | Editor area/tabs/dock | React panes/tabs/dock | GPUI panes/tabs/dock/split/DnD | Shell-навигация | `session-store` модель | Высокая | 1–4 панели, история, tray, drag between panes | 6–10 | 20 |
| 27 | Catalog/sidebar/navigation/overview | React (1487/1626/708 строк) | GPUI components + Rust-модель counts/catalog | Нативный UI | `lib/catalog.ts`, `ResourceSidebar` логика | Высокая | Деревья, DnD, счётчики, кастомные колонки | 7–11 | 20,21 |
| 28 | Settings UI | 2472 строки, 115 полей, много контролов | GPUI forms/dialogs, или оставить React | Только при смене UI | Схема настроек | Высокая | Много форм, accessibility, валидация | 6–10 | 2,20 |
| 29 | Resource libs: status/columns/search/format/events/yaml parsing/helm shaping | 56 файлов / 10 662 строки TS | Постепенно на Rust (чистые функции) + unit-тесты; потребители — Rust core/UI или TS | Убрать дублирование/сделать ядро источником истины | 361 unit-тест — готовая спецификация | Средняя | Большой объём, edge cases (статусы, quantity, сортировка) | 8–12 | 1 |
| 30 | Accessibility/keyboard/IME/theme parity | React/CSS a11y, shortcuts, aria/tooltips | GPUI AccessKit roles, command/keybinding resolver, IME, focus restoration, reduced motion/high contrast | Требование продукта | `lib/shortcuts.ts`, docs/ui | Высокая | Самое частое место регрессий в native rewrite | 8–12 | 20 |
| 31 | Testing/benchmark harness | Vitest + Playwright Electron + fake kube/smoke | Rust unit/integration (`cargo test`), CLI/kube tests; UI-драйвер для GPUI (по образцу RSCode) + pixel/behavior snapshots | Без этого rewrite неуправляем | Существующие тесты как golden-контракт | Средняя-высокая | UI-автоматизация в native сложнее Playwright | 6–10 | все |
| 32 | Packaging/signing/updates | electron-builder, prebuilds, CI | Cargo-пакеты + per-OS installer/notarization/update; гибрид: Electron-упаковка + addon | Только при переходе shell | Скрипты и подпись-требования | Средняя-высокая | Кроссплатформенность, нотаризация, CI | 5–8 | 18,20 |

**Суммарная грубая оценка:**

- **Rust-ядро (строки 1–18):** ~50–82 pw (≈ 1–1.5 года одного инженера без учёта UI; для 2–3 инженеров — 5–8 месяцев; при жёсткой приоритизации и упрощении первого релиза — быстрее).
- **Полный нативный UI (строки 19–32, без уже сделанного ядра):** ~100–155 pw — это и есть настоящая стоимость «как RSCode». Итого полный нативный rewrite: **~150–235 pw** (порядок: 1.5–3 года один инженер; 2–3 сильных инженера — ~9–18 месяцев; агентный swarm в стиле RSCode может сжать календарь, но потребует бюджета/инфраструктуры и даёт неопределённость).
- **Гибрид B (Rust-ядро + сохранённый UI):** ~50–82 pw до полного паритета ядра; уже через ~8–14 pw можно получить работающий вертикальный срез (kubeconfig + connect + list/watch + settings) за флагом/через N-API.

Это оценки, а не обещания; их нужно уточнить после PoC (особенно строки 6, 8, 11, 13, 23).

---

## 9. Performance Expectations

**Нельзя утверждать, что Rust автоматически ускорит MLens.** RSCode-бенчмарк (окно 0.57 с / ready 2.3 с / peak footprint ~223 MiB против VS Code 1203 MiB; 22 408 файлов) измеряет другой продукт и другой сценарий. Для MLens нужно разделять:

### 9.1 Теоретические преимущества Rust
- Нет Chromium/Node runtime в основном процессе и (при GPUI) в UI: меньше базовый RSS/footprint, нет GC-пауз JavaScript, меньше накладных расходов на IPC-сериализацию/копирование JSON.
- Компактные структуры данных/арены, предсказуемая память; Tokio-сеть без single-threaded event loop узкого места; безопасная многопоточность.
- Более быстрый парсинг/сериализация больших Kubernetes JSON/YAML, меньшие аллокации при фильтрации/сортировке/рендеринге (при правильной реализации).

### 9.2 Возможные архитектурные преимущества
- Убрать копии Kubernetes-объектов между main/renderer (N-API/GPUI in-process) → меньше CPU/памяти на больших списках/watch-штормах.
- Bounded каналы/backpressure для логов и watch-событий вместо очередей IPC; streaming-декодирование и обработка без лишних аллокаций.
- Единые модели для list/reconcile/filter/sort/search, меньше повторных проходов; мемоизация/инкрементальные обновления.
- Более строгий контроль горячих путей (как `docs/performance.md` RSCode): работа пропорционально видимому, никакого I/O в render, отсутствие аллокаций на кадр.

### 9.3 Что можно измерить (и что нужно измерить до/после)
- Startup: time-to-window, time-to-catalog-usable, time-to-first-cluster-connected, ready (CPU settled), quit.
- Memory: peak RSS/footprint, RSS в idle, после 30/60 минут, при 4 открытых кластерах, с открытыми большими списками/логами/терминалом; утечки/рост (soak).
- CPU: idle, при открытой таблице, при потоке watch-событий, при логах/терминале; время до готовности.
- Rendering: время кадра/скролла таблицы 5–50k строк, ввод в поиск (пер-keystroke), переключение табов/кластеров, открытие details, прокрутка логов 20k, рендер терминала.
- Kubernetes: latency connect/discovery, время list 5k объектов, обработка watch-шторма (например 500–5000 событий), стоимость counts, нагрузка при 4 кластерах; CPU/RAM main-процесса и суммарно.
- Logs throughput: строк/сек, задержка от появления строки до отрисовки, поиск/фильтр на 20k, память.
- Terminal: throughput/echo latency, IME/ввод, resize.

### 9.4 Что невозможно гарантировать без прототипа
- Реальный отыгрыш по памяти/старту у MLens (зависит от количества кластеров, размеров CRD, шрифтов, тем, Monaco/xterm в гибриде).
- Что GPUI-таблица/редактор/логи будут быстрее React-реализации: наивный GPUI-рендер может проиграть, если перерисовывать всё или делать лишние аллокации.
- Совместимость/производительность exec-auth, PAC, watch-протоколов, терминала на всех ОС.
- Что перенос UI окупится: основной выигрыш в памяти/старте может быть достигнут уже гибридом (Rust-ядро + меньше IPC), без переписывания UI.

### 9.5 План benchmark-тестирования (одинаковое железо, одинаковые сценарии)
1. **Зафиксировать baseline:** коммит/тег текущего Electron-билда (сначала закоммитить/зафиксировать 5 незакоммиченных файлов или сделать отдельный worktree-снимок), собрать production (`pnpm build`, packaged app), одинаковый `--user-data-dir`, чистый профиль, одинаковый kubeconfig.
2. **Окружение:** один Mac (ARM64) как основной, Linux x64 и Windows x64 — отдельные прогоны; фиксировать load average, питание, фоновые процессы; warm/cold cache отдельно; повторить ≥5 раз, медиана+p95.
3. **Кластер-фикстуры:** реальный minikube/kind с `tests/fixtures/p0.yaml` + `vstask-crd` + Helm chart; отдельный «большой» кластер: тысячи Pods/ConfigMaps/CRD-объектов, Deployment с 1000+ Pods, шумный лог-под, долгоживущий exec-под, metrics-server (и прогон без него). Без моков в продукте — фикстуры реальные Kubernetes-объекты.
4. **Сценарии:** S1 холодный старт до каталога; S2 connect (version/discovery) + open Pods; S3 list 5k/20k + scroll + search typing + sort/filter + loadAll; S4 watch-шторм (rollout/массовое создание/удаление); S5 details/YAML open + diff большого манифеста; S6 logs 10k–100k строк с follow/поиском/структурированным разбором; S7 terminal throughput; S8 4 кластера одновременно + переключения; S9 60-минутный soak с периодическими действиями; S10 quit.
5. **Инструменты:** снаружи — RSS/footprint (`ps`, `footprint`, `/proc`), CPU time, время событий; внутри текущего MLens — `window.mlens.app.metrics()`, `window.mlens.app.perfStats()`, `performance.memory`, CDP `Performance`, `lib/perf.ts` User Timing (`list.fetch`, `table.filter`), DOM-счётчики; для Rust/GPUI — аналогичные маркеры старта/кадров и внешние метрики; для гибрида — те же CDP-метрики, так как UI не меняется.
6. **Критерии:** сравнивать одинаковые сценарии и одинаковые данные; фиксировать не только средние, но и p95; отделять «UI-выигрыш» от «backend-выигрыша» (гибрид покажет вклад ядра); не принимать решение о rewrite UI без прохождения PoC-гейтов (см. §13).

---

## 10. Three Target Architecture Options

### Вариант 1. Full Native Rust (GPUI)
**Архитектура:** один Rust workspace: `mlens-core` (domain/settings/themes), `mlens-kube` (kubeconfig/auth/discovery/http-governor/watch/lists/mutations/metrics/rbac/policy/helm), `mlens-streams` (logs/exec/pod-files/port-forward/pty), `mlens-app` (GPUI shell, commands/keybindings/context, window/menu/dialogs), `mlens-ui` (design tokens/темы, table, logs, details, editor, terminal, charts, map). Поток Tokio для сети; UI executor GPUI; общение через каналы. Monaco/xterm заменяются на собственные/адаптированные (editor, diff, libghostty-vt/alacritty_terminal). Тесты: unit + headless `#[gpui::test]` + real-cluster integration; ledger функций из docs/FEATURES + UI-паритет.

**Плюсы:** максимальная производительность/память/старт; один бинарь; нет Electron/Node/Chromium; полный контроль; сильная модель безопасности (один процесс, нет web-кода).  
**Минусы:** очень высокая стоимость UI; редактор/терминал/a11y/IME/DnD/темы/кроссплатформенные диалоги — всё с нуля или из RSCode-подобных наработок; нет апстрима для сверки; UI-автоматизация сложнее; риск регрессий UX.  
**Время:** ~9–18 месяцев для команды 2–3 инженеров (или 1.5–3 года один; агентный режим — быстрее, но с большим бюджетом и организацией в стиле RSCode).  
**Поддерживаемость:** высокая после стабилизации, но высокая начальная сложность и зависимость от нестабильного GPUI-форка.

### Вариант 2. Rust Backend + Existing Frontend
**Архитектура:** Rust-крейты ядра (как в §12) собираются как **N-API addon** (`napi-rs`) для Electron main (или как локальный stdio/JSON-RPC процесс, если addon-сборка окажется тяжёлой), с тем же `MlensApi`/IPC-контрактом. Renderer/React/темы/Monaco/xterm остаются без изменений (или с минимальными правками `lib/api.ts`). Rust держит kubeconfig, auth, discovery, watch, logs, exec, port-forward, pty (опционально), settings/themes, кэши. Renderer по-прежнему не видит секреты.

**Плюсы:** минимальный риск для UX; можно мигрировать вертикальными срезами и сравнивать с текущим поведением; сохраняются все 361 unit и Playwright-тесты; основная часть выигрыша по CPU/памяти/надёжности ядра; нет изменения контракта для UI.  
**Минусы:** Electron/Chromium остаются (потребление памяти/размер не уйдут полностью); N-API добавляет бинарную сборку/пребилды под 3 ОС; двойной стек поддержки (TS UI + Rust core); это не «нативное Rust-приложение».  
**Время:** ~5–8 месяцев на 2 инженеров до полного паритета ядра; первые рабочие срезы — за 2–3 месяца.  
**Поддерживаемость:** высокая: UI-код жив, ядро строго типизировано и тестируется отдельно.

### Вариант 3. Gradual Hybrid Migration (рекомендуемый)
**Архитектура:** этап 0 — заморозить спецификацию/настройки/тесты; этап 1 — Rust-ядро (как вариант 2) за версионируемым протоколом; этап 2 — параллельно GPUI PoC и, при успехе, постепенная замена UI по вертикальным срезам (сначала shell/таблица на фикстурах, затем детали/редактор/терминал); до готовности среза пользователь может работать на старом UI с новым ядром. Можно также рассмотреть Tauri как промежуточный хост, но только после измерения выигрыша и проверки WebView-совместимости.

**Плюсы:** бизнес-риск распределён; можно остановиться на варианте 2, если UI-rewrite не окупается; каждая фаза измерима; совместимость настроек и функций сохраняется; можно переиспользовать чистые TS-алгоритмы как спецификацию/тесты.  
**Минусы:** дольше до «полностью Rust»; нужна дисциплина протокола/версионирования и двойной поддержки на переходном этапе; организационно сложнее, чем один rewrite.  
**Время:** Rust-ядро — 5–8 месяцев; GPUI-срезы — ещё 8–14+ месяцев при отдельном решении; итог 12–24 месяцев до полного native (если вообще идти до конца).  
**Поддерживаемость/долгосрочная перспектива:** лучший баланс: вложения в ядро не выбрасываются ни в одном сценарии.

---

## 11. Recommended Architecture

**Рекомендация: Вариант 3 (Gradual Hybrid) с приоритетом Rust-ядра и решением о GPUI только по результатам PoC.**

Обоснование:
1. **Ядро — самая ценная и безопасная часть для миграции.** Оно даёт реальные выгоды (CPU/память/надёжность/тестируемость без Electron) и не требует переписывания UI. Контракт `MlensApi` уже отделяет его от renderer.
2. **UI-rewrite — это 62,9 тыс. строк React/CSS/Monaco/xterm и 80% затрат.** RSCode показывает, что это возможно, но только при огромных вложениях и наличии апстрима/эталона. У MLens такого эталона нет; сначала его нужно создать.
3. **GPUI-выбор необратим и дорог.** Tauri/Electron-гибрид дешевле, если цель — уменьшить память/размер/зависимость от Node, а не обязательно «нативный рендер». PoC должен сравнить именно MLens-сценарии.
4. **Совместимость с настройками и пользовательскими данными.** Сохраняем `settings.json` (115 полей) и темы в том же формате; Rust-ядро читает/пишет те же файлы; миграция схемы — только аддитивная с `schemaVersion` и резервной копией. Пользователь может откатиться на Electron-версию без потери данных.
5. **Безопасность.** В фазе 1 Rust-ядро живёт внутри процесса Electron main (N-API) и не открывает локальный порт; renderer по-прежнему не видит credentials. В фазе 2 (GPUI) все данные в одном процессе, граница та же — UI получает только объекты/потоки. Никаких секретов в логах.

Целевая структура Rust-workspace (фаза 1):

```
rust/
  Cargo.toml                     # workspace, edition 2024, lints (unsafe deny, clippy safety)
  crates/
    mlens-core/                  # типы, settings, themes, errors, path/temp, versioning
    mlens-kube/                  # kubeconfig/sync, HTTP+TLS+proxy, exec-auth, discovery, governor, watch, lists, mutations, metrics, rbac, policy, helm
    mlens-streams/               # logs, exec/attach, pod-files, port-forward
    mlens-pty/                   # portable-pty (опционально в фазе 1)
    mlens-napi/                  # N-API адаптер: те же операции, что MlensApi; streaming callbacks/channels
    mlens-bench/                 # headless CLI/бенчмарк против minikube
```

Инварианты для Rust-ядра:
- Ядро не зависит от UI/GPUI/Electron; тестируется `cargo test` и интеграционно против реального кластера.
- Все операции имеют таймауты/abort/cancel; фоновые задачи принадлежат кластерной сессии и завершаются на disconnect.
- List/watch payloads ограничены теми же правилами (4 KiB, strip managedFields); `get` возвращает полный объект.
- Каждое изменение поведения покрывается тестом; перенесённые чистые TS-тесты становятся Rust-тестами или golden-фикстурами.
- Ошибки — типизированные (`thiserror`), сериализуются в человекочитаемые сообщения, совместимые с текущими UI-ожиданиями (`errorText`, коды 401/403/404/429, exec-plugin hints).

Фаза 2 (если PoC успешен): `mlens-app` на GPUI + `mlens-ui`, при этом `mlens-core`/`mlens-kube`/`mlens-streams` уже готовы. Старый Electron-UI остаётся доступным до паритета ключевых сценариев.

---

## 12. Migration Roadmap

Каждая фаза имеет критерии готовности (DoD) и тесты. Порядок можно распараллелить после Phase 1, но зависимости указаны.

### Phase 0 — Baseline & Specification Freeze (1–2 pw)
- **Результат:** зафиксирован эталон: git-снимок/тег текущего состояния (включая 5 незакоммиченных файлов), `FEATURES.md`/`FEATURES_ENG.md`/`docs/*` превращены в feature-ledger (аналог `port/ledger.md`), определены сценарии и метрики; утверждён план протокола и совместимости настроек.
- **Модули:** docs, tests, scripts; ничего в `src` не меняется.
- **DoD:** ledger содержит каждую пользовательскую функцию с привязкой к файлам/тестам; зафиксирован baseline-прогон unit/e2e/build и baseline-бенчмарк (см. §9.5); подписан список «must-have» для первой версии ядра.
- **Тесты:** существующие `pnpm typecheck`, `pnpm build`, `pnpm test:unit`, `pnpm test:e2e:local` (+ cluster при наличии), baseline bench.
- **Риски:** спешка и пропуск функций; грязное дерево как «эталон» — зафиксировать отдельным коммитом/тегом (это делает пользователь).

### Phase 1 — Rust Foundation (2–4 pw)
- **Результат:** Cargo workspace, крейты-заготовки, CI (fmt/clippy/test, запрет `unsafe` вне glue), `tracing`/логирование, типизированные ошибки, graceful shutdown, N-API/или транспортный мост, JSON-схема контракта и версионирование (`protocolVersion`), feature-флаги.
- **Модули:** `mlens-core`, `mlens-napi` (каркас), `mlens-bench`.
- **DoD:** пустые/минимальные операции проходят end-to-end из Electron (например `app.info`/`settings.get` через Rust), сборка под macOS/Linux/Windows (хотя бы compile check), CI зелёный.
- **Тесты:** workspace tests, smoke N-API loading, контрактные тесты сериализации.
- **Риски:** N-API toolchain/ABI/упаковка; сборка под все ОС; выбрать транспорт (N-API vs stdio JSON-RPC) по результату недельного спайка.

### Phase 2 — Kubernetes Core (5–8 pw)
- **Результат:** kubeconfig/sync, settings/themes/path/temp, TLS/auth (token/basic/cert/exec)/proxy, HTTP governor, discovery, list/pagination/counts/nodePodCounts, watch с reconnect/bookmark/410/backoff/batching, errors.
- **Модули:** `mlens-core` (settings/themes/path/temp), `mlens-kube` (config/http/governor/discovery/watch/lists/mutations базовые).
- **DoD:** headless CLI/тесты против реального minikube покрывают: connect/health/disconnect, 25 контекстов, exec-auth (минимум один плагин/поддельный скрипт с проверкой `KUBERNETES_EXEC_INFO` и очереди), TLS/self-signed, proxy manual, CRD discovery/base-full, list pagination/namespace scopes, watch live/реконнект/410, counts, bounded payload, delete/scale/restart/apply dry-run.
- **Тесты:** `cargo test` + integration против `MLENS_TEST_KUBECONFIG` (по образцу `tests/e2e/cluster.spec.ts`), сравнение результатов с текущим TS-слоем на одной фикстуре.
- **Риски:** exec-auth/proxy/PAC/таймауты; несовпадение watch semantics; лимиты/память на больших списках.

### Phase 3 — Kubernetes Features (6–9 pw)
- **Результат:** logs, exec/attach, port-forward, pod files, metrics history, RBAC/policy, Helm secrets/rollback/CLI, local PTY (если в объёме фазы 1), debug pod, events/RBAC/policy.
- **Модули:** `mlens-streams`, `mlens-kube` (metrics/rbac/policy/helm/events), `mlens-pty`.
- **DoD:** интеграционные тесты на minikube: live logs follow/previous/since/timestamps; exec argv/exit code/missing command; attach; port-forward + занятый порт + service rolling-update retarget; pod files list/read/download/cancel + distroless error; metrics history/unavailable; RBAC/self rules; Helm release/rollback; terminal PTY + generated kubeconfig 0600.
- **Тесты:** существующие cluster E2E как эталон, новые Rust-интеграционные; memory/soak на потоках.
- **Риски:** WebSocket framing/backpressure, cancel/cleanup (утечки сокетов/процессов), Windows ConPTY, security (paths/argv).

### Phase 4 — Rust Core behind Current UI (3–5 pw)
- **Результат:** Electron main вызывает Rust-ядро через N-API/транспорт; `MlensApi`/IPC и renderer не меняются (или меняются только адаптеры); можно включать операции по фиче-флагу и сравнивать с TS-реализацией; TS-слой постепенно удаляется по мере паритета.
- **Модули:** `mlens-napi`, `src/main/ipc/register.ts` (тонкий адаптер), `src/preload` (без изменений контракта), `src/main/*` (делегирование/удаление).
- **DoD:** все 85 IPC-каналов и streaming-события работают через Rust; существующие Playwright (local + cluster) проходят; настройки/темы/кэши пользователя совместимы; секреты не пересекают границу; упаковка под 3 ОС с addon/бинарем; performance-сравнение показывает эффект ядра.
- **Тесты:** весь текущий suite + новые контрактные/нагрузочные тесты; проверка `SEC-01`, settings persistence, cluster E2E.
- **Риски:** миграция streaming-событий/backpressure, упаковка нативных модулей, двойная поддержка на переходе.

### Phase 5 — UI Architecture / GPUI PoC & Decision (4–8 pw)
- **Результат:** отдельное минимальное GPUI-приложение (не трогая продукт) по §13: окно/лейаут, тема, таблица 5k строк, поиск, виртуализированные логи, live update, клавиатура/фокус; замеры против текущего MLens. Решение Go/No-Go по UI.
- **Модули:** прототип `gpui-poc` (не в продуктовом workspace или отдельный crate), `mlens-bench`.
- **DoD:** PoC демонстрирует приёмочные показатели (ниже) и закрывает риски редактора/терминала/IME/a11y хотя бы прототипами.
- **Тесты:** headless `#[gpui::test]` для модели/лейаута, бенчмарки, скриншоты/сравнение с эталоном MLens.
- **Риски:** GPUI нестабилен, fork/пин; время на widget-ы; если No-Go — остаёмся на варианте 2 и не тратим UI-бюджет.

### Phase 6 — Native UI Migration (если Go; 8–14+ месяцев, поэтапно)
- **Результат:** вертикальные срезы: shell/темы/каталог → таблица/браузер → детали basic → YAML editor/diff → logs → terminal/exec/files → settings → Map/metrics/advanced; переключение с Electron-приложения на Rust на этапе паритета; удаление Electron-упаковки после стабилизации.
- **DoD:** ledger всех must-have функций имеет статус verified и проверку; производительность/память не хуже baseline и лучше по целевым метрикам; кроссплатформенные пакеты/подпись/обновление; пользовательские настройки и темы мигрируют без потерь.
- **Тесты:** unit/GPUI-tests, UI-паритет (pixel/step harness по образцу RSCode), real-cluster e2e, performance gates, memory soak, fuzz/edge cases.
- **Риски:** самые высокие: редактор/терминал/IME/a11y/кроссплатформенные диалоги; план должен допускать остановку на любом срезе.

### Phase 7 — Release, Compatibility, Cleanup
- **Результат:** релиз нового приложения с миграцией данных/настроек, документацией, каналами обновления; старый билд доступен для отката на период стабилизации; удаление legacy-кода после срока поддержки.
- **DoD:** пользовательские `settings.json`/themes/kubeconfig не тронуты/совместимы; подпись/нотаризация/автообновление; CI/CD зелёный на 3 ОС; телеметрия отсутствует (как и сейчас).
- **Тесты:** update-path, чистый профиль, миграция старого профиля, откат, smoke на packaged app.
- **Риски:** подпись/обновления/нотаризация, поддержка двух билдов.

---

## 13. Proof of Concept Plan

**Цель:** проверить 2–3 самых рискованных архитектурных решения, не переписывая IDE. Рекомендуются два независимых PoC (можно параллельно):

### PoC A — Rust Core (headless + N-API)
Сценарии (как в ТЗ):
1. Подключение к Kubernetes по kubeconfig (включая exec-auth-плагин и self-signed/cluster с proxy, если есть).
2. Получение и отображение списка Pods с watch updates (pagination, namespace scopes, batched events, disconnect cleanup) — сначала headless CLI/тесты, затем через N-API в текущем React UI (минимальный срез: заменить `clusters.connect`, `resources.list/watch` на Rust за флагом).
3. Live logs с фильтрацией (follow/stop/previous/since, поток в текущий LogsViewer или минимальный CLI-потребитель) + port-forward/exec как второй шаг риска.

**Что измерять:** connect latency, list time, watch event processing latency/CPU, log throughput, RSS/CPU ядра против текущего main, отсутствие утечек после disconnect/10 повторов, корректность ошибок (401/403/404/410/429/offline).
**Go-критерии PoC A:** все сценарии работают на реальном minikube (и хотя бы на одном не-minikube кластере/конфиге), exit-коды/ошибки совпадают с текущими, нет утечек сокетов/процессов, N-API стабильно собирается/упаковывается на целевых ОС (минимум macOS + Linux compile, Windows compile check).

### PoC B — GPUI (отдельное минимальное desktop-приложение)
Сценарии: окно/лейаут shell-подобный (top bar, sidebar, table + details pane), загрузка 5–50k строк из JSON-фикстуры/реального API, виртуализированная таблица со скроллом, поиск/фильтр/сортировка, виртуализированный лог-вьюер с live-добавлением 10k строк и поиском, переключение тем (светлая/тёмная + пользовательская палитра), клавиатурная навигация/фокус, замеры.
**Что измерять:** time-to-first-frame, idle RSS/footprint, peak RSS, CPU idle, scroll frame time/p95, typing/search latency, log render throughput, 30-минутный soak; сравнить с текущим Electron MLens на тех же данных/железе.
**Go-критерии PoC B (предварительные, уточнить после baseline):** время кадра скролла/ввода не хуже 16 мс p95 (цель ≤8 мс median), peak footprint заметно ниже Electron baseline (например ≤50–60% — число фиксируется до замера, не подгоняется), стабильная работа 30+ минут без роста памяти, приемлемая сложность реализации таблицы/логов (оценка редактора/терминала отдельно). Если хотя бы ключевые критерии не выполняются или стоимость widget-слоя оказывается сопоставима с полным rewrite — **No-Go для GPUI**, остаёмся на гибриде (Rust core + React/Electron или Tauri).

**Ограничения PoC:** не добавлять mock-данные в продукт; PoC-приложение может читать фикстуры только как отдельный стенд, а интеграция с кластером — через реальный API. Не трогать существующий код MLens, кроме адаптера за флагом в PoC A (если решено проверять в UI); всё обратимо.

---

## 14. Risks and Technical Challenges

| Риск | Вероятность | Влияние | Митигация |
|---|---|---|---|
| UI-паритет на GPUI (редактор YAML/diff, Monaco-замена) | Высокая | Критическое | PoC B + отдельная оценка редактора; допускается гибрид/WebView для редактора или остановка на варианте 2 |
| Потеря UX-деталей (DnD, тултипы, меню, фокус, IME, буфер обмена, accessibility, темы) | Высокая | Высокое | Ledger + UI-паритет harness (pixel/step/a11y), доступность как отдельный gate, ручные smoke-тесты |
| Exec-auth несовместимость (oidc-login/aws/gke) | Средняя-высокая | Высокое | PoC A с реальными плагинами; сохранить очередь/interactive:false/PATH/таймауты; типизированные ошибки/hints |
| System PAC proxy / TLS edge cases | Средняя | Среднее | Явный platform resolver или честное ограничение; тесты с proxy/self-signed |
| WebSocket-протоколы (exec/attach/port-forward) и backpressure | Средняя | Высокое | Реализация по спецификации + интеграционные тесты на minikube; bounded channels; cancel/cleanup |
| Утечки ресурсов при disconnect/закрытии/ошибках | Средняя | Высокое | Владение сессиями в Rust (Drop/abort), soak-тесты, проверка сокетов/процессов/PTY |
| Отсутствие апстрима/эталона для UI | Высокая | Высокое | Сначала заморозить feature-ledger, расширить Playwright/скриншоты/ручные сценарии; не начинать UI без baseline |
| Нестабильность GPUI/форков | Высокая | Среднее-высокое | Пин версии/вендоринг как RSCode; изолировать UI-крейт; план отката на Tauri/Electron-гибрид |
| Кроссплатформенность (Windows/Linux) | Средняя-высокая | Высокое | CI compile/test на 3 ОС с ранних фаз; platform glue по образцу RSCode; не обещать паритет без прогонов |
| Совместимость настроек/тем/пользовательских данных | Средняя | Высокое | Тот же JSON/schema, additive `schemaVersion`, резервная копия, тесты миграции, откат на Electron |
| N-API/нативная упаковка (ABI, подпись, prebuilds) | Средняя | Среднее | Недельный spike; альтернатива stdio JSON-RPC; CI-сборка под все архитектуры |
| Производительность не улучшится / ухудшится | Средняя | Среднее | Измерять до/после; не переносить UI без PoC; performance gates как у RSCode |
| Разрастание объёма/сроков | Высокая | Высокое | Поэтапный план с остановками (вариант 3), вертикальные срезы, ledger и честные статусы |
| Лицензии/атрибуция (RSCode Apache-2.0, иконки, шрифты, libghostty-vt) | Средняя | Среднее | Проверка лицензий при заимствовании кода/крейтов; сохранить THIRD_PARTY_NOTICES; не копировать RSCode-код без совместимости лицензий/атрибуции |
| Безопасность (секреты в логах, произвольные пути, argv) | Средняя | Критическое | Те же правила, что `docs/quality-gates.md` §3; типы путей, argv-массивы, никаких credential в renderer/логах; SEC-тесты |

---

## 15. Estimated Engineering Effort

Оценки — для команды с опытом Rust и Kubernetes, включают тесты/ревью, но не включают длительный организационный оверхед. Диапазоны намеренно широкие.

| Объём | Один инженер | 2–3 инженера | Агентный режим в стиле RSCode |
|---|---|---|---|
| Phase 0 (baseline/ledger/bench) | 1–2 недели | 1 неделя | 1–2 недели (нужна ручная верификация) |
| Rust-ядро (Phase 1–3) | 8–16 месяцев | 4–8 месяцев | 2–4 месяца при сильной оркестрации/тестах; бюджет токенов сопоставим/ниже RSCode, но непредсказуем |
| Rust-ядро за текущим UI (Phase 4) | +1–2 месяца | +1–2 месяца | +3–6 недель |
| GPUI PoC (Phase 5) | 1–2 месяца | 1 месяц | 3–6 недель |
| Полный нативный UI (Phase 6, если Go) | 12–24+ месяца | 8–14 месяцев | 4–8 месяцев (оценка очень неопределённая; редактор/терминал — главный риск) |
| Итого полный native | ~2–3.5 года | ~12–24 месяца | ~7–14 месяцев + бюджет/риски |

Сравнение с RSCode: 382 тыс. строк Rust, ~4000 тестов, 11 крейтов, $10.4k токенов и 1997 агентных сессий за ~3 недели — но там был upstream-эталон, VS Code-тесты/API-тесты, пиксельные сравнения и готовый extension host. У MLens меньше кода (72.9 тыс. строк TS/TSX/CSS), но UI нужно проектировать заново, а эталон придётся создавать. Поэтому «повторить RSCode за 3 недели» для MLens нереалистично; реалистичный горизонт полного native — месяцы, а не недели.

---

## 16. Final Go / No-Go Recommendation

### Однозначные ответы

1. **Стоит ли переписывать MLens на Rust полностью?**
   **Нет — не сейчас и не одним проектом.** Полный big-bang rewrite на Rust/GPUI не оправдан до PoC и без создания эталонного контура тестов/паритета. Это возможно технически (RSCode доказывает осуществимость GPUI для IDE-класса), но для MLens это самый дорогой и рискованный путь с недоказанной выгодой по сравнению с миграцией ядра.

2. **Стоит ли использовать Rust только для backend?**
   **Да — это рекомендуемый первый шаг.** ~8 тыс. строк `src/main` (Kubernetes/auth/discovery/watch/logs/exec/port-forward/PTY/settings/themes) — компактная, хорошо изолированная часть с реальными выгодами (производительность, память, тестируемость, уход от Node-зависимостей в ядре). Встраивание через N-API (или stdio JSON-RPC) сохраняет текущий UI, контракт `window.mlens` и модель безопасности.

3. **Стоит ли использовать GPUI?**
   **Не как первый шаг; как кандидат для PoC и возможного будущего нативного UI.** GPUI — наиболее убедительный Rust-UI для IDE (Zed, RSCode), но он молод (0.3.x, форки/пины), требует писать редактор/терминал/таблицы/a11y/платформенный glue, а у MLens нет апстрима для сверки. Решение — только после PoC B с измеримыми критериями.

4. **Стоит ли рассматривать Tauri?**
   **Да, как резервный/промежуточный вариант**, если основная цель — убрать Electron/уменьшить размер-память, сохранив React/CSS/Monaco/xterm. Но Tauri не решает проблему UI-паритета (WebView-движки различаются, Linux WebKitGTK, другая security-модель) и не даёт нативного рендера GPUI. Исследовать после/параллельно с PoC, не выбирать вслепую.

5. **Какие компоненты лучше оставить на текущем стеке?**
   На переходном этапе и, вероятно, надолго — **весь React/Tailwind UI, темы, Monaco, xterm, виртуализированные таблицы/логи**. Чистые TypeScript-библиотеки (`lib/format`, `status`, `columns`, `resource-search`, `yaml-*`) можно переносить в Rust постепенно как источник истины, но UI-слой менять только после PoC. Настройки/темы оставить в текущем формате JSON/YAML; storage можно оставить JSON (SQLite не нужен).

6. **Какой путь даст лучший баланс производительности, качества, стоимости и долгосрочной поддержки?**
   **Gradual Hybrid (вариант 3):** сначала Rust-ядро, встроенное в текущее приложение за стабильным версионируемым контрактом; параллельно — небольшой GPUI PoC; по результатам PoC решить, стоит ли переносить UI. Это даёт:
   - измеримые улучшения backend/памяти/надёжности без потери UX;
   - обратимый, поэтапный прогресс с сохранением всех функций и пользовательских данных;
   - возможность в будущем перейти на нативный GPUI-UI, уже имея готовое, протестированное ядро и ledger;
   - защиту от главного риска — потратить месяцы на UI-rewrite и получить регрессии/недоделанный редактор.

### Итоговая рекомендация (Go/No-Go)

- **Go:** Rust-ядро (Phase 0–4) + GPUI PoC (Phase 5) + расширение эталонных тестов/бенчмарков.
- **No-Go (сейчас):** полный одномоментный перенос UI MLens на GPUI/Tauri без PoC и без бюджета на редактор/терминал/UI-паритет.
- **Условие для будущего Go на нативный UI:** успешные критерии PoC B + закрытие редактора/терминала/a11y/кроссплатформенности + подтверждённая выгода по памяти/старту/CPU на одинаковых сценариях.

---

### Приложение: ключевые источники для проверки

**MLens:** `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN_SPEC.md`, `docs/ui/*.md`, `docs/decisions.md`, `docs/quality-gates.md`, `FEATURES_ENG.md`, `tests/README.md`; `src/main/**`, `src/shared/ipc.ts`, `src/shared/types.ts`, `src/preload/index.ts`, `src/renderer/**`, `package.json`, `electron.vite.config.ts`.  
**RSCode (`rokartur/rscode`, `2e21cfc`):** `README.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `docs/architecture`-файлы (`docs/README.md`, `docs/testing.md`, `docs/performance.md`, `docs/accessibility.md`, `docs/extension-host.md`, `docs/terminal.md`, `docs/platform.md`, `docs/packaging.md`, `docs/memory-safety.md`, `docs/workbench.md`), `native/Cargo.toml`, `native/crates/*/Cargo.toml`, `native/crates/app/src/main.rs`, `port/ledger.md`, `port/ledger/units/*`, `port/notes.md`, `port/budgets.json`, `port/tools/*`.  
**Экосистема (проверено 15.12.2026 по crates.io/исходникам):** `kube` 5.3.0, `k8s-openapi` 0.29.0, `gpui` 0.3.0, `tauri` 2.13.1 (3.0 alpha), `portable-pty` 0.9.0, `rusqlite` 0.44.0; `kube-client/src/config/file_config.rs` (`ExecConfig`), `kube` features (`ws`, `proxy`, `socks5`, `rustls-tls`, `oauth`, `oidc`), README kube-rs о `watcher`/relist.
