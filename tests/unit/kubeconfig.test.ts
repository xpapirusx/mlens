import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KubeconfigManager, makeClusterId, splitClusterId } from "../../src/main/kubernetes/kubeconfig";
import type { AppSettings } from "@shared/types";
import type { SettingsStore } from "../../src/main/settings/store";

const VALID_KUBECONFIG = `apiVersion: v1
kind: Config
clusters:
  - name: c1
    cluster:
      server: https://one.example:6443
  - name: c2
    cluster:
      server: https://two.example:6443
contexts:
  - name: zeta
    context: { cluster: c1, user: u1, namespace: z-ns }
  - name: alpha
    context: { cluster: c2, user: u2 }
  - name: beta
    context: { cluster: c1, user: u2, namespace: b-ns }
current-context: alpha
users:
  - name: u1
    user: { token: t1 }
  - name: u2
    user: { token: t2 }
`;

const NO_CONTEXTS = `apiVersion: v1
kind: Config
clusters: []
contexts: []
users: []
`;

let directory: string;
let paths: string[];
let settings: SettingsStore;
let manager: KubeconfigManager;

const makeManager = (): KubeconfigManager => {
  settings = {
    get: () => ({ kubeconfigPaths: [...paths] }) as AppSettings,
    update: (patch: Partial<AppSettings>) => {
      if (patch.kubeconfigPaths) paths = [...patch.kubeconfigPaths];
      return { kubeconfigPaths: [...paths] } as AppSettings;
    },
    addRecentCluster: () => undefined,
  } as unknown as SettingsStore;
  return new KubeconfigManager(settings);
};

const write = (name: string, content: string): string => {
  const target = path.join(directory, name);
  fs.writeFileSync(target, content);
  return target;
};

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "mlens-kubeconfig-"));
  paths = [];
  manager = makeManager();
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("cluster ids", () => {
  it("round-trips the kubeconfig path and context name", () => {
    const id = makeClusterId("/home/me/.kube/config", "prod");
    expect(splitClusterId(id)).toEqual({ kubeconfigPath: "/home/me/.kube/config", contextName: "prod" });
  });

  it("uses the last separator so a path may contain the separator itself", () => {
    const id = makeClusterId("/tmp/a::b.yaml", "ctx");
    expect(splitClusterId(id)).toEqual({ kubeconfigPath: "/tmp/a::b.yaml", contextName: "ctx" });
  });

  it("rejects ids without a usable path", () => {
    expect(() => splitClusterId("no-separator" as never)).toThrow(/Invalid cluster id/);
    expect(() => splitClusterId("::ctx" as never)).toThrow(/Invalid cluster id/);
  });
});

describe("listClusters", () => {
  it("lists every context with the current one first, then by name", () => {
    paths = [write("valid.yaml", VALID_KUBECONFIG)];
    manager = makeManager();
    const clusters = manager.listClusters();

    expect(clusters.map((cluster) => cluster.context)).toEqual(["alpha", "beta", "zeta"]);
    expect(clusters.map((cluster) => cluster.isCurrentContext)).toEqual([true, false, false]);
    expect(clusters[0]).toMatchObject({
      id: makeClusterId(paths[0], "alpha"),
      name: "alpha",
      kubeconfigPath: paths[0],
      server: "https://two.example:6443",
      user: "u2",
      defaultNamespace: "default",
    });
    expect(clusters.find((cluster) => cluster.context === "beta")?.defaultNamespace).toBe("b-ns");
    expect(clusters.find((cluster) => cluster.context === "zeta")?.server).toBe(
      "https://one.example:6443",
    );
  });

  it("reports an unreadable kubeconfig as one error row instead of throwing", () => {
    const bad = write("bad.yaml", "clusters: [not yaml");
    paths = [bad];
    manager = makeManager();
    const clusters = manager.listClusters();
    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({
      context: "<unreadable>",
      kubeconfigPath: bad,
      name: path.basename(bad),
    });
    expect(clusters[0].error).toBeTruthy();
  });
});

describe("listSources", () => {
  it("counts contexts and flags missing files", () => {
    const valid = write("valid.yaml", VALID_KUBECONFIG);
    const missing = path.join(directory, "missing.yaml");
    paths = [valid, missing];
    manager = makeManager();
    const sources = manager.listSources();

    expect(sources).toEqual([
      { path: valid, exists: true, contextCount: 3, isDefault: false },
      { path: missing, exists: false, contextCount: 0, isDefault: false },
    ]);
  });

  it("marks the user's ~/.kube/config as the default source", () => {
    const home = path.join(directory, "home");
    fs.mkdirSync(path.join(home, ".kube"), { recursive: true });
    const previousHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const homeConfig = path.join(home, ".kube", "config");
      fs.writeFileSync(homeConfig, VALID_KUBECONFIG);
      paths = [homeConfig];
      manager = makeManager();
      expect(manager.listSources()[0].isDefault).toBe(true);
    } finally {
      process.env.HOME = previousHome;
    }
  });
});

describe("addPath", () => {
  it("rejects a missing file", () => {
    expect(() => manager.addPath(path.join(directory, "missing.yaml"))).toThrow(/File not found/);
  });

  it("rejects a file without contexts", () => {
    const file = write("empty.yaml", NO_CONTEXTS);
    expect(() => manager.addPath(file)).toThrow(/No Kubernetes contexts/);
  });

  it("resolves the path, registers it once and returns the source", () => {
    const file = write("valid.yaml", VALID_KUBECONFIG);
    const relative = path.relative(process.cwd(), file);
    const source = manager.addPath(relative);
    expect(source).toMatchObject({ path: file, exists: true, contextCount: 3 });
    expect(paths).toEqual([file]);

    manager.addPath(file);
    expect(paths).toEqual([file]);
  });
});

describe("addContent", () => {
  it("rejects empty and context-less content", () => {
    expect(() => manager.addContent("   ", directory)).toThrow(/empty/);
    expect(() => manager.addContent(NO_CONTEXTS, directory)).toThrow(/does not define any contexts/);
  });

  it("stores pasted YAML with mode 0600 and a safe file name", () => {
    const source = manager.addContent(VALID_KUBECONFIG, directory, "my kube/config?.yaml");
    // Windows has no POSIX permission bits: the writer still requests 0600, but
    // stat reports 0666 there, so only POSIX checks the mode.
    if (process.platform !== "win32") expect(fs.statSync(source.path).mode & 0o777).toBe(0o600);
    expect(path.basename(source.path)).toMatch(/^my-kube-config-\.yaml-\d+\.yaml$/);
    expect(paths).toEqual([source.path]);
    expect(source.contextCount).toBe(3);
  });

  it("falls back to the imported prefix", () => {
    const source = manager.addContent(VALID_KUBECONFIG, directory);
    expect(path.basename(source.path)).toMatch(/^imported-\d+\.yaml$/);
  });
});

describe("resolve", () => {
  it("refuses a source that is no longer in the catalog", () => {
    const file = write("valid.yaml", VALID_KUBECONFIG);
    expect(() => manager.resolve(makeClusterId(file, "alpha"))).toThrow(/no longer part/);
  });

  it("refuses a missing file and an unknown context", () => {
    const missing = path.join(directory, "missing.yaml");
    paths = [missing];
    manager = makeManager();
    expect(() => manager.resolve(makeClusterId(missing, "alpha"))).toThrow(/Kubeconfig not found/);

    const file = write("valid.yaml", VALID_KUBECONFIG);
    paths = [file];
    manager = makeManager();
    expect(() => manager.resolve(makeClusterId(file, "nope"))).toThrow(/was not found/);
  });

  it("pins the requested context on an isolated KubeConfig", () => {
    const file = write("valid.yaml", VALID_KUBECONFIG);
    paths = [file];
    manager = makeManager();
    const resolved = manager.resolve(makeClusterId(file, "beta"));
    expect(resolved.contextName).toBe("beta");
    expect(resolved.kubeConfig.getCurrentContext()).toBe("beta");
  });
});

describe("writeTerminalKubeconfig", () => {
  it("writes a context-pinned copy with mode 0600 and leaves the source untouched", async () => {
    const file = write("valid.yaml", VALID_KUBECONFIG);
    paths = [file];
    manager = makeManager();
    const before = fs.readFileSync(file, "utf8");

    const target = await manager.writeTerminalKubeconfig(
      makeClusterId(file, "alpha"),
      directory,
      "custom",
    );
    // Windows has no POSIX permission bits; see the note above.
    if (process.platform !== "win32") expect(fs.statSync(target).mode & 0o777).toBe(0o600);
    const exported = fs.readFileSync(target, "utf8");
    expect(exported).toContain("current-context: alpha");
    expect(exported).toContain("namespace: custom");
    expect(fs.readFileSync(file, "utf8")).toBe(before);
  });

  it("uses a different file per namespace", async () => {
    const file = write("valid.yaml", VALID_KUBECONFIG);
    paths = [file];
    manager = makeManager();
    const first = await manager.writeTerminalKubeconfig(makeClusterId(file, "alpha"), directory);
    const second = await manager.writeTerminalKubeconfig(
      makeClusterId(file, "alpha"),
      directory,
      "other",
    );
    expect(first).not.toBe(second);
    expect(path.basename(first)).toMatch(/^context-[0-9a-f]{16}\.yaml$/);
  });
});

describe("removePath", () => {
  it("removes only the given source", () => {
    const first = write("first.yaml", VALID_KUBECONFIG);
    const second = write("second.yaml", VALID_KUBECONFIG);
    paths = [first, second];
    manager = makeManager();
    manager.removePath(first);
    expect(paths).toEqual([second]);
  });
});
