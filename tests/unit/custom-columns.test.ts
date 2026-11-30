import { describe, expect, it } from "vitest";
import type { ApiResourceInfo, CustomColumn } from "@shared/types";
import { getColumnsForKind } from "../../src/renderer/lib/columns";

const hypervisor: ApiResourceInfo = {
  group: "pinata.cloud.mts.ru",
  version: "v1alpha1",
  apiVersion: "pinata.cloud.mts.ru/v1alpha1",
  kind: "LibvirtHypervisor",
  plural: "libvirthypervisors",
  singular: "libvirthypervisor",
  namespaced: true,
  verbs: ["list", "get"],
  shortNames: [],
  categories: [],
  isCrd: true,
  printerColumns: [],
  iconKey: "Box",
  catalogGroup: "custom:pinata.cloud.mts.ru",
};

const tags: CustomColumn = {
  id: "col-tags",
  apiVersion: hypervisor.apiVersion,
  kind: hypervisor.kind,
  source: "annotation",
  key: "minihub.mms.ru/tags",
};

const object = (annotations: Record<string, string> = {}) => ({
  apiVersion: hypervisor.apiVersion,
  kind: hypervisor.kind,
  metadata: { name: "hv-1", namespace: "default", annotations },
});

describe("custom label/annotation columns", () => {
  it("adds a sortable column bound to the exact kind and reads the annotation", () => {
    const columns = getColumnsForKind(hypervisor, true, [tags]);
    const column = columns.find((entry) => entry.key === "custom:col-tags");
    expect(column).toBeDefined();
    expect(column?.label).toBe("tags");
    expect(column?.sortable).toBe(true);
    expect(column?.value?.(object({ "minihub.mms.ru/tags": "v2,internet" }))).toBe("v2,internet");
    expect(column?.value?.(object())).toBeUndefined();
  });

  it("uses the optional header name and a label source", () => {
    const label: CustomColumn = {
      ...tags,
      id: "col-env",
      source: "label",
      key: "environment",
      name: "Env",
    };
    const columns = getColumnsForKind(hypervisor, true, [label]);
    const column = columns.find((entry) => entry.key === "custom:col-env");
    expect(column?.label).toBe("Env");
    expect(
      column?.value?.({
        ...object(),
        metadata: { ...object().metadata, labels: { environment: "prod" } },
      }),
    ).toBe("prod");
  });

  it("ignores columns defined for another apiVersion or kind", () => {
    const other: CustomColumn = { ...tags, id: "other", kind: "Bundle" };
    const columns = getColumnsForKind(hypervisor, true, [other]);
    expect(columns.some((entry) => entry.key === "custom:other")).toBe(false);
  });
});
