import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  collectKubeconfigFiles,
  mergeSyncedKubeconfigs,
} from "../../src/main/kubernetes/kubeconfig-sync";

const KUBECONFIG = `apiVersion: v1
kind: Config
clusters:
  - name: c
    cluster: { server: "https://example:6443" }
contexts:
  - name: ctx
    context: { cluster: c, user: u, namespace: default }
current-context: ctx
users:
  - name: u
    user: { token: t }
`;

const INVALID = `this: is: not: a: kubeconfig\n`;

let root: string;

const write = (relative: string, content: string): string => {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return target;
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mlens-sync-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("collectKubeconfigFiles", () => {
  it("finds kubeconfigs in nested folders and accepts a single file", () => {
    const top = write("config", KUBECONFIG);
    const nested = write("team/prod/config.yaml", KUBECONFIG);
    write("team/prod/notes.yaml", INVALID);
    write(".hidden/secret.yaml", KUBECONFIG);
    fs.mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(root, "node_modules", "pkg", "config"), KUBECONFIG);

    expect(collectKubeconfigFiles([root])).toEqual([top, nested].sort());
    expect(collectKubeconfigFiles([nested])).toEqual([nested]);
  });

  it("ignores missing roots and files without contexts", () => {
    write("empty.yaml", "apiVersion: v1\nkind: Config\nclusters: []\ncontexts: []\nusers: []\n");
    expect(collectKubeconfigFiles([path.join(root, "missing"), root])).toEqual([]);
  });

  it("deduplicates a root that is also found inside another root", () => {
    const file = write("configs/a.yaml", KUBECONFIG);
    expect(collectKubeconfigFiles([root, file, path.dirname(file)])).toEqual([file]);
  });
});

describe("mergeSyncedKubeconfigs", () => {
  it("adds new files and keeps user-added paths", () => {
    expect(
      mergeSyncedKubeconfigs(["/user/added"], ["/old"], ["/found/a", "/found/b"]),
    ).toEqual({
      paths: ["/user/added", "/found/a", "/found/b"],
      managed: ["/found/a", "/found/b"],
      changed: true,
    });
  });

  it("removes managed paths that disappeared but never user paths", () => {
    expect(
      mergeSyncedKubeconfigs(["/user", "/sync/a", "/sync/b"], ["/sync/a", "/sync/b"], ["/sync/b"]),
    ).toEqual({
      paths: ["/user", "/sync/b"],
      managed: ["/sync/b"],
      changed: true,
    });
  });

  it("reports no change for an identical scan", () => {
    expect(mergeSyncedKubeconfigs(["/user", "/a"], ["/a"], ["/a"]).changed).toBe(false);
  });

  it("removes every managed path when the scan is empty", () => {
    expect(mergeSyncedKubeconfigs(["/user", "/a", "/b"], ["/a", "/b"], [])).toEqual({
      paths: ["/user"],
      managed: [],
      changed: true,
    });
  });
});
