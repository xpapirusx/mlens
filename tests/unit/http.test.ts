import http from "node:http";
import { gzipSync } from "node:zlib";
import { KubeConfig } from "@kubernetes/client-node";
import { describe, expect, it } from "vitest";
import {
  KubeApiError,
  LIST_STRING_LIMIT,
  boundListPayload,
  buildApiPath,
  errorMessage,
  kubeRequest,
  setKubeGzipSettings,
  stripServerMetadata,
} from "../../src/main/kubernetes/http";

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

describe("boundListPayload", () => {
  it("shortens only strings above the limit, recursively", () => {
    const huge = "x".repeat(LIST_STRING_LIMIT + 5_000);
    const object = {
      metadata: { name: "bundle", labels: { app: "fleet" } },
      spec: { resources: [{ name: "crd", content: huge }] },
      status: { conditions: [{ type: "Ready", message: huge }] },
    };
    expect(boundListPayload(object)).toBe(object);
    const content = object.spec.resources[0].content;
    expect(content.length).toBeGreaterThan(LIST_STRING_LIMIT);
    expect(content.length).toBeLessThan(huge.length);
    expect(content.startsWith("x".repeat(LIST_STRING_LIMIT))).toBe(true);
    expect(content).toContain("mLens hid");
    expect(object.status.conditions[0].message).toContain("mLens hid");
    // Short values and identifiers stay exactly as the API returned them.
    expect(object.metadata.name).toBe("bundle");
    expect(object.metadata.labels).toEqual({ app: "fleet" });
    expect(object.spec.resources[0].name).toBe("crd");
  });

  it("leaves strings at or below the limit untouched", () => {
    const edge = "y".repeat(LIST_STRING_LIMIT);
    const object = { spec: { value: edge } };
    expect(boundListPayload(object)).toEqual({ spec: { value: edge } });
  });

  it("handles arrays, primitives and empty values", () => {
    expect(boundListPayload(null)).toBeNull();
    expect(boundListPayload("short")).toBe("short");
    expect(boundListPayload([1, true, null, { a: "b" }])).toEqual([1, true, null, { a: "b" }]);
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


describe("kubeRequest compression", () => {
  it("asks for gzip and decodes a compressed JSON response", async () => {
    let acceptEncoding = "";
    const server = http.createServer((req, res) => {
      acceptEncoding = String(req.headers["accept-encoding"] ?? "");
      const body = gzipSync(Buffer.from(JSON.stringify({ kind: "List", items: [{ name: "a" }] })));
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Content-Length": String(body.length),
      });
      res.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no address");
      const kc = new KubeConfig();
      kc.loadFromString(`apiVersion: v1
kind: Config
clusters:
- name: test
  cluster:
    server: http://127.0.0.1:${address.port}
    insecure-skip-tls-verify: true
contexts:
- name: test
  context:
    cluster: test
    user: test
current-context: test
users:
- name: test
  user: {}
`);
      const result = await kubeRequest<{ items: Array<{ name: string }> }>(kc, "/api/v1/items");
      expect(acceptEncoding).toContain("gzip");
      expect(result.items).toEqual([{ name: "a" }]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("sends plain requests when gzip is disabled", async () => {
    let acceptEncoding: string | undefined;
    const server = http.createServer((req, res) => {
      const raw = req.headers["accept-encoding"];
      acceptEncoding = raw === undefined ? undefined : String(raw);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    setKubeGzipSettings(false);
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no address");
      const kc = new KubeConfig();
      kc.loadFromString(`apiVersion: v1
kind: Config
clusters:
- name: test
  cluster:
    server: http://127.0.0.1:${address.port}
    insecure-skip-tls-verify: true
contexts:
- name: test
  context:
    cluster: test
    user: test
current-context: test
users:
- name: test
  user: {}
`);
      await expect(kubeRequest(kc, "/plain")).resolves.toEqual({ ok: true });
      expect(acceptEncoding ?? "").not.toContain("gzip");
    } finally {
      setKubeGzipSettings(true);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("selects gzip per request category", async () => {
    const encodings: Array<string | undefined> = [];
    const server = http.createServer((req, res) => {
      const raw = req.headers["accept-encoding"];
      encodings.push(raw === undefined ? undefined : String(raw));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    setKubeGzipSettings(true, { lists: false, details: true });
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no address");
      const kc = new KubeConfig();
      kc.loadFromString(`apiVersion: v1
kind: Config
clusters:
- name: test
  cluster:
    server: http://127.0.0.1:${address.port}
    insecure-skip-tls-verify: true
contexts:
- name: test
  context:
    cluster: test
    user: test
current-context: test
users:
- name: test
  user: {}
`);
      await expect(kubeRequest(kc, "/api/v1/pods", { kind: "lists" })).resolves.toEqual({ ok: true });
      await expect(kubeRequest(kc, "/api/v1/pods/web", { kind: "details" })).resolves.toEqual({ ok: true });
      expect(encodings[0] ?? "").not.toContain("gzip");
      expect(encodings[1] ?? "").toContain("gzip");
    } finally {
      setKubeGzipSettings(true);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("still accepts an uncompressed response", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no address");
      const kc = new KubeConfig();
      kc.loadFromString(`apiVersion: v1
kind: Config
clusters:
- name: test
  cluster:
    server: http://127.0.0.1:${address.port}
    insecure-skip-tls-verify: true
contexts:
- name: test
  context:
    cluster: test
    user: test
current-context: test
users:
- name: test
  user: {}
`);
      await expect(kubeRequest(kc, "/plain")).resolves.toEqual({ ok: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
