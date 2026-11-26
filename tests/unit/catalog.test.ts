import { describe, expect, it } from "vitest";
import type { ApiResourceInfo } from "../../src/shared/types";
import {
  applyCatalogMoves,
  buildResourceGroups,
  CATEGORIES,
  catalogGroupKey,
  catalogKindKey,
} from "../../src/renderer/lib/catalog";

function resource(
  kind: string,
  apiVersion: string,
  options: Partial<ApiResourceInfo> = {},
): ApiResourceInfo {
  return {
    group: apiVersion.includes("/") ? apiVersion.split("/")[0] : "",
    version: apiVersion.includes("/") ? apiVersion.split("/")[1] : apiVersion,
    apiVersion,
    kind,
    plural: `${kind.toLowerCase()}s`,
    singular: kind.toLowerCase(),
    namespaced: true,
    verbs: ["get", "list", "watch"],
    shortNames: [],
    categories: [],
    isCrd: false,
    printerColumns: [],
    iconKey: kind.toLowerCase(),
    catalogGroup: "other",
    ...options,
  };
}

describe("resource catalog grouping", () => {
  const groups = buildResourceGroups([
    resource("Node", "v1", { namespaced: false }),
    resource("Pod", "v1"),
    resource("Deployment", "apps/v1"),
    resource("Namespace", "v1", { namespaced: false }),
    resource("Event", "v1"),
    resource("Role", "rbac.authorization.k8s.io/v1"),
    resource("CertificateSigningRequest", "certificates.k8s.io/v1", { namespaced: false }),
    resource("PriorityClass", "scheduling.k8s.io/v1", { namespaced: false }),
    resource("Lease", "coordination.k8s.io/v1"),
    resource("ConfigMap", "v1"),
    resource("Service", "v1"),
    resource("PersistentVolumeClaim", "v1"),
    resource("CustomResourceDefinition", "apiextensions.k8s.io/v1", { namespaced: false }),
    resource("VSTask", "example.com/v1", { isCrd: true, catalogGroup: "custom:example.com" }),
  ]);

  const byId = new Map(groups.map((group) => [group.id, group]));

  it("keeps the desktop grouping order", () => {
    expect(groups.map((group) => group.id)).toEqual([
      "nodes",
      "workloads",
      "config",
      "network",
      "storage",
      "access-control",
      "control",
      "helm",
      "custom",
    ]);
    expect(byId.get("access-control")?.title).toBe("Access");
    expect(byId.get("control")?.title).toBe("Cluster");
  });

  it("keeps Nodes as the only direct top-level resource row", () => {
    expect(byId.get("nodes")?.standalone).toBe(true);
    expect(byId.get("nodes")?.resources.map((entry) => entry.kind)).toEqual(["Node"]);
    expect(groups.some((group) => group.id === "namespaces" || group.id === "events")).toBe(false);
  });

  it("moves namespace, event and cluster machinery into Cluster", () => {
    const cluster = byId.get("control");
    expect(cluster?.resources.map((entry) => entry.kind).sort()).toEqual(
      ["Event", "Lease", "Namespace", "PriorityClass"].sort(),
    );
  });

  it("moves RBAC and CSR into Access", () => {
    const access = byId.get("access-control");
    expect(access?.resources.map((entry) => entry.kind).sort()).toEqual(
      ["CertificateSigningRequest", "Role"].sort(),
    );
  });

  it("keeps CRD definitions and custom API groups under Custom Resources", () => {
    const custom = byId.get("custom");
    expect(custom?.children?.map((child) => child.id)).toContain("custom:definitions");
    expect(custom?.children?.map((child) => child.id)).toContain("custom:example.com");
  });

  it("does not lose categories when the sidebar order is rebuilt", () => {
    expect(CATEGORIES.map((category) => category.id)).toEqual([
      "nodes",
      "workloads",
      "config",
      "network",
      "storage",
      "access-control",
      "control",
      "helm",
    ]);
  });
});

describe("catalog moves across groups", () => {
  const base = buildResourceGroups([
    resource("Node", "v1", { namespaced: false }),
    resource("Pod", "v1"),
    resource("Service", "v1"),
    resource("CustomResourceDefinition", "apiextensions.k8s.io/v1", { namespaced: false }),
    resource("VSTask", "example.com/v1", { isCrd: true, catalogGroup: "custom:example.com" }),
    resource("Widget", "other.io/v1", { isCrd: true, catalogGroup: "custom:other.io" }),
  ]);

  it("moves a kind into a Custom Resources API folder", () => {
    const moved = applyCatalogMoves(base, {
      [catalogKindKey({ apiVersion: "v1", kind: "Pod" })]: "custom:example.com",
    });
    const custom = moved.find((group) => group.id === "custom");
    const folder = custom?.children?.find((child) => child.id === "custom:example.com");
    expect(folder?.resources.some((entry) => entry.kind === "Pod")).toBe(true);
  });

  it("moves a CR to a built-in group", () => {
    const moved = applyCatalogMoves(base, {
      [catalogKindKey({ apiVersion: "example.com/v1", kind: "VSTask" })]: "network",
    });
    const network = moved.find((group) => group.id === "network");
    expect(network?.resources.some((entry) => entry.kind === "VSTask")).toBe(true);
  });

  it("moves a CRD folder to another top-level group", () => {
    const moved = applyCatalogMoves(base, {
      [catalogGroupKey("custom:example.com")]: "network",
    });
    const network = moved.find((group) => group.id === "network");
    expect(network?.children?.some((child) => child.id === "custom:example.com")).toBe(true);
  });

  it("reorders kinds inside a group", () => {
    const grouped = buildResourceGroups([
      resource("Pod", "v1"),
      resource("Deployment", "apps/v1"),
      resource("StatefulSet", "apps/v1"),
    ]);
    const workloads = grouped.find((group) => group.id === "workloads");
    const defaultOrder = workloads?.resources.map((entry) => entry.kind) ?? [];
    expect(defaultOrder.indexOf("Pod")).toBeLessThan(defaultOrder.indexOf("Deployment"));

    const moved = applyCatalogMoves(grouped, {}, {
      workloads: [
        catalogKindKey({ apiVersion: "apps/v1", kind: "Deployment" }),
        catalogKindKey({ apiVersion: "apps/v1", kind: "StatefulSet" }),
        catalogKindKey({ apiVersion: "v1", kind: "Pod" }),
      ],
    });
    expect(moved.find((group) => group.id === "workloads")?.resources.map((entry) => entry.kind)).toEqual([
      "Deployment",
      "StatefulSet",
      "Pod",
    ]);
  });
});
