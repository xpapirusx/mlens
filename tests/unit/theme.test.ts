import { describe, expect, it } from "vitest";
import type { AppSettings } from "@shared/types";
import {
  COLOR_THEMES,
  COLOR_THEME_OPTIONS,
  THEME_PREVIEWS,
  isForcedDarkTheme,
  isForcedLightTheme,
  resolveDarkMode,
  themeForcesMode,
  themeToggle,
} from "../../src/renderer/lib/theme";

const LIGHT_THEMES = ["github-light", "white", "t-theme", "tg-theme", "m-theme"] as const;

describe("theme list", () => {
  it("has unique values and an option for every theme", () => {
    expect(new Set(COLOR_THEMES).size).toBe(COLOR_THEMES.length);
    expect(COLOR_THEMES).toEqual(COLOR_THEME_OPTIONS.map((option) => option.value));
  });

  it("keeps a preview swatch for every theme so the Settings picker cannot drift", () => {
    for (const theme of COLOR_THEMES) {
      expect(THEME_PREVIEWS[theme], theme).toMatchObject({
        bg: expect.stringMatching(/^#[0-9a-f]{6}$/i),
        surface: expect.stringMatching(/^#[0-9a-f]{6}$/i),
        accent: expect.stringMatching(/^#[0-9a-f]{6}$/i),
      });
    }
  });
});

describe("forced theme modes", () => {
  it("pins exactly the documented light themes", () => {
    for (const theme of LIGHT_THEMES) expect(isForcedLightTheme(theme), theme).toBe(true);
    for (const theme of ["radar", "dracula", "freelens", "proton", "github", "t-theme-black", "tg-theme-black", "m-theme-black"]) {
      expect(isForcedLightTheme(theme), theme).toBe(false);
    }
  });

  it("pins every other named theme to dark", () => {
    expect(isForcedDarkTheme("dracula")).toBe(true);
    expect(isForcedDarkTheme("freelens")).toBe(true);
    expect(isForcedDarkTheme("t-theme-black")).toBe(true);
    expect(isForcedDarkTheme("radar")).toBe(false);
    expect(isForcedDarkTheme(undefined)).toBe(false);
    for (const theme of LIGHT_THEMES) expect(isForcedDarkTheme(theme), theme).toBe(false);
  });

  it("reports the forced mode, or null for the default theme", () => {
    expect(themeForcesMode(undefined)).toBeNull();
    expect(themeForcesMode("radar")).toBeNull();
    for (const theme of LIGHT_THEMES) expect(themeForcesMode(theme), theme).toBe("light");
    expect(themeForcesMode("dracula")).toBe("dark");
    expect(themeForcesMode("t-theme-black")).toBe("dark");
  });
});

describe("resolveDarkMode", () => {
  it("follows the user choice for the default theme", () => {
    expect(resolveDarkMode("radar", "light", true)).toBe(false);
    expect(resolveDarkMode("radar", "dark", false)).toBe(true);
    expect(resolveDarkMode("radar", "system", true)).toBe(true);
    expect(resolveDarkMode("radar", "system", false)).toBe(false);
    expect(resolveDarkMode(undefined, "system", true)).toBe(true);
  });

  it("ignores the user choice for a pinned theme", () => {
    for (const theme of LIGHT_THEMES) {
      expect(resolveDarkMode(theme, "dark", true), theme).toBe(false);
      expect(resolveDarkMode(theme, "system", true), theme).toBe(false);
    }
    expect(resolveDarkMode("dracula", "light", false)).toBe(true);
    expect(resolveDarkMode("t-theme-black", "light", false)).toBe(true);
  });
});

describe("themeToggle", () => {
  it("switches the default theme to the opposite mode", () => {
    expect(themeToggle(null, true)).toEqual({ mode: "light", label: "Switch to light theme" });
    expect(themeToggle({ colorTheme: "radar" } as AppSettings, false)).toEqual({
      mode: "dark",
      label: "Switch to dark theme",
    });
  });

  it("lands on Default for a named theme and says so", () => {
    expect(themeToggle({ colorTheme: "dracula" } as AppSettings, true)).toEqual({
      mode: "light",
      label: "Switch to Default light theme",
    });
    expect(themeToggle({ colorTheme: "github-light" } as AppSettings, false)).toEqual({
      mode: "dark",
      label: "Switch to Default dark theme",
    });
  });
});
