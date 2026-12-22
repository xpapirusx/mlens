import electron from "electron";
import type { BrowserWindow as BrowserWindowType } from "electron";

// Electron's ESM `electron` module only exposes main-process named exports at
// runtime through the default export. A static named import fails at link time
// (the same constraint Freelens documents in its electron-vite config).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IPC } from "@shared/ipc";
import type { AppMenuCommand } from "@shared/types";
import { SettingsStore } from "./settings/store";
import { KubeconfigManager } from "./kubernetes/kubeconfig";
import { KubeconfigSync } from "./kubernetes/kubeconfig-sync";
import { ClusterManager } from "./kubernetes/cluster-manager";
import { setKubeGzipSettings, stopExecPlugins } from "./kubernetes/http";
import { cleanupMlensTempDirs } from "./temp-files";
import { ThemeStore } from "./theme/store";
import { PtyManager } from "./terminal/pty-manager";
import { PortForwardManager } from "./kubernetes/port-forwards";
import { registerIpc } from "./ipc/register";
import { augmentProcessPath } from "./path";

const { app, BrowserWindow, Menu, dialog, nativeTheme, shell } = electron;

process.on("uncaughtException", (error) => console.error("[main uncaught]", error));
process.on("unhandledRejection", (error) => console.error("[main unhandled]", error));

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

let mainWindow: BrowserWindowType | null = null;
let settings: SettingsStore;
let clusters: ClusterManager;
let kubeconfigs: KubeconfigManager;
let kubeconfigSync: KubeconfigSync;
let terminals: PtyManager;
let portForwards: PortForwardManager;
let themes: ThemeStore;

function buildMenu(): void {
  const isMac = process.platform === "darwin";
  const send = (command: AppMenuCommand): void => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.appMenuCommand, command);
    }
  };
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () => send("open-settings"),
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          },
        ]
      : []),
    {
      label: "File",
      submenu: [
        {
          label: "Add Clusters…",
          click: () => send("open-catalog"),
        },
        ...(isMac
          ? []
          : [
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () => send("open-settings"),
              },
            ]),
        { type: "separator" as const },
        // No accelerator: ⌘W is handled by the renderer (close editor/cluster
        // tab) and must not close the window. Keep a menu item for the window.
        isMac
          ? {
              label: "Close Window",
              click: () => BrowserWindow.getFocusedWindow()?.close(),
            }
          : { role: "quit" as const },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" as const },
        { role: "redo" as const },
        { type: "separator" as const },
        { role: "cut" as const },
        { role: "copy" as const },
        { role: "paste" as const },
        { role: "selectAll" as const },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Command Palette…",
          click: () => send("open-command-palette"),
        },
        {
          label: "Toggle Sidebar",
          click: () => send("toggle-sidebar"),
        },
        { type: "separator" as const },
        ...(isDev
          ? [
              { role: "reload" as const },
              { role: "toggleDevTools" as const },
              { type: "separator" as const },
            ]
          : []),
        { role: "resetZoom" as const },
        { role: "zoomIn" as const },
        { role: "zoomOut" as const },
        { type: "separator" as const },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" as const },
        ...(isMac ? [{ role: "zoom" as const }, { type: "separator" as const }, { role: "front" as const }] : []),
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Changelog",
          click: () => send("open-changelog"),
        },
        {
          label: "Third-party notices",
          click: () => send("open-notices"),
        },
        { type: "separator" as const },
        {
          label: "Kubernetes documentation",
          click: () => void shell.openExternal("https://kubernetes.io/docs/"),
        },
        {
          label: "About mLens",
          click: () => {
            void dialog.showMessageBox({
              type: "info",
              title: "About mLens",
              message: `mLens ${app.getVersion()}`,
              detail: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): void {
  const theme = settings.get().theme;
  nativeTheme.themeSource = theme;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 620,
    show: false,
    backgroundColor: theme === "light" ? "#f0f3f9" : "#0b0f1e",
    title: "mLens",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    trafficLightPosition: process.platform === "darwin" ? { x: 14, y: 12 } : undefined,
    frame: process.platform !== "darwin" ? false : true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(currentDir, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });
  mainWindow.webContents.on("render-process-gone", (_e, details) => console.error("[renderer] process gone", details));
  mainWindow.webContents.on("did-fail-load", (_e, code, description) => console.error("[renderer] load failed", code, description));

  const notifyWindowState = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(IPC.appWindowState, mainWindow.isMaximized());
  };
  mainWindow.on("maximize", notifyWindowState);
  mainWindow.on("unmaximize", notifyWindowState);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    if (url.startsWith("file://")) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(path.join(currentDir, "../renderer/index.html"));
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  void app.whenReady().then(() => {
    settings = new SettingsStore();
    // Before any connection/exec plugin: build PATH from the user's explicit
    // setting, the login shell and the standard system locations.
    augmentProcessPath(settings.get().customPath);
    setKubeGzipSettings(settings.get().kubeGzip, settings.get().kubeGzipKinds);
    kubeconfigs = new KubeconfigManager(settings);
    kubeconfigSync = new KubeconfigSync(settings);
    clusters = new ClusterManager(kubeconfigs, settings);
    terminals = new PtyManager();
    portForwards = new PortForwardManager((id) => clusters.connection(id));
    themes = new ThemeStore();
    themes.start();
    themes.onChange((list) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.themesChanged, list);
      }
    });

    registerIpc({
      settings,
      kubeconfigs,
      clusters,
      terminals,
      portForwards,
      themes,
      getWindow: () => mainWindow,
    });

    settings.onChange((next) => {
      setKubeGzipSettings(next.kubeGzip, next.kubeGzipKinds);
      if (next.theme === "light" || next.theme === "dark" || next.theme === "system") {
        nativeTheme.themeSource = next.theme;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.settingsChanged, next);
      }
    });

    buildMenu();
    createWindow();
    // Start kubeconfig sync once the window is visible, not before it.
    mainWindow?.once("ready-to-show", () => setImmediate(() => kubeconfigSync.start()));

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    settings?.flush();
    kubeconfigSync?.stop();
    portForwards?.closeAll();
    clusters?.disposeAll();
    terminals?.closeAll();
    themes?.stop();
    stopExecPlugins();
    cleanupMlensTempDirs();
    kubeconfigs?.clearTerminalKubeconfigs(path.join(app.getPath("userData"), "terminal-kubeconfigs"));
  });
}
