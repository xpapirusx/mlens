import { describe, expect, it } from "vitest";
import { TOOLTIP_TEXT_LIMIT, clipTooltipText } from "../../src/renderer/lib/text";

describe("clipTooltipText", () => {
  it("keeps short values and clamps long ones to the tooltip budget", () => {
    expect(clipTooltipText("Not ready")).toBe("Not ready");
    const long = "x".repeat(TOOLTIP_TEXT_LIMIT + 200);
    const clipped = clipTooltipText(long);
    expect(clipped).toHaveLength(TOOLTIP_TEXT_LIMIT + 1);
    expect(clipped.endsWith("…")).toBe(true);
  });

  it("honours a custom limit", () => {
    expect(clipTooltipText("abcdef", 3)).toBe("abc…");
  });
});
