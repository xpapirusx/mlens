import { createContext, useContext } from "react";
import { isForcedLightTheme } from "../../../lib/theme";
import type { LogLevel } from "./log-types";

/**
 * Logs are a console surface with a palette of their own, but it can follow the
 * app theme now. Static class strings so Tailwind's scanner sees every one.
 */
export interface LogPalette {
  colorScheme: "dark" | "light";
  containerBg: string;
  toolbarBg: string;
  toolbarBgMuted: string;
  menuBg: string;
  elevatedBg: string;
  border: string;
  borderLight: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textDisabled: string;
  textError: string;
  hoverBg: string;
  hoverSurface: string;
  hoverText: string;
  toolbarActive: string;
  /** Follow/Stop toggle active state; follows the log surface, not the app. */
  followActive: string;
  stopActive: string;
  currentMatchBg: string;
  levelActiveError: string;
  levelActiveWarn: string;
  levelActiveInfo: string;
  levelActiveDebug: string;
  levelActiveOther: string;
  levelBadgeError: string;
  levelBadgeWarn: string;
  levelBadgeInfo: string;
  levelBadgeDebug: string;
  levelBadgeNeutral: string;
  levelTextError: string;
  levelTextWarn: string;
  levelTextInfo: string;
  levelTextDebug: string;
  levelTextDefault: string;
  syntaxKey: string;
  syntaxString: string;
  syntaxNumber: string;
  syntaxBoolean: string;
  syntaxNull: string;
  /** Important menu classes for the portal panel (overrides menu-surface). */
  menuClass: string;
  menuText: string;
  menuMuted: string;
  menuHover: string;
  menuAccent: string;
  placeholder: string;
  optionBg: string;
}

export const LOG_PALETTE_DARK: LogPalette = {
  colorScheme: "dark",
  containerBg: "bg-slate-950",
  toolbarBg: "bg-slate-900",
  toolbarBgMuted: "bg-slate-900/60",
  menuBg: "bg-slate-900",
  elevatedBg: "bg-slate-800",

  border: "border-slate-800",
  borderLight: "border-slate-700",

  textPrimary: "text-slate-100",
  textSecondary: "text-slate-400",
  textTertiary: "text-slate-500",
  textDisabled: "text-slate-600",
  textError: "text-red-400",

  hoverBg: "hover:bg-slate-800",
  hoverSurface: "hover:bg-slate-800/50",
  hoverText: "hover:text-slate-100",
  toolbarActive: "bg-slate-700 text-slate-100 hover:bg-slate-600",

  followActive: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  stopActive: "border-amber-500/50 bg-amber-500/15 text-amber-300",
  currentMatchBg: "bg-yellow-500/10",

  levelActiveError: "bg-red-500/20 text-red-400 border-red-500/40",
  levelActiveWarn: "bg-amber-500/20 text-amber-400 border-amber-500/40",
  levelActiveInfo: "bg-blue-500/20 text-blue-400 border-blue-500/40",
  levelActiveDebug: "bg-slate-700 text-slate-300 border-slate-600",
  levelActiveOther: "bg-transparent text-slate-300 border-slate-500",

  levelBadgeError: "bg-red-500/20 text-red-400 border border-red-500/40",
  levelBadgeWarn: "bg-amber-500/20 text-amber-400 border border-amber-500/40",
  levelBadgeInfo: "bg-blue-500/20 text-blue-400 border border-blue-500/40",
  levelBadgeDebug: "bg-slate-700 text-slate-300 border border-slate-600",
  levelBadgeNeutral: "bg-slate-800 text-slate-400 border border-slate-700",

  levelTextError: "text-red-400",
  levelTextWarn: "text-amber-400",
  levelTextInfo: "text-blue-400",
  levelTextDebug: "text-slate-400",
  levelTextDefault: "text-slate-100",

  // Hex values tuned for the `bg-slate-950` container.
  syntaxKey: "#7cacf8",
  syntaxString: "#73c991",
  syntaxNumber: "#e5c07b",
  syntaxBoolean: "#c678dd",
  syntaxNull: "#808080",

  menuClass: "border-slate-700! bg-slate-900!",
  menuText: "text-slate-200",
  menuMuted: "text-slate-500",
  menuHover: "hover:bg-slate-800",
  menuAccent: "text-blue-400",
  placeholder: "placeholder:text-slate-600",
  optionBg: "bg-slate-900",
};

export const LOG_PALETTE_LIGHT: LogPalette = {
  colorScheme: "light",
  containerBg: "bg-white",
  toolbarBg: "bg-slate-100",
  toolbarBgMuted: "bg-slate-100/80",
  menuBg: "bg-white",
  elevatedBg: "bg-slate-100",

  border: "border-slate-200",
  borderLight: "border-slate-300",

  textPrimary: "text-slate-900",
  textSecondary: "text-slate-700",
  textTertiary: "text-slate-500",
  textDisabled: "text-slate-400",
  textError: "text-red-600",

  hoverBg: "hover:bg-slate-200",
  hoverSurface: "hover:bg-slate-100",
  hoverText: "hover:text-slate-900",
  toolbarActive: "bg-slate-300 text-slate-900 hover:bg-slate-400",

  followActive: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700",
  stopActive: "border-amber-500/40 bg-amber-500/15 text-amber-700",
  currentMatchBg: "bg-yellow-200/70",

  levelActiveError: "bg-red-500/15 text-red-700 border-red-500/40",
  levelActiveWarn: "bg-amber-500/20 text-amber-700 border-amber-500/40",
  levelActiveInfo: "bg-blue-500/15 text-blue-700 border-blue-500/40",
  levelActiveDebug: "bg-slate-200 text-slate-700 border-slate-300",
  levelActiveOther: "bg-transparent text-slate-600 border-slate-400",

  levelBadgeError: "bg-red-500/15 text-red-700 border border-red-500/40",
  levelBadgeWarn: "bg-amber-500/20 text-amber-700 border border-amber-500/40",
  levelBadgeInfo: "bg-blue-500/15 text-blue-700 border border-blue-500/40",
  levelBadgeDebug: "bg-slate-200 text-slate-700 border border-slate-300",
  levelBadgeNeutral: "bg-slate-100 text-slate-600 border border-slate-200",

  levelTextError: "text-red-600",
  levelTextWarn: "text-amber-700",
  levelTextInfo: "text-blue-700",
  levelTextDebug: "text-slate-500",
  levelTextDefault: "text-slate-900",

  // Hex values tuned for the `bg-white` container.
  syntaxKey: "#1f4f9c",
  syntaxString: "#1a7f37",
  syntaxNumber: "#a15c00",
  syntaxBoolean: "#7a3e9d",
  syntaxNull: "#6b7280",

  menuClass: "border-slate-300! bg-white!",
  menuText: "text-slate-800",
  menuMuted: "text-slate-500",
  menuHover: "hover:bg-slate-100",
  menuAccent: "text-blue-600",
  placeholder: "placeholder:text-slate-400",
  optionBg: "bg-white",
};

/**
 * Theme-following console palette. It uses the active shell tokens, so named
 * themes (White, Black, Dracula, GitHub Light…) and user themes all colour the
 * logs consistently. Forced Dark/Light keep the dedicated slate palettes.
 */
export const LOG_PALETTE_THEME: LogPalette = {
  colorScheme: "dark",
  containerBg: "bg-theme-base",
  toolbarBg: "bg-theme-surface",
  toolbarBgMuted: "bg-theme-surface/80",
  menuBg: "bg-theme-surface",
  elevatedBg: "bg-theme-elevated",

  border: "border-theme-border",
  borderLight: "border-theme-border-light",

  textPrimary: "text-theme-text-primary",
  textSecondary: "text-theme-text-secondary",
  textTertiary: "text-theme-text-tertiary",
  textDisabled: "text-theme-text-disabled",
  textError: "text-status-error",

  hoverBg: "hover:bg-theme-hover",
  hoverSurface: "hover:bg-theme-hover/60",
  hoverText: "hover:text-theme-text-primary",
  toolbarActive: "bg-theme-elevated text-theme-text-primary hover:bg-theme-hover",

  followActive: "border-status-success-border bg-status-success-bg text-status-success",
  stopActive: "border-status-warning-border bg-status-warning-bg text-status-warning",
  currentMatchBg: "bg-status-warning-bg",

  levelActiveError: "bg-status-error-bg text-status-error border-status-error-border",
  levelActiveWarn: "bg-status-warning-bg text-status-warning border-status-warning-border",
  levelActiveInfo: "bg-status-info-bg text-status-info border-status-info-border",
  levelActiveDebug: "bg-theme-elevated text-theme-text-secondary border-theme-border",
  levelActiveOther: "bg-transparent text-theme-text-secondary border-theme-border-light",

  levelBadgeError: "bg-status-error-bg text-status-error border border-status-error-border",
  levelBadgeWarn: "bg-status-warning-bg text-status-warning border border-status-warning-border",
  levelBadgeInfo: "bg-status-info-bg text-status-info border border-status-info-border",
  levelBadgeDebug: "bg-theme-elevated text-theme-text-secondary border border-theme-border",
  levelBadgeNeutral: "bg-theme-elevated text-theme-text-tertiary border border-theme-border",

  levelTextError: "text-status-error",
  levelTextWarn: "text-status-warning",
  levelTextInfo: "text-status-info",
  levelTextDebug: "text-theme-text-secondary",
  levelTextDefault: "text-theme-text-primary",

  syntaxKey: "var(--status-info-text)",
  syntaxString: "var(--status-success-text)",
  syntaxNumber: "var(--status-warning-text)",
  syntaxBoolean: "var(--status-violet-text)",
  syntaxNull: "var(--text-tertiary)",

  menuClass: "border-theme-border! bg-theme-surface!",
  menuText: "text-theme-text-primary",
  menuMuted: "text-theme-text-tertiary",
  menuHover: "hover:bg-theme-hover",
  menuAccent: "text-accent-text",
  placeholder: "placeholder:text-theme-text-tertiary",
  optionBg: "bg-theme-surface",
};

export const LogPaletteContext = createContext<LogPalette>(LOG_PALETTE_DARK);

export function useLogPalette(): LogPalette {
  return useContext(LogPaletteContext);
}

/** Theme-token surface + the vivid level ramp for the chosen light/dark side. */
function themeBackedPalette(dark: boolean): LogPalette {
  const levels = dark ? LOG_PALETTE_DARK : LOG_PALETTE_LIGHT;
  return {
    ...LOG_PALETTE_THEME,
    colorScheme: dark ? "dark" : "light",
    currentMatchBg: levels.currentMatchBg,
    levelActiveError: levels.levelActiveError,
    levelActiveWarn: levels.levelActiveWarn,
    levelActiveInfo: "log-info-surface log-info-text log-info-border",
    levelActiveDebug: levels.levelActiveDebug,
    levelActiveOther: levels.levelActiveOther,
    levelBadgeError: levels.levelBadgeError,
    levelBadgeWarn: levels.levelBadgeWarn,
    levelBadgeInfo: "log-info-surface log-info-text border log-info-border",
    levelBadgeDebug: levels.levelBadgeDebug,
    levelBadgeNeutral: levels.levelBadgeNeutral,
    levelTextError: levels.levelTextError,
    levelTextWarn: levels.levelTextWarn,
    levelTextInfo: "log-info-text",
    levelTextDebug: levels.levelTextDebug,
  };
}

export function resolveLogPalette(
  appDark: boolean,
  /** Named theme override; the log root also carries its `theme-*` class. */
  themeOverride = "",
): LogPalette {
  if (themeOverride) {
    // The default Radar palette is a light/dark pair; named themes are fixed.
    return themeBackedPalette(
      themeOverride === "radar" ? appDark : !isForcedLightTheme(themeOverride),
    );
  }
  // Match the shell for the surface, text and status colors, but keep the
  // familiar vivid level ramp: red errors, amber warnings, blue info. The
  // status contract is intentionally quieter and made the level colours look
  // washed out on theme surfaces.
  return themeBackedPalette(appDark);
}

/** Per-level content colour (the log text body, Radar-style). */
export function getLogLevelColor(level: LogLevel, palette: LogPalette = LOG_PALETTE_DARK): string {
  switch (level) {
    case "error":
      return palette.levelTextError;
    case "warn":
      return palette.levelTextWarn;
    case "info":
      return palette.levelTextInfo;
    case "debug":
      return palette.levelTextDebug;
    default:
      return palette.levelTextDefault;
  }
}
