import { describe, expect, it } from "vitest";
import { setCurrentLanguage, tr, translate } from "../../src/renderer/lib/i18n";

describe("renderer i18n", () => {
  it("uses English as the source language and translates known Russian entries", () => {
    expect(translate("en", "Settings")).toBe("Settings");
    expect(translate("en", "Language")).toBe("Language");
    expect(translate("ru", "Settings")).toBe("Настройки");
    expect(translate("ru", "Language")).toBe("Язык");
  });

  it("falls back to English for missing Russian entries", () => {
    expect(translate("ru", "Some future UI label")).toBe("Some future UI label");
  });

  it("interpolates placeholders and supports switching the active language", () => {
    expect(translate("ru", "Found: {path}", { path: "/bin/zsh" })).toBe("Найдено: /bin/zsh");
    setCurrentLanguage("ru");
    expect(tr("Close")).toBe("Закрыть");
    setCurrentLanguage("en");
    expect(tr("Close")).toBe("Close");
  });
});
