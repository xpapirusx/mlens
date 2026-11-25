# mLens — статус UX-партий

Короткая замена утраченному `UX_LAYOUT_AUDIT_RU.md`: здесь только дорожная карта
и что уже сделано. Полный аудит не восстанавливаю, чтобы не выдавать старые
предложения за актуальные.

## Статус

| Партия | Статус | Версия |
|---|---|---|
| A — Topbar + namespace | Отменена, откатана | — |
| B — Toolbar + bulk | Выполнена | v2.6.1 |
| C — Details header | Выполнена | v2.6.2 |
| D — Sidebar / каталог ресурсов | Выполнена | v2.6.3 |
| E — Dock / Settings / Catalog | Выполнена | v2.6.4 |
| F — QA и визуальные проверки | Выполнена | v2.6.4 |

---

## Партия A — Topbar + namespace — отменена

Что предлагалось:

- cluster chip + context + namespace в Topbar;
- убрать Shortcuts/Theme из Topbar;
- namespace сделать общим для сессии.

Решение: откатано. Namespace остаётся в toolbar, Topbar в текущем виде.

---

## Партия B — Toolbar + bulk — выполнена в v2.6.1

Сделано:

- kind/count/sibling слева;
- справа: namespace → search → Filters → Columns → Reload → Create;
- Filters — icon-only, внутри Problems + колоночные фильтры + Clear all;
- freshness перенесена в footer;
- bulk-панель заменяет toolbar при выделении;
- таблица не прыгает, Labels/Annotate/Copy/Diff/Delete на месте.

---

## Партия C — Details header — выполнена в v2.6.2

Сделано:

- шапка вертикальная: kind/status/apiVersion и верхние кнопки → имя/ns/age →
  вкладки + действия ресурса;
- Close, Expand, Minimize, Prev/Next, Reload, Edit YAML — сверху;
- Logs/Exec/Forward и Scale/Restart/Pause перенесены на строку вкладок и
  отделены divider;
- Delete снова видимая danger-кнопка; Set image — в `⋯`;
- copy name — по hover;
- apiVersion — в tooltip kind;
- вкладки без иконок;
- вкладки больше не дают вертикальный скролл;
- контейнеры workload/Job/CronJob используют карточки как у Pod.

---

## Партия D — Sidebar / каталог ресурсов — выполнена в v2.6.3

Сделано:

- порядок: Overview → Favorites → Nodes → Workloads → Config → Network →
  Storage → Access → Cluster → Helm → Custom Resources;
- User Management → Access; RBAC, ServiceAccounts, CSR;
- Control → Cluster; Namespaces, Events, Lease, APIService, webhooks, quotas,
  Priority/RuntimeClass;
- CRD definitions остаются в Custom Resources;
- group header и kind row — 28 px;
- счётчики 10 px mono/tabular;
- namespace count и server — в tooltip заголовка, футер убран.
- Footer server/namespaces → tooltip header.
- Cluster actions остаются в sidebar header, пока Topbar-партия не вернётся.

### Что проверить

- Раскрытие групп, поиск, drag, favorites, counts.
- Не сломать `sidebarExpandedGroups` и `catalogMoves`.

---

## Партия E — Dock / Settings / Catalog — выполнена в v2.6.4

Сделано:

- Dock: заголовки вкладок содержат тип и цель (`Local shell 1`,
  `Exec · pod / container`, `Attach · …`); активная вкладка — accent underline.
- Settings: 960 px, nav 220, content 700, sticky page header; Reset перенесён
  в About, футер только Close.
- Catalog: hero в одну строку (Clusters + inline stats + Import), Paste — в
  меню Import, welcome-текст только при пустом каталоге.
- Остались необязательные пункты: запоминание высоты дока отдельно по типу,
  поиск по содержимому Settings и modified-маркеры полей.

---

## Партия F — QA и визуальные проверки — выполнена в v2.6.4

- UI-01: 1280×800, 1600×1000, 200% fontScale, overflow и DOM-budget.
- Контраст: Radar light/dark, GitHub Light, White, GitHub, Dracula.
- Добавлены unit-тесты группировки каталога: порядок, Access/Cluster,
  Namespaces/Events внутри Cluster, CRD/Custom Resources.
- Проверены: отсутствие вертикального скролла у detail-вкладок, dock active
  underline, Settings 960/220, About Reset.
- Ручной smoke на реальном кластере с deployment/Job/logs/YAML остаётся
  обязательным перед релизом.

---

## Итог

- A — отменена по решению пользователя.
- B–F — выполнены в v2.6.1–v2.6.4.
- Открытых обязательных партий нет. Остались только необязательные polish-пункты,
  перечисленные в разделах E и F.
