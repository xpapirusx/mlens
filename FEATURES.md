# Возможности mLens

Практическая экскурсия для первого запуска. mLens — настольная Kubernetes IDE:
подключите kubeconfig, откройте кластер из каталога и работайте в одном окне.

## Первый запуск

- Импортируйте kubeconfig из каталога, вставьте YAML или укажите папку. mLens
  разбирает любой файл и принимает только те, где есть хотя бы один context.
- Источники kubeconfig объединяются из настроек, `KUBECONFIG` и папок синхронизации.
  Файлы, добавленные сканером, убираются при исчезновении; ваши собственные файлы
  никогда не перезаписываются.
- Можно подключить несколько кластеров сразу. У каждого свои namespaces, таблицы,
  вкладки редактора, терминалы и watch-потоки.
- `⌘K` / `Ctrl+K` — палитра команд, `⌘B` — свернуть сайдбар, `?` — все сочетания.
  Подсказки и оверлей показывают клавиши вашей ОС: ⌘ на macOS, Ctrl на Windows и Linux.

## Кластеры и окна

- **Вкладки кластеров** со статусом, цветом и перетаскиванием для сортировки.
- **Split между кластерами** вправо или вниз с перетаскиваемым разделителем 20–80%.
- **Hotbar** избранных кластеров: страницы, папки, свои имена, цвета, статусные
  LED и изменяемая ширина рейла.
- Каталог ставит подключённые кластеры первыми и умеет сортировку по статусу,
  имени, недавним и источнику kubeconfig.

## Каталог и таблицы ресурсов

- Живые watch-потоки; polling — только fallback. Большие списки дочитываются по
  continue-токенам, а при смене namespace старые строки остаются на месте.
- Поиск по имени, ключам/значениям labels, ключам/значениям annotations и regex;
  Problems и фильтры колонок считаются за один проход.
- Закреплённые колонки, изменение ширины, скрытие колонок, сохранение сортировки и
  пресеты плотности Compact / Standard / Comfortable.
- Двойной клик по заголовку колонки подгоняет её ширину под заголовок и значения
  (имена больше не обрезаются); повторный двойной клик возвращает прежнюю ширину.
  Сортировка теперь отдельной стрелкой рядом с названием колонки, поэтому ресайз
  и двойной клик её не переключают.
- Клавиатура таблицы: стрелки, Home/End, PageUp/PageDown, Enter, Space, `⌘A` и
  Shift-выбор диапазона.
- Длинные имена, UID, пути и digest обрезаются посередине; полное значение — в
  tooltip и Copy.
- Массовые действия: Delete, Labels, Annotate; Diff двух строк и сравнение
  ресурсов между кластерами.

## Детали ресурса

- Область редактора: вкладки ресурсов в 1–4 панелях, история на панель,
  перетаскивание, Split right/down, Close others и меню переполнения.
- Вкладки: **Overview**, **Details**, **Events**, **Related**, **Map**, **Metrics**,
  **YAML**, **Files** (только Pod) и **Logs**, где применимо.
- Overview показывает важное для вида: rollout, endpoints Service, маршруты
  Ingress, потребителей PVC, Capacity узла и настройки Pod.
- Details: labels/annotations с безопасным удалением, owner chain, conditions,
  контейнеры, security context и полные spec/status.
- Overview и Details начинаются с одинакового отступа; у значений есть **Copy**
  (появляется при наведении), а стрелки предыдущего/следующего открытого
  ресурса включаются в Settings → Details (по умолчанию выключены). Там же можно
  скрыть статус рядом с kind и перенести бейдж namespace от kind к имени.
  Namespace запоминается для каждого кластера. В **Settings → Resource views**
  настраиваются порядок и видимость секций Details и Overview и вкладки для
  каждого вида.
- Related ищет owners, Services, ConfigMap/Secret и workload'ы; Map рисует те же
  связи графом.
- Events читаются по всей истории объекта и совпадают с `kubectl get events` по
  порядку и счётчикам.

## Работа с ресурсами

- YAML apply с multi-document/List и серверным dry-run.
- Редактирование YAML справа или в нижнем доке: Diff черновика с baseline,
  Revert, Compare with server; черновик переживает переключение вкладок и ресурсов.
  Outline с переходом по ключам (по умолчанию свёрнут) и IntelliSense для
  типовых полей Kubernetes.
- Scale, Restart, Pause/Resume, Suspend, Trigger CronJob, Set image, Delete с
  propagation/force/finalize.
- Create — меню: **Guided create**, **From snippet** (Deployment, Service,
  Ingress, ConfigMap, Secret, CronJob, Namespace) или пустой YAML.
- Пресеты labels/annotations, массовая простановка и удаление отдельного ключа
  из Details.
- Details → Metadata показывает **Controlled By** (`kind/name` ссылкой), **Managed
  Fields**, finalizers чипами, кликабельный namespace и Age rel/abs; таблица
  подсвечивает выбранную строку, сортировку и обновления по watch.
- Действия строки появляются на hover с задержкой; протоколы и порты — отдельными
  тонами бейджей; Helm values/manifests открываются в лёгком CodeViewer; Node
  Capacity показывает точность значения (`=`/`?`).

## Логи

- Логи Pod'а идут в нижний док или панель деталей; уровни ERROR/WARN/INFO/DEBUG
  остаются яркими, а фон и текст следуют выбранной теме (White, Black, GitHub
  Light, Dracula и пользовательские темы).
- Structured JSON/logfmt/zap-console строки сворачиваются в summary и
  раскрываются в дерево полей; значением можно отфильтровать поток.
- Поиск по логам с regex, case, only/hide; stack traces группируются и
  раскрываются; ANSI, timestamps и wrap переключаются.
- Отдельный размер шрифта логов (11–18px), логи previous-контейнера, Copy и
  Download, follow/pause и «замороженное» окно чтения.

## Терминал, exec и файлы

- Локальные shell-вкладки с отдельным kubeconfig, привязанным к активному
  context.
- Pod exec/attach: argv-редактор, выбор контейнера (app, init, ephemeral),
  проверка shell и реальный exit code.
- Pod **Files**: просмотр, Open в read-only Monaco (до 2 МиБ), Download файла или
  папки как `.tar.gz` через `pods/exec` — kubectl не нужен.
- Debug Pod: добавление ephemeral-контейнера и открытие shell.

## Сеть и операции с кластером

- Port-forward Pod'а или Service: случайный свободный локальный порт, открытие в
  браузере; Service-forward переживает rolling update.
- Cordon/uncordon, drain и debug shell для Node.
- **My permissions** — SelfSubjectRulesReview для текущей identity и namespace,
  с предупреждениями о wildcard/incomplete.
- Действия с ресурсами учитывают права: недоступные кнопки (Delete, Scale,
  Restart, Labels и т.д.) отключены с пояснением, а не падают после нажатия.
- ResourceQuota, LimitRange, Lease, webhook'и и admission policies — обычные
  ресурсы каталога.

## Helm

- Релизы читаются из Helm Secrets в кластере — без обязательного Helm CLI.
- История ревизий, diff manifest/values, сохранённые notes, hooks и ресурсы.
- Rollback; для upgrade/reinstall можно подключить optional Helm CLI.

## Метрики

- metrics-server опционален. CPU/Memory-колонки появляются при наличии API;
  отсутствующие сэмплы показываются как `–`, а не ноль.
- Графики кластера (15m/1h), Metrics у Node и Pod, полосы контейнеров с
  requests/limits.
- Cluster overview объединяет историю узлов, пропорции, quotas и health.

## Внешний вид и доступность

- 30+ тем и пользовательские YAML-темы со светлым/тёмным вариантом и live reload.
- Свой акцентный цвет с контрастными подписями; галерея тем с превью.
- Масштаб шрифта, семейство шрифтов, размеры editor/terminal/log и плотность
  таблиц.
- Глобальный стиль углов: квадратный, мягкий, круглый.
- Focus ring, reduced-motion, подписанные таблицы и tooltip'ы; статус не
  передаётся только цветом.

## Безопасность

- Delete и опасные действия с Node спрашивают подтверждение; force delete и
  finalize требуют отдельной галочки.
- Креды остаются в main-процессе; renderer работает через типизированный preload.
- mLens не меняет ваш kubeconfig; терминалы получают отдельную копию с нужным
  context.
