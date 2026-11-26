import { describe, expect, it } from "vitest";
import { resourceStatus } from "../../src/renderer/lib/status";

describe("integration status mappings", () => {
  it("summarises Trivy vulnerability severity", () => {
    const status = resourceStatus({
      apiVersion: "aquasecurity.github.io/v1alpha1",
      kind: "VulnerabilityReport",
      report: { summary: { CRITICAL: 2, HIGH: 1, MEDIUM: 4, LOW: 8 } },
    });
    expect(status.text).toBe("2C · 1H");
    expect(status.tone).toBe("error");
  });

  it("marks a clean Trivy config audit as passed", () => {
    const status = resourceStatus({
      apiVersion: "aquasecurity.github.io/v1alpha1",
      kind: "ConfigAuditReport",
      report: { summary: {}, checks: [{ success: true }, { success: true }] },
    });
    expect(status.text).toBe("Passed");
    expect(status.tone).toBe("success");
  });

  it("reads Kyverno policy-report counts", () => {
    const status = resourceStatus({
      apiVersion: "wgpolicyk8s.io/v1alpha2",
      kind: "PolicyReport",
      summary: { fail: 2, warn: 1, pass: 9, error: 0, skip: 0 },
    });
    expect(status.text).toBe("2 fail · 1 warn");
    expect(status.tone).toBe("error");
  });

  it("maps the Velero phase and error/warning detail", () => {
    const status = resourceStatus({
      apiVersion: "velero.io/v1",
      kind: "Backup",
      status: { phase: "PartiallyFailed", errors: 2, warnings: 1 },
    });
    expect(status.text).toBe("PartiallyFailed");
    expect(status.tone).toBe("error");
    expect(status.detail).toContain("2 errors");
  });

  it("maps Contour HTTPProxy validity", () => {
    const status = resourceStatus({
      apiVersion: "projectcontour.io/v1",
      kind: "HTTPProxy",
      status: { currentStatus: "valid", description: "Valid HTTPProxy" },
    });
    expect(status.text).toBe("valid");
    expect(status.tone).toBe("success");
  });
});
