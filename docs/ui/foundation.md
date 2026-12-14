# UI foundation: tokens, type, status, copy

Shared visual contract: design tokens, typography and the font-scale cascade,
long identifiers, keyboard focus, resource bars, status language and copy actions.
Rules an agent must never break stay summarised in `../../AGENTS.md` §6.

- Follow Radar tokens: `bg-theme-base/surface/sidebar/elevated`, text tokens,
  `border-theme-border`, status classes, `.badge`, `.card-inner`, `.dialog`.
  Never use raw Tailwind gray/blue for themed surfaces.
- Typography: DM Sans / DM Mono. Table header 12px uppercase; rows 14px; details
  section text 14px; console/log text 11–13px monospace. The rem anchor is the
  standard **16px**, with body/table text 14px: Tailwind `text-xs` is 12px and
  `text-sm` is 14px. Metadata uses `--type-meta` (11px), labels
  `--type-label` (12px). Never add `calc(9px…)`/`calc(10px…)` one-offs — the
  type ramp is px-based and scales through `--font-scale`.
- Long identifiers (resource names, UIDs, paths, image digests) use
  `MiddleEllipsis` from `design-system/components/MiddleEllipsis.tsx`, which
  keeps both ends and leaves the full value in the tooltip/Copy affordance.
  Do not put a plain `truncate` on a UID, digest or absolute path.
- Keyboard focus uses the shared `.focus-ring` / `.focus-ring-inset` classes
  (two-layer surface + brand halo). Do not add `focus-visible:ring-2
  ring-skyhook-500/60` to a new control; inputs may keep `focus:ring` because
  they need the ring on click, not only keyboard focus. Keyboard hints use the
  `.kbd` chip, which carries the pressed-key relief (an inset hairline
  along the inner bottom edge) — do not restyle it per surface. On light themes
  the keycap inverts to a dark key with a light legend (`--kbd-bg` /
  `--kbd-text`), so shortcuts stay readable against pale chrome.
- Resource bars (`ResourceBar`) use Radar's **stacked** layout by default:
  `used / total` and the percentage above the track, never inline. Table CPU
  values are millicores (`2200m`, `formatCpuMilli`), memory is short (`851Mi`,
  `formatMemoryShort`). The `count` scheme (blue, amber above 90%) is for node
  pod counts — `allocatable.pods` is a Quantity, parse it with
  `parseQuantityCount` (`110`, `1k`), never with `parseCpu`. A pod's CPU/Memory
  tooltip is Radar's `buildContainerResourceTooltip` equivalent: containers
  sorted by percentage (top three), then `Node <name>` with
  `X% used · this pod Y%` (node usage/allocatable come from `useResourceMetrics`).
  CPU/Memory columns sort by **actual usage** (`value` reads
  `context.podMetrics` / `context.nodeMetrics`), never by requests/allocatable;
  missing samples are 0. Every Age surface uses `AgeProperty`/an Age tooltip with
  `creationTimestamp`.

- Long `Property` labels (notably CSI `volumeAttributes`) truncate at the fixed
  label column with the full key in a tooltip; values wrap instead of running
  under the label.

- Status: semantic tone only (`success/warning/error/info/neutral`). Use
  `resourceStatus` and `StatusBadge`; do not invent status strings ad hoc.
  Status colour comes from the `--status-*` tokens in `tokens.css` (text, badge
  background/border, and chart `*-fill`); never use raw `emerald`/`red`/`amber`
  Tailwind values for a Kubernetes state. The colour contract is
  `design-system/styles/tokens.css` plus `lib/status.ts`; do not add a third
  source of status colours.
  Workloads say **Updating** (warning) while `observedGeneration` lags or
  replicas are still being replaced, **Not ready/Failed** (error) when nothing
  is serving or a condition failed; Pods expose the real blocker — Pending /
  ContainerCreating / PodInitializing / Terminating (warning) and
  CrashLoopBackOff / ImagePullBackOff / Evicted (error). A container waiting
  reason and a running init container win over the pod phase, so a pod already
  in `Running` phase but still initialising is shown as **PodInitializing**, not
  **Running**; readiness counts only app containers. Colours come from the
  tone, never from per-kind classes. The resource table shows status as plain
  coloured text (no pill outline or background); the details header keeps a
  status badge. Generic CRD status uses four tones only: `classifyStatusText`
  (in `lib/status.ts`) gives grey when nothing matches, green for
  ready/running/available words, amber for creating/preparing/terminating-style
  words and red for error/failed/warning. `Available: False` with reason
  `Preparing` must stay amber, never red; `conditionToneFor` applies the same
  rule to tooltip/detail condition dots. Badges and
  condition cards explain themselves through the design-system `Tooltip`:
  `status.conditions` sorted newest-transition first, each with state,
  reason/message, relative age and the exact `lastTransitionTime`. Tooltip text
  is capped at **400 characters** per value (`lib/text.ts`,
  `clipTooltipText`): long CR status messages keep a prefix and an ellipsis, and
  the full text stays in Details. The table Status card additionally shows
  condition type/state/reason without the long message so it never fills half
  the screen.

- Badge intents follow Radar's taxonomy: `.badge-protocol` for transport
  protocols (violet — a protocol is never a severity), `.badge-structural` for
  ports, paths and weights, `.badge-note` for neutral attention. Do not reuse
  `status-*` colours for these.
- **Status pills**: the details header, the
  Overview status property, Related rows and the Node status render through
  the shared `StatusPill` (design-system `Badge.tsx`) — the standard badge
  plus a leading solid circle filled with the tone's `--status-*-fill`
  carrying a `--status-on-fill` glyph (Check, TriangleExclamationPoint, X,
  Info). Neutral tones keep the plain badge. The table Status cell stays
  plain coloured text; do not put circles into every cell.
- **Severity ramp** (`lib/status.ts`): graduated risk — `critical → error`,
  `high → orange`, `medium → warning`, `low/info → info`, `unknown →
  neutral` — composes existing tones and adds no colours. Use it only where
  a measurement has more than two meaningful steps: TLS certificate expiry
  (`certExpirySeverity`: expired/≤7d critical, ≤30d high, <90d medium —
  the Secret Expires column and the Overview banner show the same
  graduation). A plain Kubernetes status keeps `resourceStatus` + `Tone`.
- **Interaction overlays**: transparent rows (sidebar kinds and groups,
  catalog rows, cluster tabs, icon buttons, ghost buttons) hover with
  `--overlay-hover`/`--overlay-active` — ink alpha over the surface,
  derived from `--text-primary` so every built-in and user theme gets the
  same tint. Elements with their own solid background (secondary/subtle
  buttons, bordered controls) keep the solid `--bg-hover`.
- Missing numbers carry `CertaintyGlyph`: `=` exact, `≥` at least, `≤` at most,
  `?` unavailable. A sampled or unavailable quantity must never read as an
  exact zero; the Node Capacity/Usage cards show it next to the value.

- Every explicit Copy button goes through `lib/clipboard.ts` (`copyText`) so it
  confirms with a success toast and reports a blocked clipboard consistently.
  Secret data rows are base64 until **Reveal**, but the **Copy value** button
  always copies the decoded plaintext (falling back to the raw string when
  base64 decoding fails). Reveal only changes what is displayed, never what is
  copied.

- **Tooltips** render through the Popover API (`popover="manual"`): the panel
  lives in the top layer, so it paints above dialogs and the dock without a
  z-index race, and it keeps the anchored flip/clamp positioning. After a
  tooltip closes, the next one opens warm (60 ms) for 400 ms instead of paying
  the full 260 ms; keyboard focus always opens immediately.
- **Toasts can carry one action** (`ToastAction`: label + callback) for
  Undo/Retry/Open; the callback owns freshness checks. Actionable toasts stay
  longer (8 s), errors still wait for dismissal. Do not put more than one
  action in a toast.
- **App-level accessibility** (Settings → Accessibility) is applied as data
  attributes on `<html>` and independent from the OS: `data-motion="reduced"`
  collapses every animation/transition to 1 ms, `data-large-targets="on"` grows
  icon buttons, menu rows and dock tabs (table rows keep their density),
  `data-underline-links="on"` underlines links that otherwise only underline on
  hover, and `data-contrast="high"` raises border/text contrast plus the focus
  ring. Any new component must remain usable with all four on.
