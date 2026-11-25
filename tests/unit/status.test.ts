import { describe, expect, it } from "vitest";
import { classifyStatusText, conditionToneFor, genericStatus, resourceStatus } from "../../src/renderer/lib/status";

describe("status classification", () => {
  it("classifies the four generic tones", () => {
    expect(classifyStatusText("Running")).toBe("success");
    expect(classifyStatusText("Ready")).toBe("success");
    expect(classifyStatusText("Preparing")).toBe("warning");
    expect(classifyStatusText("Terminating")).toBe("warning");
    expect(classifyStatusText("Error")).toBe("error");
    expect(classifyStatusText("Warning")).toBe("error");
    expect(classifyStatusText("NotReady")).toBe("error");
    expect(classifyStatusText("SomethingOdd")).toBeNull();
  });

  it("keeps Available=False with Preparing amber, not red", () => {
    const status = genericStatus({
      apiVersion: "example.com/v1",
      kind: "VSTask",
      status: {
        activeVSTask: "vst-1",
        conditions: [
          {
            type: "Available",
            status: "False",
            reason: "Preparing",
            message: "host preparing",
            lastTransitionTime: "2026-11-23T13:49:43Z",
          },
        ],
      },
    });
    expect(status.text).toBe("Preparing");
    expect(status.tone).toBe("warning");
    expect(status.detail).toBe("host preparing");
  });

  it("uses grey for a condition that does not match a rule", () => {
    const status = genericStatus({
      apiVersion: "example.com/v1",
      kind: "VSTask",
      status: { conditions: [{ type: "Available", status: "False" }] },
    });
    expect(status.tone).toBe("neutral");
  });

  it("conditionToneFor matches the overall status language", () => {
    expect(conditionToneFor({ type: "Available", status: "False", reason: "Preparing" })).toBe("warning");
    expect(conditionToneFor({ type: "Available", status: "False", reason: "Error" })).toBe("error");
    expect(conditionToneFor({ type: "Available", status: "True" })).toBe("success");
    expect(conditionToneFor({ type: "Available", status: "Unknown" })).toBe("neutral");
  });

  it("routes custom resources through the generic status", () => {
    expect(
      resourceStatus(
        {
          apiVersion: "example.com/v1",
          kind: "Node",
          status: { conditions: [{ type: "Available", status: "False", reason: "Preparing" }] },
        },
        "Node",
      ).tone,
    ).toBe("warning");
  });
});
