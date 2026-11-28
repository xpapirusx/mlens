import { describe, expect, it } from "vitest";
import { parseThemeDocument } from "../../src/main/theme/parse";

const valid = `apiVersion: mlens.app/v1
kind: Theme
metadata:
  name: nord-test
spec:
  displayName: Nord test
  dark:
    colors:
      bg-base: "#2e3440"
      bg-surface: "#3b4252"
      text-primary: "#eceff4"
      color-brand: "#88c0d0"
    terminalColors:
      background: "#2e3440"
      brightBlue: "#8fbcbb"
  light:
    colors:
      bg-base: "#eceff4"
      text-primary: "#2e3440"
`;

describe("parseThemeDocument", () => {
  it("normalizes a valid YAML theme", () => {
    const theme = parseThemeDocument(valid);
    expect(theme.metadata.name).toBe("nord-test");
    expect(theme.spec.displayName).toBe("Nord test");
    expect(theme.spec.dark?.colors["bg-base"]).toBe("#2e3440");
    expect(theme.spec.dark?.terminalColors?.brightBlue).toBe("#8fbcbb");
    expect(theme.spec.light?.colors["text-primary"]).toBe("#2e3440");
  });

  it("accepts JSON because JSON is YAML", () => {
    const theme = parseThemeDocument(
      JSON.stringify({
        apiVersion: "mlens.app/v1",
        kind: "Theme",
        metadata: { name: "json-theme" },
        spec: { displayName: "JSON theme", dark: { colors: { "bg-base": "#000" } } },
      }),
    );
    expect(theme.metadata.name).toBe("json-theme");
  });

  it("rejects the wrong apiVersion/kind and missing variants", () => {
    expect(() =>
      parseThemeDocument(valid.replace("mlens.app/v1", "freelens.app/v1")),
    ).toThrow(/apiVersion/);
    expect(() => parseThemeDocument(valid.replace("kind: Theme", "kind: Config"))).toThrow(/kind/);
    expect(() =>
      parseThemeDocument(`apiVersion: mlens.app/v1
kind: Theme
metadata: { name: empty }
spec: { displayName: Empty }`),
    ).toThrow(/dark and\/or a light/);
  });

  it("rejects invalid colors and non-color tokens", () => {
    expect(() =>
      parseThemeDocument(valid.replace('"#2e3440"', '"rebeccapurple"')),
    ).toThrow(/hex color/);
    expect(() =>
      parseThemeDocument(valid.replace("bg-base", "font-sans")),
    ).toThrow(/not a theme color token/);
  });

  it("rejects an unsafe theme name", () => {
    expect(() => parseThemeDocument(valid.replace("nord-test", "../escape"))).toThrow(
      /metadata.name/,
    );
  });
});
