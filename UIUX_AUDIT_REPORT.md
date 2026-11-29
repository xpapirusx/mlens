# UI/UX-аудит mLens: приоритизированные рекомендации

Аудит выполнен по коду рендерера (`src/renderer/`) и документации проекта. Отчёт объединяет две волны аудита с перекрёстной проверкой: одна ложная находка (якобы неверная иконка Labels в `DetailsTab.tsx`) исключена. Ниже 20 конкретных пунктов с путями, строками и решениями.

---

## 1. `Cmd+K` открывает палитру команд при наборе текста в полях ввода

- **Категория:** баг
- **Приоритет:** High
- **Сложность:** Tiny
- **Где:** `src/renderer/app-shell/AppShell.tsx:274–288`
- **Проблема:** Обработчик вычисляет `typing` (`INPUT`/`TEXTAREA`/`SELECT`/`contenteditable`), но для ветки `⌘K` это условие не проверяется. В результате палитра команд переключается, пока пользователь печатает в поиске, Monaco-find, логах или настройках.
- **Решение:** Добавить `if (typing) return;` перед `event.preventDefault()` в ветке `mod && event.key.toLowerCase() === "k"`, аналогично тому, как сделано для `/`.

---

## 2. Панель массовых действий уходит при прокрутке таблицы

- **Категория:** UX
- **Приоритет:** High
- **Сложность:** Small
- **Где:** `src/renderer/features/resource-browser/ResourceBrowser.tsx:1067–1099`
- **Проблема:** `BulkToolbar` встроен в общий `role="toolbar"`, который не закреплён. Если пользователь выбрал строки в длинном списке и прокрутил вниз, кнопки Labels / Annotate / Diff / Delete исчезают из вида.
- **Решение:** Сделать тулбар липким (`sticky top-0 z-10`) либо вынести `BulkToolbar` в плавающую панель над таблицей.

---

## 3. Таблица пересчитывает раскладку на каждом кадре при ресайзе столбцов

- **Категория:** производительность / раскладка
- **Приоритет:** High
- **Сложность:** Small
- **Где:** `src/renderer/features/resource-browser/ResourceTable.tsx:388`
- **Проблема:** `useMemo(() => ({ ...columnWidths, ...previewWidths }), [columnWidths, previewWidths])` возвращает новый объект каждый рендер. Это инвалидирует `stickyOffsets` и `gridTemplate`, поэтому во время drag-ресайза React пересчитывает всю сетку каждый кадр.
- **Решение:** Передавать `columnWidths` и `previewWidths` отдельно в downstream-вычисления или пересобирать merged-объект только при реальном изменении `previewWidths`.

---

## 4. Ресайз нижней панели пишет в Zustand-store на каждое движение указателя

- **Категория:** производительность
- **Приоритет:** High
- **Сложность:** Small
- **Где:** `src/renderer/features/terminal/TerminalDock.tsx:78–84`
- **Проблема:** `onMove` напрямую вызывает `setDock(clusterId, { height: ..., open: true })`. В отличие от сайдбара/редактора/сплитов, это приводит к записи в сессионный store на каждом `pointermove`, что лишний раз рендерит подписчиков dock.
- **Решение:** Во время drag изменять высоту через DOM/`sectionRef`, а `setDock` и `updateSettings({ dockHeight })` вызывать один раз в `onUp`.

---

## 5. Десятки копирований обходят единую утилиту `lib/clipboard.ts`

- **Категория:** поведение / доступность
- **Приоритет:** High
- **Сложность:** Low
- **Где:**
  - `src/renderer/design-system/components/Toast.tsx:105`
  - `src/renderer/features/catalog/CatalogPage.tsx:882`
  - `src/renderer/features/resource-browser/CopyNamesDialog.tsx:42`
  - `src/renderer/features/terminal/TerminalView.tsx:972, 1009`
  - `src/renderer/features/resource-browser/ResourceBrowser.tsx:1950`
  - `src/renderer/features/resource-details/OverviewTab.tsx:411, 421`
  - `src/renderer/features/navigation/ResourceSidebar.tsx:828`
  - `src/renderer/features/resource-details/ResourceDetails.tsx:652`
  - `src/renderer/features/resource-details/logs/LogsViewer.tsx:451`
- **Проблема:** Везде вызывается `navigator.clipboard.writeText(...)` напрямую, хотя `src/renderer/lib/clipboard.ts` гарантирует единое подтверждение тостом и обработку заблокированного буфера. Пользователь не получает обратной связи при копировании из логов, терминала, имени образа, контекста и т.д.
- **Решение:** Заменить прямые вызовы на `copyText(text, message?)`.

---

## 6. Кнопки управления окном не имеют видимого фокуса

- **Категория:** доступность / фокус
- **Приоритет:** High
- **Сложность:** Low
- **Где:** `src/renderer/app-shell/TopBar.tsx:108–131`
- **Проблема:** Кнопки minimize / maximize / close собраны вручную (`h-8 w-9`), не используют `shell-icon-button` и не имеют `.focus-ring`. При табуляции фокус не виден, окно нельзя управлять с клавиатуры.
- **Решение:** Обернуть в `shell-icon-button` или добавить `focus-ring`.

---

## 7. Кнопка действий строки таблицы не показывает фокус

- **Категория:** доступность / фокус
- **Приоритет:** High
- **Сложность:** Low
- **Где:** `src/renderer/features/resource-browser/ResourceTable.tsx:241–253`
- **Проблема:** Кнопка `MoreHorizontal` сделана вручную (`rounded p-1 ... hover:bg-theme-hover`), не использует `Button` и не имеет `focus-ring`. Клавиатурная навигация по строкам теряет индикатор фокуса.
- **Решение:** Заменить на `<Button variant="ghost" size="icon">` или добавить `focus-ring`.

---

## 8. Иконочные кнопки полагаются только на `title`, без `aria-label`

- **Категория:** доступность
- **Приоритет:** High
- **Сложность:** Low
- **Где:**
  - `src/renderer/features/catalog/CatalogPage.tsx:830` (звезда избранного)
  - `src/renderer/features/catalog/CatalogPage.tsx:843` (меню действий кластера)
  - `src/renderer/features/resource-browser/TableControls.tsx:284` (pin колонки)
  - `src/renderer/features/resource-browser/TableControls.tsx:298, 306` (перемещение колонки)
  - `src/renderer/features/terminal/TerminalDock.tsx:357` (maximize dock)
  - `src/renderer/features/terminal/TerminalDock.tsx:367` (collapse/expand dock)
- **Проблема:** Скринридеры не всегда читают `title`; кнопки с одной иконкой не имеют доступного имени.
- **Решение:** Добавить `aria-label`, дублирующий `title`.

---

## 9. Деструктивные действия не проверяют RBAC-права пользователя

- **Категория:** недостающая функция / UX
- **Приоритет:** High
- **Сложность:** Medium
- **Где:** `src/renderer/lib/workload-actions.ts:36–59`, `src/renderer/features/resource-browser/ResourceBrowser.tsx:975–1056`
- **Проблема:** Кнопки Delete, Scale, Restart, Cordon, Set image и т.д. показываются по `workloadCapabilities(kind)`, не проверяя, есть ли у текущего пользователя verb (`delete`/`patch`/`create`). Пользователь видит контролы, нажимает их и получает ошибку API. Есть `SelfSubjectRulesReview` только в настройках «My permissions», но не для фильтрации UI.
- **Решение:** Добавить lazy-запрос `SelfSubjectAccessReview` для текущего identity/namespace/verb/resource при открытии меню/деталей (или кэшировать на уровне сессии) и отключать/скрывать недоступные действия.

---

## 10. Чекбокс «Выбрать все» в каталоге кластеров не показывает промежуточное состояние

- **Категория:** баг
- **Приоритет:** Medium
- **Сложность:** Tiny
- **Где:** `src/renderer/features/catalog/CatalogPage.tsx:512–528`
- **Проблема:** `checked` истинно только при полном выделении. При частичном выделении чекбокс выглядит снятым, что вводит в заблуждение. В таблице ресурсов уже есть корректный `SelectAllCheckbox` с `indeterminate`.
- **Решение:** Переиспользовать `SelectAllCheckbox` из `ResourceTable.tsx` или добавить ref/effect для `indeterminate`, как там.

---

## 11. Захват указателя при ресайзе терминала не освобождается

- **Категория:** баг
- **Приоритет:** Medium
- **Сложность:** Tiny
- **Где:** `src/renderer/features/terminal/TerminalDock.tsx:159–163`
- **Проблема:** `event.currentTarget.setPointerCapture(event.pointerId)` вызывается в `onPointerDown`, но `releasePointerCapture` нигде не вызывается. На некоторых платформах handle продолжает «держать» указатель после окончания drag.
- **Решение:** Сохранять `pointerId` в ref и вызывать `releasePointerCapture` в обработчиках `pointerup`/`pointercancel`.

---

## 12. Tooltip не связывает `aria-describedby` для Fragment-потомков

- **Категория:** баг доступности
- **Приоритет:** Medium
- **Сложность:** Small
- **Где:** `src/renderer/design-system/components/Tooltip.tsx:175–187`
- **Проблема:** `canClone` ложно для `Fragment`, поэтому `aria-describedby` не добавляется. Пользователи скринридеров не получают описание подсказки, когда внутри Tooltip обёрнут `<></>` или композитный узел.
- **Решение:** Если `children` нельзя клонировать, оборачивать их в `<span>` с `aria-describedby={describedBy}` (добавив `tabIndex`/`role`, если это интерактивный элемент).

---

## 13. YAML-редактор считает черновик «грязным» по слабому строковому сравнению

- **Категория:** баг
- **Приоритет:** Medium
- **Сложность:** Tiny
- **Где:** `src/renderer/features/resource-details/YamlTab.tsx:64`
- **Проблема:** `const dirty = editing && value !== baseline;` сравнивает сырую строку. Лишний перевод строки или форматирование может дать ложный dirty-статус, а наоборот — скрыть реальные изменения.
- **Решение:** Нормализовать обе строки перед сравнением (например, `.trimEnd()`), либо сравнивать распарсенные объекты, если производительность позволяет.

---

## 14. YAML-черновик сохраняется на каждое нажатие клавиши

- **Категория:** производительность
- **Приоритет:** Medium
- **Сложность:** Small
- **Где:** `src/renderer/features/resource-details/YamlTab.tsx:95–98`
- **Проблема:** `useEffect` вызывает `writeYamlDraft` при любом изменении `value`. Для больших манифестов это local-storage/IPC-запись на каждый keystroke.
- **Решение:** Дебаунсить сохранение (300–500 мс) или сохранять только на `blur`/переключении вкладки, сохраняя guard от случайного закрытия.

---

## 15. Массив вкладок деталей ресурса пересоздаётся на каждый рендер

- **Категория:** производительность
- **Приоритет:** Medium
- **Сложность:** Small
- **Где:** `src/renderer/features/resource-details/ResourceDetails.tsx:689–723`
- **Проблема:** Проп `tabs` для компонента `<Tabs>` собирается inline из JSX каждый рендер. Даже если данные стабильны, новая идентичность массива заставляет `Tabs` перерисовываться и перемерять layout.
- **Решение:** Обернуть в `useMemo` с зависимостями от `isHelmRelease`, `showEventsTab`, `eventCount`, `showRelatedTab`, `relatedCount`, `mapTabEnabled`, `isPod`, `logsInDock`, `filesAvailable`.

---

## 16. `setActivePane` вызывается на каждое pointer-событие внутри панели

- **Категория:** производительность
- **Приоритет:** Medium
- **Сложность:** Tiny
- **Где:** `src/renderer/features/editor/EditorPane.tsx:33`
- **Проблема:** `onPointerDownCapture={() => setActivePane(clusterId, pane.id)}` срабатывает на каждый клик, drag и передачу фокуса внутри панели, записывая в store.
- **Решение:** Вызывать `setActivePane` только если `pane.id !== activePaneId`, либо обернуть в `useCallback` с проверкой текущего состояния.

---

## 17. Переключатель «Problems only» сбрасывается при смене вида/кластера

- **Категория:** поведение / состояние
- **Приоритет:** Medium
- **Сложность:** Medium
- **Где:** `src/renderer/features/resource-browser/ResourceBrowser.tsx:396`
- **Проблема:** Флаг локальный компонента (`useState(false)`), в отличие от поиска/фильтров/сортировки, которые хранятся в `kindState` / сессии. Пользователь теряет выбор при переключении вида или кластера.
- **Решение:** Перенести флаг в `kindState` (`updateKindState`) и восстанавливать при открытии вида.

---

## 18. Сетка каталога кластеров не адаптируется к узким окнам

- **Категория:** раскладка
- **Приоритет:** Medium
- **Сложность:** Small
- **Где:** `src/renderer/features/catalog/CatalogPage.tsx:706`, `729`
- **Проблема:** Шапка и строки списка используют `grid-cols-[minmax(220px,1.4fr)_110px_90px_minmax(160px,1fr)_150px_130px_88px]` без горизонтальной прокрутки. При узком окне содержимое обрезается.
- **Решение:** Добавить `min-w-0` + `overflow-x-auto` контейнеру списка либо перейти на более отзывчивую сетку (скрыть/свернуть второстепенные колонки на малой ширине).

---

## 19. Кнопка закрытия окна использует сырой Tailwind-красный

- **Категория:** визуальные токены
- **Приоритет:** Medium
- **Сложность:** Tiny
- **Где:** `src/renderer/app-shell/TopBar.tsx:126`
- **Проблема:** `hover:bg-red-600 hover:text-white` нарушает требование «использовать только семантические токены статуса / опасности». Цвет не перекрашивается пользовательской темой и не проходит через `--danger-*`.
- **Решение:** Использовать `hover:bg-status-error hover:text-status-error-text` или `--danger-bg-hover` / `--danger-text`.

---

## 20. Жёстко зашитые акцентные цвета Radar / sky / slate по всему интерфейсу

- **Категория:** визуальная полировка
- **Приоритет:** Medium
- **Сложность:** Low
- **Где (ключевые места):**
  - `src/renderer/features/resource-browser/ResourceBrowser.tsx:1235–1237` (`border-skyhook-500/40 bg-skyhook-500/10`)
  - `src/renderer/features/resource-browser/FilterPopover.tsx:116` (`focus:ring-skyhook-500/60`)
  - `src/renderer/features/terminal/TerminalDock.tsx:168` (`bg-skyhook-500`, `bg-skyhook-500/70`)
  - `src/renderer/features/resource-details/ServiceOverview.tsx:347`, `NodeOverview.tsx:61`, `StorageOverview.tsx:434`, `RbacOverview.tsx:559`, `HelmReleaseOverview.tsx:202, 250` (`border-sky-* bg-sky-* text-sky-*`)
  - `src/renderer/app-shell/Hotbar.tsx:672` (`bg-slate-500`)
  - `src/renderer/features/terminal/TerminalView.tsx:1156` (`bg-slate-500`)
  - `src/renderer/features/resource-details/logs/LogsViewer.tsx:758` (`bg-slate-500`)
  - `src/renderer/lib/columns.tsx:2468` (`bg-sky-500`)
  - `src/renderer/design-system/components/ResourceBar.tsx:9` (`bg-sky-500`)
  - `src/renderer/features/settings/SettingsDialog.tsx:391` (`bg-skyhook-500/15`)
  - `src/renderer/app-shell/Hotbar.tsx:694` (`ring-skyhook-400`)
- **Проблема:** В темах с другим акцентом информационные баннеры, активные фильтры, фокус-ринги, статус-точки и ресайзеры остаются Radar-голубыми или slate-серыми, нарушая договорённость о токенах.
- **Решение:** Массово заменить на `var(--color-brand)` / `var(--accent)` / `--focus-ring-strong` / `--status-info-*` / `--status-neutral-*` / `--danger-*`.

---

## Дополнительные находки (вне топ-20)

| № | Проблема | Где | Решение | Приоритет |
|---|---|---|---|---|
| 21 | `text-[12px]` игнорирует `--font-scale` | `src/renderer/features/resource-details/HelmReleaseOverview.tsx:250` | Использовать `text-[length:var(--type-chrome)]` или `text-[calc(12px*var(--font-scale))]` | Medium |
| 22 | Пресет Comfortable использует 15px — вне типографического ряда | `src/renderer/features/settings/SettingsDialog.tsx:107` | Заменить на 14 или 16 с корректировкой row height | Medium |
| 23 | `ApplyErrorDialog` и `Tooltip` используют один z-index `120` | `ApplyErrorDialog.tsx:58`, `Tooltip.tsx:221` | Назначить диалогу ошибки собственный слой (например, `z-[118]`) | Medium |
| 24 | Разнобой в записи размеров шрифта | `Button.tsx`, `Form.tsx`, `Modal.tsx`, `ResourceBar.tsx`, `columns.tsx` | Привести всё к `text-[length:var(--type-*)]` и запретить произвольные `calc(...px)` линтером | Low |
| 25 | Минимальная высота dock 160px вместо задокументированных 140px | `src/renderer/features/terminal/TerminalDock.tsx:81` | Заменить `160` на `140` | Low |

---

## Сводка по приоритетам

| Приоритет | Кол-во | Ключевые темы |
|---|---|---|
| High | 9 | Палитра перехватывает клавиатуру, bulk toolbar уходит, дроссель ресайза таблицы, store-спам dock, обход `copyText`, отсутствие фокуса/aria-label, отсутствие RBAC-фильтрации |
| Medium | 11 | Баги состояния/доступности, перформанс-перерисовки, YAML-хрупкость, сброс Problems only, неадаптивная сетка каталога, хардкод цветов |
| Low (дополнительно) | 5 | Типографика, z-index, минимальная высота dock |

**Рекомендуемый порядок:** сначала High (п. 1–9), затем Medium (п. 10–20), и в последнюю очередь дополнительные находки. High-пункты влияют на восприятие скорости, надёжности и доступности интерфейса и в основном исправляются небольшими изменениями.
