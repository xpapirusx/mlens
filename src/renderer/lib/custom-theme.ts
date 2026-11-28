import type { CustomTheme, CustomThemeVariant, ThemeMode } from "@shared/types";
import { contrastTextFor } from "./contrast";

const applied = new Set<string>();

/** Remove the tokens a previous custom theme wrote inline. */
export function clearCustomTheme(): void {
  const root = document.documentElement;
  for (const name of applied) root.style.removeProperty(`--${name}`);
  applied.clear();
  delete root.dataset.customTheme;
}

export interface ResolvedCustomTheme {
  variant: CustomThemeVariant;
  dark: boolean;
}

/**
 * Pick the variant for the current mode. A single-variant theme always uses
 * that variant (and its light/dark mode), whatever the app preference is.
 */
export function resolveCustomThemeVariant(
  theme: CustomTheme,
  mode: ThemeMode,
  systemDark: boolean,
): ResolvedCustomTheme | null {
  const { dark, light } = theme.spec;
  if (dark && light) {
    const useDark = mode === "dark" || (mode === "system" && systemDark);
    return { variant: useDark ? dark : light, dark: useDark };
  }
  if (dark) return { variant: dark, dark: true };
  if (light) return { variant: light, dark: false };
  return null;
}

/**
 * Apply a custom theme's shell tokens. Built-in theme classes are removed by
 * the caller, so unspecified tokens fall back to the Radar base contract.
 */
export function applyCustomTheme(
  theme: CustomTheme,
  variant: CustomThemeVariant,
  dark: boolean,
): void {
  clearCustomTheme();
  const root = document.documentElement;
  for (const [name, value] of Object.entries(variant.colors)) {
    root.style.setProperty(`--${name}`, value);
    applied.add(name);
  }
  const brand = variant.colors["color-brand"] ?? (dark ? "#7c93ff" : "#3b5bdb");
  root.style.setProperty("--brand-contrast", contrastTextFor(brand));
  applied.add("brand-contrast");

  // The console and log ANSI tokens are shared CSS variables; a custom theme
  // can override them without needing a second renderer palette.
  const terminal = variant.terminalColors;
  if (terminal) {
    if (terminal.background) {
      root.style.setProperty("--terminal-bg", terminal.background);
      applied.add("terminal-bg");
    }
    if (terminal.foreground) {
      root.style.setProperty("--terminal-text", terminal.foreground);
      applied.add("terminal-text");
    }
    const ansi: Record<string, string> = {
      black: "--ansi-black",
      red: "--ansi-red",
      green: "--ansi-green",
      yellow: "--ansi-yellow",
      blue: "--ansi-blue",
      magenta: "--ansi-magenta",
      cyan: "--ansi-cyan",
      white: "--ansi-white",
      brightBlack: "--ansi-bright-black",
      brightRed: "--ansi-bright-red",
      brightGreen: "--ansi-bright-green",
      brightYellow: "--ansi-bright-yellow",
      brightBlue: "--ansi-bright-blue",
      brightMagenta: "--ansi-bright-magenta",
      brightCyan: "--ansi-bright-cyan",
      brightWhite: "--ansi-bright-white",
    };
    for (const [key, token] of Object.entries(ansi)) {
      const value = terminal[key];
      if (!value) continue;
      root.style.setProperty(token, value);
      applied.add(token.slice(2));
    }
  }
  root.dataset.customTheme = theme.metadata.name;
}
