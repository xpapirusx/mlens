import { describe, expect, it } from "vitest";
import {
  CLUSTER_COLOR_PALETTE,
  clusterColor,
  clusterColorRuleMatches,
  resolveClusterColor,
} from "../../src/renderer/lib/cluster-color";

describe("clusterColor", () => {
  it("is deterministic so a cluster keeps its colour across views and restarts", () => {
    expect(clusterColor("production")).toBe("hsl(202, 60%, 27%)");
    expect(clusterColor("production")).toBe(clusterColor("production"));
    expect(clusterColor("dev")).toBe("hsl(116, 60%, 27%)");
  });

  it("always emits a dark, white-text-safe swatch", () => {
    for (const name of ["prod", "dev", "staging", "msk-aaa-preprod-1", ""]) {
      expect(clusterColor(name)).toMatch(/^hsl\(\d{1,3}, 60%, 27%\)$/);
    }
  });

  it("separates realistic cluster names", () => {
    const names = ["prod", "dev", "staging", "msk-1", "msk-2", "eu-west", "us-east"];
    expect(new Set(names.map(clusterColor)).size).toBe(names.length);
  });

  it("offers a fixed dark palette for manual colours", () => {
    expect(CLUSTER_COLOR_PALETTE).toHaveLength(12);
    for (const color of CLUSTER_COLOR_PALETTE) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("clusterColorRuleMatches", () => {
  it("matches regular expressions case-insensitively and unanchored", () => {
    expect(clusterColorRuleMatches("^msk-", "msk-prod-1")).toBe(true);
    expect(clusterColorRuleMatches("^MSK-", "msk-prod-1")).toBe(true);
    expect(clusterColorRuleMatches("prod", "my-production")).toBe(true);
    expect(clusterColorRuleMatches("^prod$", "my-production")).toBe(false);
  });

  it("treats a bare glob as a wildcard", () => {
    expect(clusterColorRuleMatches("*prod*", "msk-aaa-preprod-1")).toBe(true);
    expect(clusterColorRuleMatches("*prod*", "msk-dev-1")).toBe(false);
  });

  it("keeps escaped dots literal", () => {
    expect(clusterColorRuleMatches("msk\\.prod", "msk.prod")).toBe(true);
    expect(clusterColorRuleMatches("msk\\.prod", "msk-prod")).toBe(false);
  });
});

describe("resolveClusterColor", () => {
  const rules = [
    { pattern: "prod", color: "#b91c1c" },
    { pattern: "prod", color: "#15803d" },
    { pattern: "^dev", color: "#0369a1" },
  ];

  it("gives a manual colour the highest priority", () => {
    expect(resolveClusterColor("c1", "prod-1", { c1: "#a21caf" }, rules)).toBe("#a21caf");
  });

  it("uses the first matching rule in list order", () => {
    expect(resolveClusterColor("c2", "prod-1", {}, rules)).toBe("#b91c1c");
    expect(resolveClusterColor("c2", "dev-1", {}, rules)).toBe("#0369a1");
  });

  it("matches rules against the extra context as well as the name", () => {
    expect(resolveClusterColor("c3", "cluster-a", {}, rules, "prod-eu")).toBe("#b91c1c");
  });

  it("falls back to the seeded colour", () => {
    expect(resolveClusterColor("c4", "staging", {}, rules)).toBe(clusterColor("staging"));
    expect(resolveClusterColor("c4", "prod-1", { other: "#a21caf" }, rules)).toBe("#b91c1c");
  });
});
