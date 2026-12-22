import { useEffect, useRef, useState } from "react";
import { TopBar } from "./TopBar";
import { ClusterTabs } from "./ClusterTabs";
import { Hotbar } from "./Hotbar";
import { StatusBar } from "./StatusBar";
import { CommandPalette } from "./CommandPalette";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { NoticesDialog } from "./NoticesDialog";
import { ClusterWorkspace } from "./ClusterWorkspace";
import { CatalogPage } from "../features/catalog/CatalogPage";
import { SettingsDialog } from "../features/settings/SettingsDialog";
import { PortForwardsPanel } from "../features/port-forward/PortForwardDialog";
import { ToastViewport } from "../design-system/components/Toast";
import { useCatalogStore, useSettingsSlice } from "../stores/catalog-store";
import { hasEditorTab, useSessionStore, useChromeSessions, activePaneOf, sameRef } from "../stores/session-store";
import { closeClusterTab } from "../lib/cluster-actions";
import { api } from "../lib/api";import { Spinner } from "../design-system/components/Spinner";
import { MlensLogo } from "../design-system/components/MlensLogo";
import { cn } from "../lib/cn";
import { monoFontStack, uiFontStack } from "../lib/fonts";
import { setTimeZonePreference } from "../lib/format";
import { useSmoothWheelScroll } from "../lib/smooth-wheel";
import { hasOverlay } from "../lib/overlay";
import { COLOR_THEMES, resolveDarkMode } from "../lib/theme";
import { applyCustomTheme, clearCustomTheme, resolveCustomThemeVariant } from "../lib/custom-theme";
import { applyAccentOverride, clearAccentOverride } from "../lib/accent";
import { setCurrentLanguage, useLanguage } from "../lib/i18n";
import { GO_TO, SHORTCUTS, eventLetter, matchesShortcut, setShortcutOverrides } from "../lib/shortcuts";
import { tr } from "../lib/i18n";

const EMPTY_RESOURCES: never[] = [];

export function AppShell() {
  const settings = useSettingsSlice((current) => ({
    language: current?.language,
    smoothMouseWheel: current?.smoothMouseWheel,
    colorTheme: current?.colorTheme,
    theme: current?.theme,
    customTheme: current?.customTheme,
    accentColor: current?.accentColor,
    fontScale: current?.fontScale,
    hotbarWidth: current?.hotbarWidth,
    hotbarIconSize: current?.hotbarIconSize,
    hotbarPosition: current?.hotbarPosition,
    hotbarVisible: current?.hotbarVisible,
    clusterTabsPosition: current?.clusterTabsPosition,
    cornerStyle: current?.cornerStyle,
    shortcutOverrides: current?.shortcutOverrides,
    uiFontFamily: current?.uiFontFamily,
    editorFontFamily: current?.editorFontFamily,
    timeZone: current?.timeZone,
    reduceMotion: current?.reduceMotion,
    largeTargets: current?.largeTargets,
    underlineLinks: current?.underlineLinks,
    highContrast: current?.highContrast,
  }));
  useSmoothWheelScroll(settings?.smoothMouseWheel ?? false);
  const language = useLanguage();
  const activeClusterId = useCatalogStore((state) => state.activeClusterId);
  const loadSettings = useCatalogStore((state) => state.loadSettings);
  const loadCatalog = useCatalogStore((state) => state.loadCatalog);
  const loadThemes = useCatalogStore((state) => state.loadThemes);
  const themes = useCatalogStore((state) => state.themes);
  const setThemes = useCatalogStore((state) => state.setThemes);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const splitClusterId = useCatalogStore((state) => state.splitClusterId);
  const splitDirection = useCatalogStore((state) => state.splitDirection);
  const splitRatio = useCatalogStore((state) => state.splitRatio);
  const setSplitRatio = useCatalogStore((state) => state.setSplitRatio);
  const setActiveCluster = useCatalogStore((state) => state.setActiveCluster);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  const hasTab = useSessionStore((state) =>
    activeClusterId ? hasEditorTab(state.sessions[activeClusterId]) : false,
  );
  const sessions = useChromeSessions();
  const sessionIds = Object.keys(sessions);
  // The right-hand pane only exists while both clusters have live sessions.
  const secondaryId =
    activeClusterId && splitClusterId && splitClusterId !== activeClusterId && sessionIds.includes(splitClusterId)
      ? splitClusterId
      : null;
  const closeDetails = useSessionStore((state) => state.closeDetails);
  const openTerminal = useSessionStore((state) => state.openTerminal);
  const selectKind = useSessionStore((state) => state.selectKind);
  const activeResources = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.resources : undefined) ?? EMPTY_RESOURCES,
  );

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [forwardsOpen, setForwardsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const lastG = useRef(0);

  // Cross-cluster split: local `ratio` while dragging, committed on pointerup.
  const [splitResizing, setSplitResizing] = useState(false);
  const [ratio, setRatio] = useState(splitRatio);
  const ratioRef = useRef(ratio);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    ratioRef.current = splitRatio;
    setRatio(splitRatio);
  }, [splitRatio]);

  useEffect(() => {
    if (!splitResizing) return;
    const onMove = (event: PointerEvent) => {
      const rect = mainRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return;
      const next =
        splitDirection === "right"
          ? (event.clientX - rect.left) / rect.width
          : (event.clientY - rect.top) / rect.height;
      const clamped = Math.min(0.8, Math.max(0.2, next));
      ratioRef.current = clamped;
      setRatio(clamped);
    };
    const onUp = () => {
      setSplitResizing(false);
      setSplitRatio(ratioRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [splitResizing, splitDirection, setSplitRatio]);

  useEffect(() => {
    void loadSettings();
    void loadCatalog();
    void loadThemes();
  }, [loadSettings, loadCatalog, loadThemes]);

  // Keyboard overrides are read synchronously by `matchesShortcut` through the
  // SHORTCUTS proxy; apply the persisted map before the next key press.
  useEffect(() => {
    setShortcutOverrides(settings?.shortcutOverrides);
  }, [settings?.shortcutOverrides]);

  useEffect(() => {
    setCurrentLanguage(settings?.language);
  }, [settings?.language]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    return api.themes.onChanged((list) => setThemes(list.themes, list.errors));
  }, [setThemes]);

  // Discovery runs in main after the workspace opens; its progress updates the
  // compact indicator next to the cluster version.
  useEffect(() => {
    return api.resources.onDiscoverProgress((progress) => {
      useSessionStore.getState().applyDiscoveryProgress(progress);
    });
  }, []);

  // Settings can change outside this renderer (IPC from tests, a future second
  // window). Main emits the sanitised document; adopt it so toggles such as
  // label presets and Reduce API load do not need a reload.
  useEffect(() => {
    return api.settings.onChanged((next) => {
      const previousPaths = useCatalogStore.getState().settings?.kubeconfigPaths.join("\n") ?? "";
      useCatalogStore.setState((state) => ({
        settings: next,
        clusters: state.allClusters.filter((cluster) => !next.hiddenClusters.includes(cluster.id)),
      }));
      if (previousPaths !== next.kubeconfigPaths.join("\n")) void loadCatalog();
    });
  }, [loadCatalog]);

  // Native File/Edit/View/Help menu → renderer actions.
  useEffect(() => {
    return api.app.onMenuCommand((command) => {
      if (command === "open-settings") openSettings(true);
      else if (command === "open-command-palette") setPaletteOpen(true);
      else if (command === "open-changelog") window.dispatchEvent(new CustomEvent("mlens:open-changelog"));
      else if (command === "open-notices") setNoticesOpen(true);
      else if (command === "open-catalog") openCatalog();
      else if (command === "toggle-sidebar") {
        const collapsed = useCatalogStore.getState().settings?.sidebarCollapsed ?? false;
        void updateSettings({ sidebarCollapsed: !collapsed });
      }
    });
  }, [openSettings, openCatalog, updateSettings]);

  // Mod+Shift+B toggles the editor area. Capture phase so it also fires while
  // Monaco, a log viewer, or the terminal owns the keyboard, and independent of
  // the larger navigation handler below.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (!matchesShortcut(event, SHORTCUTS.editorArea)) return;
      if (hasOverlay()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (activeClusterId) useSessionStore.getState().toggleDetails(activeClusterId);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [activeClusterId]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (hasOverlay()) return;
      const target = event.target as HTMLElement | null;
      // Keep the editor open while interacting with itself, the restore tray,
      // a resource row (which opens a resource instead), dialogs and menus.
      if (
        !target ||
        target.closest("[data-editor-area], [data-editor-tray], [data-resource-tabs-bar], [data-terminal-dock], [data-resource-row], [data-cluster-switcher], [role='dialog'], .menu-surface")
      ) {
        return;
      }
      if (!activeClusterId) return;
      const store = useSessionStore.getState();
      const session = store.sessions[activeClusterId];
      if (!session || session.editor.minimized || !hasEditorTab(session)) return;
      store.minimizeDetails(activeClusterId);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [activeClusterId]);

  // Theme: `.dark` on <html> + color-scheme, following the OS in system mode.
  useEffect(() => {
    if (!settings) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const mode = settings.theme ?? "system";
    const apply = () => {
      const themeName = settings.colorTheme ?? "radar";
      const custom = settings.customTheme
        ? themes.find((theme) => theme.metadata.name === settings.customTheme)
        : undefined;
      const customResolved = custom
        ? resolveCustomThemeVariant(custom, mode, media.matches)
        : null;

      // Accent is an override on top of the active theme, so remove it first;
      // a custom theme re-applies its own brand before the accent is layered.
      clearAccentOverride();
      for (const name of COLOR_THEMES) {
        if (name === "radar") continue;
        document.documentElement.classList.toggle(
          `theme-${name}`,
          !customResolved && themeName === name,
        );
      }
      const dark = customResolved
        ? customResolved.dark
        : resolveDarkMode(themeName, mode, media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      if (custom && customResolved) {
        applyCustomTheme(custom, customResolved.variant, customResolved.dark);
      } else {
        clearCustomTheme();
      }
      applyAccentOverride(settings.accentColor ?? "", dark);

    };
    apply();
    if (mode !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
    // Keyed on the colour inputs only: a width or font change must not rewrite
    // the theme classes and every palette variable on the document.
  }, [settings?.colorTheme, settings?.theme, settings?.customTheme, settings?.accentColor, themes]);

  // Geometry and typography. Each dependency is a primitive, so an unrelated
  // settings write does not touch the document styles.
  useEffect(() => {
    if (!settings) return;
    // CSS var consumed by the font-size calc()s; spacing stays rem-anchored and unscaled.
    document.documentElement.style.setProperty("--font-scale", String(settings.fontScale ?? 1));
    // Shell metrics the user can resize: the hotbar rail width (also dragged
    // on its edge) and the cluster tile size. Both drive the rail and the
    // cluster-tab strip, so the two rows always line up.
    document.documentElement.style.setProperty("--shell-hotbar-width", `${settings.hotbarWidth ?? 75}px`);
    document.documentElement.style.setProperty("--shell-hotbar-icon", `${settings.hotbarIconSize ?? 40}px`);
    // Corner style is applied with a data attribute; the design-system CSS
    // overrides the Tailwind radius utilities without touching the circles.
    document.documentElement.dataset.corners = settings.cornerStyle ?? "soft";
    // UI family: Ubuntu/DM Sans/System UI. Tailwind's --font-sans var is
    // defined on :root, so an inline property on <html> wins.
    document.documentElement.style.setProperty("--font-sans", uiFontStack(settings.uiFontFamily));
    // Editor font is the single mono choice for UI values (Pod IP, ports,
    // UIDs), the YAML editor and Monaco; terminals keep their own font.
    document.documentElement.style.setProperty("--font-mono", monoFontStack(settings.editorFontFamily));
    setTimeZonePreference(settings.timeZone);
  }, [
    settings?.fontScale,
    settings?.hotbarWidth,
    settings?.hotbarIconSize,
    settings?.cornerStyle,
    settings?.uiFontFamily,
    settings?.editorFontFamily,
    settings?.timeZone,
  ]);

  // App-level accessibility toggles (Settings → Accessibility). They ride data
  // attributes on <html> so CSS can react without re-rendering a tree, and they
  // work independently of the OS-level prefers-reduced-motion/forced-colors.
  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.dataset.motion = settings.reduceMotion ? "reduced" : "";
    root.dataset.largeTargets = settings.largeTargets ? "on" : "";
    root.dataset.underlineLinks = settings.underlineLinks ? "on" : "";
    root.dataset.contrast = settings.highContrast ? "high" : "";
  }, [
    settings?.reduceMotion,
    settings?.largeTargets,
    settings?.underlineLinks,
    settings?.highContrast,
  ]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      // Cross-platform combos come from lib/shortcuts.ts: `Mod` is ⌘ on macOS
      // and Ctrl on Windows/Linux, and the match is strict about the other
      // modifiers, so Ctrl+K on macOS keeps its shell meaning and Win+K never
      // opens the palette.
      if (matchesShortcut(event, SHORTCUTS.palette)) {
        if (typing) return;
        // The palette may close itself with the palette shortcut; no other
        // layer steals the key.
        event.preventDefault();
        if (hasOverlay() && !paletteOpen) return;
        setPaletteOpen((open) => !open);
        return;
      }
      // A dialog, menu, popover or the palette owns the keyboard while it is
      // open. Global navigation must not run underneath it — and the native
      // window/menu actions for these combos must not fire either.
      if (hasOverlay()) {
        if (
          matchesShortcut(event, SHORTCUTS.settings) ||
          matchesShortcut(event, SHORTCUTS.closeTab) ||
          matchesShortcut(event, SHORTCUTS.newCluster) ||
          matchesShortcut(event, SHORTCUTS.newTerminal) ||
          matchesShortcut(event, SHORTCUTS.sidebar) ||
          matchesShortcut(event, SHORTCUTS.nextCluster) ||
          matchesShortcut(event, SHORTCUTS.previousCluster) ||
          matchesShortcut(event, SHORTCUTS.nextEditorTab) ||
          matchesShortcut(event, SHORTCUTS.previousEditorTab)
        ) {
          event.preventDefault();
        }
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.settings)) {
        event.preventDefault();
        openSettings(true);
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.newCluster)) {
        // VS Code-style "new tab": open the cluster list to pick another
        // cluster (the current cluster stays open in its tab).
        event.preventDefault();
        openCatalog();
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.sidebar)) {
        // VS Code-style sidebar toggle; shared by the catalog page and every
        // cluster's resource catalog.
        event.preventDefault();
        const collapsed = useCatalogStore.getState().settings?.sidebarCollapsed ?? false;
        void updateSettings({ sidebarCollapsed: !collapsed });
        return;
      }
      // Cluster tabs: Mod+Shift+] / Mod+Shift+[ like a browser. `event.key` is
      // `}` when Shift is held, so the matcher compares the physical bracket.
      if (matchesShortcut(event, SHORTCUTS.nextCluster) || matchesShortcut(event, SHORTCUTS.previousCluster)) {
        const ids = Object.keys(useSessionStore.getState().sessions);
        if (ids.length > 1) {
          event.preventDefault();
          const at = activeClusterId ? ids.indexOf(activeClusterId) : -1;
          const delta = matchesShortcut(event, SHORTCUTS.nextCluster) ? 1 : -1;
          const next = ids[(at + delta + ids.length) % ids.length];
          if (next) setActiveCluster(next);
        }
        return;
      }
      // Ctrl+Tab / Ctrl+Shift+Tab cycles the focused editor pane's tabs. The
      // combo is Ctrl on every OS (it mirrors browser tab switching).
      if (matchesShortcut(event, SHORTCUTS.nextEditorTab) || matchesShortcut(event, SHORTCUTS.previousEditorTab)) {
        // Swallow the combo only when a cluster can consume it; on the catalog
        // page Ctrl+Tab keeps its default meaning.
        if (!activeClusterId) return;
        event.preventDefault();
        const session = useSessionStore.getState().sessions[activeClusterId];
        const pane = activePaneOf(session);
        if (pane && pane.tabs.length > 1 && pane.active) {
          const at = pane.tabs.findIndex((tab) => sameRef(tab, pane.active!));
          const delta = matchesShortcut(event, SHORTCUTS.previousEditorTab) ? -1 : 1;
          const next = pane.tabs[(at + delta + pane.tabs.length) % pane.tabs.length];
          if (next) useSessionStore.getState().activateResource(activeClusterId, next);
        }
        return;
      }
      if (matchesShortcut(event, SHORTCUTS.newTerminal) && activeClusterId) {
        event.preventDefault();
        openTerminal(activeClusterId, { type: "local" });
        return;
      }
      if (!typing && matchesShortcut(event, SHORTCUTS.help)) {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (!typing && matchesShortcut(event, "G")) {
        lastG.current = Date.now();
        return;
      }
      if (
        !typing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        Date.now() - lastG.current < 1200 &&
        activeClusterId
      ) {
        const action = GO_TO.find((entry) => entry.letter === eventLetter(event));
        if (action?.kind) {
          const resource = activeResources.find((entry) => entry.kind === action.kind);
          if (resource) {
            event.preventDefault();
            lastG.current = 0;
            selectKind(activeClusterId, { apiVersion: resource.apiVersion, kind: resource.kind });
            return;
          }
        } else if (action) {
          event.preventDefault();
          lastG.current = 0;
          selectKind(activeClusterId, { apiVersion: "", kind: "__overview__" });
          return;
        }
      }
      if (matchesShortcut(event, SHORTCUTS.dismiss) && activeClusterId && hasTab) {
        closeDetails(activeClusterId);
      }
      if (matchesShortcut(event, SHORTCUTS.closeTab)) {
        // Mod+W closes the active editor tab, then the active cluster tab — it
        // must never close the whole window. A focused terminal keeps its own
        // Ctrl+W (readline "delete word") on Windows/Linux.
        if (target?.closest?.(".xterm")) return;
        event.preventDefault();
        if (activeClusterId && hasTab) closeDetails(activeClusterId);
        else if (activeClusterId) void closeClusterTab(activeClusterId);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    activeClusterId,
    hasTab,
    openSettings,
    openTerminal,
    closeDetails,
    selectKind,
    activeResources,
    paletteOpen,
    setActiveCluster,
    openCatalog,
    updateSettings,
  ]);

  if (!settings) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-theme-base text-theme-text-secondary">
        <MlensLogo className="h-12 w-12 shadow-theme-lg" />
        <div className="text-sm font-semibold text-theme-text-primary">{tr("mLens")}</div>
        <Spinner label="Starting…" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-theme-base text-theme-text-primary">
      <TopBar
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenPortForwards={() => setForwardsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      {settings.clusterTabsPosition !== "bottom" ? <ClusterTabs position="top" /> : null}
      <div className="flex min-h-0 flex-1">
        {settings.hotbarVisible !== false &&
        settings.hotbarPosition !== "right" &&
        settings.hotbarPosition !== "bottom" ? (
          <Hotbar activeClusterId={activeClusterId} position="left" />
        ) : null}
        <main
          ref={mainRef}
          className={cn(
            "relative flex min-h-0 min-w-0 flex-1 overflow-hidden",
            secondaryId && splitDirection === "right" ? "flex-row" : "flex-col",
          )}
        >
          {/* Freelens keeps cluster frames alive when switching. mLens keeps a
              mounted workspace per cluster (hidden with CSS) so table scroll,
              open drawers and terminal PTYs all survive a switch. A split can
              place the active cluster beside the chosen one (right) or above
              it (down), like the editor area's split actions; every other
              workspace stays mounted but hidden. */}
          {!activeClusterId ? (
            <div className="flex min-h-0 flex-1">
              <CatalogPage />
            </div>
          ) : null}
          {sessionIds.map((id) => {
            const isPrimary = id === activeClusterId;
            const isSecondary = id === secondaryId;
            const visible = isPrimary || isSecondary;
            return (
              <div
                key={id}
                aria-hidden={!visible || undefined}
                className={cn(
                  "flex min-h-0 min-w-0",
                  // Keep inactive workspaces laid out at the parent's size instead
                  // of display:none: truncation helpers and the virtualizer then
                  // measure the real width while hidden, so switching tabs does
                  // not replay a visible "…" recomputation.
                  !visible && "pointer-events-none invisible absolute inset-0",
                  visible && "relative workspace-fade-in",
                  visible && !secondaryId && "flex-1",
                  isSecondary && (splitDirection === "right" ? "border-l border-theme-border" : "border-t border-theme-border"),
                )}
                style={
                  visible && secondaryId
                    ? {
                        flexGrow: isPrimary ? ratio : 1 - ratio,
                        flexBasis: 0,
                        order: isPrimary ? 0 : 1,
                      }
                    : undefined
                }
              >
                <ClusterWorkspace clusterId={id} active={visible} />
              </div>
            );
          })}
          {secondaryId ? (
            splitDirection === "right" ? (
              <div
                role="separator"
                aria-orientation="vertical"
                title={tr("Resize the split")}
                className={cn(
                  "absolute inset-y-0 z-40 w-1.5 -translate-x-1/2 cursor-col-resize hover:bg-skyhook-500/40",
                  splitResizing && "bg-skyhook-500/40",
                )}
                style={{ left: `${ratio * 100}%` }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  setSplitResizing(true);
                }}
              />
            ) : (
              <div
                role="separator"
                aria-orientation="horizontal"
                title={tr("Resize the split")}
                className={cn(
                  "absolute inset-x-0 z-40 h-1.5 -translate-y-1/2 cursor-row-resize hover:bg-skyhook-500/40",
                  splitResizing && "bg-skyhook-500/40",
                )}
                style={{ top: `${ratio * 100}%` }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  setSplitResizing(true);
                }}
              />
            )
          ) : null}
        </main>
        {settings.hotbarVisible !== false && settings.hotbarPosition === "right" ? (
          <Hotbar activeClusterId={activeClusterId} position="right" />
        ) : null}
      </div>
      {settings.clusterTabsPosition === "bottom" ? <ClusterTabs position="bottom" /> : null}
      {settings.hotbarVisible !== false && settings.hotbarPosition === "bottom" ? (
        <Hotbar activeClusterId={activeClusterId} position="bottom" />
      ) : null}
      <StatusBar activeClusterId={activeClusterId} />
      <SettingsDialog />
      <PortForwardsPanel open={forwardsOpen} onClose={() => setForwardsOpen(false)} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <NoticesDialog open={noticesOpen} onClose={() => setNoticesOpen(false)} />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeClusterId={activeClusterId}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />
      <ToastViewport />
    </div>
  );
}
