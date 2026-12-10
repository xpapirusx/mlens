import { describe, expect, it } from "vitest";
import {
  LOG_PALETTE_DARK,
  LOG_PALETTE_LIGHT,
  LOG_PALETTE_THEME,
  resolveLogPalette,
} from "../../src/renderer/features/resource-details/logs/log-palette";

describe("resolveLogPalette", () => {
  it("keeps the theme surface but restores the vivid level ramp", () => {
    const dark = resolveLogPalette(true);
    expect(dark.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(dark.textPrimary).toBe(LOG_PALETTE_THEME.textPrimary);
    expect(dark.levelTextError).toBe(LOG_PALETTE_DARK.levelTextError);
    expect(dark.levelTextInfo).toBe(LOG_PALETTE_DARK.levelTextInfo);
    expect(dark.levelBadgeError).toBe(LOG_PALETTE_DARK.levelBadgeError);

    const light = resolveLogPalette(false);
    expect(light.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(light.levelTextError).toBe(LOG_PALETTE_LIGHT.levelTextError);
    expect(light.levelTextInfo).toBe(LOG_PALETTE_LIGHT.levelTextInfo);
    expect(light.colorScheme).toBe("light");
  });

  it("uses a named theme's own light/dark variant", () => {
    const dracula = resolveLogPalette(false, "dracula");
    expect(dracula.colorScheme).toBe("dark");
    expect(dracula.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(dracula.levelTextError).toBe(LOG_PALETTE_DARK.levelTextError);

    const white = resolveLogPalette(true, "white");
    expect(white.colorScheme).toBe("light");
    expect(white.levelTextError).toBe(LOG_PALETTE_LIGHT.levelTextError);
  });
});
