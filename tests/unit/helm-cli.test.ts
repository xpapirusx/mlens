import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildHelmUpgradeArgs, isChartPath } from "../../src/main/kubernetes/helm-cli";

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mlens-helm-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("buildHelmUpgradeArgs", () => {
  it("upgrades or installs with the pinned kubeconfig and namespace", () => {
    expect(
      buildHelmUpgradeArgs({
        name: "web",
        namespace: "prod",
        chartPath: "/charts/web-1.2.3.tgz",
        kubeconfigPath: "/tmp/kubeconfig",
        valuesPath: "/tmp/values.yaml",
        serverSide: true,
      }),
    ).toEqual([
      "upgrade",
      "web",
      "/charts/web-1.2.3.tgz",
      "--install",
      "--namespace",
      "prod",
      "--kubeconfig",
      "/tmp/kubeconfig",
      "--values",
      "/tmp/values.yaml",
      "--server-side",
    ]);
  });

  it("reuses stored values when no values file is provided", () => {
    expect(
      buildHelmUpgradeArgs({
        name: "web",
        namespace: "prod",
        chartPath: "chart",
        kubeconfigPath: "kc",
        reuseValues: true,
      }),
    ).toContain("--reuse-values");
  });
});

describe("isChartPath", () => {
  it("accepts archives and unpacked chart directories", () => {
    const archive = path.join(root, "chart-1.0.0.tgz");
    fs.writeFileSync(archive, "not really a chart");
    expect(isChartPath(archive)).toBe(true);
    expect(isChartPath(path.join(root, "chart.tar.gz"))).toBe(false);
    const directory = path.join(root, "chart");
    fs.mkdirSync(directory);
    expect(isChartPath(directory)).toBe(true);
  });

  it("rejects empty, missing and unrelated files", () => {
    const txt = path.join(root, "values.yaml");
    fs.writeFileSync(txt, "");
    expect(isChartPath("")).toBe(false);
    expect(isChartPath(path.join(root, "missing.tgz"))).toBe(false);
    expect(isChartPath(txt)).toBe(false);
  });
});
