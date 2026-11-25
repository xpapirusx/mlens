import { describe, expect, it } from "vitest";
import type { ApiResourceInfo } from "../../src/shared/types";
import { buildResourceGroups, CATEGORIES } from "../../src/renderer/lib/catalog";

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
