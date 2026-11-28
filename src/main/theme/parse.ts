import { parse as parseYaml } from "yaml";
import type { CustomTheme, CustomThemeVariant, ThemeColorMap } from "@shared/types";

const NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Tokens a theme may set. Fonts, spacing, motion and shell geometry are not
 * colors and must never be overridden by a theme file. */
const TOKEN_PREFIXES = [
  "bg-",
  "text-",
  "border-",
  "color-",
  "status-",
  "danger-",
  "selection-",
  "chart-",
  "terminal-",
  "ansi-",
  "glow-",
];
const TOKEN_EXACT = new Set([
  "accent",
  "accent-light",
  "accent-muted",
  "accent-text",
  "brand-rgb",
  "brand-contrast",
  "warning-text",
  "glow-brand",
]);

const TERMINAL_KEYS = new Set([
  "background",
  "foreground",
  "cursor",
  "cursorAccent",
  "selectionBackground",
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
]);

export interface ParsedThemeFile {
  theme: CustomTheme;
  file: string;
}

function allowedToken(name: string): boolean {
  return TOKEN_EXACT.has(name) || TOKEN_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function colorMap(raw: unknown, label: string, allowed: (name: string) => boolean): ThemeColorMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${label} must be a mapping of token names to colors`);
  }
  const out: ThemeColorMap = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed(name)) throw new Error(`${label}: token "${name}" is not a theme color token`);
    if (typeof value !== "string" || !COLOR.test(value.trim())) {
      throw new Error(`${label}: "${name}" must be a hex color (#rgb, #rrggbb or #rrggbbaa)`);
    }
    out[name] = value.trim();
  }
  if (Object.keys(out).length === 0) throw new Error(`${label} must set at least one color`);
  return out;
}

function variant(raw: unknown, label: string): CustomThemeVariant {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${label} must be an object`);
  }
  const value = raw as Record<string, unknown>;
  const colors = colorMap(value.colors, `${label}.colors`, allowedToken);
  const terminalColors =
    value.terminalColors === undefined
      ? undefined
      : colorMap(value.terminalColors, `${label}.terminalColors`, (name) => TERMINAL_KEYS.has(name));
  return { colors, ...(terminalColors ? { terminalColors } : {}) };
}

function stringValue(value: unknown, label: string, required = false): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error(`${label} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new Error(`${label} must be a string`);
  return value.trim();
}

/**
 * Validate one theme document. Parsing and validation are pure so the format
 * can be unit-tested without an Electron app; the store only does file I/O.
 */
export function parseThemeDocument(text: string): CustomTheme {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (error) {
    throw new Error(`Invalid YAML/JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("A theme must be a single YAML or JSON object");
  }
  const root = raw as Record<string, unknown>;
  if (root.apiVersion !== "mlens.app/v1") throw new Error('apiVersion must be "mlens.app/v1"');
  if (root.kind !== "Theme") throw new Error('kind must be "Theme"');

  const metadata = root.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("metadata must be an object");
  }
  const meta = metadata as Record<string, unknown>;
  const name = stringValue(meta.name, "metadata.name", true)!;
  if (!NAME.test(name) || name.length > 63) {
    throw new Error(
      "metadata.name must be lowercase letters, digits and dashes, 1–63 characters, starting and ending with a letter or digit",
    );
  }

  const spec = root.spec;
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw new Error("spec must be an object");
  }
  const value = spec as Record<string, unknown>;
  const displayName = stringValue(value.displayName, "spec.displayName", true)!;
  const dark = value.dark === undefined ? undefined : variant(value.dark, "spec.dark");
  const light = value.light === undefined ? undefined : variant(value.light, "spec.light");
  if (!dark && !light) throw new Error("spec needs a dark and/or a light variant");

  const labels =
    meta.labels && typeof meta.labels === "object" && !Array.isArray(meta.labels)
      ? Object.fromEntries(
          Object.entries(meta.labels as Record<string, unknown>)
            .filter(([, entry]) => typeof entry === "string")
            .map(([key, entry]) => [key, entry as string]),
        )
      : undefined;
  const annotations =
    meta.annotations && typeof meta.annotations === "object" && !Array.isArray(meta.annotations)
      ? Object.fromEntries(
          Object.entries(meta.annotations as Record<string, unknown>)
            .filter(([, entry]) => typeof entry === "string")
            .map(([key, entry]) => [key, entry as string]),
        )
      : undefined;

  return {
    apiVersion: "mlens.app/v1",
    kind: "Theme",
    metadata: {
      name,
      ...(labels && Object.keys(labels).length ? { labels } : {}),
      ...(annotations && Object.keys(annotations).length ? { annotations } : {}),
    },
    spec: {
      displayName,
      ...(stringValue(value.description, "spec.description")
        ? { description: stringValue(value.description, "spec.description") }
        : {}),
      ...(stringValue(value.author, "spec.author")
        ? { author: stringValue(value.author, "spec.author") }
        : {}),
      ...(dark ? { dark } : {}),
      ...(light ? { light } : {}),
    },
  };
}
