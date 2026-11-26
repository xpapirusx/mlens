import { describe, expect, it } from "vitest";
import { KubeApiError, buildApiPath, errorMessage, stripServerMetadata } from "../../src/main/kubernetes/http";

describe("buildApiPath", () => {
  it("builds core and group paths", () => {
    expect(buildApiPath("v1", "pods")).toBe("/api/v1/pods");
    expect(buildApiPath("apps/v1", "deployments")).toBe("/apis/apps/v1/deployments");
    expect(buildApiPath("example.com/v1", "vstasks")).toBe("/apis/example.com/v1/vstasks");
  });

  it("adds the namespace scope only for namespaced requests", () => {
    expect(buildApiPath("v1", "pods", "default")).toBe("/api/v1/namespaces/default/pods");
    expect(buildApiPath("v1", "nodes")).toBe("/api/v1/nodes");
  });

  it("escapes a namespace that contains URL syntax", () => {
    expect(buildApiPath("v1", "pods", "team/a b")).toBe("/api/v1/namespaces/team%2Fa%20b/pods");
  });
});

describe("stripServerMetadata", () => {
  it("drops managedFields and keeps everything else", () => {
    const object = {
      metadata: { name: "web", namespace: "default", managedFields: [{ manager: "kubectl" }] },
      spec: { replicas: 1 },
    };
    expect(stripServerMetadata(object)).toBe(object);
    expect(object.metadata).toEqual({ name: "web", namespace: "default" });
    expect(object.spec).toEqual({ replicas: 1 });
  });

  it("is a no-op without metadata or managedFields", () => {
    expect(stripServerMetadata({ metadata: { name: "x" } })).toEqual({ metadata: { name: "x" } });
    expect(stripServerMetadata({})).toEqual({});
  });
});

describe("KubeApiError and errorMessage", () => {
  it("keeps the message, status and reason", () => {
    const error = new KubeApiError("Access denied by RBAC: nope", 403, "Forbidden");
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("KubeApiError");
    expect(error.statusCode).toBe(403);
    expect(error.reason).toBe("Forbidden");
    expect(errorMessage(error)).toBe("Access denied by RBAC: nope");
  });

  it("normalises other throwables", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage(42)).toBe("42");
    expect(errorMessage(null)).toBe("null");
  });
});
