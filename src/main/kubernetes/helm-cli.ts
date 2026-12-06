import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { HelmCliInfo, HelmUpgradeRequest, HelmUpgradeResult } from "@shared/types";
import { createMlensTempDir, releaseMlensTempDir } from "../temp-files";

/**
 * Optional Helm CLI bridge for chart upgrade/reinstall.
 *
 * mLens itself parses Helm releases from Secrets without a binary. Rendering a
 * chart needs Helm's template engine, so upgrade/reinstall invokes a local
 * `helm` when one is configured (or found on PATH) and clearly reports that it
 * is missing otherwise. Server-side Helm passes `--server-side`.
 */

const TIMEOUT_MS = 5 * 60_000;

export function buildHelmUpgradeArgs(options: {
  name: string;
  namespace: string;
  chartPath: string;
  kubeconfigPath: string;
  valuesPath?: string;
  /** Preserve the release's existing values instead of the provided file. */
  reuseValues?: boolean;
  serverSide?: boolean;
}): string[] {
  const args = [
    "upgrade",
    options.name,
    options.chartPath,
    "--install",
    "--namespace",
    options.namespace,
    "--kubeconfig",
    options.kubeconfigPath,
  ];
  if (options.valuesPath) args.push("--values", options.valuesPath);
  else if (options.reuseValues) args.push("--reuse-values");
  if (options.serverSide) args.push("--server-side");
  return args;
}

/** Accept a chart archive or an unpacked chart directory. */
export function isChartPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const stat = fs.statSync(trimmed);
    return stat.isDirectory() || /\.(tgz|tar\.gz)$/i.test(trimmed);
  } catch {
    return false;
  }
}

function runHelm(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ code: number | null; output: string; error?: string }> {
  return new Promise((resolve) => {
    const child = spawn(executable, args, {
      shell: false,
      windowsHide: true,
      env,
    });
    let output = "";
    let settled = false;
    const finish = (result: { code: number | null; output: string; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, output, error: "Helm timed out after 5 minutes." });
    }, TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish({
        code: null,
        output,
        error:
          error.code === "ENOENT"
            ? "The Helm CLI was not found. Set its path in Settings → Helm or install it on PATH."
            : error.message,
      });
    });
    child.on("close", (code) => finish({ code, output }));
  });
}

/** Probe `helm version --short`; a missing binary is a normal, explained state. */
export async function helmCliInfo(settingPath = ""): Promise<HelmCliInfo> {
  const executable = settingPath.trim() || "helm";
  const result = await runHelm(executable, ["version", "--short"], process.env);
  if (result.error) return { available: false, path: executable, error: result.error };
  if (result.code !== 0) {
    return {
      available: false,
      path: executable,
      error: result.output.trim() || `helm exited with code ${result.code ?? "?"}`,
    };
  }
  const version = result.output.trim().split("\n")[0] ?? "";
  return { available: true, path: executable, version };
}

export async function helmUpgrade(
  request: HelmUpgradeRequest & { kubeconfigPath: string; serverSide: boolean; helmPath?: string },
): Promise<HelmUpgradeResult> {
  const chartPath = request.chartPath.trim();
  if (!isChartPath(chartPath)) {
    throw new Error("Choose a .tgz/.tar.gz chart archive (or an unpacked chart directory).");
  }
  const workDir = createMlensTempDir("mlens-helm-");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    KUBECONFIG: request.kubeconfigPath,
    HELM_CACHE_HOME: path.join(workDir, "cache"),
    HELM_CONFIG_HOME: path.join(workDir, "config"),
    HELM_DATA_HOME: path.join(workDir, "data"),
  };
  let valuesPath: string | undefined;
  try {
    const values = request.values ?? "";
    if (values.trim()) {
      valuesPath = path.join(workDir, "values.yaml");
      fs.writeFileSync(valuesPath, values, { mode: 0o600 });
    }
    const executable = request.helmPath?.trim() || "helm";
    const args = buildHelmUpgradeArgs({
      name: request.name,
      namespace: request.namespace,
      chartPath,
      kubeconfigPath: request.kubeconfigPath,
      valuesPath,
      reuseValues: !valuesPath,
      serverSide: request.serverSide,
    });
    const result = await runHelm(executable, args, env);
    if (result.error) return { ok: false, output: result.error };
    return { ok: result.code === 0, output: result.output.trim() };
  } finally {
    releaseMlensTempDir(workDir);
  }
}
