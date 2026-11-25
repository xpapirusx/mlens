import { describe, expect, it } from "vitest";
import { parsePresetText, formatPresetText } from "../../src/renderer/lib/preset-parse";

describe("parsePresetText", () => {
  it("parses the two-block annotations snippet from the report", () => {
    const parsed = parsePresetText(
      `annotations:
  iReallyWantDeleteThis: 'true'
  cluster.x-k8s.io/delete-machine: 'true'

annotations:
  pinata-hybrid.cluster.x-k8s.io/allow-provision: "true"
  pinata-hybrid.cluster.x-k8s.io/reprovision: 'true'`,
      "annotations",
    );
    expect(parsed.ignored).toBe(0);
    expect(parsed.entries).toEqual([
      ["iReallyWantDeleteThis", "true"],
      ["cluster.x-k8s.io/delete-machine", "true"],
      ["pinata-hybrid.cluster.x-k8s.io/allow-provision", "true"],
      ["pinata-hybrid.cluster.x-k8s.io/reprovision", "true"],
    ]);
  });

  it("accepts metadata wrappers and ignores the other field", () => {
    const parsed = parsePresetText(
      `apiVersion: v1
kind: Pod
metadata:
  labels:
    team: platform
  annotations:
    example.com/note: "hello"`,
      "labels",
    );
    expect(parsed.entries).toEqual([["team", "platform"]]);
  });

  it("keeps key=value and ignores comments, blank lines and YAML lists", () => {
    const parsed = parsePresetText("# comment\n\nteam=platform\n- bad\nenv=staging", "labels");
    expect(parsed.entries).toEqual([
      ["team", "platform"],
      ["env", "staging"],
    ]);
    expect(parsed.ignored).toBe(1);
  });

  it("formats presets sorted by key", () => {
    expect(formatPresetText({ b: "2", a: "1" })).toBe("a=1\nb=2");
  });
});
