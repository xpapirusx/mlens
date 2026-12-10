/**
 * OS-aware keyboard shortcuts.
 *
 * A combo is written once — `Mod+Shift+B`, `Ctrl+Tab`, `G P` — and then:
 *
 *  - `matchesShortcut(event, keys)` decides the behaviour. `Mod` is ⌘ on macOS
 *    and Ctrl on Windows/Linux, and the match is strict about the *other*
 *    modifiers, so on macOS Ctrl+K keeps its shell/emacs meaning and a Windows
 *    key + K never opens the palette.
 *  - `shortcutTokens` / `shortcutText` / `shortcutAria` produce the platform's
 *    own spelling (⌘⇧B vs Ctrl+Shift+B) for tooltips, the `kbd` hints and the
 *    `?` overlay, so no component hard-codes ⌘.
 *
 * Combos that are the same everywhere (Ctrl+Tab, Esc, ?, the `G` chords) carry
 * no `Mod` token, so they read identically on every OS.
 */

export type PlatformName = "darwin" | "win32" | "linux";

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export function platformIsMac(platform: string): boolean {
  return platform === "darwin";
}

/** The renderer's platform, without touching `process` (renderer is sandboxed). */
export function currentPlatform(): PlatformName {
  if (typeof window !== "undefined" && window.mlens?.platform) {
    return window.mlens.platform as PlatformName;
  }
  return "linux";
}

const MAC_MODIFIERS: Record<string, string> = {
  mod: "⌘",
  meta: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
};

const PC_MODIFIERS: Record<string, string> = {
  mod: "Ctrl",
  meta: "Win",
  ctrl: "Ctrl",
  alt: "Alt",
  shift: "Shift",
};

const MAC_KEYS: Record<string, string> = {
  enter: "↵",
  escape: "Esc",
  esc: "Esc",
  tab: "Tab",
  space: "Space",
  backspace: "⌫",
  delete: "⌦",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

const PC_KEYS: Record<string, string> = {
  enter: "Enter",
  escape: "Esc",
  esc: "Esc",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
};

function keyLabel(token: string, mac: boolean): string {
  const table = mac ? MAC_KEYS : PC_KEYS;
  const named = table[token.toLowerCase()];
  if (named) return named;
  return token.length === 1 ? token.toUpperCase() : token;
}

/** One combo as key caps: `["⌘","⇧","B"]` on macOS, `["Ctrl","Shift","B"]` elsewhere. */
export function shortcutTokens(spec: string, platform: PlatformName = currentPlatform()): string[] {
  const mac = platformIsMac(platform);
  const modifiers = mac ? MAC_MODIFIERS : PC_MODIFIERS;
  return spec
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, index, all) => {
      const modifier = modifiers[part.toLowerCase()];
      if (modifier && index < all.length - 1) return modifier;
      return keyLabel(part, mac);
    });
}

/** A chain such as `G P` becomes one token list per step. */
export function shortcutSequences(spec: string, platform: PlatformName = currentPlatform()): string[][] {
  return spec
    .trim()
    .split(/\s+/)
    .map((part) => shortcutTokens(part, platform));
}

/** Inline text: `⌘⇧B` on macOS, `Ctrl+Shift+B` elsewhere. */
export function shortcutText(spec: string, platform: PlatformName = currentPlatform()): string {
  const mac = platformIsMac(platform);
  return shortcutSequences(spec, platform)
    .map((tokens) => tokens.join(mac ? "" : "+"))
    .join(" ");
}

/** `aria-keyshortcuts` value: `Meta+K Control+K`. Chains are not expressible. */
export function shortcutAria(spec: string, platform: PlatformName = currentPlatform()): string {
  if (/\s/.test(spec.trim())) return "";
  const mac = platformIsMac(platform);
  return shortcutTokens(spec, platform)
    .map((token) => {
      if (token === "⌘") return "Meta";
      if (token === "⌃") return "Control";
      if (token === "⌥") return "Alt";
      if (token === "⇧") return "Shift";
      if (!mac && token === "Ctrl") return "Control";
      if (!mac && token === "Win") return "Meta";
      return token;
    })
    .join("+");
}

const CODE_FOR_KEY: Record<string, string> = {
  "`": "Backquote",
  "-": "Minus",
  "=": "Equal",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  ";": "Semicolon",
  "'": "Quote",
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  "?": "Slash",
};

const KEY_ALIASES: Record<string, string> = {
  esc: "Escape",
  escape: "Escape",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  space: " ",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};

function matchesKey(event: KeyEventLike, key: string): boolean {
  const lower = key.toLowerCase();
  if (lower === "?") return event.key === "?";
  if (lower.length === 1) {
    const mapped = CODE_FOR_KEY[key];
    if (mapped) return event.code ? event.code === mapped : event.key === key;
    // Letters and digits compare on the physical key so the shortcuts keep
    // working on a non-Latin layout.
    if (/[a-z]/.test(lower)) {
      const code = `Key${lower.toUpperCase()}`;
      return event.code ? event.code === code : event.key.toLowerCase() === lower;
    }
    if (/[0-9]/.test(lower)) {
      const code = `Digit${lower}`;
      return event.code ? event.code === code : event.key === lower;
    }
    return event.key.toLowerCase() === lower;
  }
  const canonical = KEY_ALIASES[lower] ?? key;
  return event.key === canonical || event.key.toLowerCase() === lower;
}

/** True when the event is exactly this combo for the given OS. */
export function matchesShortcut(
  event: KeyEventLike,
  spec: string,
  platform: PlatformName = currentPlatform(),
): boolean {
  const mac = platformIsMac(platform);
  const parts = spec
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  const key = parts[parts.length - 1];
  const has = (name: string) => parts.some((part) => part.toLowerCase() === name);
  // `?` is Shift+/ on most layouts; requiring Shift would make the help key
  // unreachable, so it is matched by character instead.
  const wantShift = has("shift") || key === "?";
  const wantAlt = has("alt");
  const wantCtrl = has("ctrl") || (!mac && has("mod"));
  const wantMeta = has("meta") || (mac && has("mod"));
  if (Boolean(event.shiftKey) !== wantShift) return false;
  if (Boolean(event.altKey) !== wantAlt) return false;
  if (Boolean(event.ctrlKey) !== wantCtrl) return false;
  if (Boolean(event.metaKey) !== wantMeta) return false;
  return matchesKey(event, key);
}

/** The pressed letter by physical key (`KeyP` → `p`), so `G` chords survive a
 *  Cyrillic layout. */
export function eventLetter(event: KeyEventLike): string {
  if (event.code && /^Key[A-Z]$/.test(event.code)) return event.code.slice(3).toLowerCase();
  return event.key.toLowerCase();
}

/** Every shortcut with its default combo; settings can override each id. */
export const SHORTCUT_DEFAULTS = {
  palette: "Mod+K",
  sidebar: "Mod+B",
  editorArea: "Mod+Shift+B",
  newCluster: "Mod+N",
  nextCluster: "Mod+Shift+]",
  previousCluster: "Mod+Shift+[",
  nextEditorTab: "Ctrl+Tab",
  previousEditorTab: "Ctrl+Shift+Tab",
  search: "Mod+F",
  tableSearch: "/",
  selectAll: "Mod+A",
  closeTab: "Mod+W",
  newTerminal: "Mod+T",
  newTerminalContext: "Mod+Shift+T",
  pasteTerminal: "Mod+V",
  settings: "Mod+,",
  help: "?",
  dismiss: "Escape",
} as const;

export type ShortcutId = keyof typeof SHORTCUT_DEFAULTS;

export const SHORTCUT_LABELS: Record<ShortcutId, string> = {
  palette: "Command palette",
  sidebar: "Collapse or expand the resource catalog",
  editorArea: "Minimize or restore the editor area",
  newCluster: "New cluster tab",
  nextCluster: "Next cluster tab",
  previousCluster: "Previous cluster tab",
  nextEditorTab: "Next editor tab",
  previousEditorTab: "Previous editor tab",
  search: "Focus search",
  tableSearch: "Focus the table search",
  selectAll: "Select all rows",
  closeTab: "Close active tab, else the cluster tab",
  newTerminal: "New local terminal",
  newTerminalContext: "New terminal in a chosen context",
  pasteTerminal: "Paste into terminal",
  settings: "Settings",
  help: "Keyboard shortcut overlay",
  dismiss: "Close dialog / active tab",
};

let shortcutOverrides: Partial<Record<ShortcutId, string>> = {};

/** Apply the user's overrides (called when settings load or change). */
export function setShortcutOverrides(overrides: Record<string, string> | undefined): void {
  const next: Partial<Record<ShortcutId, string>> = {};
  for (const [id, spec] of Object.entries(overrides ?? {})) {
    if (!(id in SHORTCUT_DEFAULTS) || typeof spec !== "string") continue;
    next[id as ShortcutId] = spec.slice(0, 40);
  }
  shortcutOverrides = next;
}

/** The active combo for a command; an empty string means "unassigned". */
export function shortcutSpec(id: ShortcutId): string {
  return Object.prototype.hasOwnProperty.call(shortcutOverrides, id)
    ? shortcutOverrides[id]!
    : SHORTCUT_DEFAULTS[id];
}

/** Every shortcut; components read `SHORTCUTS.palette` as before. */
export const SHORTCUTS = new Proxy(SHORTCUT_DEFAULTS, {
  get(target, property, receiver) {
    if (typeof property === "string" && property in target) {
      return shortcutSpec(property as ShortcutId);
    }
    return Reflect.get(target, property, receiver);
  },
}) as typeof SHORTCUT_DEFAULTS;

const NAMED_KEYS: Record<string, string> = {
  " ": "Space",
  spacebar: "Space",
  escape: "Escape",
  esc: "Escape",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
};

/** Turn a keydown into the `Mod+Shift+K` spelling used by settings. */
export function eventToShortcut(
  event: KeyEventLike,
  platform: PlatformName = currentPlatform(),
): string | null {
  const raw = event.key;
  if (!raw || ["Shift", "Control", "Alt", "Meta", "CapsLock", "Dead", "Unidentified"].includes(raw)) {
    return null;
  }
  const mac = platformIsMac(platform);
  const parts: string[] = [];
  if (mac ? event.metaKey : event.ctrlKey) parts.push("Mod");
  if (mac && event.ctrlKey) parts.push("Ctrl");
  if (!mac && event.metaKey) parts.push("Meta");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey && raw !== "?") parts.push("Shift");

  const named = NAMED_KEYS[raw.toLowerCase()];
  const key = named ?? (raw.length === 1 ? raw.toUpperCase() : raw);
  parts.push(key);
  return parts.join("+");
}

/** `g`-chord destinations, shared by the handler and the overlay. */
export const GO_TO: Array<{ letter: string; keys: string; label: string; kind?: string }> = [
  { letter: "o", keys: "G O", label: "Go to cluster Overview" },
  { letter: "p", keys: "G P", label: "Go to Pods", kind: "Pod" },
  { letter: "d", keys: "G D", label: "Go to Deployments", kind: "Deployment" },
  { letter: "s", keys: "G S", label: "Go to Services", kind: "Service" },
  { letter: "j", keys: "G J", label: "Go to Jobs", kind: "Job" },
  { letter: "c", keys: "G C", label: "Go to ConfigMaps", kind: "ConfigMap" },
  { letter: "n", keys: "G N", label: "Go to Nodes", kind: "Node" },
  { letter: "x", keys: "G X", label: "Go to Secrets", kind: "Secret" },
  { letter: "i", keys: "G I", label: "Go to Ingresses", kind: "Ingress" },
];

/** Terminal copy: ⌘C on macOS, Ctrl+Shift+C elsewhere (Ctrl+C stays the
 *  interrupt key, so a Windows/Linux shell keeps working). */
export function terminalCopySpec(platform: PlatformName = currentPlatform()): string {
  return platformIsMac(platform) ? "Mod+C" : "Ctrl+Shift+C";
}

export interface ShortcutRow {
  keys: string;
  label: string;
  /** How two sequences in `keys` relate: a chord (`G` then `P`, the default)
   *  or two alternatives for the same action (`↑` or `↓`). */
  chain?: "then" | "or";
}

export function shortcutGroups(platform: PlatformName = currentPlatform()): Array<{ title: string; rows: ShortcutRow[] }> {
  return [
    {
      title: "Navigation",
      rows: [
        { keys: SHORTCUTS.palette, label: "Command palette / global resource search" },
        { keys: SHORTCUTS.sidebar, label: "Collapse or expand the resource catalog" },
        { keys: SHORTCUTS.editorArea, label: "Minimize or restore the editor area" },
        { keys: SHORTCUTS.newCluster, label: "New cluster tab (open catalog)" },
        { keys: SHORTCUTS.nextCluster, label: "Next cluster tab" },
        { keys: SHORTCUTS.previousCluster, label: "Previous cluster tab" },
        { keys: SHORTCUTS.nextEditorTab, label: "Next editor tab" },
        { keys: SHORTCUTS.previousEditorTab, label: "Previous editor tab" },
        ...GO_TO.map((entry) => ({ keys: entry.keys, label: entry.label })),
        { keys: SHORTCUTS.tableSearch, label: "Focus the table search" },
        { keys: SHORTCUTS.search, label: "Focus search (catalog or table)" },
        { keys: SHORTCUTS.help, label: "This shortcut overlay" },
      ],
    },
    {
      title: "Resources",
      rows: [
        { keys: "ArrowUp ArrowDown", label: "Move the row highlight", chain: "or" },
        { keys: "Enter", label: "Open the highlighted resource" },
        { keys: SHORTCUTS.selectAll, label: "Select all rows" },
        { keys: SHORTCUTS.dismiss, label: "Close active tab / menu" },
        { keys: SHORTCUTS.closeTab, label: "Close active tab, else the cluster tab" },
      ],
    },
    {
      title: "Terminal",
      rows: [
        { keys: SHORTCUTS.newTerminal, label: "New local terminal" },
        { keys: SHORTCUTS.newTerminalContext, label: "New terminal in a chosen context" },
        { keys: SHORTCUTS.search, label: "Terminal search" },
        { keys: terminalCopySpec(platform), label: "Copy terminal selection" },
        { keys: SHORTCUTS.pasteTerminal, label: "Paste into terminal" },
      ],
    },
    {
      title: "Application",
      rows: [
        { keys: SHORTCUTS.settings, label: "Settings" },
        { keys: SHORTCUTS.dismiss, label: "Close dialog / palette" },
      ],
    },
  ];
}
