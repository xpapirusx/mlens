import { describe, expect, it } from "vitest";
import {
  MAX_ELLIPSIS_MEASURE_CHARS,
  fitMiddleEllipsis,
  previewMiddleEllipsis,
} from "../../src/renderer/lib/middle-ellipsis";

const byLength = (candidate: string): number => candidate.length;

describe("fitMiddleEllipsis", () => {
  it("returns the full value when it fits", () => {
    expect(fitMiddleEllipsis("short name", 100, byLength)).toBe("short name");
  });

  it("keeps both ends and fits the width", () => {
    const text = "prefix-that-is-long-and-important-0123456789abcdef-suffix";
    const result = fitMiddleEllipsis(text, 24, byLength);
    expect(result.length).toBeLessThanOrEqual(24);
    expect(result.startsWith("prefix")).toBe(true);
    expect(result.endsWith("suffix")).toBe(true);
    expect(result).toContain("…");
  });

  it("degrades to an ellipsis when even one character does not fit", () => {
    expect(fitMiddleEllipsis("abcdef", 0, byLength)).toBe("…");
  });

  it("measures a huge value a logarithmic number of times, not once per char", () => {
    const text = "x".repeat(200_000);
    let calls = 0;
    let sawFullLength = false;
    const result = fitMiddleEllipsis(text, 40, (candidate) => {
      calls += 1;
      if (candidate.length === text.length) sawFullLength = true;
      return candidate.length;
    });
    expect(result.length).toBeLessThanOrEqual(40);
    expect(calls).toBeLessThan(100);
    // The full 200 KB string is never handed to measure() or sliced in a loop.
    expect(sawFullLength).toBe(false);
    expect(result.length).toBeLessThanOrEqual(MAX_ELLIPSIS_MEASURE_CHARS);
  });

  it("handles empty input", () => {
    expect(fitMiddleEllipsis("", 100, byLength)).toBe("");
  });
});

describe("previewMiddleEllipsis", () => {
  it("bounds the first paint but keeps short values intact", () => {
    expect(previewMiddleEllipsis("short")).toBe("short");
    const preview = previewMiddleEllipsis("y".repeat(10_000));
    expect(preview.length).toBe(513);
    expect(preview.endsWith("…")).toBe(true);
  });
});
