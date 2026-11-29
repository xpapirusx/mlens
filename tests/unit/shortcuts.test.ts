import { describe, expect, it } from "vitest";
import {
  GO_TO,
  SHORTCUTS,
  eventLetter,
  matchesShortcut,
  shortcutAria,
  shortcutSequences,
  shortcutText,
  shortcutTokens,
} from "../../src/renderer/lib/shortcuts";

/** Only the fields the matcher reads; the DOM type is not needed. */
function key(
  value: string,
  options: { code?: string; ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {},
) {
  return {
    key: value,
    code: options.code,
    ctrlKey: Boolean(options.ctrl),
    metaKey: Boolean(options.meta),
    altKey: Boolean(options.alt),
    shiftKey: Boolean(options.shift),
  };
}

describe("shortcut labels", () => {
  it("writes Mod as ⌘ on macOS and Ctrl on Windows/Linux", () => {
    expect(shortcutTokens("Mod+Shift+B", "darwin")).toEqual(["⌘", "⇧", "B"]);
    expect(shortcutTokens("Mod+Shift+B", "win32")).toEqual(["Ctrl", "Shift", "B"]);
    expect(shortcutTokens("Mod+Shift+B", "linux")).toEqual(["Ctrl", "Shift", "B"]);
  });

  it("omits the separator on macOS and uses + elsewhere", () => {
    expect(shortcutText(SHORTCUTS.palette, "darwin")).toBe("⌘K");
    expect(shortcutText(SHORTCUTS.palette, "win32")).toBe("Ctrl+K");
    expect(shortcutText(SHORTCUTS.nextCluster, "darwin")).toBe("⌘⇧]");
    expect(shortcutText(SHORTCUTS.nextCluster, "linux")).toBe("Ctrl+Shift+]");
  });

  it("keeps the same combo on every OS, with the local Ctrl spelling", () => {
    expect(shortcutText(SHORTCUTS.nextEditorTab, "darwin")).toBe("⌃Tab");
    expect(shortcutText(SHORTCUTS.nextEditorTab, "win32")).toBe("Ctrl+Tab");
    expect(shortcutText(SHORTCUTS.dismiss, "darwin")).toBe("Esc");
  });

  it("uses platform symbol keys for arrows and Enter", () => {
    expect(shortcutText("ArrowUp ArrowDown", "darwin")).toBe("↑ ↓");
    expect(shortcutText("ArrowUp ArrowDown", "win32")).toBe("↑ ↓");
    expect(shortcutText("Enter", "darwin")).toBe("↵");
    expect(shortcutText("Enter", "win32")).toBe("Enter");
  });

  it("renders a chord as one group per step", () => {
    expect(shortcutSequences("G P", "win32")).toEqual([["G"], ["P"]]);
    expect(shortcutSequences(SHORTCUTS.editorArea, "darwin")).toEqual([["⌘", "⇧", "B"]]);
  });

  it("maps a combo to aria-keyshortcuts", () => {
    expect(shortcutAria("Mod+K", "darwin")).toBe("Meta+K");
    expect(shortcutAria("Mod+K", "win32")).toBe("Control+K");
    expect(shortcutAria("G P", "win32")).toBe("");
  });
});

describe("matchesShortcut", () => {
  it("is strict about the platform modifier", () => {
    // ⌘K on macOS, Ctrl+K on Windows/Linux — and not the other way round.
    expect(matchesShortcut(key("k", { meta: true, code: "KeyK" }), "Mod+K", "darwin")).toBe(true);
    expect(matchesShortcut(key("k", { ctrl: true, code: "KeyK" }), "Mod+K", "darwin")).toBe(false);
    expect(matchesShortcut(key("k", { ctrl: true, code: "KeyK" }), "Mod+K", "win32")).toBe(true);
    expect(matchesShortcut(key("k", { meta: true, code: "KeyK" }), "Mod+K", "win32")).toBe(false);
  });

  it("does not treat a superset of modifiers as a match", () => {
    expect(matchesShortcut(key("b", { ctrl: true, shift: true, code: "KeyB" }), "Mod+B", "win32")).toBe(false);
    expect(matchesShortcut(key("b", { ctrl: true, code: "KeyB" }), "Mod+Shift+B", "win32")).toBe(false);
    expect(matchesShortcut(key("b", { ctrl: true, shift: true, code: "KeyB" }), "Mod+Shift+B", "win32")).toBe(true);
  });

  it("matches shifted brackets by physical key", () => {
    expect(matchesShortcut(key("}", { ctrl: true, shift: true, code: "BracketRight" }), "Mod+Shift+]", "linux")).toBe(true);
    expect(matchesShortcut(key("{", { ctrl: true, shift: true, code: "BracketLeft" }), "Mod+Shift+[", "linux")).toBe(true);
    expect(matchesShortcut(key("}", { ctrl: true, shift: true, code: "BracketRight" }), "Mod+Shift+[", "linux")).toBe(false);
  });

  it("keeps Ctrl+Tab the same on both platforms", () => {
    expect(matchesShortcut(key("Tab"), "Ctrl+Tab", "darwin")).toBe(false);
    expect(matchesShortcut(key("Tab", { ctrl: true }), "Ctrl+Tab", "darwin")).toBe(true);
    expect(matchesShortcut(key("Tab", { ctrl: true, shift: true }), "Ctrl+Tab", "win32")).toBe(false);
    expect(matchesShortcut(key("Tab", { ctrl: true, shift: true }), "Ctrl+Shift+Tab", "win32")).toBe(true);
  });

  it("matches ? regardless of how the layout reports Shift", () => {
    expect(matchesShortcut(key("?", { shift: true, code: "Slash" }), "?", "win32")).toBe(true);
  });

  it("matches letters on the physical key so a Cyrillic layout still works", () => {
    expect(matchesShortcut(key("п", { code: "KeyG" }), "G", "win32")).toBe(true);
    expect(matchesShortcut(key("п", { code: "KeyG" }), "G O", "win32")).toBe(false);
    expect(eventLetter({ key: "п", code: "KeyG" })).toBe("g");
    expect(eventLetter({ key: "z" })).toBe("z");
  });

  it("gives every Go To chord a distinct letter", () => {
    const letters = new Set(GO_TO.map((entry) => entry.letter));
    expect(letters.size).toBe(GO_TO.length);
  });
});
