import { describe, expect, it } from "vitest";
import {
  LOG_PALETTE_DARK,
  LOG_PALETTE_LIGHT,
  LOG_PALETTE_THEME,
  resolveLogPalette,
} from "../../src/renderer/features/resource-details/logs/log-palette";

describe("resolveLogPalette", () => {
  it("keeps the theme surface but restores the vivid level ramp", () => {
    const dark = resolveLogPalette("match", true);
    expect(dark.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(dark.textPrimary).toBe(LOG_PALETTE_THEME.textPrimary);
    expect(dark.levelTextError).toBe(LOG_PALETTE_DARK.levelTextError);
    expect(dark.levelTextInfo).toBe(LOG_PALETTE_DARK.levelTextInfo);
    expect(dark.levelBadgeError).toBe(LOG_PALETTE_DARK.levelBadgeError);

    const light = resolveLogPalette("match", false);
    expect(light.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(light.levelTextError).toBe(LOG_PALETTE_LIGHT.levelTextError);
    expect(light.levelTextInfo).toBe(LOG_PALETTE_LIGHT.levelTextInfo);
    expect(light.colorScheme).toBe("light");
  });

  it("still honours forced dark/light console modes", () => {
    expect(resolveLogPalette("dark", false)).toBe(LOG_PALETTE_DARK);
    expect(resolveLogPalette("light", true)).toBe(LOG_PALETTE_LIGHT);
  });
});
