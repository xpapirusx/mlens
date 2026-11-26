import { describe, expect, it } from "vitest";
import type { PrinterColumn } from "@shared/types";
import {
  buildDiscoveredResources,
  categorizeResource,
  type RawApiResource,
  type RawCrd,
} from "../../src/main/kubernetes/discovery-build";

const apiResource = (patch: Partial<RawApiResource> & Pick<RawApiResource, "name" | "kind">): RawApiResource => ({
  namespaced: true,
  verbs: ["get", "list", "watch"],
  ...patch,
});

const pod = apiResource({
  name: "pods",
  kind: "Pod",
  singularName: "pod",
  shortNames: ["po"],
  categories: ["all"],
});
const node = apiResource({ name: "nodes", kind: "Node", namespaced: false, shortNames: ["no"] });
const deployment = apiResource({
  name: "deployments",
  kind: "Deployment",
  singularName: "deployment",
  shortNames: ["deploy"],
});
const configMap = apiResource({ name: "configmaps", kind: "ConfigMap", singularName: "configmap" });
const vstask = apiResource({ name: "vstasks", kind: "VSTask", singularName: "vstask" });

const column = (patch: Partial<PrinterColumn> & Pick<PrinterColumn, "name" | "type">): PrinterColumn => ({
  jsonPath: `.status.${patch.name}`,
  ...patch,
});

const crd = (patch: Partial<RawCrd["spec"]> = {}): RawCrd => ({
  metadata: { name: "vstasks.example.com" },
  spec: {
    group: "example.com",
    names: { plural: "vstasks", singular: "vstask", kind: "VSTask", shortNames: ["vs"] },
    scope: "Namespaced",
    versions: [{ name: "v1", served: true, storage: true }],
    ...patch,
  },
});

const build = (
  core: RawApiResource[] = [],
  groups: Array<{ groupVersion: string; resources: RawApiResource[] }> = [],
  crds: RawCrd[] = [],
) =>
  buildDiscoveredResources(
    { groupVersion: "v1", resources: core },
    groups.map((group) => ({ groupVersion: group.groupVersion, resources: group.resources })),
    crds,
  );

const byKind = (kind: string) => (resource: { kind: string }) => resource.kind === kind;

describe("categorizeResource", () => {
  it("maps built-in kinds to the sidebar groups", () => {
    expect(categorizeResource("Pod", false, "v1")).toBe("workloads");
    expect(categorizeResource("Deployment", false, "apps")).toBe("workloads");
    expect(categorizeResource("CronJob", false, "batch")).toBe("workloads");
    expect(categorizeResource("Service", false, "")).toBe("networking");
    expect(categorizeResource("Ingress", false, "networking.k8s.io")).toBe("networking");
    expect(categorizeResource("ConfigMap", false, "")).toBe("config");
    expect(categorizeResource("Secret", false, "")).toBe("config");
    expect(categorizeResource("PersistentVolumeClaim", false, "")).toBe("storage");
    expect(categorizeResource("ServiceAccount", false, "")).toBe("access-control");
    expect(categorizeResource("Namespace", false, "")).toBe("cluster");
    expect(categorizeResource("Event", false, "")).toBe("cluster");
    expect(categorizeResource("HorizontalPodAutoscaler", false, "autoscaling")).toBe("scaling");
    expect(categorizeResource("SomethingNew", false, "example.com")).toBe("other");
  });

  it("puts every custom resource in its own API-group folder", () => {
    expect(categorizeResource("Node", true, "metalmonk.example.com")).toBe("custom:metalmonk.example.com");
    expect(categorizeResource("VSTask", true, "example.com")).toBe("custom:example.com");
    expect(categorizeResource("Thing", true, "")).toBe("custom:core");
  });
});

describe("buildDiscoveredResources", () => {
  it("maps core resources with their identity and scope", () => {
    const resources = build([pod, node]);
    const podInfo = resources.find(byKind("Pod"));
    expect(podInfo).toMatchObject({
      group: "",
      version: "v1",
      apiVersion: "v1",
      kind: "Pod",
      plural: "pods",
      singular: "pod",
      namespaced: true,
      shortNames: ["po"],
      categories: ["all"],
      isCrd: false,
      catalogGroup: "workloads",
      iconKey: "pod",
    });
    expect(podInfo?.crdName).toBeUndefined();
    expect(podInfo?.printerColumns).toEqual([]);

    expect(resources.find(byKind("Node"))).toMatchObject({
      namespaced: false,
      catalogGroup: "cluster",
    });
  });

  it("maps a group resource without treating it as a CRD", () => {
    const resources = build([pod], [{ groupVersion: "apps/v1", resources: [deployment] }]);
    expect(resources.find(byKind("Deployment"))).toMatchObject({
      group: "apps",
      version: "v1",
      apiVersion: "apps/v1",
      catalogGroup: "workloads",
      isCrd: false,
    });
  });

  it("ignores subresources, read-only resources and List pseudo-kinds", () => {
    const resources = build([
      pod,
      apiResource({ name: "pods/log", kind: "Pod" }),
      apiResource({ name: "pods/status", kind: "Pod" }),
      apiResource({ name: "bindings", kind: "Binding", verbs: ["create"] }),
      apiResource({ name: "podlists", kind: "PodList" }),
      apiResource({ name: "pods", kind: "Pod", verbs: undefined as never }),
    ]);
    expect(resources.map((resource) => resource.kind)).toEqual(["Pod"]);
    expect(resources[0].plural).toBe("pods");
  });

  it("keeps the first entry for the same group and kind", () => {
    const resources = build(
      [],
      [
        { groupVersion: "apps/v1", resources: [deployment] },
        {
          groupVersion: "apps/v1beta1",
          resources: [{ ...deployment, singularName: "old-deployment" }],
        },
      ],
    );
    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({ apiVersion: "apps/v1", singular: "deployment" });
  });

  it("treats a group outside the built-in list as a custom resource even without a CRD object", () => {
    const resources = build([], [{ groupVersion: "example.com/v1", resources: [vstask] }]);
    expect(resources[0]).toMatchObject({
      group: "example.com",
      apiVersion: "example.com/v1",
      isCrd: true,
      catalogGroup: "custom:example.com",
      printerColumns: [],
    });
  });

  it("reads printer columns from the CRD version that discovery served", () => {
    const columns: PrinterColumn[] = [
      column({ name: "Ready", type: "string", priority: 0 }),
      column({ name: "Version", type: "string", priority: 1 }),
      { name: "Hidden", type: "string", priority: 1 },
    ];
    const resources = build([], [{ groupVersion: "example.com/v1", resources: [vstask] }], [
      crd({
        versions: [
          { name: "v2", served: true, storage: false, additionalPrinterColumns: [column({ name: "Other", type: "string" })] },
          { name: "v1", served: true, storage: true, additionalPrinterColumns: columns },
        ],
      }),
    ]);
    expect(resources[0]).toMatchObject({
      isCrd: true,
      crdName: "vstasks.example.com",
      shortNames: ["vs"],
      printerColumns: [
        { name: "Ready", type: "string", jsonPath: ".status.Ready", priority: 0 },
        { name: "Version", type: "string", jsonPath: ".status.Version", priority: 1 },
      ],
    });
  });

  it("keeps the CRD identity when a custom group reuses a built-in kind name", () => {
    const resources = build(
      [node],
      [{ groupVersion: "metalmonk.example.com/v1", resources: [{ ...node, name: "nodes" }] }],
      [crd({ group: "metalmonk.example.com", names: { plural: "nodes", kind: "Node", singular: "node" } })],
    );
    const nodes = resources.filter(byKind("Node"));
    expect(nodes).toHaveLength(2);
    expect(nodes.find((resource) => resource.group === "")).toMatchObject({
      isCrd: false,
      catalogGroup: "cluster",
    });
    expect(nodes.find((resource) => resource.group === "metalmonk.example.com")).toMatchObject({
      isCrd: true,
      catalogGroup: "custom:metalmonk.example.com",
      crdName: "vstasks.example.com",
    });
  });

  it("does not take printer columns from a version the API did not serve", () => {
    const resources = build([], [{ groupVersion: "example.com/v1", resources: [vstask] }], [
      crd({
        versions: [{ name: "v2", served: true, storage: true, additionalPrinterColumns: [column({ name: "Ready", type: "string" })] }],
      }),
    ]);
    expect(resources[0].printerColumns).toEqual([]);
  });

  it("sorts by catalog group and then by kind", () => {
    const resources = build(
      [configMap, pod],
      [
        { groupVersion: "apps/v1", resources: [deployment] },
        { groupVersion: "example.com/v1", resources: [vstask] },
      ],
    );
    expect(resources.map((resource) => resource.kind)).toEqual([
      "ConfigMap",
      "VSTask",
      "Deployment",
      "Pod",
    ]);
  });
});
