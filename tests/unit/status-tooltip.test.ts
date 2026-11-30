import { describe, expect, it } from "vitest";
import {
  STATUS_TOOLTIP_CONDITION_LIMIT,
  clearStatusTooltipCache,
  summarizeConditions,
  truncateStatusText,
} from "../../src/renderer/lib/status-tooltip";
import { TOOLTIP_TEXT_LIMIT } from "../../src/renderer/lib/text";

describe("summarizeConditions", () => {
  it("keeps only the newest conditions and reports the real total", () => {
    const conditions = Array.from({ length: 15 }, (_, index) => ({
      type: `Condition${index}`,
      status: "True",
      lastTransitionTime: new Date(2026, 0, index + 1).toISOString(),
    }));
    const summary = summarizeConditions(conditions);
    expect(summary.conditionCount).toBe(15);
    expect(summary.conditions).toHaveLength(STATUS_TOOLTIP_CONDITION_LIMIT);
    // Newest first.
    expect(summary.conditions[0].type).toBe("Condition14");
    expect(summary.conditions.at(-1)?.type).toBe("Condition5");
  });

  it("clamps a huge condition message instead of carrying it into the table", () => {
    const message = "x".repeat(50_000);
    const summary = summarizeConditions([{ type: "Ready", status: "False", message }]);
    expect(summary.conditionCount).toBe(1);
    expect(summary.conditions[0].message?.length).toBeLessThanOrEqual(TOOLTIP_TEXT_LIMIT + 1);
    expect(summary.conditions[0].message?.endsWith("…")).toBe(true);
  });

  it("copes with missing fields and an empty list", () => {
    expect(summarizeConditions([])).toEqual({ conditions: [], conditionCount: 0 });
    const summary = summarizeConditions([{ status: 123 } as never]);
    expect(summary.conditions[0]).toEqual({
      type: undefined,
      status: undefined,
      reason: undefined,
      message: undefined,
      lastTransitionTime: undefined,
      lastUpdateTime: undefined,
    });
  });
});

describe("truncateStatusText", () => {
  it("leaves short text alone and clamps long text", () => {
    expect(truncateStatusText("Not ready")).toBe("Not ready");
    const clamped = truncateStatusText("y".repeat(5_000));
    expect(clamped.length).toBeLessThan(5_000);
    expect(clamped.endsWith("…")).toBe(true);
  });
});

describe("clearStatusTooltipCache", () => {
  it("can be called for one cluster or everything without touching IPC", () => {
    expect(() => clearStatusTooltipCache("/kube/config::one")).not.toThrow();
    expect(() => clearStatusTooltipCache()).not.toThrow();
  });
});
