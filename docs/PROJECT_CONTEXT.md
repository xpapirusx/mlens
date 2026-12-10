# PROJECT_CONTEXT.md — mLens for the next agent

> Канонический источник: карта проекта, потоки данных и рецепт отладки.
> Правила работы — `../AGENTS.md`, внутреннее устройство — `ARCHITECTURE.md`,
> визуальный язык — `DESIGN_SPEC.md`.

Этот файл — карта проекта и его потоков данных. Он дополняет `../AGENTS.md`
(правила работы), `ARCHITECTURE.md` (технический контракт) и `DESIGN_SPEC.md`
(продуктовый дизайн). Если возвращаешься к проекту после паузы, начни здесь.

## 1. Что это за приложение

mLens — standalone Electron Kubernetes IDE на TypeScript/React. Один процесс
Electron-приложения, без Go-бэкенда, без kubectl/helm, без Docker. Пользователь
импортирует kubeconfig; приложение само говорит с Kubernetes REST/WebSocket
через `@kubernetes/client-node` и собственный `kubeRequest`.

Оболочка — Freelens: hotbar, cluster tabs, sidebar, таблица, dock, editor area.
Визуальный язык — Radar: токены, DM Sans/DM Mono, плотные таблицы, details.

## 2. Карта процессов

```
main (ESM, Node)
  ├─ settings            JSON 0600, defaults, sanitisation, reset
  ├─ kubeconfigs         sources, contexts, terminal kubeconfig export
  ├─ ClusterManager      list/get/counts/patch/apply/delete/pod containers
  ├─ ResourceWatcher     per-subscription watch + reconnect + RV
  ├─ LogStreams          pod logs → IPC chunks
  ├─ ExecSessions        exec WebSocket + resize
  ├─ PodFiles            container file listing + streamed downloads
  ├─ PortForwardManager  loopback TCP ↔ Kubernetes port-forward WS
  └─ PTY                 local terminals через node-pty
        │
        ├─ preload (CJS, sandboxed bridge): window.mlens
        │     app / clusters / resources / logs / exec / terminal / settings
        │
        └─ renderer (React 19, sandboxed)
              catalog-store   settings, sources, clusters, active/split, health
              session-store   one ClusterSession per visited cluster
              features/*      UI; всё через lib/api.ts и stores
```

Правило: **renderer не импортирует Node/Electron**. Любой доступ к Kubernetes,
файлам, PTY, порт-форвардам и настройкам идёт через IPC (`src/shared/ipc.ts`),
типы — `src/shared/types.ts`, обработчики — `src/main/ipc/register.ts`.

## 3. Startup и настройки

1. `main/index.ts` создаёт окно, `SettingsStore`, `KubeconfigManager`,
   `ClusterManager` и регистрирует IPC.
2. `SettingsStore` читает `userData/settings.json`; при старте также подмешивает
   существующие файлы из `KUBECONFIG` в `kubeconfigPaths`.
3. Renderer `catalog-store.loadSettings()/loadCatalog()` подтягивает настройки,
   kubeconfig sources и кластеры.
4. `AppShell` применяет тему, `--font-sans`, `--font-scale`; catalog при
   отсутствии активного кластера.
5. Настройки по умолчанию — `defaultSettings()` в `src/main/settings/store.ts`.
   `settings.reset()` сбрасывает предпочтения, **сохраняя только imported
   kubeconfig paths**.

## 4. Подключение кластера

`openCluster(id)` в `lib/cluster-actions.ts` → `catalog-store.connect()` →
IPC `clusters.connect` → main создаёт **отдельный `KubeConfig`** под контекст,
`ClusterConnection` с discovery/catalog. Renderer `session-store.initialize()`
ждёт только `/version` (стадия `api`), затем вкладка кластера открывается;
список namespaces и discovery догружаются фоном и больше не блокируют
workspace. Для exec-плагинов авторизация сериализуется и запускается
неинтерактивно: первый запрос обновляет токен, остальные ждут его и попадают в
кеш, а не запускают свой `kubectl` и не открывают браузер.

`ResourceCatalog` держит индекс `apiVersion|kind → ApiResourceInfo`; discovery
(`/api`, `/apis`, CRDs) кешируется на 5 минут и дедуплицирует in-flight.
Discovery идёт двумя фазами: `base` (core + встроенные/агрегированные группы),
затем `full` (только CRD-группы), поэтому стандартный каталог появляется раньше
CRD-дерева. Kind — не identity: CRD может называть себя `Node`/`Service`, поэтому built-in
статусы/колонки/действия проверяют API group (`isBuiltinApiVersion`).

## 5. Поток списка ресурсов

```
ResourceBrowser
  selected kind + namespaces
        ↓
useResourceList
  list (limit 2000) → items + continueToken + resourceVersion
  watches per namespace → batched WatchEventBatch → applyWatchEvents
  load more / loadAll (search) → appendPage (dedupe by uid)
        ↓
filtered memo (search/problems/column filters + problemCount)
        ↓
sortObjects (sort value once per row, numeric collator, status/age caches)
        ↓
ResourceTable (virtualizer, only visible + overscan)
        ↓
TableRow (memoized; stable callbacks; layout values memoized)
```

Ключевые правила:

- Polling — **fallback**: `useResourceList` не поллит list, пока watch live.
  Helm (synthetic release secrets) не имеет watch и поллит всегда.
- P2: при refresh с тем же `uid + resourceVersion` object references
  переиспользуются; `appendPage` не добавляет объект, который watch уже принёс.
- Main ограничивает строки в list/watch (`boundListPayload`, 4 KiB + маркер):
  встроенные манифесты Fleet Bundle и длинные сообщения условий не должны
  доходить до таблицы целиком. Полный объект отдаёт только `resources.get`.
- `loadAll` включается при поиске/фильтре; страницы идут по continue token,
  максимум 20.
- Смена namespace scope не очищает строки; последний **All namespaces** снимок
  кэшируется на вид (до 4 видов / 6000 строк). Возврат в All моложе 15 секунд
  не перечитывается заново, а продолжает watch с сохранённого resourceVersion;
  старее — silent refresh.
- Сортировка: session `kindState.sort` → saved `settings.tableSorts` → default
  Age desc. Возраст сортируется числом; статус/remaining кэшируются.
- Ширины/порядок колонок — глобальные настройки по
  `<apiVersion>|<kind>|<column>` и `<apiVersion>|<kind>`; при первом ресайзе
  фиксируются все видимые ширины, чтобы соседние колонки не уезжали.
- Свои колонки из лейблов/аннотаций — `settings.customColumns`, привязаны к
  `apiVersion|kind` и общие для кластеров; добавляются из Choose columns,
  сортируются по значению, пустые показывают `–`.
- Watch-события объединяются в main (`WatchEventBatcher`, ~150 мс/250 событий).
  Не ломать: это защищает от render-per-event.
- Скрытые cluster workspaces остаются смонтированными, watch живут, polling
  выключен. Не заменять на unmount.

## 6. Stores и React-инварианты

- `session-store`: `sessions[clusterId]` содержит namespaces, resources,
  per-kind state (`search/regex/sort/filters/hiddenColumns/pinnedColumns`),
  editor (panes/tabs/history/minimized/width/split), dock.
- `catalog-store`: settings, sources, allClusters/clusters, activeClusterId,
  splitClusterId/direction/ratio, health, favorites/hidden, compareSelection.
- **Никогда не возвращать новый массив/объект из Zustand selector.** Берите
  стабильные поля; для производных массивов — `Object.keys`/memo в компоненте.
  Это причина React #185.
- Для chrome (TopBar, ClusterTabs, Hotbar, CatalogPage, Settings) используется
  `useChromeSessions()` — стабильная подпись; не подписывайте их на весь session.
- Polled hooks обязаны сохранять identity Map/массива при неизменном
  содержимом (`lib/stable.ts`), иначе таймер пересчитывает все memo.

## 7. Details, editor, dock

- Ресурс открывается в editor area: 1–4 panes, per-pane tab strip, история,
  Split right/down, minimize в tray. Details — не модалка.
- `settings.layoutStyle` (default **classic**): в Classic открытые ресурсы — одна
  полоса над toolbar (между cluster tabs и namespace/search/columns), строка
  остаётся при пустых вкладках, переключает ресурсы без анимации; в
  **classic-down** та же полоса стоит под таблицей, над доком; в Modern —
  текущие per-pane вкладки, tray над доком и анимация drawer.
- Tabs: Overview / Details / Events / Related / Map / Logs (Pod) / Metrics / YAML /
  Files (Pod). Custom resources по умолчанию открывают Details; built-in — Overview.
- Overview содержит kind-specific секции; Details — metadata/owner/spec/status;
  YAML — Monaco; Related — relationships; Logs — только Pod.
- YAML-черновик живёт вне компонента (`lib/yaml-drafts.ts`): вкладка деталей
  размонтируется при смене inner-tab/ресурса, и без этого буфер терялся и
  ресурс перечитывался. Ключ — cluster+resource для панели и tab id для дока,
  поэтому черновик не «переезжает» на другой ресурс или кластер; Apply, Cancel
  и закрытие dock-вкладки его очищают.
- Детали опрашивают объект (≤15 с) с сохранением identity по resourceVersion.
- Dock: local shell (node-pty) и pod exec (WebSocket). `⌘T` local, `⌘⇧T`
  context launcher. Terminal tabs stay mounted.
- Port-forward: loopback TCP → Kubernetes WebSocket; сервер присылает 2-байтовый
  port handshake, клиент его **срезает и не отправляет**. Диалог предлагает
  случайный свободный локальный порт (`portForward.suggest`) и список объявленных
  портов контейнеров.
- Логи: массив строк + partial tail, cap 20 000, flush 160 мс, virtualizer;
  поиск с regex/case/only/hide, structured JSON/logfmt/zap console (поля JSON
  раскрываются), ANSI, timestamps, Go-стеки с пустыми строками сворачиваются.
  Не возвращать monolithic text. Палитра `LOG_PALETTE_THEME` собрана из
  токенов темы приложения, поэтому White/Black, GitHub Light, именованные и
  пользовательские темы меняют и консоль. `logThemeOverride` применяет к
  консоли токены другой темы (`.theme-<name>`), а
  `terminalThemeOverride`/`yamlThemeOverride` — отдельные темы терминала и
  Monaco; пустое значение означает тему приложения.
- Таблица: плотность задаётся пресетами Compact/Standard/Comfortable
  (row height + table text + toolbar text), клавиатура — Home/End/PageUp/Down,
  ⌘A, Shift+клик/Shift+Space; длинные идентификаторы и пути идут через
  `MiddleEllipsis` с полным значением в tooltip/Copy.

## 8. Настройки и сброс

`AppSettings` — единый JSON в `userData/settings.json` (0600). Все поля
санитизируются в `src/main/settings/store.ts`; новое поле надо добавить в
`src/shared/types.ts`, `defaultSettings()`, `sanitize()`, форму Settings и
`ipc`/preload, если нужен отдельный вызов. `reset()` сохраняет только
`kubeconfigPaths`; остальное возвращает к defaults.

Settings-диалог — двухпанельный, в стиле GNOME 44: слева список групп
(`SETTINGS_PAGES`), справа одна страница, строки в `Card`/`Field`. Новую
группу добавляют в `SETTINGS_PAGES` и отдельным `{page === "id" ? … : null}`
блоком, а не новой секцией в общем скролле.

- **Appearance** — галерея тем с превью и поиском. `settings.customTheme`
  выбирает пользовательскую тему из `<userData>/themes` (YAML/JSON
  `mlens.app/v1`, варианты light/dark, цвета shell + terminal, schema в
  `../schemas/mlens-theme-v1.schema.json`, live reload). `settings.accentColor`
  перекрывает brand после темы; пустое значение = акцент темы.
- **Pod logs** имеют отдельный `settings.logFontSize` (11–18px) поверх
  глобального `--font-scale`; виртуальный список перемеряет строки.

## 9. Проверка и запуск (macOS в приоритете)

Полного unit/e2e-набора в репозитории нет. Есть Playwright/Vitest-набор в
`tests/`: реальный minikube в Docker, Electron/E2E и unit-тесты чистых
утилит, без моков API. Он покрывает критический API-путь, но не все UI-жесты;
что осталось ручным и что можно добавить — `../tests/README.md`.

```bash
pnpm typecheck
pnpm build
pnpm test:unit     # Vitest: pure utility tests
pnpm test:e2e      # Playwright: local + cluster когда задан MLENS_TEST_KUBECONFIG
pnpm test:e2e:local
pnpm coverage      # Vitest + main coverage -> coverage/lcov.info и coverage/unit/lcov.info
pnpm test:cluster:up
pnpm test:cluster:down
```

Обязательный минимум после каждого изменения — `pnpm typecheck` и `pnpm build`
(второй уже включает typecheck).

Запуск:

```bash
pnpm install            # macOS/Linux/Windows (PowerShell: pnpm install)
pnpm dev                # HMR, открывает окно Electron
pnpm start              # запускает уже собранный out/ (после pnpm build)
```

macOS:

- Node 22+ и pnpm; Electron 45.3.3. Если `pnpm dev` падает с
  `Error: Electron uninstall`, выполните `node node_modules/electron/install.js`
  (или `pnpm install` онлайн) — это чинит отсутствующий runtime.
- `pnpm dev` — единственный способ проверить HMR. Если проверяете собранный код,
  сначала `pnpm build`, затем `pnpm start`; не путайте старое окно dev с новым
  build.
- Останавливать dev — `Ctrl+C`; если процесс завис, ищите
  `pgrep -fal "helmcharts/mlens/node_modules.*Electron"` и завершайте
  родительский Electron PID.
- Для проверки терминалов нужен исполняемый `node-pty` spawn-helper; при
  `posix_spawnp failed` — chmod helper или `pnpm install`.

Windows/Linux: те же `pnpm typecheck`/`pnpm build`; `dist:win`/`dist:linux`
только для упаковки. Не запускайте macOS-only `Electron.app` пути на других ОС.
Linux-пакеты собираются **только на Linux**: `node-pty` — нативный модуль,
`pnpm install` компилирует его под текущую ОС, а готовые prebuilds upstream есть
лишь для macOS/Windows. Кросс-сборка на macOS останавливается проверкой
`scripts/after-pack.cjs` («node-pty has no native module for linux-…»). Собирайте
на Linux-хосте или в образе
`electronuserland/builder:22` (команда — README → Build).

Ручной smoke-тест перед сдачей:

1. `pnpm dev` → каталог открывается, кластер подключается.
2. Открыть Pods → таблица, сортировка, поиск, фильтр, Load more.
3. Открыть Pod → Overview/Details/YAML/Logs; вернуться.
4. Переключить кластер → состояние таблицы/док/редактор сохраняется.
5. Если менялись настройки — Settings, тема, шрифт, Reset.
6. Если менялся main/Kubernetes слой — проверить реальный кластер или явно
   написать, почему это невозможно.

## 10. Debugging и профилирование (CDP)

Для проверки реальной логики без изменения кода запускаем **собранное**
приложение с удалённым отладчиком:

```bash
pnpm build
pnpm debug:app                      # electron --remote-debugging-port=9222 .
pnpm debug:cdp --list               # helper ниже, -- передаётся скрипту
```

На macOS это открывает окно mLens; `pnpm dev` для HMR остаётся отдельным
режимом. **Важно:** приложение single-instance (`app.requestSingleInstanceLock`).
Если mLens уже открыт, новый запуск только сфокусирует существующее окно и
выйдет — порт 9222 не откроется, хотя в логе будет `DevTools listening`.
Поэтому перед дебагом закройте запущенный экземпляр либо запускайте отдельный
профиль с `--user-data-dir=/tmp/mlens-debug`. После проверки окно нужно
закрыть/завершить процесс.

Проверить, что порт жив: `curl -s http://127.0.0.1:9222/json/list`.

### Точечные запросы к renderer

В репозитории есть helper `scripts/debug-cdp.mjs` — он подключается к первой
page-цели через CDP и печатает результат `Runtime.evaluate`:

```bash
pnpm debug:cdp --list
pnpm debug:cdp "window.mlens.app.info()"
pnpm debug:cdp "window.mlens.app.metrics()"
pnpm debug:cdp "performance.memory.usedJSHeapSize"
pnpm debug:cdp "document.querySelectorAll('[role=row]').length"
pnpm debug:cdp --file ./probe.js
```

Эквивалент без pnpm: `node scripts/debug-cdp.mjs "<expr>"`.

`window.mlens` — тот же типизированный preload API, что использует renderer:
`clusters`, `resources`, `logs`, `exec`, `terminal`, `settings`, `app`.
Примерами можно проверять IPC/логику без кликов:

```js
window.mlens.clusters.listKubeconfigs()
window.mlens.resources.list({ clusterId, apiVersion: "v1", kind: "Pod", limit: 2000 })
```

### Протыкание UI

Store-модули не висят на `window`, поэтому UI-сценарии воспроизводятся через
DOM (или React DevTools в dev-режиме):

```js
// открыть Pods в текущем кластере
[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Pods")?.click()

// нажать Load more (если есть)
[...document.querySelectorAll("button")].find(b => /Load \d+ more/.test(b.textContent))?.click()

// проверить виртуализацию и выделение
document.querySelectorAll('[role=row]').length
document.querySelector('[role=row] input[type=checkbox]')?.click()
```

В `pnpm dev` окно можно открыть через DevTools (`⌥⌘I` на macOS) и ставить
breakpoints в TS/React; в собранном приложении тот же renderer доступен через
CDP-порт. `console.log` из main виден в терминале/логе Electron, а не в
renderer-консоли.

### Профиль

Через тот же порт (`pnpm debug:cdp "<expr>"`) снимаем:
- `window.mlens.app.metrics()` — суммарные CPU/RAM Electron;
- `performance.memory.usedJSHeapSize` — JS heap renderer;
- `document.querySelectorAll('[role=row]').length` — виртуализация;
- `document.querySelectorAll('*').length` — DOM.

Сценарий: каталог idle → подключить кластер → Pods → Load more до 8–10k →
idle 30 с → scroll → сортировки Name/Status/Age → Select All → открыть детали.
Снимайте «до» и «после» на одном сценарии и прикладывайте цифры к задаче или
PR; не заявляйте проценты без замеров. После профиля закрывайте окно/процесс.

## 11. Где что менять

| Задача | Файлы |
|---|---|
| Новая колонка/статус | `lib/columns.tsx`, `lib/status.ts` |
| Pod security context | `lib/pod-security.tsx`, `features/resource-details/PodSecuritySection.tsx` |
| Hotbar rail/tiles | `app-shell/Hotbar.tsx`, `app-shell/ClusterTabs.tsx`, `settings.hotbarWidth/hotbarIconSize` |
| Список/watch/paging | `useResourceList.ts`, `main/kubernetes/resource-watcher.ts` |
| HTTP/auth/list | `main/kubernetes/http.ts`, `cluster-manager.ts` |
| Discovery | `main/kubernetes/discovery.ts`, `session.ts` |
| Failure/политики | `lib/status.ts`, `PolicySection.tsx` |
| Details/Overview | `features/resource-details/*` |
| Resource Map | `features/resource-details/ResourceMapTab.tsx` (uses `useRelatedResources`) |
| Редактор/табы | `features/editor/*`, `stores/session-store.ts` |
| Логи | `features/resource-details/logs/*`, `main/kubernetes/log-streams.ts` |
| Exec/терминал | `main/kubernetes/exec-sessions.ts`, `terminal/*` |
| Файлы пода | `main/kubernetes/pod-files.ts`, `pod-files-parse.ts`, `features/resource-details/FilesTab.tsx` |
| Port-forward | `main/kubernetes/port-forwards.ts`, `features/port-forward/*` |
| Тема/шрифты | `styles/themes.css`, `lib/monaco.ts`, `lib/fonts.ts`, Settings |
| Токены/статусные цвета | `design-system/styles/tokens.css`, `theme.css`, `lib/status.ts` |
| Формы/настройки | `design-system/components/Form.tsx`, `features/settings/SettingsDialog.tsx` |
| Frontend-правила и quality gate | `../AGENTS.md` §6–7, `design-system/styles/tokens.css` |
| IPC-контракт | `shared/ipc.ts`, `shared/types.ts`, `preload/index.ts`, `main/ipc/register.ts` |

## 12. Хрупкие места

- Не поллить list при живом watch; fallback-poll — только для Helm/watch error.
- Не возвращать новые массивы из селекторов; не unmount-ить скрытые workspace.
- Не заменять watch/polling без профиля; не добавлять глобальные кеши 8k
  объектов.
- Не менять поведение Select All/фильтров: выбор живёт в `selectedKeys`,
  «visible» — результат текущего `sorted`. Select-all — галка в шапке таблицы;
  кнопки `Filter by` в тулбаре опциональны (`tableFilterButtons`). Ручной
  **Reload data** обязан сбрасывать `lastUpdated` и перечитывать все уже
  загруженные страницы (`loadedPageCount`), иначе фильтрованные строки остаются
  старыми.
- Не трогать `WatchEventBatcher`, `reconcileItems`, `appendPage`, K1 in-flight
  coalescing без причины.
- Осторожно с `localeCompare` и `resourceStatus` в горячих путях: используются
  кеши/`Intl.Collator`; не возвращайте O(n log n) на каждый watch.
- Connect/отмена: `connectRuns` в `session-store` и `AbortController` в main —
  отменённый запрос не должен переводить сессию в error или показывать toast;
  ручной `dispose` больше не оставляет «висящий» `kube:cluster-connect`.
- Секреты/креды никогда не уходят в renderer; не логируйте их.
