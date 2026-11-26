import { describe, expect, it } from "vitest";
import {
  namespacePickerSections,
  namespaceScopeLabel,
} from "../../src/renderer/lib/namespace-picker";

const namespaces = [
  "zeta",
  "default",
  "kube-system",
  "kube-public",
  "alpha",
  "team-b",
  "team-a",
];

const sections = (patch: Partial<Parameters<typeof namespacePickerSections>[0]> = {}) =>
  namespacePickerSections({
    namespaces,
    selected: [],
    recent: [],
    search: "",
    showSystemNamespaces: false,
    ...patch,
  });

describe("namespacePickerSections", () => {
  it("sorts alphabetically and hides system namespaces by default", () => {
    expect(sections().rest).toEqual(["alpha", "default", "team-a", "team-b", "zeta"]);
    expect(sections({ showSystemNamespaces: true }).rest).toEqual([
      "alpha",
      "default",
      "kube-public",
      "kube-system",
      "team-a",
      "team-b",
      "zeta",
    ]);
  });

  it("pins selected namespaces first, still alphabetically", () => {
    expect(sections({ selected: ["zeta", "default"] }).chosen).toEqual(["default", "zeta"]);
    expect(sections({ selected: ["zeta", "default"] }).rest).toEqual([
      "alpha",
      "team-a",
      "team-b",
    ]);
  });

  it("filters by a case-insensitive substring", () => {
    expect(sections({ search: "  TEAM " }).rest).toEqual(["team-a", "team-b"]);
    expect(sections({ search: "KUBE", showSystemNamespaces: true }).rest).toEqual([
      "kube-public",
      "kube-system",
    ]);
    expect(sections({ search: "missing" }).rest).toEqual([]);
  });

  it("keeps the recent order and excludes selected, missing and filtered namespaces", () => {
    const result = sections({
      selected: ["team-b"],
      recent: ["zeta", "gone", "team-b", "kube-system", "default"],
    });
    expect(result.recent).toEqual(["zeta", "default"]);
    expect(result.rest).toEqual(["alpha", "team-a"]);
    expect(result.chosen).toEqual(["team-b"]);
  });

  it("shows system namespaces in Recent only when the toggle is on", () => {
    expect(sections({ recent: ["kube-system"] }).recent).toEqual([]);
    expect(sections({ recent: ["kube-system"], showSystemNamespaces: true }).recent).toEqual([
      "kube-system",
    ]);
  });

  it("applies the search to Recent too", () => {
    expect(sections({ recent: ["zeta", "default"], search: "ze" }).recent).toEqual(["zeta"]);
  });

  it("does not duplicate a namespace between sections", () => {
    const result = sections({ selected: ["team-a"], recent: ["team-b", "team-a"] });
    const all = [...result.chosen, ...result.recent, ...result.rest];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("namespaceScopeLabel", () => {
  it("summarises the scope", () => {
    expect(namespaceScopeLabel([])).toBe("All namespaces");
    expect(namespaceScopeLabel(["default"])).toBe("default");
    expect(namespaceScopeLabel(["default", "team-a"])).toBe("2 namespaces");
  });
});
