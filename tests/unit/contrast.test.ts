import { describe, expect, it } from "vitest";
import {
  BRAND_DARK_TEXT,
  BRAND_LIGHT_TEXT,
  contrastRatio,
  contrastTextFor,
  parseCssColor,
  relativeLuminance,
} from "../../src/renderer/lib/contrast";

describe("parseCssColor", () => {
  it("parses hex, rgb and hsl", () => {
    expect(parseCssColor("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssColor("#7c93ff")).toEqual({ r: 124, g: 147, b: 255 });
    expect(parseCssColor("rgb(12, 15, 19)")).toEqual({ r: 12, g: 15, b: 19 });
    expect(parseCssColor("hsl(227, 100%, 74%)")).toEqual({ r: 122, g: 151, b: 255 });
    expect(parseCssColor("not-a-color")).toBeNull();
  });
});

describe("contrast", () => {
  it("computes WCAG extremes", () => {
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1);
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBeCloseTo(0);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21);
  });

  it("picks readable text for the brand palette", () => {
    expect(contrastTextFor("#7c93ff")).toBe(BRAND_DARK_TEXT);
    expect(contrastTextFor("#3b5bdb")).toBe(BRAND_LIGHT_TEXT);
    expect(contrastTextFor("#00a7a0")).toBe(BRAND_DARK_TEXT);
    expect(contrastTextFor("#ffdd2d")).toBe(BRAND_DARK_TEXT);
    expect(contrastTextFor("#ec022e")).toBe(BRAND_LIGHT_TEXT);
  });

  it("keeps every cluster swatch readable", () => {
    for (const swatch of ["#b91c1c", "#a16207", "#15803d", "#0369a1", "#334155"]) {
      const ratio = contrastRatio(swatch, contrastTextFor(swatch));
      expect(ratio, swatch).toBeGreaterThanOrEqual(4.5);
    }
  });
});
