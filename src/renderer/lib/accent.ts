import { contrastRatio, contrastTextFor, parseCssColor, type Rgb } from "./contrast";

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

/** WCAG AA for body-size text; accent text is used for labels and links. */
const ACCENT_TEXT_MIN_CONTRAST = 4.5;
const ACCENT_TEXT_STEPS = 20;

function mixRgb(from: Rgb, to: Rgb, share: number): Rgb {
  return {
    r: Math.round(from.r + (to.r - from.r) * share),
    g: Math.round(from.g + (to.g - from.g) * share),
    b: Math.round(from.b + (to.b - from.b) * share),
  };
}

function hexOf(color: Rgb): string {
  const channel = (value: number) => Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

/**
 * Accent-tinted text that still reads on the theme. A raw accent is fine as a
 * fill (the label colour flips with `--brand-contrast`), but as text it can
 * vanish — a black custom accent on a dark theme used to hide active labels
 * and links. Keep the accent hue while it passes AA against every surface and
 * then blend toward the theme body text until it does.
 */
export function readableAccentText(
  accent: string,
  dark: boolean,
  surfaces: string[],
  textColor?: string,
): string {
  const accentRgb = parseCssColor(accent);
  if (!accentRgb) return accent;
  const fallbackText = dark ? "#f2f4f7" : "#12161c";
  const target = parseCssColor(textColor ?? fallbackText) ?? (parseCssColor(fallbackText) as Rgb);
  const reference = surfaces.length > 0 ? surfaces : [dark ? "#0b0f1e" : "#ffffff"];
  for (let step = 0; step <= ACCENT_TEXT_STEPS; step += 1) {
    const color = hexOf(mixRgb(accentRgb, target, step / ACCENT_TEXT_STEPS));
    if (
      reference.every((surface) => (contrastRatio(color, surface) ?? 0) >= ACCENT_TEXT_MIN_CONTRAST)
    ) {
      return color;
    }
  }
  // A surface that cannot host any tinted text (mid-grey) gets the plain
  // black/white/text colour with the best worst-case contrast.
  let best = hexOf(target);
  let bestScore = -1;
  for (const candidate of [hexOf(target), "#ffffff", "#000000"]) {
    const score = Math.min(...reference.map((surface) => contrastRatio(candidate, surface) ?? 0));
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Resolve a theme colour token through the cascade, so `light-dark()` and
 * custom-theme variants give the value that is actually painted.
 */
function themeColor(property: string): string | null {
  if (typeof document === "undefined") return null;
  const probe = document.createElement("div");
  probe.style.cssText = `position:fixed;left:-10000px;top:0;width:1px;height:1px;background:var(${property})`;
  document.body.appendChild(probe);
  const value = window.getComputedStyle(probe).backgroundColor;
  probe.remove();
  return /^rgba?\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(value) ? null : value;
}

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
 * Apply a user accent. Filled controls get an automatic black/white label and
 * `--accent-text` is derived from the accent against the current surfaces, so
 * links and active labels stay readable for any picked colour.
 */
export function applyAccentOverride(accent: string, dark: boolean): void {
  clearAccentOverride();
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return;
  const root = document.documentElement;
  const toward = dark ? "#ffffff" : "#000000";
  const textColor = themeColor("--text-primary") ?? undefined;
  const surfaces = ["--bg-base", "--bg-sidebar", "--bg-surface", "--bg-elevated"]
    .map(themeColor)
    .filter((value): value is string => Boolean(value));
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
  root.style.setProperty("--accent-text", readableAccentText(accent, dark, surfaces, textColor));
  root.style.setProperty("--brand-contrast", contrastTextFor(accent));
  applied = true;
}
