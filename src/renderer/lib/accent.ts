import { contrastTextFor } from "./contrast";

/** Accent presets chosen to read on both light and dark Radar surfaces. */
export const ACCENT_PRESETS: Array<{ label: string; value: string }> = [
  { label: "Indigo", value: "#3b5bdb" },
  { label: "Blue", value: "#1d4ed8" },
  { label: "Teal", value: "#0f766e" },
  { label: "Green", value: "#15803d" },
  { label: "Amber", value: "#b45309" },
  { label: "Orange", value: "#c2410c" },
  { label: "Red", value: "#b91c1c" },
  { label: "Violet", value: "#6d28d9" },
];

const PROPS = [
  "color-brand",
  "color-brand-light",
  "accent",
  "accent-light",
  "accent-text",
  "brand-contrast",
];
let applied = false;

/**
 * Accent is an override on top of the active theme (built-in or custom).
 * Remove the inline properties so the theme's own brand wins again.
 */
export function clearAccentOverride(): void {
  if (!applied) return;
  const root = document.documentElement;
  for (const name of PROPS) root.style.removeProperty(`--${name}`);
  applied = false;
}

/**
 * Apply a user accent. `--accent-text` is mixed toward the current body text
 * so links and active labels stay readable on the theme surface; filled
 * controls get an automatic black/white label.
 */
export function applyAccentOverride(accent: string, dark: boolean): void {
  clearAccentOverride();
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return;
  const root = document.documentElement;
  const toward = dark ? "#ffffff" : "#000000";
  root.style.setProperty("--color-brand", accent);
  root.style.setProperty(
    "--color-brand-light",
    `color-mix(in srgb, ${accent} 80%, ${toward})`,
  );
  root.style.setProperty("--accent", accent);
  root.style.setProperty(
    "--accent-light",
    `color-mix(in srgb, ${accent} 80%, ${toward})`,
  );
  root.style.setProperty(
    "--accent-text",
    `color-mix(in srgb, ${accent} 62%, var(--text-primary))`,
  );
  root.style.setProperty("--brand-contrast", contrastTextFor(accent));
  applied = true;
}
