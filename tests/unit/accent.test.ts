import { describe, expect, it } from "vitest";
import { readableAccentText } from "../../src/renderer/lib/accent";
import { contrastRatio } from "../../src/renderer/lib/contrast";

const DARK_SURFACES = ["rgb(20, 24, 30)", "rgb(16, 19, 24)", "rgb(28, 32, 40)"];
const LIGHT_SURFACES = ["rgb(245, 247, 250)", "rgb(255, 255, 255)", "rgb(235, 238, 244)"];
const DARK_TEXT = "rgb(242, 244, 247)";
const LIGHT_TEXT = "rgb(18, 22, 28)";

function worstRatio(color: string, surfaces: string[]): number {
  return Math.min(...surfaces.map((surface) => contrastRatio(color, surface) ?? 0));
}

describe("readableAccentText", () => {
  it("keeps an accent that already reads on the theme", () => {
    const text = readableAccentText("#9aacff", true, DARK_SURFACES, DARK_TEXT);
    expect(worstRatio(text, DARK_SURFACES)).toBeGreaterThanOrEqual(4.5);
    // A light accent stays the accent itself on a dark theme.
    expect(text).toBe("#9aacff");
  });

  it("rescues unreadable custom accents on dark themes", () => {
    for (const accent of ["#000000", "#101010", "#3b1d1d", "#14181e"]) {
      const text = readableAccentText(accent, true, DARK_SURFACES, DARK_TEXT);
      expect(worstRatio(text, DARK_SURFACES), accent).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("rescues unreadable custom accents on light themes", () => {
    for (const accent of ["#ffffff", "#fffde0", "#ffee00", "#f5f7fa"]) {
      const text = readableAccentText(accent, false, LIGHT_SURFACES, LIGHT_TEXT);
      expect(worstRatio(text, LIGHT_SURFACES), accent).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("passes AA for a saturated accent in both modes", () => {
    for (const accent of ["#3b5bdb", "#b45309", "#15803d", "#b91c1c"]) {
      expect(worstRatio(readableAccentText(accent, true, DARK_SURFACES, DARK_TEXT), DARK_SURFACES)).toBeGreaterThanOrEqual(4.5);
      expect(worstRatio(readableAccentText(accent, false, LIGHT_SURFACES, LIGHT_TEXT), LIGHT_SURFACES)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("falls back to the text colour when nothing else works", () => {
    // Mid-grey surfaces on both sides cannot host a tinted text colour.
    const text = readableAccentText("#777777", true, ["rgb(128, 128, 128)"], DARK_TEXT);
    expect(worstRatio(text, ["rgb(128, 128, 128)"])).toBeGreaterThanOrEqual(4.5);
  });
});
