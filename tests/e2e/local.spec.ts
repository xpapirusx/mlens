import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { COLOR_THEMES, isForcedLightTheme } from "../../src/renderer/lib/theme";
import { launchApp, mlens, type AppHandle } from "./fixtures";

const FIXTURE = path.resolve(import.meta.dirname, "../fixtures/minimal-kubeconfig.yaml");
const TMP = fs.mkdtempSync(path.join((await import("node:os")).tmpdir(), "mlens-pw-home-"));
const MANY = path.join(TMP, "many-contexts.yaml");

test.describe.configure({ mode: "serial" });

let app: AppHandle;

test.beforeAll(async () => {
  app = await launchApp({ kubeconfigPath: FIXTURE });
});

test.afterAll(async () => {
  await app?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test("L-01: first launch seeds kubeconfig and persists settings", async () => {
  const listing = await mlens<any>(app.page, ["clusters", "listKubeconfigs"]);
  expect(listing.sources.some((source: any) => source.path.endsWith("/.kube/config"))).toBe(true);
  expect(listing.clusters.some((cluster: any) => cluster.context === "p0-unreachable")).toBe(true);

  await mlens(app.page, ["settings", "update"], { fontScale: 1.05, favoriteKinds: ["v1|Pod"] });
  await app.page.waitForFunction(async () => (await (window as any).mlens.settings.get()).fontScale === 1.05);
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(fs.statSync(app.settingsPath).mode & 0o777).toBe(0o600);

  const root = path.dirname(app.profile);
  await app.close({ keepProfile: true });
  app = await launchApp({ root, kubeconfigPath: app.kubeconfigPath });
  await expect(app.page.getByTestId("welcome-page")).toBeVisible();
  await app.page.getByRole("button", { name: "Browse Clusters in Catalog" }).click();
  await expect(app.page.getByText("p0-unreachable").first()).toBeVisible();
  expect(await mlens<any>(app.page, ["settings", "get"]).then((s) => s.fontScale)).toBe(1.05);
});

test("CAT-01: pasted kubeconfig is stored 0600 and invalid input is rejected", async () => {
  const yaml = fs.readFileSync(FIXTURE, "utf8").replaceAll("p0-unreachable", "p0-imported");
  const source = await mlens<any>(app.page, ["clusters", "addKubeconfigContent"], yaml, "p0-imported.yaml");
  expect(fs.statSync(source.path).mode & 0o777).toBe(0o600);
  expect(source.path).toMatch(/p0-imported\.yaml-/);

  const listing = await mlens<any>(app.page, ["clusters", "listKubeconfigs"]);
  expect(listing.clusters.some((cluster: any) => cluster.context === "p0-imported")).toBe(true);

  const invalid = await app.page.evaluate(async () => {
    try {
      await (window as any).mlens.clusters.addKubeconfigContent("not a kubeconfig", "bad.yaml");
      return "accepted";
    } catch (error) {
      return String(error);
    }
  });
  expect(invalid).toMatch(/kubeconfig|context|YAML/i);
});

test("SEC-01: renderer has no credentials, generic IPC or popup escape hatch", async () => {
  const surface = await app.page.evaluate(() => ({
    hasRequire: typeof (window as any).require,
    hasIpcRenderer: typeof (window as any).ipcRenderer,
    hasProcess: typeof (window as any).process,
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ?? "",
  }));
  expect(surface.hasRequire).toBe("undefined");
  expect(surface.hasIpcRenderer).toBe("undefined");
  expect(surface.hasProcess).toBe("undefined");
  expect(surface.csp).toContain("default-src 'self'");

  const leaked = await app.page.evaluate(async () => {
    const result = await (window as any).mlens.clusters.listKubeconfigs();
    return [JSON.stringify(result), document.body.innerText, JSON.stringify(localStorage), JSON.stringify(sessionStorage)]
      .join("\n")
      .includes("P0_SECRET_TOKEN");
  });
  expect(leaked).toBe(false);
  expect(await app.page.evaluate(() => String(window.open("about:blank")))).toBe("null");
});

test("CAT-02: removing a kubeconfig source never deletes the user file", async () => {
  const settings = await mlens<any>(app.page, ["settings", "get"]);
  const source = settings.kubeconfigPaths[0];
  expect(fs.existsSync(source)).toBe(true);
  await mlens(app.page, ["clusters", "removeKubeconfig"], source);
  const after = await mlens<any>(app.page, ["settings", "get"]);
  expect(after.kubeconfigPaths).not.toContain(source);
  expect(fs.existsSync(source)).toBe(true);
});

test("CAT-03/CAT-04 + SET-01/SET-02: 25 contexts, stable IDs, settings reset", async () => {
  const base = parseYaml(fs.readFileSync(FIXTURE, "utf8"));
  base.clusters = [];
  base.contexts = [];
  base.users = [];
  for (let index = 0; index < 25; index += 1) {
    const name = `p1-context-${String(index).padStart(2, "0")}`;
    base.clusters.push({ name, cluster: { server: "https://127.0.0.1:1", "insecure-skip-tls-verify": true } });
    base.contexts.push({ name, context: { cluster: name, user: "p1-user", namespace: "default" } });
    base.users.push({ name: "p1-user", user: { token: "P1_SECRET_TOKEN" } });
  }
  base["current-context"] = "p1-context-00";
  fs.writeFileSync(MANY, stringifyYaml(base), { mode: 0o600 });
  const source = await mlens<any>(app.page, ["clusters", "addKubeconfigPath"], MANY);
  expect(source.contextCount).toBe(25);

  const listing = await mlens<any>(app.page, ["clusters", "listKubeconfigs"]);
  const many = listing.clusters.filter((cluster: any) => cluster.kubeconfigPath === MANY);
  expect(many).toHaveLength(25);
  const ids = many.map((cluster: any) => cluster.id).sort();
  expect(new Set(ids).size).toBe(25);

  const sanitized = await mlens<any>(app.page, ["settings", "update"], {
    tableRowHeight: 999,
    fontScale: 5,
    tableTextSize: 1,
    favorites: ids.slice(0, 2),
    hiddenClusters: [ids[1]],
  });
  expect(sanitized.tableRowHeight).toBe(36);
  expect(sanitized.fontScale).toBe(2);
  expect(sanitized.tableTextSize).toBe(10);

  const beforeReset = await mlens<any>(app.page, ["settings", "get"]);
  const reset = await mlens<any>(app.page, ["settings", "reset"]);
  expect(reset.kubeconfigPaths).toEqual(beforeReset.kubeconfigPaths);
  expect(reset.favorites).toEqual([]);
  expect(reset.hiddenClusters).toEqual([]);
});

test("UI-01: catalog, settings and palette keep layout invariants", async () => {
  const resize = async (width: number, height: number) => {
    await app.app.evaluate(
      ({ BrowserWindow }, size) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.setSize(size.width, size.height);
        win.show();
      },
      { width, height },
    );
    await app.page.waitForTimeout(250);
  };

  const documentOverflow = () =>
    app.page.evaluate(() => ({
      width: window.innerWidth,
      document: document.documentElement.scrollWidth,
    }));

  for (const [width, height] of [
    [1280, 800],
    [1600, 1000],
  ]) {
    await resize(width, height);
    const overflow = await documentOverflow();
    expect(overflow.document).toBeLessThanOrEqual(overflow.width + 1);
  }
  await resize(1280, 800);

  // Command palette is reachable by its accessible name, is a real dialog and
  // exposes combobox/listbox semantics.
  await app.page.getByRole("button", { name: "Open command palette" }).click();
  await expect(app.page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await expect(app.page.getByRole("combobox")).toBeVisible();
  await expect(app.page.getByRole("listbox", { name: "Commands" })).toBeVisible();
  await app.page.keyboard.press("Escape");
  await expect(app.page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);

  // Settings is a focused dialog; its page filter narrows the rail without
  // horizontal overflow at the narrow desktop width.
  await app.page.getByRole("button", { name: "Settings" }).first().click();
  const settings = app.page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  await app.page.getByRole("textbox", { name: "Filter settings pages" }).fill("term");
  await expect(app.page.getByRole("button", { name: "Terminal", exact: true })).toBeVisible();
  const settingsOverflow = await app.page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    return dialog ? dialog.scrollWidth - dialog.clientWidth : 0;
  });
  expect(settingsOverflow).toBeLessThanOrEqual(1);
  await app.page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);

  // Text and brand contrast must stay AA on every surface of every theme.
  // Toggle the theme classes directly instead of writing settings and
  // reloading 34 times: the tokens are pure CSS and brand contrast is a
  // light-dark() token, so this exercises the real cascade.
  const contrastReport = () =>
    app.page.evaluate(() => {
      const parse = (value: string) => (value.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map((channel) => {
          const value = channel / 255;
          return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (foreground: string, background: string) => {
        const first = luminance(parse(foreground));
        const second = luminance(parse(background));
        return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
      };
      const result: Record<string, number> = {};
      const probe = (label: string, className: string, surface: string) => {
        const host = document.createElement("div");
        host.style.cssText = `position:fixed;left:-9999px;top:0;background:var(${surface});padding:4px`;
        const element = document.createElement("span");
        element.className = className;
        element.textContent = "probe";
        host.appendChild(element);
        document.body.appendChild(host);
        result[`${label}@${surface}`] = ratio(
          getComputedStyle(element).color,
          getComputedStyle(host).backgroundColor,
        );
        host.remove();
      };
      for (const surface of ["--bg-surface", "--bg-base", "--bg-elevated"]) {
        probe("primary", "text-theme-text-primary", surface);
        probe("secondary", "text-theme-text-secondary", surface);
        probe("tertiary", "text-theme-text-tertiary", surface);
        probe("healthy", "status-text-healthy", surface);
        probe("warning", "status-text-warning", surface);
        probe("error", "status-text-error", surface);
        probe("info", "status-text-info", surface);
      }
      // Filled brand controls carry their own background.
      const probeButton = (className: string, key: string) => {
        const host = document.createElement("div");
        host.style.cssText = "position:fixed;left:-9999px;top:0;padding:4px";
        const button = document.createElement("button");
        button.className = className;
        button.textContent = "probe";
        host.appendChild(button);
        document.body.appendChild(host);
        const style = getComputedStyle(button);
        result[key] = ratio(style.color, style.backgroundColor);
        host.remove();
      };
      probeButton("btn-brand", "brand");
      probeButton("btn-brand-muted", "brand-muted");
      return result;
    });

  const applyThemeClass = (colorTheme: string, dark: boolean) =>
    app.page.evaluate(
      ({ colorTheme, dark }) => {
        const root = document.documentElement;
        for (const className of [...root.classList]) {
          if (className.startsWith("theme-")) root.classList.remove(className);
        }
        if (colorTheme !== "radar") root.classList.add(`theme-${colorTheme}`);
        root.classList.toggle("dark", dark);
        root.style.colorScheme = dark ? "dark" : "light";
      },
      { colorTheme, dark },
    );

  const savedTheme = await mlens<any>(app.page, ["settings", "get"]);
  for (const colorTheme of COLOR_THEMES) {
    const variants = colorTheme === "radar" ? [false, true] : [!isForcedLightTheme(colorTheme)];
    for (const dark of variants) {
      await applyThemeClass(colorTheme, dark);
      for (const [key, value] of Object.entries(await contrastReport())) {
        expect(value, `${colorTheme}${dark ? " dark" : " light"} ${key}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }

  const reloadUi = async () => {
    await app.page.reload();
    await app.page.waitForFunction(() => Boolean((window as any).mlens));
    await app.page.getByText("Catalog", { exact: false }).first().waitFor();
    await app.page.waitForTimeout(150);
  };

  // 200% font scale is a supported setting. Apply it through the main store,
  // reload so the renderer picks it up, then assert the catalog has no
  // document-level horizontal scrollbar.
  await mlens(app.page, ["settings", "update"], {
    fontScale: 2,
    colorTheme: savedTheme.colorTheme,
    theme: savedTheme.theme,
  });
  await reloadUi();
  expect((await documentOverflow()).document).toBeLessThanOrEqual(1282);

  // A rough shell-level guard against accidental DOM explosion: the catalog
  // plus its chrome should stay well below a few thousand nodes.
  expect(await app.page.evaluate(() => document.querySelectorAll("*").length)).toBeLessThan(4000);

  // Leave the throw-away profile close to its original shape.
  await mlens(app.page, ["settings", "update"], {
    fontScale: 1,
    colorTheme: savedTheme.colorTheme,
    theme: savedTheme.theme,
  });
});
