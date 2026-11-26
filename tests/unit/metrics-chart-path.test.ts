import { describe, expect, it } from "vitest";
import { metricsAreaPath, metricsLinePath } from "../../src/renderer/design-system/components/MetricsChart";

describe("metrics chart paths", () => {
  it("closes the area through both bottom corners instead of diagonally", () => {
    const path = metricsAreaPath(
      [
        { x: 0, y: 20 },
        { x: 50, y: 10 },
        { x: 100, y: 30 },
      ],
      60,
    );
    expect(path).toBe("M0.00,20.00 L50.00,10.00 L100.00,30.00 L100.00,60 L0.00,60 Z");
    // The old bug started with M(first, baseline) and then M(first, y); the
    // fill then closed from the last bottom corner straight to the first point.
    expect(path.startsWith("M0.00,60")).toBe(false);
  });

  it("returns an empty path for no points", () => {
    expect(metricsAreaPath([], 40)).toBe("");
    expect(metricsLinePath([])).toBe("");
  });
});
