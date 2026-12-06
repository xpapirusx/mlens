import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cleanupMlensTempDirs,
  createMlensTempDir,
  releaseMlensTempDir,
} from "../../src/main/temp-files";

describe("temp-files", () => {
  let root: string;
  let previousTmpDir: string | undefined;

  beforeEach(() => {
    previousTmpDir = process.env.TMPDIR;
    root = mkdtempSync(path.join(os.tmpdir(), "mlens-temp-test-"));
    process.env.TMPDIR = root;
  });

  afterEach(() => {
    cleanupMlensTempDirs();
    process.env.TMPDIR = previousTmpDir;
    rmSync(root, { recursive: true, force: true });
  });

  it("removes directories created by this process", () => {
    const directory = createMlensTempDir("mlens-helm-");
    expect(existsSync(directory)).toBe(true);

    cleanupMlensTempDirs();

    expect(existsSync(directory)).toBe(false);
  });

  it("removes stale leftovers from an earlier run and keeps a fresh one", () => {
    const stale = path.join(root, "mlens-pod-files-crashed");
    const fresh = path.join(root, "mlens-helm-in-flight");
    mkdirSync(stale);
    mkdirSync(fresh);
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    utimesSync(stale, twoHoursAgo, twoHoursAgo);

    cleanupMlensTempDirs();

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("never touches other temporary directories", () => {
    const foreign = path.join(root, "some-other-app-cache");
    mkdirSync(foreign);
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    utimesSync(foreign, twoHoursAgo, twoHoursAgo);

    cleanupMlensTempDirs();

    expect(existsSync(foreign)).toBe(true);
  });

  it("keeps pasted kubeconfigs stored in user-data", () => {
    // A pasted source is materialised as userData/kubeconfigs/imported-*.yaml;
    // it is part of the catalog, not a temporary file.
    const kubeconfigs = path.join(root, "kubeconfigs");
    mkdirSync(kubeconfigs);
    const imported = path.join(kubeconfigs, "imported-1700000000000.yaml");
    writeFileSync(imported, "apiVersion: v1\nkind: Config\n");
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    utimesSync(kubeconfigs, twoHoursAgo, twoHoursAgo);

    cleanupMlensTempDirs();

    expect(existsSync(imported)).toBe(true);
  });

  it("release removes a single active directory", () => {
    const directory = createMlensTempDir("mlens-pod-files-");
    releaseMlensTempDir(directory);
    expect(existsSync(directory)).toBe(false);
  });
});
