/**
 * WCAG contrast helpers shared by the shell chrome and the cluster avatars.
 *
 * Theme tokens resolve through CSS, so the brand text colour is normally
 * expressed as a `light-dark()` token. User-chosen cluster colours are raw
 * values (hex from the picker, HSL from the seeded FNV palette, or rgb), so
 * those need a small parser and a luminance decision at render time.
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Dark text used on bright brand colours; matches `--bg-base` in dark mode. */
export const BRAND_DARK_TEXT = "#0c0f13";
/** Light text used on deep brand colours. */
export const BRAND_LIGHT_TEXT = "#ffffff";

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.max(0, Math.min(100, saturation)) / 100;
  const l = Math.max(0, Math.min(100, lightness)) / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - chroma / 2;
  const [r, g, b] =
    h < 60
      ? [chroma, x, 0]
      : h < 120
        ? [x, chroma, 0]
        : h < 180
          ? [0, chroma, x]
          : h < 240
            ? [0, x, chroma]
            : h < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];
  return {
    r: clampChannel((r + m) * 255),
    g: clampChannel((g + m) * 255),
    b: clampChannel((b + m) * 255),
  };
}

/** Parse the colour forms the shell produces: #rgb, #rrggbb, rgb(), hsl(). */
export function parseCssColor(value: string | null | undefined): Rgb | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(text);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3) digits = digits.split("").map((part) => part + part).join("");
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
    };
  }

  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(text);
  if (rgb) {
    return {
      r: clampChannel(Number(rgb[1])),
      g: clampChannel(Number(rgb[2])),
      b: clampChannel(Number(rgb[3])),
    };
  }

  const hsl = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(text);
  if (hsl) return hslToRgb(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]));

  return null;
}

/** WCAG relative luminance (sRGB). */
export function relativeLuminance(color: Rgb): number {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours. */
export function contrastRatio(first: string, second: string): number | null {
  const a = parseCssColor(first);
  const b = parseCssColor(second);
  if (!a || !b) return null;
  const firstLuminance = relativeLuminance(a);
  const secondLuminance = relativeLuminance(b);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

/**
 * Pick the label colour with the higher contrast against a background.
 * Whichever wins is always >= 4.5:1 for opaque sRGB backgrounds, which keeps
 * hotbar tiles and catalog avatars readable for light manual colours too.
 */
export function contrastTextFor(
  background: string,
  light: string = BRAND_LIGHT_TEXT,
  dark: string = BRAND_DARK_TEXT,
): string {
  const lightRatio = contrastRatio(background, light) ?? 0;
  const darkRatio = contrastRatio(background, dark) ?? 0;
  return darkRatio > lightRatio ? dark : light;
}
