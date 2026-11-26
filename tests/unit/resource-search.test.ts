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

const matches = (object: KubeObject, term: string, field: "name" | "labels" | "annotations", regex = false) =>
  createResourceSearchMatcher(term, field, regex)?.(object) ?? true;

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
    expect(matches(object, "web", "name")).toBe(true);
    expect(matches(object, "api", "name")).toBe(false);
  });

  it("searches the name by regex", () => {
    expect(matches(object, "^web-[0-9]+$", "name", true)).toBe(true);
    expect(matches(object, "^api", "name", true)).toBe(false);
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
    expect(searchPatternError("^web", "name", true)).toBe(false);
    expect(searchPatternError("^web(", "name", true)).toBe(true);
    expect(searchPatternError("app=(web|api)", "labels", true)).toBe(false);
    expect(searchPatternError("app=(", "labels", true)).toBe(true);
    expect(searchPatternError("app=(", "labels", false)).toBe(false);
  });

  it("does not treat a colon in a name pattern as a key/value separator", () => {
    expect(searchPatternError("^web:(", "name", true)).toBe(true);
    expect(searchPatternError("^web:(v1|v2)$", "name", true)).toBe(false);
  });
});

describe("plain search details", () => {
  const object = pod("Web-1", { app: "web", "app.kubernetes.io/name": "web" }, {});

  it("is case-insensitive and trims the term", () => {
    expect(matches(object, "  web  ", "name")).toBe(true);
    expect(matches(object, "WEB", "name")).toBe(true);
    expect(matches(object, "APP", "labels")).toBe(true);
  });

  it("treats regex metacharacters literally without the regex toggle", () => {
    const bracket = pod("web-[1]");
    expect(matches(bracket, "web-[", "name")).toBe(true);
    expect(matches(bracket, "web-[1]", "name")).toBe(true);
    expect(matches(object, "web-.", "name")).toBe(false);
  });

  it("falls back to a literal substring while the regex is invalid", () => {
    const bracket = pod("web-(1)");
    expect(matches(bracket, "web-(", "name", true)).toBe(true);
    expect(matches(bracket, "web-1", "name", true)).toBe(false);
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
