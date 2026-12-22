import { describe, expect, it } from "vitest";
import type { KubeObject } from "../../src/shared/types";
import { printerSpecKey, pruneCrdListObject } from "../../src/main/kubernetes/list-prune";

const host = (): KubeObject => ({
  apiVersion: "volk.pinata.m.cloud/v1beta1",
  kind: "Host",
  metadata: { name: "host-1", namespace: "default", uid: "u1" },
  spec: {
    cloudInits: [{ value: "x".repeat(50_000) }],
    ipmiIP: "10.0.0.1",
  },
  status: { ready: true },
  report: { summary: { CRITICAL: 0 } },
} as KubeObject);

describe("printerSpecKey", () => {
  it("recognises spec printer paths in every documented form", () => {
    expect(printerSpecKey(".spec.replicas")).toBe("replicas");
    expect(printerSpecKey("{.spec.target.name}")).toBe("target");
    expect(printerSpecKey("$.spec.containers[0].image")).toBe("containers");
    expect(printerSpecKey(".status.ready")).toBeNull();
    expect(printerSpecKey(".spec")).toBe("*");
    expect(printerSpecKey(".spec.labels['a.b']")).toBe("labels");
  });
});

describe("pruneCrdListObject", () => {
  it("drops an unreferenced heavy spec while keeping metadata, status and extra fields", () => {
    const row = host();
    pruneCrdListObject(row, [{ name: "Ready", type: "boolean", jsonPath: ".status.ready" }]);
    expect((row as unknown as Record<string, unknown>).spec).toBeUndefined();
    expect(row.metadata.name).toBe("host-1");
    expect(row.status).toEqual({ ready: true });
    expect((row as unknown as Record<string, unknown>).report).toEqual({ summary: { CRITICAL: 0 } });
  });

  it("keeps only the spec keys referenced by printer columns", () => {
    const row = host();
    pruneCrdListObject(row, [{ name: "IP", type: "string", jsonPath: ".spec.ipmiIP" }]);
    expect(row.spec).toEqual({ ipmiIP: "10.0.0.1" });
  });

  it("keeps the full spec when a printer column points at spec itself", () => {
    const row = host();
    pruneCrdListObject(row, [{ name: "All", type: "string", jsonPath: ".spec" }]);
    expect((row.spec as Record<string, unknown>).cloudInits).toBeDefined();
  });

  it("leaves built-in-like rows without spec untouched", () => {
    const row = { apiVersion: "v1", kind: "Pod", metadata: { name: "p" } } as KubeObject;
    pruneCrdListObject(row, []);
    expect(row).toEqual({ apiVersion: "v1", kind: "Pod", metadata: { name: "p" } });
  });
});
