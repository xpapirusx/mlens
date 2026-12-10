import { describe, expect, it } from "vitest";
import type { KubeObject } from "@shared/types";
import {
  createResourceSearchMatcher,
  parseMetadataSearch,
  searchPatternError,
} from "../../src/renderer/lib/resource-search";

const pod = (
  name: string,
  labels?: Record<string, string>,
  annotations?: Record<string, string>,
): KubeObject =>
  ({
    apiVersion: "v1",
    kind: "Pod",
    metadata: { name, labels, annotations },
  }) as KubeObject;

const matches = (
  object: KubeObject,
  term: string,
  field: "general" | "name" | "labels" | "annotations",
  regex = false,
  context?: { apiVersion: string; kind: string },
) =>
  createResourceSearchMatcher(term, field, regex, context)?.(object) ?? true;

describe("parseMetadataSearch", () => {
  it("splits on the first equals", () => {
    expect(parseMetadataSearch("app")).toEqual({ key: "app", value: null });
    expect(parseMetadataSearch("app=web")).toEqual({ key: "app", value: "web" });
    expect(parseMetadataSearch("app=a=b")).toEqual({ key: "app", value: "a=b" });
    expect(parseMetadataSearch("=web")).toEqual({ key: "", value: "web" });
  });

  it("also splits YAML-style key: value", () => {
    expect(parseMetadataSearch("salt.mms.ru/deploy-group: gamma")).toEqual({
      key: "salt.mms.ru/deploy-group",
      value: "gamma",
    });
    expect(parseMetadataSearch("app: a=b")).toEqual({ key: "app", value: "a=b" });
    expect(parseMetadataSearch("app=a: b")).toEqual({ key: "app", value: "a: b" });
  });
});

describe("resource search matcher", () => {
  const object = pod("web-1", { app: "web", tier: "frontend" }, { "example.com/note": "keep me" });

  it("searches the name by substring", () => {
    expect(matches(object, "web", "general")).toBe(true);
    expect(matches(object, "api", "general")).toBe(false);
  });

  it("searches the name by regex", () => {
    expect(matches(object, "^web-[0-9]+$", "general", true)).toBe(true);
    expect(matches(object, "^api", "general", true)).toBe(false);
  });

  it("narrows to names only when the all-fields mode is switched off", () => {
    const labelled = pod("web-1", { tier: "frontend" });
    labelled.metadata.namespace = "shop";
    expect(matches(labelled, "web", "name")).toBe(true);
    expect(matches(labelled, "frontend", "name")).toBe(false);
    expect(matches(labelled, "tier=frontend", "name")).toBe(false);
    expect(matches(labelled, "shop", "name")).toBe(false);
  });

  it("matches namespace, UID and label pairs in the general mode", () => {
    const labelled = pod("web-1", { app: "web", tier: "frontend" });
    labelled.metadata.namespace = "shop";
    labelled.metadata.uid = "uid-1234";
    expect(matches(labelled, "shop", "general")).toBe(true);
    expect(matches(labelled, "uid-1234", "general")).toBe(true);
    expect(matches(labelled, "tier=frontend", "general")).toBe(true);
    expect(matches(labelled, "frontend", "general")).toBe(true);
  });

  it("searches a Pod by node, IP, port, status and container reason", () => {
    const workload: KubeObject = {
      apiVersion: "v1",
      kind: "Pod",
      metadata: { name: "web-1", namespace: "default", labels: { app: "web" } },
      spec: {
        nodeName: "node-a",
        containers: [{ name: "app", ports: [{ name: "http", containerPort: 8080, protocol: "TCP" }] }],
      },
      status: {
        podIP: "10.0.0.5",
        phase: "Running",
        containerStatuses: [{ state: { waiting: { reason: "CrashLoopBackOff" } } }],
      },
    } as KubeObject;
    expect(matches(workload, "node-a", "general")).toBe(true);
    expect(matches(workload, "10.0.0.5", "general")).toBe(true);
    expect(matches(workload, "8080", "general")).toBe(true);
    expect(matches(workload, "http", "general")).toBe(true);
    expect(matches(workload, "CrashLoop", "general")).toBe(true);
    expect(matches(workload, "missing-node", "general")).toBe(false);
  });

  it("uses the table's selected kind when list items omit apiVersion/kind", () => {
    // The Kubernetes API list response only has `data` + `metadata`; kubectl
    // adds apiVersion/kind, but our renderer receives the raw list.
    const listItem = {
      metadata: { name: "bonus-envs", namespace: "kore-monitoring-system" },
      data: {
        BET_OLIMP_PARTICIPANT_VIP_STATUS_CODE: "vip_13",
        GRPC_CLIENT_GLOBAL_KEEP_ALIVE_TIME: "30s",
      },
    } as KubeObject;
    const context = { apiVersion: "v1", kind: "ConfigMap" };
    expect(matches(listItem, "BET_OLIMP", "general", false, context)).toBe(true);
    expect(matches(listItem, "GRPC_CLIENT_GLOBAL_KEEP_ALIVE", "general", false, context)).toBe(true);
    // Without the context a kindless item has only the generic fields.
    expect(matches(listItem, "BET_OLIMP", "general")).toBe(false);
  });

  it("searches ConfigMap and Secret data keys in the general mode", () => {
    const configMap = {
      apiVersion: "v1",
      kind: "ConfigMap",
      metadata: { name: "bonus-envs", namespace: "bet-platform" },
      data: {
        BET_OLIMP_PARTICIPANT_VIP_STATUS_CODE: "vip_13",
        GRPC_CLIENT_GLOBAL_DEFAULT_LOAD_BALANCING_POLICY: "round_robin",
        GRPC_CLIENT_GLOBAL_KEEP_ALIVE_TIME: "30s",
        GRPC_CLIENT_GLOBAL_KEEP_ALIVE_TIMEOUT: "10s",
      },
      binaryData: { "config.bin": "AAAA" },
    } as KubeObject;
    const secret = {
      apiVersion: "v1",
      kind: "Secret",
      metadata: { name: "web-secret", namespace: "default" },
      type: "Opaque",
      data: { "tls.crt": "Y2VydA==" },
    } as KubeObject;
    expect(matches(configMap, "BET_OLIMP", "general")).toBe(true);
    expect(matches(configMap, "GRPC_CLIENT_GLOBAL_KEEP_ALIVE", "general")).toBe(true);
    expect(matches(configMap, "config.bin", "general")).toBe(true);
    expect(matches(configMap, "bonus-envs", "general")).toBe(true);
    expect(matches(secret, "tls.crt", "general")).toBe(true);
    expect(matches(secret, "Opaque", "general")).toBe(true);
  });

  it("searches the kind-specific fields of other built-ins", () => {
    const service = {
      apiVersion: "v1",
      kind: "Service",
      metadata: { name: "web" },
      spec: {
        clusterIP: "10.96.0.10",
        selector: { app: "web" },
        ports: [{ name: "http", port: 80, targetPort: 8080 }],
      },
    } as KubeObject;
    const node = {
      apiVersion: "v1",
      kind: "Node",
      metadata: { name: "node-a" },
      status: {
        addresses: [{ type: "InternalIP", address: "192.168.1.10" }],
        nodeInfo: { kubeletVersion: "v1.30.1" },
      },
    } as KubeObject;
    const event = {
      apiVersion: "v1",
      kind: "Event",
      metadata: { name: "web.123" },
      reason: "BackOff",
      message: "Back-off restarting failed container",
    } as KubeObject;
    expect(matches(service, "10.96.0.10", "general")).toBe(true);
    expect(matches(service, "8080", "general")).toBe(true);
    expect(matches(service, "app=web", "general")).toBe(true);
    expect(matches(node, "192.168.1.10", "general")).toBe(true);
    expect(matches(node, "v1.30.1", "general")).toBe(true);
    expect(matches(event, "restarting failed", "general")).toBe(true);
  });

  it("keeps generic fields on a CRD that reuses a built-in kind name", () => {
    const impostor = {
      apiVersion: "example.com/v1",
      kind: "Pod",
      metadata: { name: "not-really-a-pod" },
      spec: { nodeName: "node-a" },
    } as KubeObject;
    expect(matches(impostor, "not-really", "general")).toBe(true);
    expect(matches(impostor, "node-a", "general")).toBe(false);
  });

  it("searches label keys", () => {
    expect(matches(object, "app", "labels")).toBe(true);
    expect(matches(object, "tier", "labels")).toBe(true);
    expect(matches(object, "missing", "labels")).toBe(false);
  });

  it("does not match label values without an equals sign", () => {
    expect(matches(object, "frontend", "labels")).toBe(false);
  });

  it("narrows labels by key=value", () => {
    expect(matches(object, "app=web", "labels")).toBe(true);
    expect(matches(object, "app=api", "labels")).toBe(false);
    expect(matches(object, "=web", "labels")).toBe(true);
    expect(matches(object, "=front", "labels")).toBe(true);
  });

  it("accepts key: value as well", () => {
    expect(matches(object, "app: web", "labels")).toBe(true);
    expect(matches(object, "app: api", "labels")).toBe(false);
  });

  it("lets a regex without a separator span the whole pair", () => {
    const node = pod("node-1", { "salt.mms.ru/deploy-group": "gamma" });
    expect(matches(node, "salt.*gamma", "labels", true)).toBe(true);
    expect(matches(node, "salt.mms.ru/deploy-group: gamma", "labels")).toBe(true);
    expect(matches(node, "^salt\\.mms\\.ru/deploy-group$", "labels", true)).toBe(true);
    expect(matches(node, "salt.*prod", "labels", true)).toBe(false);
  });

  it("supports regex on both sides of the equals sign", () => {
    expect(matches(object, "^app=^web$", "labels", true)).toBe(true);
    expect(matches(object, "^app=^api$", "labels", true)).toBe(false);
  });

  it("searches annotation keys and values", () => {
    expect(matches(object, "example.com", "annotations")).toBe(true);
    expect(matches(object, "note=keep", "annotations")).toBe(true);
    expect(matches(object, "note=drop", "annotations")).toBe(false);
  });

  it("returns no matcher for an empty term and skips objects without metadata", () => {
    expect(createResourceSearchMatcher("", "labels", false)).toBeNull();
    expect(matches(pod("empty"), "app", "labels")).toBe(false);
  });
});

describe("searchPatternError", () => {
  it("validates the active field", () => {
    expect(searchPatternError("^web", "general", true)).toBe(false);
    expect(searchPatternError("^web(", "general", true)).toBe(true);
    expect(searchPatternError("app=(web|api)", "labels", true)).toBe(false);
    expect(searchPatternError("app=(", "labels", true)).toBe(true);
    expect(searchPatternError("app=(", "labels", false)).toBe(false);
  });

  it("does not treat a colon in a name pattern as a key/value separator", () => {
    expect(searchPatternError("^web:(", "general", true)).toBe(true);
    expect(searchPatternError("^web:(v1|v2)$", "general", true)).toBe(false);
  });
});

describe("plain search details", () => {
  const object = pod("Web-1", { app: "web", "app.kubernetes.io/name": "web" }, {});

  it("is case-insensitive and trims the term", () => {
    expect(matches(object, "  web  ", "general")).toBe(true);
    expect(matches(object, "WEB", "general")).toBe(true);
    expect(matches(object, "APP", "labels")).toBe(true);
  });

  it("treats regex metacharacters literally without the regex toggle", () => {
    const bracket = pod("web-[1]");
    expect(matches(bracket, "web-[", "general")).toBe(true);
    expect(matches(bracket, "web-[1]", "general")).toBe(true);
    expect(matches(object, "web-.", "general")).toBe(false);
  });

  it("falls back to a literal substring while the regex is invalid", () => {
    const bracket = pod("web-(1)");
    expect(matches(bracket, "web-(", "general", true)).toBe(true);
    expect(matches(bracket, "web-1", "general", true)).toBe(false);
  });

  it("matches every value when the key side is empty", () => {
    expect(matches(object, "=web", "labels")).toBe(true);
    expect(matches(object, "=missing", "labels")).toBe(false);
  });

  it("matches every value of a key when the value side is empty", () => {
    expect(matches(object, "app=", "labels")).toBe(true);
    expect(matches(object, "tier=", "labels")).toBe(false);
  });

  it("trims the metadata term before splitting", () => {
    expect(parseMetadataSearch("  app=web  ")).toEqual({ key: "app", value: "web" });
    expect(matches(object, "  app=web  ", "labels")).toBe(true);
  });
});
