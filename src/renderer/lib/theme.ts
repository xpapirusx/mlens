import { useEffect, useState } from "react";
import type { AppSettings, ColorTheme, ThemeMode } from "@shared/types";

/**
 * The one list of colour themes. AppShell applies `theme-<name>` classes from
 * it and Settings renders the picker from it, so the two cannot drift.
 */
export const COLOR_THEME_OPTIONS: Array<{ value: ColorTheme; label: string }> = [
  { value: "radar", label: "Default" },
  { value: "dracula", label: "Dracula" },
  { value: "freelens", label: "Teal" },
  { value: "proton", label: "Proton" },
  { value: "synthwave", label: "Synthwave '84" },
  { value: "islands", label: "Dark Islands" },
  { value: "github", label: "GitHub" },
  { value: "github-light", label: "GitHub Light" },
  { value: "white", label: "White" },
  { value: "night-owl", label: "Night Owl" },
  { value: "material", label: "Material" },
  { value: "one-dark-pro", label: "One Dark Pro" },
  { value: "one-dark", label: "One Dark" },
  { value: "catppuccin", label: "Catppuccin" },
  { value: "jellybeans", label: "Jellybeans" },
  { value: "ayu", label: "Ayu" },
  { value: "ayu-mirage", label: "Ayu Mirage" },
  { value: "graphite", label: "Graphite" },
  { value: "solarized", label: "Solarized" },
  { value: "high-contrast", label: "High Contrast" },
  { value: "adwaita", label: "Adwaita" },
  { value: "copilot", label: "Copilot" },
  { value: "min", label: "Min" },
  { value: "aura", label: "Aura" },
  { value: "slack", label: "Slack" },
  { value: "bluloco", label: "Bluloco Dark" },
  { value: "om", label: "Om Theme" },
  { value: "vim", label: "Vim" },
  { value: "t-theme", label: "T Theme" },
  { value: "t-theme-black", label: "T Black" },
  { value: "tg-theme", label: "TG Theme" },
  { value: "tg-theme-black", label: "TG Black" },
  { value: "m-theme", label: "M Theme" },
  { value: "m-theme-black", label: "M Black" },
];

export const COLOR_THEMES = COLOR_THEME_OPTIONS.map((option) => option.value);

/** Mini-swatch colours for the Settings theme picker (from themes.css). */
export const THEME_PREVIEWS: Record<string, { bg: string; surface: string; accent: string }> = {
  radar: { bg: "#0c0f13", surface: "#14181e", accent: "#7c93ff" },
  dracula: { bg: "#282a36", surface: "#21222c", accent: "#bd93f9" },
  freelens: { bg: "#1e2124", surface: "#262b2f", accent: "#00a7a0" },
  proton: { bg: "#0f1419", surface: "#161c26", accent: "#5e9eff" },
  synthwave: { bg: "#262335", surface: "#2a2139", accent: "#ff7edb" },
  islands: { bg: "#181a1d", surface: "#202226", accent: "#548af7" },
  github: { bg: "#0d1117", surface: "#161b22", accent: "#58a6ff" },
  "github-light": { bg: "#ffffff", surface: "#f6f8fa", accent: "#d73a49" },
  white: { bg: "#ffffff", surface: "#fbfbfc", accent: "#2563eb" },
  "night-owl": { bg: "#011627", surface: "#0b2942", accent: "#82aaff" },
  material: { bg: "#1b1e23", surface: "#22262c", accent: "#4fc3f7" },
  "one-dark-pro": { bg: "#23272e", surface: "#2a2f37", accent: "#61afef" },
  "one-dark": { bg: "#282c34", surface: "#2c313a", accent: "#61afef" },
  catppuccin: { bg: "#1e1e2e", surface: "#313244", accent: "#cba6f7" },
  jellybeans: { bg: "#151515", surface: "#1f1f1f", accent: "#8197bf" },
  ayu: { bg: "#0d1017", surface: "#131721", accent: "#ffb454" },
  "ayu-mirage": { bg: "#1f2430", surface: "#242936", accent: "#ffcc66" },
  graphite: { bg: "#1c1c1c", surface: "#232323", accent: "#8ab4f8" },
  solarized: { bg: "#002b36", surface: "#073642", accent: "#268bd2" },
  "high-contrast": { bg: "#000000", surface: "#0a0a0a", accent: "#ffff00" },
  adwaita: { bg: "#1e1e1e", surface: "#303030", accent: "#78aeed" },
  copilot: { bg: "#232a2f", surface: "#1f2529", accent: "#89ddff" },
  min: { bg: "#1f1f1f", surface: "#242424", accent: "#79b8ff" },
  aura: { bg: "#15141b", surface: "#1d1b26", accent: "#a277ff" },
  slack: { bg: "#3e313c", surface: "#493a46", accent: "#3e9689" },
  bluloco: { bg: "#282c34", surface: "#25272d", accent: "#3691ff" },
  om: { bg: "#13141f", surface: "#181928", accent: "#bd93f9" },
  vim: { bg: "#282828", surface: "#32302f", accent: "#fabd2f" },
  "t-theme": { bg: "#ffffff", surface: "#f3f4f4", accent: "#ffdd2d" },
  "t-theme-black": { bg: "#17181a", surface: "#1d1e20", accent: "#ffdd2d" },
  "tg-theme": { bg: "#ffffff", surface: "#f4f5f6", accent: "#3390ec" },
  "tg-theme-black": { bg: "#0e1621", surface: "#17212b", accent: "#3390ec" },
  "m-theme": { bg: "#ffffff", surface: "#f2f3f7", accent: "#ec022e" },
  "m-theme-black": { bg: "#1d2023", surface: "#2c3135", accent: "#fa5154" },
};

export function isForcedLightTheme(colorTheme: string | undefined): boolean {
  return (
    colorTheme === "github-light" ||
    colorTheme === "white" ||
    colorTheme === "t-theme" ||
    colorTheme === "tg-theme" ||
    colorTheme === "m-theme"
  );
}

export function isForcedDarkTheme(colorTheme: string | undefined): boolean {
  return (colorTheme ?? "radar") !== "radar" && !isForcedLightTheme(colorTheme);
}

/** Effective light/dark for the shell, including named themes' forced mode. */
export function resolveDarkMode(
  colorTheme: string | undefined,
  mode: ThemeMode,
  systemDark: boolean,
): boolean {
  if (isForcedLightTheme(colorTheme)) return false;
  if (isForcedDarkTheme(colorTheme)) return true;
  return mode === "dark" || (mode === "system" && systemDark);
}

/** A named theme always pins the light/dark palette it was designed for. */
export function themeForcesMode(colorTheme: string | undefined): "light" | "dark" | null {
  if ((colorTheme ?? "radar") === "radar") return null;
  return isForcedLightTheme(colorTheme) ? "light" : "dark";
}

export function useSystemPrefersDark(): boolean {
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return systemDark;
}

export function useEffectiveDark(settings: AppSettings | null): boolean {
  const systemDark = useSystemPrefersDark();
  return resolveDarkMode(settings?.colorTheme, settings?.theme ?? "system", systemDark);
}

/**
 * The single theme toggle used by the top bar and the command palette.
 * Named themes are either dark-only or light-only, so a real toggle has to
 * land on Default in the requested mode; the label says so.
 */
export function themeToggle(
  settings: AppSettings | null,
  effectiveDark: boolean,
): { mode: "light" | "dark"; label: string } {
  const mode = effectiveDark ? "light" : "dark";
  const named = (settings?.colorTheme ?? "radar") !== "radar";
  return {
    mode,
    label: named ? `Switch to Default ${mode} theme` : `Switch to ${mode} theme`,
  };
}
