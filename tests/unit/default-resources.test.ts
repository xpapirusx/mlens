import { describe, expect, it } from "vitest";
import {
  DEFAULT_KUBERNETES_VERSION,
  defaultKubernetesResources,
} from "../../src/shared/default-resources";
import { buildResourceGroups } from "../../src/renderer/lib/catalog";
import { ResourceCatalog } from "../../src/main/kubernetes/session";

describe("default Kubernetes 1.32 catalog", () => {
  const resources = defaultKubernetesResources();
  const key = (resource: { apiVersion: string; kind: string }) =>
    `${resource.apiVersion}|${resource.kind}`;

  it("is pinned to Kubernetes 1.32", () => {
    expect(DEFAULT_KUBERNETES_VERSION).toBe("1.32");
  });

  it("contains unique, listable, non-CRD resources with valid identity", () => {
    const keys = resources.map(key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const resource of resources) {
      expect(resource.verbs).toContain("list");
      expect(resource.isCrd).toBe(false);
      expect(resource.plural.length).toBeGreaterThan(0);
      expect(resource.singular.length).toBeGreaterThan(0);
      expect(resource.iconKey).toBe(resource.kind.toLowerCase());
      expect(resource.apiVersion).toBe(
        resource.group ? `${resource.group}/${resource.version}` : resource.version,
      );
    }
  });

  it("covers the core built-in groups at their Kubernetes 1.32 versions", () => {
    const find = (kind: string) => resources.find((resource) => resource.kind === kind);
    expect(find("Pod")).toMatchObject({
      apiVersion: "v1",
      plural: "pods",
      singular: "pod",
      namespaced: true,
      catalogGroup: "workloads",
    });
    expect(find("Node")).toMatchObject({
      apiVersion: "v1",
      namespaced: false,
      catalogGroup: "cluster",
    });
    expect(find("Deployment")).toMatchObject({
      apiVersion: "apps/v1",
      plural: "deployments",
      namespaced: true,
    });
    expect(find("CronJob")).toMatchObject({ apiVersion: "batch/v1", plural: "cronjobs" });
    expect(find("HorizontalPodAutoscaler")).toMatchObject({
      apiVersion: "autoscaling/v2",
      plural: "horizontalpodautoscalers",
      shortNames: ["hpa"],
    });
    expect(find("PodDisruptionBudget")).toMatchObject({ apiVersion: "policy/v1" });
    expect(find("Ingress")).toMatchObject({ apiVersion: "networking.k8s.io/v1", plural: "ingresses" });
    expect(find("CustomResourceDefinition")).toMatchObject({
      apiVersion: "apiextensions.k8s.io/v1",
      plural: "customresourcedefinitions",
      namespaced: false,
      shortNames: ["crd", "crds"],
    });
    expect(find("StorageClass")).toMatchObject({ apiVersion: "storage.k8s.io/v1", namespaced: false });
    expect(find("ValidatingAdmissionPolicy")).toMatchObject({
      apiVersion: "admissionregistration.k8s.io/v1",
      namespaced: false,
    });
  });

  it("does not include CRDs or optional/disabled API groups", () => {
    expect(resources.some((resource) => resource.isCrd)).toBe(false);
    expect(resources.some((resource) => resource.group === "metrics.k8s.io")).toBe(false);
    expect(resources.some((resource) => resource.group === "resource.k8s.io")).toBe(false);
    expect(resources.some((resource) => resource.kind === "VerticalPodAutoscaler")).toBe(false);
    expect(resources.some((resource) => resource.kind === "MutatingAdmissionPolicy")).toBe(false);
  });

  it("builds the complete sidebar groups immediately", () => {
    const groups = buildResourceGroups(resources);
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
    const custom = groups.find((group) => group.id === "custom");
    expect(custom?.children?.map((child) => child.id)).toEqual(["custom:definitions"]);
    const workloads = groups.find((group) => group.id === "workloads");
    expect(workloads?.resources.map((resource) => resource.kind)).toEqual([
      "Pod",
      "Deployment",
      "DaemonSet",
      "StatefulSet",
      "ReplicaSet",
      "ReplicationController",
      "Job",
      "CronJob",
    ]);
  });
});

describe("ResourceCatalog seed", () => {
  it("resolves a default kind before discovery has run", async () => {
    let discoveryCalled = false;
    const catalog = new ResourceCatalog({
      getDetailed: async () => {
        discoveryCalled = true;
        return { resources: [], warnings: [] };
      },
    } as never);
    const pod = await catalog.get("v1", "Pod");
    expect(pod).toMatchObject({ apiVersion: "v1", kind: "Pod", plural: "pods", namespaced: true });
    expect(discoveryCalled).toBe(false);
  });

  it("replaces the seed with the first base discovery result", async () => {
    const discovered = [
      ...defaultKubernetesResources().filter((resource) => resource.kind !== "Pod"),
    ];
    let calls = 0;
    const catalog = new ResourceCatalog({
      getDetailed: async () => {
        calls += 1;
        return { resources: discovered, warnings: [] };
      },
    } as never);
    await catalog.refresh(false, undefined, "base");
    expect(calls).toBe(1);
    const node = await catalog.get("v1", "Node");
    expect(node.kind).toBe("Node");
    // A kind that the cluster did not report is now treated as missing.
    await expect(catalog.get("v1", "Pod")).rejects.toThrow("not served");
    expect(calls).toBe(2);
  });
});
