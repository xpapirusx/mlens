import { describe, expect, it } from "vitest";
import {
  effectivePolicyTypeNames,
  effectivePolicyTypes,
  formatLabelSelector,
  formatNetworkPolicyPort,
  hasLabelSelector,
} from "../../src/renderer/lib/network-policy";

describe("effectivePolicyTypes", () => {
  it("honours declared policyTypes", () => {
    expect(effectivePolicyTypes({ policyTypes: ["Ingress"] })).toEqual({
      ingress: true,
      egress: false,
      explicit: true,
    });
    expect(effectivePolicyTypes({ policyTypes: ["Egress"] })).toEqual({
      ingress: false,
      egress: true,
      explicit: true,
    });
    expect(effectivePolicyTypes({ policyTypes: ["Ingress", "Egress"] })).toEqual({
      ingress: true,
      egress: true,
      explicit: true,
    });
  });

  it("defaults to Ingress, plus Egress when egress rules exist", () => {
    expect(effectivePolicyTypes({})).toEqual({ ingress: true, egress: false, explicit: false });
    expect(effectivePolicyTypes({ egress: [{}] })).toEqual({
      ingress: true,
      egress: true,
      explicit: false,
    });
  });

  it("does not guess from an empty or non-array policyTypes field", () => {
    expect(effectivePolicyTypes({ policyTypes: [] })).toEqual({
      ingress: true,
      egress: false,
      explicit: false,
    });
    expect(effectivePolicyTypes({ policyTypes: "Ingress" })).toEqual({
      ingress: true,
      egress: false,
      explicit: false,
    });
  });

  it("names the effective types in the documented order", () => {
    expect(effectivePolicyTypeNames({ policyTypes: ["Egress", "Ingress"] })).toEqual([
      "Ingress",
      "Egress",
    ]);
    expect(effectivePolicyTypeNames({})).toEqual(["Ingress"]);
  });
});

describe("formatNetworkPolicyPort", () => {
  it("formats a single port and a range", () => {
    expect(formatNetworkPolicyPort({ port: 80 })).toBe("TCP/80");
    expect(formatNetworkPolicyPort({ protocol: "UDP", port: 53 })).toBe("UDP/53");
    expect(formatNetworkPolicyPort({ port: 8000, endPort: 8100 })).toBe("TCP/8000-8100");
    expect(formatNetworkPolicyPort({ protocol: "SCTP", port: 9000, endPort: 9001 })).toBe(
      "SCTP/9000-9001",
    );
  });

  it("uses a wildcard for a missing port and ignores a range on a named port", () => {
    expect(formatNetworkPolicyPort({})).toBe("TCP/*");
    expect(formatNetworkPolicyPort(undefined)).toBe("TCP/*");
    expect(formatNetworkPolicyPort({ port: "http", endPort: 8080 })).toBe("TCP/http");
  });
});

describe("formatLabelSelector", () => {
  it("renders matchLabels and matchExpressions", () => {
    expect(
      formatLabelSelector({
        matchLabels: { app: "web", tier: "frontend" },
        matchExpressions: [
          { key: "env", operator: "In", values: ["prod", "staging"] },
          { key: "debug", operator: "DoesNotExist" },
        ],
      }),
    ).toBe("app=web, tier=frontend, env In (prod,staging), debug DoesNotExist");
  });

  it("treats an empty selector as all traffic", () => {
    expect(formatLabelSelector(undefined)).toBe("all");
    expect(formatLabelSelector(null)).toBe("all");
    expect(formatLabelSelector({})).toBe("all");
    expect(formatLabelSelector({ matchLabels: {} })).toBe("all");
    expect(formatLabelSelector({ matchExpressions: [] })).toBe("all");
  });
});

describe("hasLabelSelector", () => {
  it("detects label and expression selectors", () => {
    expect(hasLabelSelector({ matchLabels: { app: "web" } })).toBe(true);
    expect(hasLabelSelector({ matchExpressions: [{ key: "env", operator: "Exists" }] })).toBe(true);
    expect(hasLabelSelector({})).toBe(false);
    expect(hasLabelSelector(undefined)).toBe(false);
  });
});
