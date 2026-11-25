import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "../..");

export interface AppHandle {
  app: ElectronApplication;
  page: Page;
  profile: string;
  home: string;
  settingsPath: string;
  kubeconfigPath: string;
  close: (options?: { keepProfile?: boolean }) => Promise<void>;
}

function copyFixture(root: string, kubeconfigPath: string) {
  const home = path.join(root, "home");
  fs.mkdirSync(path.join(home, ".kube"), { recursive: true });
  const target = path.join(home, ".kube", "config");
  if (path.resolve(target) !== path.resolve(kubeconfigPath)) {
    fs.copyFileSync(kubeconfigPath, target);
  }
  fs.chmodSync(target, 0o600);
  return { home, kubeconfig: target };
}

export async function launchApp(options: {
  root?: string;
  kubeconfigPath: string;
}): Promise<AppHandle> {
  const profileRoot = options.root ?? fs.mkdtempSync(path.join(os.tmpdir(), "mlens-pw-"));
  const { home, kubeconfig } = copyFixture(profileRoot, options.kubeconfigPath);
  const profile = path.join(profileRoot, "profile");
  fs.mkdirSync(profile, { recursive: true });

  const app = await electron.launch({
    args: [`--user-data-dir=${profile}`, "."],
    cwd: ROOT,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      KUBECONFIG: kubeconfig,
      ELECTRON_ENABLE_LOGGING: "0",
    },
  });
  const page = await app.firstWindow();
  await page.waitForFunction(() => Boolean((window as any).mlens));
  await page.getByText("Catalog", { exact: false }).first().waitFor();

  return {
    app,
    page,
    profile,
    home,
    settingsPath: path.join(profile, "settings.json"),
    kubeconfigPath: kubeconfig,
    async close({ keepProfile = false } = {}) {
      await app.close();
      if (!keepProfile) fs.rmSync(profileRoot, { recursive: true, force: true });
    },
  };
}

/** Call a window.mlens method by path, e.g. ["clusters","connect"]. */
export async function mlens<T = unknown>(
  page: Page,
  methodPath: string[],
  ...args: unknown[]
): Promise<T> {
  return (await page.evaluate(
    ({ methodPath, args }) => {
      let target: any = (window as any).mlens;
      for (const key of methodPath.slice(0, -1)) target = target[key];
      return target[methodPath[methodPath.length - 1]](...args);
    },
    { methodPath, args },
  )) as T;
}

/** Await a rejected window.mlens call and return its stringified error. */
export async function mlensRejects(
  page: Page,
  methodPath: string[],
  ...args: unknown[]
): Promise<string> {
  return (await page.evaluate(
    async ({ methodPath, args }) => {
      try {
        let target: any = (window as any).mlens;
        for (const key of methodPath.slice(0, -1)) target = target[key];
        await target[methodPath[methodPath.length - 1]](...args);
        return "RESOLVED";
      } catch (error) {
        return String(error);
      }
    },
    { methodPath, args },
  )) as string;
}

export async function waitFor(
  page: Page,
  condition: () => boolean | Promise<boolean>,
  label: string,
  timeout = 20_000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}
