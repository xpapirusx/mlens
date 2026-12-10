import { afterEach, describe, expect, it } from "vitest";
import {
  SHORTCUTS,
  SHORTCUT_DEFAULTS,
  eventToShortcut,
  matchesShortcut,
  setShortcutOverrides,
  shortcutSpec,
  shortcutText,
} from "../../src/renderer/lib/shortcuts";

afterEach(() => setShortcutOverrides({}));

describe("keyboard overrides", () => {
  it("uses defaults until an override is applied", () => {
    expect(shortcutSpec("palette")).toBe(SHORTCUT_DEFAULTS.palette);
    expect(SHORTCUTS.palette).toBe("Mod+K");
    setShortcutOverrides({ palette: "Mod+Shift+P" });
    expect(SHORTCUTS.palette).toBe("Mod+Shift+P");
    expect(shortcutText(SHORTCUTS.palette, "darwin")).toBe("⌘⇧P");
  });

  it("treats an empty override as unassigned", () => {
    setShortcutOverrides({ search: "" });
    expect(shortcutSpec("search")).toBe("");
    expect(matchesShortcut({ key: "f", metaKey: true }, SHORTCUTS.search, "darwin")).toBe(false);
  });

  it("ignores unknown ids", () => {
    setShortcutOverrides({ unknown: "Mod+U" });
    expect(shortcutSpec("palette")).toBe(SHORTCUT_DEFAULTS.palette);
  });
});

describe("eventToShortcut", () => {
  it("spells Mod and Shift for the platform", () => {
    expect(
      eventToShortcut({ key: "P", code: "KeyP", metaKey: true, shiftKey: true }, "darwin"),
    ).toBe("Mod+Shift+P");
    expect(
      eventToShortcut({ key: "P", code: "KeyP", ctrlKey: true, shiftKey: true }, "linux"),
    ).toBe("Mod+Shift+P");
  });

  it("handles named keys and ignores bare modifiers", () => {
    expect(eventToShortcut({ key: "Escape" }, "darwin")).toBe("Escape");
    expect(eventToShortcut({ key: " ", metaKey: true }, "darwin")).toBe("Mod+Space");
    expect(eventToShortcut({ key: "Shift", shiftKey: true }, "darwin")).toBeNull();
  });
});
