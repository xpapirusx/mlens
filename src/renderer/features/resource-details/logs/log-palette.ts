import { createContext, useContext } from "react";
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

export const LogPaletteContext = createContext<LogPalette>(LOG_PALETTE_DARK);

export function useLogPalette(): LogPalette {
  return useContext(LogPaletteContext);
}

export function resolveLogPalette(mode: "match" | "dark" | "light", appDark: boolean): LogPalette {
  if (mode === "dark") return LOG_PALETTE_DARK;
  if (mode === "light") return LOG_PALETTE_LIGHT;
  return appDark ? LOG_PALETTE_DARK : LOG_PALETTE_LIGHT;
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
