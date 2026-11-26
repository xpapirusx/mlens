import { describe, expect, it } from "vitest";
import {
  yamlEditorIndentOptions,
  yamlEditorLineHeight,
  yamlEditorTabSize,
} from "../../src/renderer/lib/yaml-editor";

describe("yamlEditorLineHeight", () => {
  it("keeps a stable 1.5× line box for common editor sizes", () => {
    expect(yamlEditorLineHeight(12)).toBe(18);
    expect(yamlEditorLineHeight(13)).toBe(20);
    expect(yamlEditorLineHeight(16)).toBe(24);
  });

  it("never returns a line box smaller than the glyph height", () => {
    expect(yamlEditorLineHeight(6)).toBe(10);
    expect(yamlEditorLineHeight(40)).toBe(60);
  });
});

describe("yamlEditorTabSize", () => {
  it("uses the configured YAML tab width", () => {
    expect(yamlEditorTabSize(2)).toBe(2);
    expect(yamlEditorTabSize(4)).toBe(4);
  });

  it("falls back to two spaces for invalid values", () => {
    expect(yamlEditorTabSize(undefined)).toBe(2);
    expect(yamlEditorTabSize(0)).toBe(2);
    expect(yamlEditorTabSize(-4)).toBe(2);
    expect(yamlEditorTabSize(2.5)).toBe(2);
    expect(yamlEditorTabSize(20)).toBe(2);
  });
});

describe("yamlEditorIndentOptions", () => {
  it("uses fixed spaces and no format-on-paste/type", () => {
    expect(yamlEditorIndentOptions(4)).toEqual({
      detectIndentation: false,
      insertSpaces: true,
      tabSize: 4,
      autoIndent: "full",
      formatOnPaste: false,
      formatOnType: false,
    });
  });

  it("defaults invalid tab sizes to 2 spaces", () => {
    expect(yamlEditorIndentOptions(undefined).tabSize).toBe(2);
    expect(yamlEditorIndentOptions(99).tabSize).toBe(2);
  });
});
