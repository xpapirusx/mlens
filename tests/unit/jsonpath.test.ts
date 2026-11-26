import { describe, expect, it } from "vitest";
import { readJsonPath } from "../../src/renderer/lib/jsonpath";

/**
 * CRD `additionalPrinterColumns` use a small JSONPath dialect. These fixtures
 * follow the Kubernetes documentation and real CRDs (CAPI cluster labels,
 * condition-based columns), not the parser's implementation.
 */
const object = {
  metadata: {
    name: "web-1",
    labels: {
      "cluster.x-k8s.io/cluster-name": "prod-1",
      "app.kubernetes.io/name": "web",
    },
    annotations: { "example.com/note": "keep me" },
  },
  status: {
    ready: true,
    count: 0,
    conditions: [
      { type: "Ready", status: "True" },
      { type: "Available", status: "False" },
      { type: "Ready", status: "False" },
    ],
  },
  spec: {
    enabled: false,
    containers: [
      { name: "app", image: "nginx:1.27", ports: [{ containerPort: 8080 }] },
      { name: "sidecar", image: "envoy:1.31", ports: [{ containerPort: 9901 }] },
    ],
    matrix: [
      [1, 2],
      [3, 4],
    ],
  },
};

describe("readJsonPath", () => {
  it("walks the three path shapes used by CRDs", () => {
    expect(readJsonPath(object, ".status.ready")).toBe(true);
    expect(readJsonPath(object, "{.status.ready}")).toBe(true);
    expect(readJsonPath(object, "$.status.ready")).toBe(true);
  });

  it("treats a bare root as the whole object", () => {
    expect(readJsonPath(object, "$")).toBe(object);
    expect(readJsonPath(object, ".")).toBe(object);
  });

  it("returns false and zero values instead of treating them as missing", () => {
    expect(readJsonPath(object, ".status.count")).toBe(0);
    expect(readJsonPath(object, ".spec.enabled")).toBe(false);
  });

  it("selects the first condition matching a predicate", () => {
    const path = ".status.conditions[?(@.type=='Ready')].status";
    expect(readJsonPath(object, path)).toBe("True");
    expect(readJsonPath(object, '.status.conditions[?(@.type=="Ready")].status')).toBe("True");
    expect(readJsonPath(object, ".status.conditions[?(@.type==Ready)].status")).toBe("True");
  });

  it("supports the not-equals predicate", () => {
    expect(readJsonPath(object, ".status.conditions[?(@.type!='Ready')].status")).toBe("False");
  });

  it("returns undefined when no condition matches or the field is not a list", () => {
    expect(readJsonPath(object, ".status.conditions[?(@.type=='Missing')].status")).toBeUndefined();
    expect(readJsonPath(object, ".spec.enabled[?(@.type=='Ready')].status")).toBeUndefined();
    expect(readJsonPath(object, ".metadata.labels[?(@.x=='y')]")).toBeUndefined();
  });

  it("reads label and annotation keys that contain dots", () => {
    expect(
      readJsonPath(object, ".metadata.labels['cluster\\.x-k8s\\.io/cluster-name']"),
    ).toBe("prod-1");
    expect(
      readJsonPath(object, '.metadata.labels["app.kubernetes.io/name"]'),
    ).toBe("web");
    expect(readJsonPath(object, ".metadata.annotations['example.com/note']")).toBe("keep me");
  });

  it("walks array indices, including nested arrays", () => {
    expect(readJsonPath(object, ".spec.containers[0].image")).toBe("nginx:1.27");
    expect(readJsonPath(object, ".spec.containers[1].ports[0].containerPort")).toBe(9901);
    expect(readJsonPath(object, ".spec.matrix[1][0]")).toBe(3);
    expect(readJsonPath([{ name: "first" }, { name: "second" }], "[1].name")).toBe("second");
  });

  it("returns undefined for missing, null or unsupported segments", () => {
    expect(readJsonPath(object, ".status.missing")).toBeUndefined();
    expect(readJsonPath(object, ".status.conditions[0].status.missing")).toBeUndefined();
    expect(readJsonPath({ status: null }, ".status.ready")).toBeUndefined();
    expect(readJsonPath(object, ".spec.containers[9].image")).toBeUndefined();
    expect(readJsonPath(object, "")).toBeUndefined();
  });
});
