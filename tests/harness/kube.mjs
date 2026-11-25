import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");

export function testKubeconfigPath() {
  const fromEnv = process.env.MLENS_TEST_KUBECONFIG;
  if (fromEnv && fs.existsSync(fromEnv)) return path.resolve(fromEnv);
  const fallback = path.join(ROOT, "tests", ".tmp", "kubeconfig");
  return fs.existsSync(fallback) ? fallback : null;
}

export function testContextName(kubeconfig) {
  return execFileSync("kubectl", ["--kubeconfig", kubeconfig, "config", "current-context"], {
    encoding: "utf8",
  }).trim();
}

export function kubectl(kubeconfig, args, { input } = {}) {
  return execFileSync("kubectl", ["--kubeconfig", kubeconfig, ...args], {
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

export function kubectlJSON(kubeconfig, args) {
  return JSON.parse(kubectl(kubeconfig, [...args, "-o", "json"]));
}

export function count(kubeconfig, kind, namespace) {
  const args = ["get", kind, ...(namespace ? ["-n", namespace] : ["-A"])];
  return kubectlJSON(kubeconfig, args).items.length;
}

export function apply(kubeconfig, yaml) {
  return kubectl(kubeconfig, ["apply", "-f", "-"], { input: yaml });
}

export function remove(kubeconfig, kind, name, namespace, { force = false } = {}) {
  const args = ["delete", kind, name, ...(namespace ? ["-n", namespace] : []), "--ignore-not-found"];
  if (force) args.push("--force", "--grace-period=0");
  return kubectl(kubeconfig, args);
}

export function createTempKubeconfig(source, mutate) {
  const yaml = parseYaml(fs.readFileSync(source, "utf8"));
  mutate(yaml);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "mlens-p0-kube-"));
  const target = path.join(directory, "config");
  fs.writeFileSync(target, stringifyYaml(yaml), { mode: 0o600 });
  return target;
}

export async function waitFor(fn, { timeout = 20000, interval = 250, label = "condition" } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // keep waiting
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export function hasCommand(command) {
  return spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0;
}
