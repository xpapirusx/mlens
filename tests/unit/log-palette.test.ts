import { describe, expect, it } from "vitest";
import {
  LOG_PALETTE_DARK,
  LOG_PALETTE_LIGHT,
  LOG_PALETTE_THEME,
  resolveLogPalette,
} from "../../src/renderer/features/resource-details/logs/log-palette";

describe("resolveLogPalette", () => {
  it("keeps the theme surface, the vivid error ramp and a theme-tinted INFO", () => {
    const dark = resolveLogPalette(true);
    expect(dark.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(dark.textPrimary).toBe(LOG_PALETTE_THEME.textPrimary);
    expect(dark.levelTextError).toBe(LOG_PALETTE_DARK.levelTextError);
    // INFO mixes the level blue with --color-brand at use time.
    expect(dark.levelTextInfo).toBe("log-info-text");
    expect(dark.levelBadgeInfo).toContain("log-info-surface");
    expect(dark.levelActiveInfo).toContain("log-info-border");
    expect(dark.levelBadgeError).toBe(LOG_PALETTE_DARK.levelBadgeError);

    const light = resolveLogPalette(false);
    expect(light.containerBg).toBe(LOG_PALETTE_THEME.containerBg);
    expect(light.levelTextError).toBe(LOG_PALETTE_LIGHT.levelTextError);
    expect(light.levelTextInfo).toBe("log-info-text");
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
