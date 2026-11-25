import { describe, expect, it } from "vitest";
import { objectYaml, withoutServerMetadata } from "../../src/renderer/lib/object-yaml";

const object: any = {
  apiVersion: "v1",
  kind: "Pod",
  metadata: {
    name: "web-1",
    namespace: "default",
    uid: "u1",
    resourceVersion: "42",
    managedFields: [{ manager: "kubelet" }],
    creationTimestamp: "2026-11-24T00:00:00Z",
  },
  spec: { containers: [{ name: "app", image: "nginx" }] },
  status: { phase: "Running" },
};

describe("object-yaml", () => {
  it("puts status above spec and hides server metadata", () => {
    const yaml = objectYaml(object);
    expect(yaml.indexOf("status:")).toBeLessThan(yaml.indexOf("spec:"));
    expect(yaml).not.toContain("uid:");
    expect(yaml).not.toContain("resourceVersion:");
    expect(yaml).not.toContain("managedFields:");
  });

  it("can keep server metadata explicitly", () => {
    const yaml = objectYaml(object, { ignoreServerMetadata: false });
    expect(yaml).toContain("uid: u1");
    expect(yaml).toContain("resourceVersion: \"42\"");
  });

  it("does not mutate the input object", () => {
    const clean = withoutServerMetadata(object);
    expect(clean.metadata.uid).toBeUndefined();
    expect(object.metadata.uid).toBe("u1");
  });
});
