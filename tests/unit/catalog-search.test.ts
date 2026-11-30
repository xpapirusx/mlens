import { describe, expect, it } from "vitest";
import type { ApiResourceInfo } from "@shared/types";
import { filterGroups, resourceMatchesSearch, type ResourceGroup } from "../../src/renderer/lib/catalog";

function resource(kind: string, apiVersion = "v1", isCrd = false): ApiResourceInfo {
  return {
    group: apiVersion.includes("/") ? apiVersion.split("/")[0] : "",
    version: apiVersion.includes("/") ? apiVersion.split("/").slice(1).join("/") : apiVersion,
    apiVersion,
    kind,
    plural: `${kind.toLowerCase()}s`,
    singular: kind.toLowerCase(),
    namespaced: true,
    verbs: ["list", "get"],
    shortNames: [],
    isCrd,
    printerColumns: [],
    iconKey: "Box",
    catalogGroup: isCrd ? "custom" : "workloads",
  };
}

const group = (id: string, title: string, resources: ApiResourceInfo[], children?: ResourceGroup[]): ResourceGroup =>
  ({
    id,
    title,
    icon: (() => null) as never,
    order: 0,
    resources,
    children,
    total: resources.length + (children?.reduce((sum, child) => sum + child.resources.length, 0) ?? 0),
  }) as ResourceGroup;

const CRD = "fleet.cattle.io/v1alpha1";
const workloads = group("workloads", "Workloads", [
  resource("Pod"),
  resource("Deployment", "apps/v1"),
  resource("ReplicaSet", "apps/v1"),
]);
const custom = group("custom", "Custom Resources", [], [
  group("custom:fleet.cattle.io", "Fleet Cattle", [
    resource("Bundle", CRD, true),
    resource("BundleDeployment", CRD, true),
  ]),
  group("custom:argoproj.io", "Argo", [resource("Application", "argoproj.io/v1alpha1", true)]),
]);
const groups = [workloads, custom];

describe("resourceMatchesSearch", () => {
  it("matches substrings, plural/short names and fuzzy subsequences", () => {
    expect(resourceMatchesSearch(resource("Deployment", "apps/v1"), "deploy")).toBe(true);
    expect(resourceMatchesSearch(resource("ReplicaSet", "apps/v1"), "rs")).toBe(true);
    expect(resourceMatchesSearch(resource("Bundle", CRD, true), "bndl")).toBe(true);
    expect(resourceMatchesSearch(resource("Bundle", CRD, true), "zzz")).toBe(false);
    expect(resourceMatchesSearch(resource("Deployment", "apps/v1"), "  ")).toBe(true);
  });
});

describe("filterGroups", () => {
  it("keeps the whole matching group, records the hit and dims the rest in the UI", () => {
    const result = filterGroups(groups, "replic");
    expect(result.groups.map((entry) => entry.id)).toEqual(["workloads"]);
    // All kinds stay visible so the group keeps its shape; only ReplicaSet matched.
    expect(result.groups[0].resources.map((entry) => entry.kind)).toEqual(["Pod", "Deployment", "ReplicaSet"]);
    expect([...result.matches]).toEqual(["apps/v1|ReplicaSet"]);
  });

  it("keeps only the CR folder with a hit, but shows all of that folder's kinds", () => {
    const result = filterGroups(groups, "bundle");
    expect(result.groups.map((entry) => entry.id)).toEqual(["custom"]);
    expect(result.groups[0].children?.map((child) => child.id)).toEqual(["custom:fleet.cattle.io"]);
    expect(result.groups[0].children?.[0].resources.map((entry) => entry.kind)).toEqual([
      "Bundle",
      "BundleDeployment",
    ]);
    expect([...result.matches]).toEqual([`${CRD}|Bundle`, `${CRD}|BundleDeployment`]);
  });

  it("a folder-title match highlights every kind in that folder", () => {
    const result = filterGroups(groups, "fleet");
    expect(result.groups.map((entry) => entry.id)).toEqual(["custom"]);
    expect(result.matches.size).toBe(2);
    expect(result.matches.has(`${CRD}|Bundle`)).toBe(true);
  });

  it("returns the original tree when the term is empty", () => {
    const result = filterGroups(groups, "   ");
    expect(result.groups).toBe(groups);
    expect(result.matches.size).toBe(0);
  });

  it("drops groups and folders with no hit", () => {
    expect(filterGroups(groups, "application").groups[0].children?.map((child) => child.id)).toEqual([
      "custom:argoproj.io",
    ]);
    expect(filterGroups(groups, "nothing-here").groups).toEqual([]);
  });
});
