import { Fragment, useEffect, useMemo, useState } from "react";
import {
  ArrowRightToLine,
  Accessibility,
  Blocks,
  Check,
  Columns2,
  Columns3,
  Download,
  FileCode,
  FolderTree,
  Globe2,
  Keyboard,
  Moon,
  Package,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelsTopLeft,
  PanelTop,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Settings,
  SquareTerminal,
  Star,
  Sun,
  Tags,
  Trash2,
  Upload,
  ShieldCheck,
  Waypoints,
} from "lucide-react";
import {
  DEFAULT_KUBE_GZIP_KINDS,
  type ClusterColorRule,
  type ColorTheme,
  type CustomTheme,
  type HelmCliInfo,
  type KubeGzipRequestKind,
  type ShellPathStatus,
} from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { ChoiceCards } from "../../design-system/components/ChoiceCards";
import { SearchInput } from "../../design-system/components/SearchInput";
import { MiddleEllipsis } from "../../design-system/components/MiddleEllipsis";
import { Card, Field, NumberInput, Select, Switch, TextArea, TextInput } from "../../design-system/components/Form";
import { useCatalogStore } from "../../stores/catalog-store";
import { useChromeSessions, useSessionStore } from "../../stores/session-store";
import { useAppInfo } from "../../lib/use-app-info";
import { basename } from "../../lib/format";
import { TERMINAL_FONTS, UI_FONTS } from "../../lib/fonts";
import { CLUSTER_COLOR_PALETTE, clusterColorRuleMatches } from "../../lib/cluster-color";
import { cn } from "../../lib/cn";
import { openCluster, disconnectCluster } from "../../lib/cluster-actions";
import { COLOR_THEME_OPTIONS, THEME_PREVIEWS, themeForcesMode, useSystemPrefersDark } from "../../lib/theme";
import {
  SHORTCUT_DEFAULTS,
  SHORTCUT_LABELS,
  eventToShortcut,
  setShortcutOverrides,
  shortcutSpec,
  shortcutText,
  type ShortcutId,
} from "../../lib/shortcuts";
import { ACCENT_PRESETS } from "../../lib/accent";
import { contrastTextFor } from "../../lib/contrast";
import { resolveCustomThemeVariant } from "../../lib/custom-theme";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { PresetDialog } from "../resource-browser/PresetDialog";
import { toast } from "../../design-system/components/Toast";
import { api } from "../../lib/api";
import { MyPermissionsPanel } from "./MyPermissionsPanel";
import { ResourceViewsSettings } from "./ResourceViewsSettings";
import { tr } from "../../lib/i18n";

/** GNOME-style settings pages: one sidebar entry per group. */
type SettingsPage =
  | "appearance"
  | "accessibility"
  | "layout"
  | "shortcuts"
  | "catalog"
  | "sidebar"
  | "data"
  | "tables"
  | "details"
  | "views"
  | "metadata"
  | "editor"
  | "terminal"
  | "logs"
  | "path"
  | "clusters"
  | "permissions"
  | "proxy"
  | "helm"
  | "kubeconfig"
  | "colors"
  | "about";

/** Stable fallback: a selector must not allocate a new array each call. */
const EMPTY_NAMESPACES: string[] = [];

interface ThemeChoice {
  key: string;
  label: string;
  description?: string;
  mode: "light" | "dark" | "both";
  preview: {
    bg: string;
    surface: string;
    accent: string;
    sidebar?: string;
    text?: string;
  };
  custom?: CustomTheme;
}

const RADAR_LIGHT_PREVIEW = { bg: "#f3f5f8", surface: "#ffffff", accent: "#3b5bdb" };

const KUBE_GZIP_KIND_OPTIONS: ReadonlyArray<{
  kind: KubeGzipRequestKind;
  label: string;
  hint: string;
}> = [
  { kind: "discovery", label: "Discovery", hint: "API groups, resource lists and the CRD inventory." },
  { kind: "lists", label: "Lists & counts", hint: "Resource tables, counts, namespaces, RBAC/Helm/policy lists." },
  { kind: "details", label: "Details & checks", hint: "Single-object reads, version/health and permission checks." },
  { kind: "metrics", label: "Metrics", hint: "metrics.k8s.io samples for Nodes and Pods." },
  { kind: "mutations", label: "Mutations", hint: "Apply, create, patch, delete, scale and restart requests." },
];

const TABLE_DENSITY_PRESETS = [
  { id: "compact", label: "Compact", row: 30, text: 12, toolbar: 12 },
  { id: "standard", label: "Standard", row: 36, text: 14, toolbar: 14 },
  { id: "comfortable", label: "Comfortable", row: 44, text: 16, toolbar: 16 },
] as const;

const SETTINGS_PAGES: Array<{
  id: SettingsPage;
  label: string;
  icon: React.ReactNode;
  group: string;
}> = [
  { id: "appearance", label: "Appearance", icon: <Sun />, group: "Interface" },
  { id: "accessibility", label: "Accessibility", icon: <Accessibility />, group: "Interface" },
  { id: "layout", label: "Layout & position", icon: <PanelsTopLeft />, group: "Interface" },
  { id: "shortcuts", label: "Shortcuts", icon: <Keyboard />, group: "Interface" },
  { id: "catalog", label: "Catalog", icon: <FolderTree />, group: "Catalog" },
  { id: "sidebar", label: "Sidebar", icon: <PanelLeftClose />, group: "Catalog" },
  { id: "colors", label: "Cluster colors", icon: <Palette />, group: "Catalog" },
  { id: "data", label: "Data", icon: <RefreshCw />, group: "Data & tables" },
  { id: "tables", label: "Tables", icon: <Columns3 />, group: "Data & tables" },
  { id: "details", label: "Details", icon: <PanelsTopLeft />, group: "Details" },
  { id: "views", label: "Resource views", icon: <Settings />, group: "Details" },
  { id: "metadata", label: "Labels & annotations", icon: <Tags />, group: "Details" },
  { id: "editor", label: "Editor", icon: <FileCode />, group: "Editors" },
  { id: "terminal", label: "Terminal", icon: <SquareTerminal />, group: "Editors" },
  { id: "logs", label: "Logs", icon: <ScrollText />, group: "Editors" },
  { id: "clusters", label: "Clusters", icon: <Blocks />, group: "Cluster" },
  { id: "kubeconfig", label: "Kubeconfig sources", icon: <Plug />, group: "Cluster" },
  { id: "helm", label: "Helm", icon: <Package />, group: "Cluster" },
  { id: "proxy", label: "Proxy", icon: <Globe2 />, group: "Cluster" },
  { id: "path", label: "PATH", icon: <Waypoints />, group: "Cluster" },
  { id: "permissions", label: "My permissions", icon: <ShieldCheck />, group: "Cluster" },
  { id: "about", label: "About", icon: <Star />, group: "About" },
];

/** One titled block of Layout & position settings; Card rows live inside. */
function SettingsGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-1.5">
      <div className="px-1">
        <h3 className="text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
          {title}
        </h3>
        {hint ? (
          <p className="mt-0.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-disabled">
            {hint}
          </p>
        ) : null}
      </div>
      <Card>{children}</Card>
    </section>
  );
}

export function SettingsDialog() {
  const open = useCatalogStore((state) => state.settingsOpen);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const settings = useCatalogStore((state) => state.settings);
  const customColumns = settings?.customColumns ?? [];
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const resetSettings = useCatalogStore((state) => state.resetSettings);
  const themes = useCatalogStore((state) => state.themes);
  const themeErrors = useCatalogStore((state) => state.themeErrors);
  const importTheme = useCatalogStore((state) => state.importTheme);
  const confirmThemeImport = useCatalogStore((state) => state.confirmThemeImport);
  const exportTheme = useCatalogStore((state) => state.exportTheme);
  const removeTheme = useCatalogStore((state) => state.removeTheme);
  const sources = useCatalogStore((state) => state.sources);
  const importViaDialog = useCatalogStore((state) => state.importViaDialog);
  const removeKubeconfig = useCatalogStore((state) => state.removeKubeconfig);
  const loadCatalog = useCatalogStore((state) => state.loadCatalog);
  const clusters = useCatalogStore((state) => state.clusters);
  const allClusters = useCatalogStore((state) => state.allClusters);
  const activeClusterId = useCatalogStore((state) => state.activeClusterId);
  const namespaces = useSessionStore(
    (state) => (activeClusterId ? state.sessions[activeClusterId]?.namespaces : undefined) ?? EMPTY_NAMESPACES,
  );
  const sessions = useChromeSessions();
  const info = useAppInfo();
  // Rules are edited as a local draft: an empty row must survive until the
  // user types a pattern (main sanitisation drops empty patterns).
  const [colorRules, setColorRules] = useState<ClusterColorRule[]>(
    settings?.clusterColorRules ?? [],
  );
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [presetEditor, setPresetEditor] = useState<"labels" | "annotations" | null>(null);
  const [pathDraft, setPathDraft] = useState(settings?.customPath ?? "");
  const [pageSearch, setPageSearch] = useState("");
  const [recordingShortcut, setRecordingShortcut] = useState<ShortcutId | null>(null);
  const [helmInfo, setHelmInfo] = useState<HelmCliInfo | null>(null);
  const [helmChecking, setHelmChecking] = useState(false);
  const [shellStatus, setShellStatus] = useState<ShellPathStatus | null>(null);
  const [themeQuery, setThemeQuery] = useState("");
  const [pendingThemeImport, setPendingThemeImport] = useState<{
    importId: string;
    displayName: string;
  } | null>(null);
  const [removeThemeName, setRemoveThemeName] = useState<string | null>(null);
  const [themeBusy, setThemeBusy] = useState(false);
  const systemDark = useSystemPrefersDark();

  useEffect(() => {
    if (!recordingShortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecordingShortcut(null);
        return;
      }
      const spec = eventToShortcut(event);
      if (!spec) return;
      const next = { ...(settings?.shortcutOverrides ?? {}) };
      if (spec === SHORTCUT_DEFAULTS[recordingShortcut]) delete next[recordingShortcut];
      else next[recordingShortcut] = spec;
      setShortcutOverrides(next);
      void updateSettings({ shortcutOverrides: next });
      setRecordingShortcut(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingShortcut, settings?.shortcutOverrides, updateSettings]);
  const customTheme = settings?.customTheme
    ? themes.find((theme) => theme.metadata.name === settings.customTheme)
    : undefined;
  const darkPreview = settings?.theme === "dark" || (settings?.theme === "system" && systemDark);
  const themeChoices = useMemo<ThemeChoice[]>(() => {
    const builtin: ThemeChoice[] = COLOR_THEME_OPTIONS.map((option) => {
      const forces = themeForcesMode(option.value);
      const previewDark = forces ? forces === "dark" : darkPreview;
      const preview =
        option.value === "radar" && !previewDark
          ? RADAR_LIGHT_PREVIEW
          : (THEME_PREVIEWS[option.value] ?? { bg: "#0c0f13", surface: "#14181e", accent: "#7c93ff" });
      return {
        key: option.value,
        label: option.label,
        mode: forces ?? "both",
        preview: {
          ...preview,
          sidebar: preview.bg,
          text: previewDark ? "#f5f6f8" : "#1a1c20",
        },
      };
    });
    const custom: ThemeChoice[] = themes.map((theme) => {
      const resolved = resolveCustomThemeVariant(theme, settings?.theme ?? "dark", systemDark);
      const colors = resolved?.variant.colors ?? {};
      const hasDark = Boolean(theme.spec.dark);
      const hasLight = Boolean(theme.spec.light);
      return {
        key: `custom:${theme.metadata.name}`,
        label: theme.spec.displayName,
        description: theme.spec.description ?? theme.spec.author,
        mode: hasDark && hasLight ? "both" : hasDark ? "dark" : "light",
        preview: {
          bg: colors["bg-base"] ?? (resolved?.dark ? "#0c0f13" : "#f3f5f8"),
          surface: colors["bg-surface"] ?? (resolved?.dark ? "#14181e" : "#ffffff"),
          accent: colors["color-brand"] ?? (resolved?.dark ? "#7c93ff" : "#3b5bdb"),
          sidebar: colors["bg-sidebar"],
          text: colors["text-primary"],
        },
        custom: theme,
      };
    });
    const needle = themeQuery.trim().toLowerCase();
    return [...builtin, ...custom].filter(
      (choice) =>
        !needle ||
        choice.label.toLowerCase().includes(needle) ||
        choice.key.toLowerCase().includes(needle) ||
        (choice.description ?? "").toLowerCase().includes(needle),
    );
  }, [darkPreview, settings?.theme, systemDark, themeQuery, themes]);

  const chooseTheme = (choice: ThemeChoice) => {
    if (choice.custom) {
      void updateSettings({ customTheme: choice.custom.metadata.name }).then(() => {
        toast.success(`Theme: ${choice.label}`);
      });
      return;
    }
    void updateSettings({ colorTheme: choice.key as ColorTheme, customTheme: "" }).then(
      () => toast.success(`Theme: ${choice.label}`),
    );
  };

  const handleImportTheme = async () => {
    setThemeBusy(true);
    try {
      const result = await importTheme();
      if (result.status === "imported") {
        toast.success(`Imported theme: ${result.theme?.spec.displayName ?? "theme"}`);
      } else if (result.status === "conflict") {
        setPendingThemeImport({
          importId: result.importId!,
          displayName: result.displayName ?? "this theme",
        });
      } else if (result.status === "invalid") {
        toast.error("Could not import theme", result.error);
      }
    } finally {
      setThemeBusy(false);
    }
  };

  const themeSelected = (choice: ThemeChoice) =>
    choice.custom
      ? settings?.customTheme === choice.custom.metadata.name
      : !customTheme && settings?.colorTheme === choice.key;

  useEffect(() => {
    if (!open) setPresetEditor(null);
  }, [open]);
  const [page, setPage] = useState<SettingsPage>("appearance");

  useEffect(() => {
    if (settings) setColorRules(settings.clusterColorRules);
  }, [settings?.clusterColorRules]);

  useEffect(() => {
    const value = settings?.defaultShell?.trim();
    if (!open || !value) {
      setShellStatus(null);
      return;
    }
    let disposed = false;
    void api.app.shellPath(value).then((next) => {
      if (!disposed) setShellStatus(next);
    });
    return () => {
      disposed = true;
    };
  }, [open, settings?.defaultShell]);

  useEffect(() => {
    setPathDraft(settings?.customPath ?? "");
  }, [settings?.customPath]);

  useEffect(() => {
    if (open) void loadCatalog();
  }, [open, loadCatalog]);

  const persistColorRules = (rules: ClusterColorRule[]) => {
    void updateSettings({
      clusterColorRules: rules
        .map((rule) => ({ pattern: rule.pattern.trim(), color: rule.color }))
        .filter((rule) => rule.pattern.length > 0),
    });
  };

  const addSyncFolders = async () => {
    try {
      const result = await api.clusters.pickSyncFolders();
      if (result.canceled || result.paths.length === 0) return;
      const next = [...new Set([...(settings?.kubeconfigSyncPaths ?? []), ...result.paths])];
      await updateSettings({ kubeconfigSyncPaths: next });
      await loadCatalog();
    } catch (error) {
      toast.error("Could not add sync folders", error instanceof Error ? error.message : String(error));
    }
  };

  const removeSyncFolder = async (target: string) => {
    const next = (settings?.kubeconfigSyncPaths ?? []).filter((entry) => entry !== target);
    await updateSettings({ kubeconfigSyncPaths: next });
    await loadCatalog();
  };

  const checkHelm = async () => {
    setHelmChecking(true);
    try {
      setHelmInfo(await api.helm.cli());
    } catch (error) {
      setHelmInfo({ available: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setHelmChecking(false);
    }
  };

  if (!settings) return null;

  const customForced = customTheme
    ? customTheme.spec.dark && customTheme.spec.light
      ? null
      : customTheme.spec.dark
        ? "dark"
        : "light"
    : null;
  const forcedMode = customTheme ? customForced : themeForcesMode(settings.colorTheme);
  const namedTheme = forcedMode !== null;
  const effectiveMode = forcedMode ?? settings.theme;
  const activeDensity = TABLE_DENSITY_PRESETS.find(
    (preset) =>
      preset.row === settings.tableRowHeight &&
      preset.text === settings.tableTextSize &&
      preset.toolbar === settings.tableToolbarFontSize,
  )?.id;
  const pageTerm = pageSearch.trim().toLowerCase();
  const visiblePages = pageTerm
    ? SETTINGS_PAGES.filter((entry) =>
        tr(entry.label).toLowerCase().includes(pageTerm) ||
        entry.label.toLowerCase().includes(pageTerm),
      )
    : SETTINGS_PAGES;
  const pageLabel = tr(SETTINGS_PAGES.find((entry) => entry.id === page)?.label ?? "Settings");

  return (
    <Modal
      open={open}
      onClose={() => openSettings(false)}
      width={960}
      title={tr("Settings")}
      subtitle={tr("Preferences are stored locally in the mLens data directory.")}
      bodyClassName="flex min-h-[520px] flex-1 overflow-hidden p-0"
      footer={
        <Button variant="secondary" onClick={() => openSettings(false)}>
          {tr("Close")}
        </Button>
      }
    >
      <nav aria-label={tr("Settings sections")} className="flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-theme-border bg-theme-base/40 p-2">
        <div className="mb-1">
          <SearchInput
            value={pageSearch}
            onChange={setPageSearch}
            size="sm"
            shortcut=""
            placeholder={tr("Filter pages…")}
            aria-label={tr("Filter settings pages")}
          />
        </div>
        {visiblePages.map((entry, index) => {
          // Group headers only while the list is unfiltered: a search shows a
          // flat result set instead of orphaned labels.
          const showGroup = !pageTerm && entry.group !== visiblePages[index - 1]?.group;
          return (
            <Fragment key={entry.id}>
              {showGroup ? (
                <div className="px-2 pb-1 pt-3 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-disabled first:pt-0">
                  {tr(entry.group)}
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => setPage(entry.id)}
                aria-current={page === entry.id ? "page" : undefined}
                className={cn(
                  "flex min-h-9 shrink-0 items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[length:var(--type-chrome)] transition-colors focus-ring",
                  page === entry.id
                    ? "bg-skyhook-500/15 font-medium text-accent-text"
                    : "text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
                )}
              >
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
                  {entry.icon}
                </span>
                {/* Wrapped, not truncated: a clipped settings label is
                    unrecoverable (the nav cannot be resized). */}
                <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">
                  {tr(entry.label)}
                </span>
              </button>
            </Fragment>
          );
        })}
        {visiblePages.length === 0 ? (
          <div className="px-2 py-3 text-xs text-theme-text-disabled">{tr("No matching pages.")}</div>
        ) : null}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-theme-border bg-theme-surface px-5 py-3">
          <h2 className="text-[length:var(--type-body)] font-semibold text-theme-text-primary">{pageLabel}</h2>
        </div>
        <div className="mx-auto max-w-[700px] space-y-4 p-5">
        {page === "appearance" ? (
          <Card>
          <Field
            label={tr("Language")}
            layout="stack"
            hint={tr("Interface language for settings, tooltips and app chrome. Kubernetes resource names, fields and statuses are never translated.")}
          >
            <ChoiceCards
              ariaLabel={tr("Language")}
              columns={2}
              value={settings.language ?? "en"}
              onChange={(value) => void updateSettings({ language: value })}
              options={[
                {
                  value: "en",
                  title: "English",
                  description: "Default interface language.",
                },
                {
                  value: "ru",
                  title: "Русский",
                  description: "Russian interface for settings, tooltips and app chrome.",
                },
              ]}
            />
          </Field>
          <div className="space-y-3 px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[length:var(--type-chrome)] font-medium text-theme-text-primary">{tr("Color theme")}</div>
                <div className="mt-0.5 max-w-md text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                  {tr("Preview cards use the theme's own surfaces and accent. User themes are read from the themes folder and reload when their file changes.")}
                </div>
              </div>
              <Button size="sm" variant="secondary" disabled={themeBusy} onClick={() => void handleImportTheme()}>
                <Upload className="h-3.5 w-3.5" />
                {tr("Import theme…")}
              </Button>
            </div>
            {themeChoices.length > 8 ? (
              <SearchInput
                value={themeQuery}
                onChange={setThemeQuery}
                size="sm"
                shortcut=""
                placeholder={tr("Search themes…")}
                aria-label={tr("Search themes")}
              />
            ) : null}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2.5">
              {themeChoices.map((choice) => {
                const selected = themeSelected(choice);
                const accentText = contrastTextFor(choice.preview.accent);
                return (
                  <div
                    key={choice.key}
                    className={cn(
                      "group relative overflow-hidden rounded-lg border bg-theme-surface transition-colors",
                      selected
                        ? "border-skyhook-500/70 ring-1 ring-skyhook-500/35"
                        : "border-theme-border hover:border-theme-border-light hover:bg-theme-hover/30",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => chooseTheme(choice)}
                      aria-pressed={selected}
                      title={choice.description ?? choice.label}
                      className="block w-full text-left focus-ring"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-16 w-full overflow-hidden border-b border-theme-border"
                        style={{ background: choice.preview.bg }}
                      >
                        <span
                          className="flex w-[32%] flex-col gap-1.5 p-2"
                          style={{ background: choice.preview.sidebar ?? choice.preview.bg }}
                        >
                          <span
                            className="h-1 w-3/4 rounded-full"
                            style={{ background: choice.preview.accent }}
                          />
                          <span
                            className="h-1 w-full rounded-full opacity-70"
                            style={{ background: choice.preview.text ?? "#8b93a7" }}
                          />
                          <span
                            className="h-1 w-1/2 rounded-full opacity-50"
                            style={{ background: choice.preview.text ?? "#8b93a7" }}
                          />
                        </span>
                        <span
                          className="flex flex-1 flex-col gap-1.5 p-2"
                          style={{ background: choice.preview.surface }}
                        >
                          <span
                            className="h-1 w-2/3 rounded-full opacity-70"
                            style={{ background: choice.preview.text ?? "#8b93a7" }}
                          />
                          <span
                            className="h-1 w-full rounded-full opacity-40"
                            style={{ background: choice.preview.text ?? "#8b93a7" }}
                          />
                          <span
                            className="mt-auto flex h-4 w-12 items-center justify-center rounded text-[length:var(--type-meta)] font-medium"
                            style={{ background: choice.preview.accent, color: accentText }}
                          >
                            {tr("Aa")}
                          </span>
                        </span>
                      </span>
                      <div className="px-2.5 py-2">
                        <div className="flex min-w-0 items-center gap-1">
                          <span className="truncate text-xs font-medium text-theme-text-primary">
                            {choice.label}
                          </span>
                          {selected ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-accent-text" />
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
                          <span className="truncate">
                            {choice.mode === "both"
                              ? tr("Light + Dark")
                              : choice.mode === "light"
                                ? tr("Light")
                                : tr("Dark")}
                          </span>
                          {choice.custom ? (
                            <span className="shrink-0 rounded bg-theme-elevated px-1 py-0.5 text-[length:var(--type-meta)]">
                              {tr("Custom")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                    {choice.custom ? (
                      <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          title={tr("Export theme")}
                          aria-label={`Export ${choice.label}`}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-theme-border bg-theme-surface/95 text-theme-text-secondary shadow-theme-sm transition-colors hover:bg-theme-hover hover:text-theme-text-primary"
                          onClick={(event) => {
                            event.stopPropagation();
                            void exportTheme(choice.custom!.metadata.name).then((result) => {
                              if (result.status === "exported") {
                                toast.success("Theme exported", result.path);
                              } else if (result.status === "invalid") {
                                toast.error("Could not export theme", result.error);
                              }
                            });
                          }}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={tr("Remove theme")}
                          aria-label={`Remove ${choice.label}`}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-theme-border bg-theme-surface/95 text-danger transition-colors hover:bg-danger-bg"
                          onClick={(event) => {
                            event.stopPropagation();
                            setRemoveThemeName(choice.custom!.metadata.name);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {themeChoices.length === 0 ? (
              <div className="rounded-lg border border-dashed border-theme-border px-3 py-4 text-center text-xs text-theme-text-tertiary">
                {tr("No themes match “")}{themeQuery}”.
              </div>
            ) : null}
            {themeErrors.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-status-warning-border bg-status-warning-bg px-2.5 py-2 text-[length:var(--type-meta)] text-status-warning">
                <div className="font-medium">{tr("Some theme files were ignored")}</div>
                {themeErrors.map((entry) => (
                  <div key={entry.file} className="break-words">
                    <span className="font-mono">{entry.file}</span>: {entry.error}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          <div className="border-t border-theme-border px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[length:var(--type-chrome)] font-medium text-theme-text-primary">{tr("Accent color")}</div>
                <div className="mt-0.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                  {tr("Overrides the theme's brand colour; label text and links adjust automatically.")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void updateSettings({ accentColor: "" })}
                className={cn(
                  "h-7 rounded-md border px-2 text-xs transition-colors",
                  !settings.accentColor
                    ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                    : "border-theme-border text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
                )}
              >
                {tr("Theme default")}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {ACCENT_PRESETS.map((preset) => {
                const selected = settings.accentColor?.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    title={`${preset.label} accent`}
                    aria-label={`${preset.label} accent`}
                    aria-pressed={selected}
                    onClick={() => void updateSettings({ accentColor: preset.value })}
                    className={cn(
                      "relative flex h-7 w-7 items-center justify-center rounded-md border transition-transform hover:scale-105",
                      selected ? "border-theme-text-primary ring-1 ring-theme-text-primary/40" : "border-theme-border",
                    )}
                    style={{ background: preset.value }}
                  >
                    {selected ? (
                      <Check className="h-3.5 w-3.5" style={{ color: contrastTextFor(preset.value) }} />
                    ) : null}
                  </button>
                );
              })}
              <label
                className="relative flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-theme-border px-2 text-xs text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary focus-within:ring-1 focus-within:ring-skyhook-500/60"
                title={tr("Custom accent color")}
              >
                <span
                  aria-hidden
                  className="h-3.5 w-3.5 rounded-sm border border-theme-border"
                  style={{ background: settings.accentColor || "#3b5bdb" }}
                />
                {tr("Custom")}
                {/* The input covers the whole control so the native picker opens
                    at the visible swatch instead of an off-screen anchor. */}
                <input
                  type="color"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  title={tr("Custom accent color")}
                  value={settings.accentColor || "#3b5bdb"}
                  onChange={(event) => void updateSettings({ accentColor: event.target.value })}
                  aria-label={tr("Custom accent color")}
                />
              </label>
            </div>
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            {(
              [
                { value: "light", label: "Light", icon: Sun },
                { value: "dark", label: "Dark", icon: Moon },
                { value: "system", label: "System", icon: Settings },
              ] as const
            ).map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={Boolean(forcedMode)}
                  title={
                    forcedMode
                      ? `This theme always uses a ${forcedMode} palette. Choose Default to use Light, Dark or System.`
                      : undefined
                  }
                  onClick={() => void updateSettings({ theme: option.value })}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs transition-colors",
                    effectiveMode === option.value
                      ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                    forcedMode && "cursor-not-allowed opacity-50 hover:bg-theme-surface",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tr(option.label)}
                </button>
              );
            })}
          </div>
          {namedTheme ? (
            <div className="px-4 pb-3 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {customTheme
                ? tr(
                    "This theme file only has a {mode} variant, so Light/Dark/System is fixed for it.",
                    { mode: forcedMode ?? "" },
                  )
                : tr("This named theme always uses a {mode} palette. Choose ", {
                    mode: forcedMode ?? "",
                  })}
              {customTheme ? null : (
                <span className="font-medium text-theme-text-secondary">{tr("Default")}</span>
              )}
              {customTheme ? null : tr(" to use Light, Dark or System.")}
            </div>
          ) : null}
          <Field label={tr("Font size")} hint={tr("Scales every font (interface, terminal, YAML editor) without changing layout density.")}>
            <NumberInput
              value={settings.fontScale}
              min={0.5}
              max={2}
              step={0.05}
              onCommit={(value) => void updateSettings({ fontScale: value })}
            />
          </Field>
          <Field
            label={tr("Overview style")}
            hint={tr("How the cluster overview shows its counts: cards or a compact multi-column list.")}
          >
            <Select
              value={settings.clusterOverviewStyle ?? "cards"}
              onChange={(event) =>
                void updateSettings({ clusterOverviewStyle: event.target.value as "cards" | "compact" })
              }
            >
              <option value="cards">{tr("Cards")}</option>
              <option value="compact">{tr("Compact")}</option>
            </Select>
          </Field>
          <Field label={tr("UI font")} hint={tr("Proportional interface text. Ubuntu and DM Sans are bundled; Noto, DejaVu, Liberation and FreeSans use the fonts shipped with Ubuntu 24; System UI uses the operating system font. Monospace values follow Editor font.")}>
            <Select
              value={settings.uiFontFamily ?? "DM Sans"}
              onChange={(event) => void updateSettings({ uiFontFamily: event.target.value })}
            >
              {UI_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Corner style")}
            hint={tr("Square removes decorative rounding from panels, tables, inputs and docks; Round makes every rounded surface softer. Circular status dots, spinners and avatars keep their shape.")}
          >
            <div className="flex items-center gap-1">
              {(
                [
                  { value: "square", label: "Square", radius: 0 },
                  { value: "soft", label: "Soft", radius: 5 },
                  { value: "round", label: "Round", radius: 12 },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  title={tr(option.label)}
                  aria-label={tr(option.label)}
                  aria-pressed={(settings.cornerStyle ?? "soft") === option.value}
                  onClick={() => void updateSettings({ cornerStyle: option.value })}
                  className={cn(
                    "flex h-8 flex-col items-center justify-center gap-1 rounded-md border px-2.5 text-[length:var(--type-meta)] transition-colors",
                    (settings.cornerStyle ?? "soft") === option.value
                      ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                  )}
                >
                  <span
                    className="h-3.5 w-6 border border-current"
                    style={{ borderRadius: option.radius }}
                    aria-hidden="true"
                  />
                  {tr(option.label)}
                </button>
              ))}
            </div>
          </Field>
          <Field
            label={tr("Smooth mouse wheel")}
            hint={tr("Animate scrolling from a mouse wheel. Trackpads keep their native scrolling; off by default.")}
          >
            <Switch
              checked={settings.smoothMouseWheel ?? false}
              onChange={(checked) => void updateSettings({ smoothMouseWheel: checked })}
            />
          </Field>
          <Field
            label={tr("Show CPU and RAM")}
            hint={tr("Display total app CPU and memory in the status bar. Sampled every 5 seconds only while enabled; off by default.")}
          >
            <Switch
              checked={settings.showPerformanceMetrics ?? false}
              onChange={(checked) => void updateSettings({ showPerformanceMetrics: checked })}
            />
          </Field>
          <Field label={tr("Timezone")} hint={tr("Timestamps and Age tooltips use local time or UTC.")}>
            <Select
              value={settings.timeZone ?? "local"}
              onChange={(event) => void updateSettings({ timeZone: event.target.value as "local" | "utc" })}
            >
              <option value="local">{tr("Local time")}</option>
              <option value="utc">{tr("UTC")}</option>
            </Select>
          </Field>
        </Card>
        ) : null}

        {page === "accessibility" ? (
          <Card>
            <Field
              label={tr("Reduce motion")}
              hint={tr("Stops hover, panel, dialog, toast and row animations inside mLens even when the operating system allows them. Layout and status colours stay unchanged.")}
            >
              <Switch
                checked={settings.reduceMotion}
                onChange={(checked) => void updateSettings({ reduceMotion: checked })}
              />
            </Field>
            <Field
              label={tr("Larger targets")}
              hint={tr("Bigger icon buttons, menu rows and dock tabs for touch and motor accessibility. Table rows keep their density setting so large inventories stay fast.")}
            >
              <Switch
                checked={settings.largeTargets}
                onChange={(checked) => void updateSettings({ largeTargets: checked })}
              />
            </Field>
            <Field
              label={tr("Underline links")}
              hint={tr("Always underline clickable resource links instead of only on hover, so links are identifiable without relying on colour.")}
            >
              <Switch
                checked={settings.underlineLinks}
                onChange={(checked) => void updateSettings({ underlineLinks: checked })}
              />
            </Field>
            <Field
              label={tr("High contrast")}
              hint={tr("Stronger borders and brighter secondary/tertiary text app-wide, plus a thicker keyboard focus ring. Status colours and themes are unchanged.")}
            >
              <Switch
                checked={settings.highContrast}
                onChange={(checked) => void updateSettings({ highContrast: checked })}
              />
            </Field>
          </Card>
        ) : null}

        {page === "layout" ? (
          <>
            <SettingsGroup title={tr("Resource tabs")} hint={tr("Where open resources live inside a cluster.")}>
              <Field
                label={tr("Layout style")}
                layout="stack"
                hint={tr("Classic up keeps one strip above the table; classic down puts the same strip below the table, above the dock. Modern keeps per-pane tab strips and the restore tray.")}
              >
                <ChoiceCards
                  ariaLabel={tr("Layout style")}
                  value={settings.layoutStyle ?? "classic"}
                  onChange={(value) => void updateSettings({ layoutStyle: value })}
                  options={[
                    {
                      value: "classic",
                      title: "Classic — above",
                      description: "One strip of open-resource tabs above the table toolbar.",
                      icon: <PanelsTopLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "classic-down",
                      title: "Classic — below",
                      description: "The same strip under the resource table, above the dock.",
                      icon: <PanelBottom className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "modern",
                      title: "Modern",
                      description: "Per-pane tab strips inside the details pane and the restore tray.",
                      icon: <Columns2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                  ]}
                />
              </Field>
            </SettingsGroup>

            <SettingsGroup title={tr("Cluster tabs")} hint={tr("The open-cluster strip and the shell chrome around it.")}>
              <Field
                label={tr("Position")}
                layout="stack"
                hint={tr("Open-cluster tabs above the cluster frame (default) or at the bottom, above a bottom hotbar.")}
              >
                <ChoiceCards
                  ariaLabel={tr("Cluster tabs position")}
                  columns={2}
                  value={settings.clusterTabsPosition ?? "top"}
                  onChange={(value) => void updateSettings({ clusterTabsPosition: value })}
                  options={[
                    {
                      value: "top",
                      title: "Top",
                      description: "Tabs sit directly under the top bar (default).",
                      icon: <PanelTop className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "bottom",
                      title: "Bottom",
                      description: "Tabs move under the cluster frame, above a bottom hotbar.",
                      icon: <PanelBottom className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                  ]}
                />
              </Field>
            </SettingsGroup>

            <SettingsGroup
              title={tr("Clusters & hotbar")}
              hint={tr("Where the favourite-cluster rail lives and how it behaves.")}
            >
              <Field
                label={tr("Position")}
                layout="stack"
                hint={tr("Cluster rail on the left or right, or a horizontal strip at the bottom of the window. Side rails keep the width drag; the bottom bar has its own height drag.")}
              >
                <ChoiceCards
                  ariaLabel={tr("Hotbar position")}
                  columns={3}
                  value={settings.hotbarPosition ?? "left"}
                  onChange={(value) => void updateSettings({ hotbarPosition: value })}
                  options={[
                    {
                      value: "left",
                      title: "Left rail",
                      description: "Vertical rail on the left edge (default).",
                      icon: <PanelLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "right",
                      title: "Right rail",
                      description: "Vertical rail on the right edge.",
                      icon: <PanelRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "bottom",
                      title: "Bottom bar",
                      description: "Horizontal strip above the status bar.",
                      icon: <PanelBottom className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                  ]}
                />
              </Field>
              <Field
                label={tr("Show hotbar")}
                hint={tr("Turning it off hides the cluster rail; the eye button in the cluster tab strip brings it back.")}
              >
                <Switch
                  checked={settings.hotbarVisible ?? true}
                  onChange={(checked) => void updateSettings({ hotbarVisible: checked })}
                />
              </Field>
              <Field
                label={tr("Height (bottom bar)")}
                hint={tr("40–200px. Drag the bar's top edge or double-click the handle for 56px; tile icons scale with the height.")}
              >
                <div className="flex items-center gap-1.5">
                  <NumberInput
                    value={settings.hotbarHeight ?? 56}
                    min={40}
                    max={200}
                    step={1}
                    onCommit={(value) => void updateSettings({ hotbarHeight: Math.round(value) })}
                  />
                  <button
                    type="button"
                    className="h-8 rounded-md border border-theme-border bg-theme-surface px-2 text-[length:var(--type-meta)] text-theme-text-secondary hover:bg-theme-hover"
                    onClick={() => void updateSettings({ hotbarHeight: 56 })}
                  >
                    {tr("Reset")}
                  </button>
                </div>
              </Field>
              <Field
                label={tr("Icon size")}
                hint={tr("Largest cluster tile size; the bottom bar's tiles shrink below it when the bar is shortened.")}
              >
                <Select
                  value={settings.hotbarIconSize ?? 40}
                  onChange={(event) => void updateSettings({ hotbarIconSize: Number(event.target.value) })}
                >
                  {[24, 28, 32, 36, 40, 44, 48, 56, 64].map((size) => (
                    <option key={size} value={size}>
                      {size}{tr("px")}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={tr("Width (side rails)")}
                hint={tr("30–160px. Drag the rail's inner edge; double-click the handle to return to 75px. Below 60px the page picker folds into one button and tiles keep fewer initials (3 → 2 → 1).")}
              >
                <div className="flex items-center gap-1.5">
                  <NumberInput
                    value={settings.hotbarWidth ?? 75}
                    min={30}
                    max={160}
                    step={1}
                    onCommit={(value) => void updateSettings({ hotbarWidth: Math.round(value) })}
                  />
                  <button
                    type="button"
                    className="h-8 rounded-md border border-theme-border bg-theme-surface px-2 text-[length:var(--type-meta)] text-theme-text-secondary hover:bg-theme-hover"
                    onClick={() => void updateSettings({ hotbarWidth: 75 })}
                  >
                    {tr("Reset")}
                  </button>
                </div>
              </Field>
              <Field label={tr("Clusters per page")} hint={tr("How many hotbar slots one page holds (4–20). Extra favourites flow onto the next page.")}>
                <Select
                  value={settings.hotbarSlotsPerPage ?? 10}
                  onChange={(event) => void updateSettings({ hotbarSlotsPerPage: Number(event.target.value) })}
                >
                  {[4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={tr("Show empty slots")}
                hint={tr("Draw empty hotbar slots as dashed placeholders. Off: the plus appears only when hovering the slot.")}
              >
                <Switch
                  checked={settings.hotbarShowEmptySlots ?? true}
                  onChange={(checked) => void updateSettings({ hotbarShowEmptySlots: checked })}
                />
              </Field>
            </SettingsGroup>

            <SettingsGroup title={tr("Panels")} hint={tr("Where the resource catalog sits inside a cluster.")}>
              <Field
                label={tr("Resource catalog position")}
                layout="stack"
                hint={tr("Left (default) or right edge of the cluster frame. The resize handle follows the sidebar.")}
              >
                <ChoiceCards
                  ariaLabel={tr("Resource catalog position")}
                  columns={2}
                  value={settings.sidebarPosition ?? "left"}
                  onChange={(value) => void updateSettings({ sidebarPosition: value })}
                  options={[
                    {
                      value: "left",
                      title: "Left",
                      description: "Resource catalog on the left edge (default).",
                      icon: <PanelLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                    {
                      value: "right",
                      title: "Right",
                      description: "Resource catalog on the right edge; the handle flips.",
                      icon: <PanelRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                    },
                  ]}
                />
              </Field>
            </SettingsGroup>
          </>
        ) : null}


        {page === "sidebar" ? (
          <Card>
            <Field label={tr("Show system namespaces")} hint={tr("Include kube-* namespaces in the namespace picker.")}>
              <Switch
                checked={settings.showSystemNamespaces ?? true}
                onChange={(checked) => void updateSettings({ showSystemNamespaces: checked })}
              />
            </Field>
            <div className="space-y-1 p-4">
              <div className="text-xs font-medium text-theme-text-primary">{tr("Sidebar favorites")}</div>
              <div className="mb-2 mt-0.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
                {tr("Pinned kinds stay at the top of every cluster sidebar.")}
              </div>
              {settings.favoriteKinds.length === 0 ? (
                <p className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                  {tr("Pin resource kinds from the sidebar (pin icon on hover) to keep them at the top of every cluster.")}
                </p>
              ) : (
                <div className="space-y-1">
                  {settings.favoriteKinds.map((key) => {
                    const [apiVersion, kind] = key.split("|");
                    return (
                      <div
                        key={key}
                        className="flex items-center gap-2 rounded-md border border-theme-border-subtle px-2 py-1.5 text-xs"
                      >
                        <Star className="h-3.5 w-3.5 text-favorite" />
                        <span className="min-w-0 flex-1 truncate font-mono">
                          {kind} <span className="text-[length:var(--type-meta)] text-theme-text-disabled">{apiVersion}</span>
                        </span>
                        <button
                          type="button"
                          className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                          title={tr("Remove favorite")}
                          onClick={() =>
                            void updateSettings({
                              favoriteKinds: settings.favoriteKinds.filter((entry) => entry !== key),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex gap-2 px-4 py-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void updateSettings({ sidebarWidth: 236 });
                  const store = useSessionStore.getState();
                  for (const id of Object.keys(store.sessions)) store.setSidebarWidth(id, 236);
                }}
              >
                <PanelLeft className="h-3.5 w-3.5" />
                {tr("Reset sidebar width")}
              </Button>
            </div>
          </Card>
        ) : null}

        {page === "shortcuts" ? (
          <Card>
            {(Object.keys(SHORTCUT_DEFAULTS) as ShortcutId[]).map((id) => {
              const spec = shortcutSpec(id);
              const overridden = Object.prototype.hasOwnProperty.call(
                settings.shortcutOverrides ?? {},
                id,
              );
              const conflict = spec
                ? (Object.keys(SHORTCUT_DEFAULTS) as ShortcutId[]).find(
                    (other) => other !== id && shortcutSpec(other) === spec,
                  )
                : undefined;
              return (
                <Field
                  key={id}
                  label={SHORTCUT_LABELS[id]}
                  hint={
                    conflict
                      ? `Also assigned to “${SHORTCUT_LABELS[conflict]}”.`
                      : overridden
                        ? "Custom shortcut. Reset restores the default."
                        : undefined
                  }
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setRecordingShortcut((current) => (current === id ? null : id))
                      }
                      className={cn(
                        "flex h-8 min-w-[8rem] items-center justify-center rounded-md border px-2 font-mono text-[length:var(--type-chrome)] transition-colors focus-ring",
                        recordingShortcut === id
                          ? "animate-pulse border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                          : overridden
                            ? "border-skyhook-500/40 bg-theme-elevated text-theme-text-primary"
                            : "border-theme-border bg-theme-elevated text-theme-text-secondary hover:bg-theme-hover",
                      )}
                      title={tr("Click, then press the new key combination")}
                    >
                      {recordingShortcut === id
                        ? "Press keys…"
                        : spec
                          ? shortcutText(spec)
                          : "Unassigned"}
                    </button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={!overridden}
                      onClick={() => {
                        const next = { ...(settings.shortcutOverrides ?? {}) };
                        delete next[id];
                        setShortcutOverrides(next);
                        void updateSettings({ shortcutOverrides: next });
                      }}
                    >
                      {tr("Reset")}
                    </Button>
                  </div>
                </Field>
              );
            })}
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("Click a combo and press the new keys. Escape cancels.")}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={Object.keys(settings.shortcutOverrides ?? {}).length === 0}
                onClick={() => {
                  setShortcutOverrides({});
                  void updateSettings({ shortcutOverrides: {} });
                }}
              >
                {tr("Reset all shortcuts")}
              </Button>
            </div>
          </Card>
        ) : null}

        {page === "catalog" ? (
          <Card>
            <Field
              label={tr("Collapse catalog groups by default")}
              hint={tr("Start with groups folded, and remember what you expand.")}
            >
              <Switch
                checked={settings.collapseCatalogGroups}
                onChange={(checked) => void updateSettings({ collapseCatalogGroups: checked })}
              />
            </Field>
            <Field
              label={tr("Color resource icons")}
              hint={tr("Tint kind icons with their Kubernetes identity colour. Off by default: monochrome keeps the tree calm.")}
            >
              <Switch
                checked={settings.colorfulCatalogIcons}
                onChange={(checked) => void updateSettings({ colorfulCatalogIcons: checked })}
              />
            </Field>
            <Field
              label={tr("Resource counts")}
              layout="stack"
              hint={tr("Which kinds the sidebar counts. The open page counts the selected kind plus Nodes and CRD definitions (default); All counts every listable kind and costs more API calls; Never disables counts.")}
            >
              <ChoiceCards
                ariaLabel={tr("Resource counts")}
                value={settings.catalogCountsMode ?? "active"}
                onChange={(value) => void updateSettings({ catalogCountsMode: value })}
                options={[
                  {
                    value: "active",
                    title: "Open page only",
                    description: "The selected kind, Nodes and CRD definitions (default).",
                  },
                  {
                    value: "all",
                    title: "All resources",
                    description: "Every listable kind — the most API calls.",
                  },
                  {
                    value: "none",
                    title: "Never count",
                    description: "Counts off everywhere.",
                  },
                ]}
              />
            </Field>
          </Card>
        ) : null}

        {page === "data" ? (
          <Card>
          <Field label={tr("Auto-refresh interval")} hint={tr("Lists, counts and the details drawer poll at this cadence. Watch streams keep rows live between polls.")}>
            <Select
              value={settings.refreshIntervalSeconds}
              onChange={(event) => void updateSettings({ refreshIntervalSeconds: Number(event.target.value) })}
            >
              <option value={0}>{tr("Manual only")}</option>
              <option value={10}>{tr("Every 10 seconds")}</option>
              <option value={30}>{tr("Every 30 seconds")}</option>
              <option value={60}>{tr("Every minute")}</option>
              <option value={120}>{tr("Every 2 minutes")}</option>
            </Select>
          </Field>
          <Field
            label={tr("Live watches")}
            hint={tr("Use Kubernetes watch streams for resource tables. Turn off to poll only at the interval above (lower API load, less instant updates).")}
          >
            <Switch
              checked={settings.liveWatch ?? true}
              onChange={(checked) => void updateSettings({ liveWatch: checked })}
            />
          </Field>
          <Field
            label={tr("Reduce API load")}
            hint={tr("Keep watches live, but poll the details drawer every 60s and counts, warnings and fallback lists every 5 minutes. The leaf icon in the table toolbar toggles it too.")}
          >
            <Switch
              checked={settings.reduceApiLoad ?? false}
              onChange={(checked) => void updateSettings({ reduceApiLoad: checked })}
            />
          </Field>
          <Field
            label={tr("Gzip API responses")}
            hint={tr("Ask the Kubernetes API for gzip-compressed responses. On by default — large lists and CRD inventories load much faster. Turn off for ordinary uncompressed requests if a proxy or API server has trouble with gzip.")}
          >
            <Switch
              checked={settings.kubeGzip ?? true}
              onChange={(checked) => void updateSettings({ kubeGzip: checked })}
            />
          </Field>
          {settings.kubeGzip ?? true ? (
            <Field
              label={tr("Gzip request types")}
              layout="stack"
              hint={tr("Choose which request categories ask for gzip while compression is on. Unchecked categories use ordinary uncompressed requests.")}
            >
              <div className="grid gap-1.5 sm:grid-cols-2">
                {KUBE_GZIP_KIND_OPTIONS.map((option) => {
                  const kinds = settings.kubeGzipKinds ?? DEFAULT_KUBE_GZIP_KINDS;
                  return (
                    <label
                      key={option.kind}
                      className="flex cursor-pointer items-start gap-2 rounded-md border border-theme-border bg-theme-elevated px-2.5 py-2 text-[length:var(--type-chrome)] text-theme-text-secondary transition-colors hover:bg-theme-hover"
                    >
                      <input
                        type="checkbox"
                        checked={kinds[option.kind] ?? true}
                        onChange={(event) =>
                          void updateSettings({
                            kubeGzipKinds: { ...kinds, [option.kind]: event.target.checked },
                          })
                        }
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium text-theme-text-primary">{tr(option.label)}</span>
                        <span className="block text-[length:var(--type-meta)] leading-snug text-theme-text-tertiary">
                          {tr(option.hint)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </Field>
          ) : null}
        </Card>
        ) : null}

        {page === "tables" ? (
          <Card>
          <Field
            label={tr("Guided create first")}
            hint={tr("Put the guided form first in the Create menu. The menu always offers guided create, snippets and a blank YAML editor; this only sets the order.")}
          >
            <Switch
              checked={settings.guidedCreate ?? false}
              onChange={(checked) => void updateSettings({ guidedCreate: checked })}
            />
          </Field>
          <Field label={tr("Table borders")} hint={tr("Show row separators and column dividers; turn off for a borderless table.")}>
            <Switch
              checked={settings.tableBorders ?? true}
              onChange={(checked) => void updateSettings({ tableBorders: checked })}
            />
          </Field>
          <Field
            label={tr("Search box width")}
            hint={tr("160–640px. Drag the search box's left edge in the toolbar (drag right to narrow), or set it here; the width is shared by every cluster.")}
          >
            <NumberInput
              value={settings.tableSearchWidth ?? 300}
              min={160}
              max={640}
              step={10}
              onCommit={(value) => void updateSettings({ tableSearchWidth: Math.round(value) })}
            />
          </Field>
          <Field
            label={tr("Namespace picker width")}
            hint={tr("0 keeps the content-sized button. Drag the picker's left edge in the toolbar (drag right to narrow), or set 120–420px; the width is shared by every cluster.")}
          >
            <NumberInput
              value={settings.tableNamespaceWidth ?? 0}
              min={0}
              max={420}
              step={10}
              onCommit={(value) => void updateSettings({ tableNamespaceWidth: Math.round(value) })}
            />
          </Field>
          <Field
            label={tr("Density")}
            layout="stack"
            hint={tr("Sets row height, table text and toolbar text together. Use the controls below for a custom combination.")}
          >
            <ChoiceCards
              ariaLabel={tr("Table density")}
              columns={3}
              value={activeDensity}
              onChange={(presetId) => {
                const preset = TABLE_DENSITY_PRESETS.find((entry) => entry.id === presetId);
                if (!preset) return;
                void updateSettings({
                  tableRowHeight: preset.row,
                  tableTextSize: preset.text,
                  tableToolbarFontSize: preset.toolbar,
                });
              }}
              options={TABLE_DENSITY_PRESETS.map((preset) => ({
                value: preset.id,
                title: preset.label,
                description: tr("{row}px rows · {text}px text", {
                  row: preset.row,
                  text: preset.text,
                }),
              }))}
            />
            {activeDensity ? null : (
              <span className="mt-1 inline-flex rounded bg-theme-elevated px-1.5 py-0.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("Custom combination — pick a preset to snap back")}
              </span>
            )}
          </Field>
          <Field label={tr("Table row height")} hint={tr("Minimum row height; rows grow when the selected text size or font scale needs more space.")}>
            <Select
              value={settings.tableRowHeight}
              onChange={(event) => void updateSettings({ tableRowHeight: Number(event.target.value) })}
            >
              <option value={24}>{tr("Ultra compact · 24px")}</option>
              <option value={28}>{tr("Dense · 28px")}</option>
              <option value={32}>{tr("Compact · 32px")}</option>
              <option value={36}>{tr("Normal · 36px")}</option>
              <option value={40}>{tr("Relaxed · 40px")}</option>
              <option value={44}>{tr("Comfortable · 44px")}</option>
              <option value={48}>{tr("Roomy · 48px")}</option>
              <option value={52}>{tr("Large · 52px")}</option>
            </Select>
          </Field>
          <Field
            label={tr("Table toolbar font size")}
            hint={tr("Scales the row above the table: All namespaces, search, kind name, Live/poll status, filters and buttons. Relative to the table text size — 14 matches the table. The global Font size multiplier still applies.")}
          >
            <Select
              value={settings.tableToolbarFontSize ?? 14}
              onChange={(event) => void updateSettings({ tableToolbarFontSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}{tr("px")}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Table text size")}
            hint={tr("Row and column header text inside resource tables. Also sets the base size of the cluster catalog, the resource catalog sidebar, the table toolbar and the open resource page (Overview, Details and the other tabs), so they read at the table's size. The global Font size multiplier still applies.")}
          >
            <Select
              value={settings.tableTextSize ?? 14}
              onChange={(event) => void updateSettings({ tableTextSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}{tr("px")}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Middle truncation")}
            hint={tr("Keep the start and end of long names, UIDs and paths (for example prod-…a1b2) when a column is narrowed. Off by default: text is cut on the right with an ellipsis.")}
          >
            <Switch
              checked={settings.tableMiddleEllipsis ?? false}
              onChange={(checked) => void updateSettings({ tableMiddleEllipsis: checked })}
            />
          </Field>
          <Field
            label={tr("Toolbar filter buttons")}
            hint={tr("Show the Filter by … shortcut buttons next to the table search. Off by default; the filter icon in each column header keeps working either way.")}
          >
            <Switch
              checked={settings.tableFilterButtons ?? false}
              onChange={(checked) => void updateSettings({ tableFilterButtons: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "details" ? (
          <Card>
            <Field
              label={tr("Map tab")}
              hint={tr("Show the Map graph tab in resource details. It follows the owner chain and the same relationships as Related. Off by default.")}
            >
              <Switch
                checked={settings.mapTab ?? false}
                onChange={(checked) => void updateSettings({ mapTab: checked })}
              />
            </Field>
            <Field
              label={tr("Previous/next resource arrows")}
              hint={tr("Show arrows in the resource header that switch to the previous or next open resource tab. Off by default.")}
            >
              <Switch
                checked={settings.detailResourceNav ?? false}
                onChange={(checked) => void updateSettings({ detailResourceNav: checked })}
              />
            </Field>
            <Field
              label={tr("Status badge next to kind")}
              hint={tr("Show the resource status badge in the header row beside the kind. Turn off to hide it. On by default.")}
            >
              <Switch
                checked={!(settings.detailStatusHidden ?? false)}
                onChange={(checked) => void updateSettings({ detailStatusHidden: !checked })}
              />
            </Field>
            <Field
              label={tr("Namespace badge position")}
              hint={tr("Where the namespace badge sits in the resource header: next to the kind (top) or next to the resource name (bottom). Top by default.")}
            >
              <Select
                value={settings.detailNamespacePlacement ?? "top"}
                onChange={(event) =>
                  void updateSettings({
                    detailNamespacePlacement: event.target.value === "bottom" ? "bottom" : "top",
                  })
                }
              >
                <option value="top">{tr("Next to kind (top)")}</option>
                <option value="bottom">{tr("Next to name (bottom)")}</option>
              </Select>
            </Field>
            <Field
              label={tr("Files tab")}
              hint={tr("Show the Pod Files browser. It is only available while the Pod is Running — other phases cannot be browsed reliably. On by default.")}
            >
              <Switch
                checked={settings.filesTab ?? true}
                onChange={(checked) => void updateSettings({ filesTab: checked })}
              />
            </Field>
          </Card>
        ) : null}

        {page === "views" ? (
          <ResourceViewsSettings settings={settings} updateSettings={updateSettings} />
        ) : null}

        {page === "metadata" ? (
          <Card>
            <Field
              label={tr("Saved annotations")}
              hint={tr("Reused by the Annotate action in the resource selection bar. Paste key=value lines or a YAML annotations: block; merge patches leave every other annotation alone.")}
            >
              <Button
                variant="secondary"
                size="sm"
                aria-label={tr("Edit saved annotations")}
                onClick={() => setPresetEditor("annotations")}
              >
                <Tags className="h-3.5 w-3.5" />
                {tr("Edit")} {Object.keys(settings.annotationPresets ?? {}).length}
              </Button>
            </Field>
            <Field
              label={tr("Saved labels")}
              hint={tr("Reused by the Labels action in the resource selection bar. Pastes key=value lines or a YAML labels: block.")}
            >
              <Button
                variant="secondary"
                size="sm"
                aria-label={tr("Edit saved labels")}
                onClick={() => setPresetEditor("labels")}
              >
                <Tags className="h-3.5 w-3.5" />
                {tr("Edit")} {Object.keys(settings.labelPresets ?? {}).length}
              </Button>
            </Field>
            <Field
              label={tr("Custom columns")}
              hint={tr("Label/annotation values shown as sortable table columns. Bound to the kind (apiVersion + kind) and shared across every cluster. Add them from Choose columns in a resource table.")}
            >
              <span className="text-[length:var(--type-meta)] tabular-nums text-theme-text-tertiary">
                {customColumns.length} {tr("defined")}
              </span>
            </Field>
            {customColumns.length > 0 ? (
              <div className="space-y-3 px-4 py-3">
                {(["annotation", "label"] as const).map((source) => {
                  const rows = customColumns.filter((column) => column.source === source);
                  if (rows.length === 0) return null;
                  return (
                    <div key={source}>
                      <div className="mb-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-disabled">
                        {source === "annotation" ? tr("Annotation columns") : tr("Label columns")} · {rows.length}
                      </div>
                      <div className="overflow-hidden rounded-md border border-theme-border">
                        {rows.map((column) => (
                          <div
                            key={column.id}
                            className="flex items-center gap-2 border-b border-theme-border-subtle px-2 py-1.5 text-[length:var(--type-meta)] last:border-b-0"
                          >
                            <span className="badge-sm status-unknown shrink-0">{column.kind}</span>
                            <span
                              className="min-w-0 flex-1 truncate font-mono text-theme-text-primary"
                              title={`${column.apiVersion} ${column.kind} · metadata.${column.source === "label" ? tr("labels") : tr("annotations")}.${column.key}`}
                            >
                              {column.key}
                            </span>
                            {column.name ? (
                              <span className="max-w-[8rem] shrink-0 truncate text-theme-text-tertiary">
                                {column.name}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              title={tr("Remove custom column")}
                              aria-label={`Remove ${column.source} ${column.key}`}
                              className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-status-error-bg hover:text-status-error"
                              onClick={() =>
                                void updateSettings({
                                  customColumns: customColumns.filter((entry) => entry.id !== column.id),
                                })
                              }
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-4 pb-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("No custom columns yet. Open a resource table and use Choose columns → Custom columns.")}
              </div>
            )}
          </Card>
        ) : null}

        {page === "editor" ? (
          <Card>
          <Field
            label={tr("Editor font")}
            hint={tr("Monaco plus every monospace UI value — Pod IP, ports, UIDs, resource versions. Terminals keep their own font in Settings → Terminal.")}
          >
            <Select
              value={settings.editorFontFamily ?? "DM Mono"}
              onChange={(event) => void updateSettings({ editorFontFamily: event.target.value })}
            >
              {TERMINAL_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={tr("Font size")} hint={tr("Base size for YAML/Monaco; the global Font size multiplier still applies.")}>
            <NumberInput
              value={settings.editorFontSize ?? 12}
              min={8}
              max={24}
              step={1}
              onCommit={(value) => void updateSettings({ editorFontSize: Math.round(value) })}
            />
          </Field>
          <Field
            label={tr("YAML theme")}
            hint={tr("Match the app theme, or keep the YAML editor and diff on another colour theme independently of the shell.")}
          >
            <Select
              value={settings.yamlThemeOverride ?? ""}
              onChange={(event) =>
                void updateSettings({ yamlThemeOverride: event.target.value as ColorTheme | "" })
              }
            >
              <option value="">{tr("Match app theme")}</option>
              {COLOR_THEME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={tr("Tab size")}>
            <Select
              value={settings.editorTabSize ?? 2}
              onChange={(event) => void updateSettings({ editorTabSize: Number(event.target.value) })}
            >
              {[1, 2, 4, 8].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={tr("Line numbers")}>
            <Switch
              checked={settings.editorLineNumbers ?? true}
              onChange={(checked) => void updateSettings({ editorLineNumbers: checked })}
            />
          </Field>
          <Field label={tr("Minimap")}>
            <Switch
              checked={settings.editorMinimap ?? false}
              onChange={(checked) => void updateSettings({ editorMinimap: checked })}
            />
          </Field>
          <Field
            label={tr("YAML outline")}
            hint={tr("Open the YAML outline panel by default; it can still be toggled from the editor toolbar. Off by default.")}
          >
            <Switch
              checked={settings.yamlOutlineOpen ?? false}
              onChange={(checked) => void updateSettings({ yamlOutlineOpen: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "logs" ? (
          <Card>
            <Field
              label={tr("Theme override")}
              hint={tr("Render the log surface with another colour theme's tokens. App theme follows the shell's light/dark mode.")}
            >
              <Select
                value={settings.logThemeOverride ?? ""}
                onChange={(event) =>
                  void updateSettings({ logThemeOverride: event.target.value as ColorTheme | "" })
                }
              >
                <option value="">{tr("App theme")}</option>
                {COLOR_THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={tr("Log font size")}
              hint={tr("Text size for Pod logs, before the global Font size multiplier. Line height grows with it so long logs stay readable.")}
            >
              <Select
                value={settings.logFontSize ?? 12}
                onChange={(event) => void updateSettings({ logFontSize: Number(event.target.value) })}
              >
                {[11, 12, 13, 14, 15, 16, 18].map((size) => (
                  <option key={size} value={size}>
                    {size}{tr("px")}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={tr("Open logs in the bottom dock")}
              hint={tr("The Pod Logs action opens next to the terminals, so the table and resource details stay visible. On by default.")}
            >
              <Switch
                checked={settings.logsInDock ?? true}
                onChange={(checked) => void updateSettings({ logsInDock: checked })}
              />
            </Field>
          </Card>
        ) : null}

        {page === "terminal" ? (
          <Card>
          <Field label={tr("Font size")}>
            <NumberInput
              value={settings.terminalFontSize}
              min={9}
              max={22}
              step={1}
              onCommit={(value) => void updateSettings({ terminalFontSize: Math.round(value) })}
            />
          </Field>
          <Field label={tr("Font family")}>
            <Select
              value={settings.terminalFontFamily}
              onChange={(event) => void updateSettings({ terminalFontFamily: event.target.value })}
            >
              {TERMINAL_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Theme override")}
            hint={tr("Use another colour theme's terminal palette. App theme keeps the shell theme; light and dark come from the chosen theme's own variant.")}
          >
            <Select
              value={settings.terminalThemeOverride ?? ""}
              onChange={(event) =>
                void updateSettings({ terminalThemeOverride: event.target.value as ColorTheme | "" })
              }
            >
              <option value="">{tr("App theme")}</option>
              {COLOR_THEME_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Dock menu font size")}
            hint={tr("Scales the terminal dock's tab strip, plus/menu and window buttons. The terminal text itself keeps its own Font size.")}
          >
            <Select
              value={settings.dockFontSize ?? 13}
              onChange={(event) => void updateSettings({ dockFontSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16].map((size) => (
                <option key={size} value={size}>
                  {size}{tr("px")}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={tr("Terminal button position")}
            layout="stack"
            hint={tr("Left: always before the tabs (default). End of tabs: right after the last tab, moving with them. Right: always at the right edge, before the dock window controls. Once tabs are open the button is a compact + with a dropdown menu.")}
          >
            <ChoiceCards
              ariaLabel={tr("Terminal button position")}
              columns={3}
              value={settings.dockLauncherPosition ?? "left"}
              onChange={(value) => void updateSettings({ dockLauncherPosition: value })}
              options={[
                {
                  value: "left",
                  title: "Always left",
                  description: "Always before the tabs (default).",
                  icon: <PanelLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                },
                {
                  value: "tabs-end",
                  title: "End of tabs",
                  description: "Right after the last tab, moving with them.",
                  icon: <PanelRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                },
                {
                  value: "right",
                  title: "Always right",
                  description: "Always before the dock window controls.",
                  icon: <ArrowRightToLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
                },
              ]}
            />
          </Field>
          <Field
            label={tr("Edit YAML in the bottom dock")}
            hint={tr("The header pencil opens the YAML editor in the bottom dock; the right-panel YAML tab stays available and its Edit button edits in place. On by default.")}
          >
            <Switch
              checked={settings.yamlInDock ?? true}
              onChange={(checked) => void updateSettings({ yamlInDock: checked })}
            />
          </Field>
          <div className="flex gap-2 px-4 py-3">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void updateSettings({ dockHeight: 340 });
                const store = useSessionStore.getState();
                for (const id of Object.keys(store.sessions)) store.setDock(id, { height: 340 });
              }}
            >
              <PanelBottom className="h-3.5 w-3.5" />
              {tr("Reset dock height")}
            </Button>
          </div>
          <Field
            label={tr("Shell path")}
            hint={
              <>
                {tr("Local terminal binary. Empty uses")} <span className="font-mono">{tr("$SHELL")}</span> {tr("(zsh/bash/sh on macOS and Linux).")}
                {settings.defaultShell?.trim() && shellStatus ? (
                  <span className={shellStatus.exists ? "text-status-success" : "text-status-error"}>
                    {" "}
                    {shellStatus.exists
                      ? tr("Found: {path}", { path: shellStatus.resolved ?? "" })
                      : tr("Not found on PATH")}
                  </span>
                ) : null}
              </>
            }
          >
            <TextInput
              type="text"
              value={settings.defaultShell ?? ""}
              placeholder={tr("/bin/zsh")}
              spellCheck={false}
              onChange={(event) => void updateSettings({ defaultShell: event.target.value })}
              className="w-48 font-mono"
            />
          </Field>
          <Field label={tr("Copy on select")} hint={tr("Copy a terminal selection to the clipboard as soon as it is made.")}>
            <Switch
              checked={settings.terminalCopyOnSelect ?? false}
              onChange={(checked) => void updateSettings({ terminalCopyOnSelect: checked })}
            />
          </Field>
          <p className="mt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Terminals open in the bottom dock. Local shells use node-pty; pod shells use the Kubernetes exec WebSocket (no kubectl required).")}
          </p>
        </Card>
        ) : null}

        {page === "path" ? (
          <Card>
            <Field
              label={tr("Custom PATH")}
              hint={tr("Colon-separated entries (one per line also works), highest priority. Used by kubeconfig exec plugins (kubectl oidc_login, aws, gke-gcloud-auth-plugin), local terminals and the optional Helm CLI. Leave empty to use the login-shell PATH plus Homebrew, krew, go and standard system paths.")}
            >
              <div className="flex flex-col items-end gap-1.5">
                <TextArea
                  value={pathDraft}
                  placeholder={tr("/opt/homebrew/bin:/usr/local/bin:~/.krew/bin")}
                  spellCheck={false}
                  onChange={(event) => setPathDraft(event.target.value)}
                />
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setPathDraft("");
                      void updateSettings({ customPath: "" });
                      toast.success("PATH reset to automatic");
                    }}
                  >
                    {tr("Automatic")}
                  </Button>
                  <Button
                    size="xs"
                    variant="primary"
                    onClick={() => {
                      void updateSettings({ customPath: pathDraft });
                      toast.success("PATH updated");
                    }}
                  >
                    {tr("Apply")}
                  </Button>
                </div>
              </div>
            </Field>
            <div className="px-4 py-3 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {tr("Current process PATH starts with your custom entries, then the login shell PATH, then the app-inherited PATH and standard Homebrew/krew/go/Cryptex locations. Changes apply to new terminals, connections and exec plugins immediately; already running processes keep their environment.")}
            </div>
          </Card>
        ) : null}

        {page === "clusters" ? (
          <Card>
          <div className="max-h-72 divide-y divide-theme-border overflow-y-auto">
            {clusters.map((cluster) => {
              const connected = sessions[cluster.id]?.status === "connected";
              return (
                <div key={cluster.id} className="flex items-center gap-2 px-4 py-2.5 hover:bg-theme-hover">
                  <span className="min-w-0 flex-1 truncate text-xs text-theme-text-primary">{cluster.name}</span>
                  <span className={cn("badge-sm", connected ? "status-healthy" : "status-unknown")}>
                    {connected ? "connected" : "idle"}
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      if (connected) void disconnectCluster(cluster.id);
                      else void openCluster(cluster.id);
                    }}
                  >
                    {connected ? tr("Disconnect") : tr("Connect")}
                  </Button>
                </div>
              );
            })}
            {clusters.length === 0 ? (
              <div className="px-4 py-3 text-xs text-theme-text-tertiary">{tr("No clusters discovered yet.")}</div>
            ) : null}
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => void importViaDialog()}>
              <Plus className="h-3.5 w-3.5" />
              {tr("Add cluster")}
            </Button>
          </div>
        </Card>
        ) : null}

        {page === "permissions" ? (
          <Card>
            <MyPermissionsPanel
              clusterId={activeClusterId}
              namespaces={namespaces}
              active={open && page === "permissions"}
            />
          </Card>
        ) : null}

        {page === "proxy" ? (
          <Card>
            <p className="px-4 py-3 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {tr("Used for the Kubernetes API, log streams, exec/attach and port-forwarding. Values apply to new connections — reconnect an open cluster to switch proxies. The kubeconfig's own")} <span className="font-mono">{tr("proxy-url")}</span> {tr("stays in effect when the mode is Direct.")}
            </p>
            <Field
              label={tr("Mode")}
              hint={tr("Direct ignores proxy settings; Manual uses the URL below; System resolves the OS/PAC proxy for the API server.")}
            >
              <Select
                value={settings.proxyMode ?? "none"}
                onChange={(event) =>
                  void updateSettings({ proxyMode: event.target.value as "none" | "manual" | "system" })
                }
              >
                <option value="none">{tr("Direct")}</option>
                <option value="manual">{tr("Manual")}</option>
                <option value="system">{tr("System")}</option>
              </Select>
            </Field>
            {(settings.proxyMode ?? "none") === "manual" ? (
              <Field label={tr("Proxy URL")} hint={tr("http://, https:// or socks5://. A bare host:port defaults to http://.")}>
                <TextInput
                  value={settings.proxyUrl ?? ""}
                  placeholder={tr("http://proxy.example:3128")}
                  spellCheck={false}
                  onChange={(event) => void updateSettings({ proxyUrl: event.target.value })}
                  className="w-72 font-mono"
                />
              </Field>
            ) : null}
            {(settings.proxyMode ?? "none") !== "none" ? (
              <>
                <Field label={tr("Proxy username")} hint={tr("Optional. Sent as Basic proxy authentication.")}>
                  <TextInput
                    value={settings.proxyUsername ?? ""}
                    autoComplete="off"
                    onChange={(event) => void updateSettings({ proxyUsername: event.target.value })}
                    className="w-56"
                  />
                </Field>
                <Field label={tr("Proxy password")} hint={tr("Optional. Stored in settings.json (mode 0600).")}>
                  <TextInput
                    type="password"
                    value={settings.proxyPassword ?? ""}
                    autoComplete="new-password"
                    onChange={(event) => void updateSettings({ proxyPassword: event.target.value })}
                    className="w-56"
                  />
                </Field>
              </>
            ) : null}
            <Field
              label={tr("Allow untrusted certificates")}
              hint={tr("Skip TLS verification for every API server. Prefer a correct CA; use this only for lab clusters.")}
            >
              <Switch
                checked={settings.allowUntrustedCAs ?? false}
                onChange={(checked) => void updateSettings({ allowUntrustedCAs: checked })}
              />
            </Field>
          </Card>
        ) : null}

        {page === "helm" ? (
          <Card>
            <p className="px-4 py-3 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {tr("Chart upgrade/reinstall needs the Helm CLI: mLens renders releases from Secrets without it, but rendering a new chart is Helm's template engine. Leave the path empty to use")}
              <span className="font-mono"> {tr("helm")} </span> {tr("from PATH.")}
            </p>
            <Field label={tr("Helm binary")} hint={tr("Absolute path or a command name available on PATH.")}>
              <TextInput
                value={settings.helmPath ?? ""}
                placeholder={tr("helm")}
                spellCheck={false}
                onChange={(event) => void updateSettings({ helmPath: event.target.value })}
                className="w-72 font-mono"
              />
            </Field>
            <Field
              label={tr("Server-side Helm")}
              hint={tr("Pass --server-side to helm upgrade so the cluster performs server-side apply.")}
            >
              <Switch
                checked={settings.helmServerSide ?? false}
                onChange={(checked) => void updateSettings({ helmServerSide: checked })}
              />
            </Field>
            <Field label={tr("Availability")} hint={helmInfo?.error ?? "Probe the configured binary with helm version --short."}>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => void checkHelm()} disabled={helmChecking}>
                  {helmChecking ? tr("Checking…") : tr("Check Helm")}
                </Button>
                {helmInfo ? (
                  <span
                    className={cn(
                      "text-[length:var(--type-meta)]",
                      helmInfo.available ? "text-status-success" : "text-status-warning",
                    )}
                  >
                    {helmInfo.available
                      ? `${helmInfo.version || "available"} · ${helmInfo.path ?? "helm"}`
                      : tr("Not available")}
                  </span>
                ) : null}
              </div>
            </Field>
          </Card>
        ) : null}

        {page === "kubeconfig" ? (
          <Card>
          <div className="divide-y divide-theme-border">
            {sources.map((source) => (
              <div key={source.path} className="flex items-center gap-2 px-4 py-2.5 hover:bg-theme-hover">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs text-theme-text-primary">{basename(source.path)}</span>
                  <MiddleEllipsis
                    text={source.path}
                    className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
                  />
                </span>
                <span className={cn("badge-sm", source.error ? "status-unhealthy" : "status-unknown")}>
                  {source.error ? "invalid" : `${source.contextCount} cluster${source.contextCount === 1 ? "" : "s"}`}
                </span>
                <button
                  type="button"
                  className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                  title={tr("Remove kubeconfig source")}
                  onClick={() => void removeKubeconfig(source.path)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {sources.length === 0 ? (
              <div className="px-4 py-3 text-xs text-theme-text-tertiary">{tr("No kubeconfig sources configured.")}</div>
            ) : null}
          </div>
          <div className="flex gap-2 px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => void importViaDialog()}>
              <Upload className="h-3.5 w-3.5" />
              {tr("Import kubeconfig")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void loadCatalog()}>
              <RefreshCw className="h-3.5 w-3.5" />
              {tr("Rescan")}
            </Button>
          </div>
          <div className="border-t border-theme-border">
            <div className="flex items-center gap-2 px-4 pt-3">
              <span className="text-xs font-medium text-theme-text-primary">{tr("Sync folders")}</span>
              <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("scanned every 30s and watched for changes")}
              </span>
              <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void addSyncFolders()}>
                <Plus className="h-3.5 w-3.5" />
                {tr("Add folder")}
              </Button>
            </div>
            {(settings.kubeconfigSyncPaths ?? []).length === 0 ? (
              <div className="px-4 py-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
                {tr("No sync folders. Add a directory (or a single kubeconfig file) and every usable kubeconfig inside it is picked up automatically.")}
              </div>
            ) : (
              <div className="mt-2 divide-y divide-theme-border">
                {(settings.kubeconfigSyncPaths ?? []).map((entry) => (
                  <div key={entry} className="flex items-center gap-2 px-4 py-2">
                    <FolderTree className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                    <MiddleEllipsis
                      text={entry}
                      className="flex-1 font-mono text-[length:var(--type-meta)] text-theme-text-secondary"
                    />
                    <button
                      type="button"
                      className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                      title={tr("Remove sync folder")}
                      onClick={() => void removeSyncFolder(entry)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
        ) : null}

        {page === "colors" ? (
          <Card>
          <p className="p-4 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
            {tr("Rules are checked top to bottom against the cluster name and context. Patterns are regular expressions; a bare")} <span className="font-mono">{tr("*prod*")}</span>{" "}
            {tr("also works as a wildcard. A colour picked in the hotbar context menu overrides every rule; without a match the seeded colour is kept.")}
          </p>
          <div className="space-y-1.5 px-4 py-3">
            {colorRules.map((rule, index) => {
              const pattern = rule.pattern.trim();
              const matches = pattern
                ? allClusters.filter((cluster) =>
                    clusterColorRuleMatches(pattern, `${cluster.name} ${cluster.context}`),
                  )
                : [];
              let regexValid = true;
              if (pattern) {
                try {
                  new RegExp(pattern, "i");
                } catch {
                  regexValid = false;
                }
              }
              return (
                <div key={index} className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      value={rule.pattern}
                      placeholder={tr("e.g. *prod* or ^msk-")}
                      spellCheck={false}
                      aria-label={`Color rule ${index + 1} pattern`}
                      onChange={(event) => {
                        const next = colorRules.map((entry, position) =>
                          position === index ? { ...entry, pattern: event.target.value } : entry,
                        );
                        setColorRules(next);
                      }}
                      onBlur={() => persistColorRules(colorRules)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                      className="h-7 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-disabled focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                    />
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[length:var(--type-meta)] leading-relaxed text-theme-text-disabled">
                      {!pattern ? (
                        <span>{tr("Enter a pattern.")}</span>
                      ) : matches.length > 0 ? (
                        <>
                          <span>
                            {matches.length} {tr("match")}{matches.length === 1 ? "" : "es"}:
                          </span>
                          {matches.slice(0, 3).map((cluster) => (
                            <span
                              key={cluster.id}
                              className="max-w-[9rem] truncate rounded bg-theme-elevated px-1 font-mono"
                            >
                              {cluster.name}
                            </span>
                          ))}
                          {matches.length > 3 ? <span>+{matches.length - 3}</span> : null}
                        </>
                      ) : (
                        <span className="text-status-warning">{tr("No cluster matches this rule.")}</span>
                      )}
                      {pattern && !regexValid ? (
                        <span className="text-status-warning">{tr("· wildcard/literal")}</span>
                      ) : null}
                    </div>
                  </div>
                  <input
                    type="color"
                    value={rule.color}
                    title={tr("Rule colour")}
                    aria-label={`Color rule ${index + 1} colour`}
                    onChange={(event) => {
                      const next = colorRules.map((entry, position) =>
                        position === index ? { ...entry, color: event.target.value } : entry,
                      );
                      setColorRules(next);
                      persistColorRules(next);
                    }}
                    className="h-7 w-9 shrink-0 cursor-pointer rounded border border-theme-border bg-theme-elevated p-0.5"
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                    title={tr("Remove rule")}
                    aria-label={`Remove color rule ${index + 1}`}
                    onClick={() => {
                      const next = colorRules.filter((_, position) => position !== index);
                      setColorRules(next);
                      persistColorRules(next);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
            {colorRules.length === 0 ? (
              <div className="text-[length:var(--type-meta)] text-theme-text-disabled">
                {tr("No rules yet.")}
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setColorRules((current) => [
                  ...current,
                  { pattern: "", color: CLUSTER_COLOR_PALETTE[0] },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              {tr("Add rule")}
            </Button>
            {Object.keys(settings.clusterColors).length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void updateSettings({ clusterColors: {} })}
                title={tr("Clear colours assigned from the hotbar context menu")}
              >
                {tr("Reset manual colors (")}{Object.keys(settings.clusterColors).length})
              </Button>
            ) : null}
          </div>
        </Card>
        ) : null}

        {page === "about" ? (
          <>
          <Card>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-xs">
            <span className="text-theme-text-tertiary">{tr("mLens")}</span>
            <span className="font-mono text-theme-text-primary">{info?.version ?? "—"}</span>
            <span className="text-theme-text-tertiary">{tr("Electron / Chromium")}</span>
            <span className="font-mono text-theme-text-primary">
              {info?.electron ?? "—"} / {info?.chrome ?? "—"}
            </span>
            <span className="text-theme-text-tertiary">{tr("Node")}</span>
            <span className="font-mono text-theme-text-primary">{info?.node ?? "—"}</span>
            <span className="text-theme-text-tertiary">{tr("Platform")}</span>
            <span className="font-mono text-theme-text-primary">
              {info?.platform ?? "—"} {info?.arch ?? ""}
            </span>
          </div>
          <p className="px-4 pb-4 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
            {tr("Standalone Electron app with a Kubernetes resource browser, dense tables and resource details. mLens contains no Go backend and runs entirely on your machine.")}
          </p>
          <Field
            label={tr("Release notes & FAQ")}
            hint={tr("Opens the same window as clicking the mLens version in the status bar.")}
          >
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                openSettings(false);
                window.setTimeout(() => {
                  window.dispatchEvent(new CustomEvent("mlens:open-changelog"));
                }, 180);
              }}
            >
              {tr("Open release notes & FAQ")}
            </Button>
          </Field>
        </Card>
        <Card>
          <Field
            label={tr("Reset all settings")}
            hint={tr("Theme, fonts, editor and terminal options, table density, column widths/order/sorts, sidebar/hotbar layout and other preferences return to defaults. Imported kubeconfig sources are kept.")}
          >
            <Button
              variant="danger"
              size="sm"
              disabled={resetting}
              onClick={() => setResetOpen(true)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {tr("Reset to defaults")}
            </Button>
          </Field>
        </Card>
        </>
        ) : null}
        </div>
      </div>

      <ConfirmActionDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          setResetOpen(false);
          setResetting(true);
          void resetSettings()
            .then((ok) => {
              if (ok) toast.success("Settings reset to defaults");
            })
            .finally(() => setResetting(false));
        }}
        title={tr("Reset all settings to defaults?")}
        confirmLabel={tr("Reset settings")}
        danger
        busy={resetting}
        description={
          <div className="space-y-2">
            <p>
              {tr("Theme, fonts, editor and terminal options, table density, column widths/order/sorts, sidebar/hotbar layout and other preferences return to their defaults.")}
            </p>
            <p>{tr("Imported kubeconfig sources are kept; everything else is reset.")}</p>
          </div>
        }
      />

      <ConfirmActionDialog
        open={pendingThemeImport !== null}
        onClose={() => {
          if (pendingThemeImport) void confirmThemeImport(pendingThemeImport.importId, false);
          setPendingThemeImport(null);
        }}
        onConfirm={() => {
          const pending = pendingThemeImport;
          setPendingThemeImport(null);
          if (!pending) return;
          setThemeBusy(true);
          void confirmThemeImport(pending.importId, true)
            .then((result) => {
              if (result.status === "imported") {
                toast.success(`Replaced theme: ${result.theme?.spec.displayName ?? pending.displayName}`);
              } else if (result.status === "invalid") {
                toast.error("Could not import theme", result.error);
              }
            })
            .finally(() => setThemeBusy(false));
        }}
        title={tr("Replace the theme file?")}
        confirmLabel={tr("Replace theme")}
        danger
        busy={themeBusy}
        description={
          <p>
            {tr("A theme named")} <span className="font-medium text-theme-text-primary">{pendingThemeImport?.displayName}</span>{" "}
            {tr("already exists. Importing this file replaces its file in the themes folder.")}
          </p>
        }
      />

      <ConfirmActionDialog
        open={removeThemeName !== null}
        onClose={() => setRemoveThemeName(null)}
        onConfirm={() => {
          const name = removeThemeName;
          setRemoveThemeName(null);
          if (!name) return;
          setThemeBusy(true);
          void removeTheme(name)
            .then((removed) => {
              if (removed) toast.success("Theme file removed");
              else toast.error("Could not remove theme");
            })
            .finally(() => setThemeBusy(false));
        }}
        title={tr("Remove this theme file?")}
        confirmLabel={tr("Remove theme")}
        danger
        busy={themeBusy}
        description={
          <p>
            {tr("The theme file")}{" "}
            <span className="font-medium text-theme-text-primary">
              {themes.find((theme) => theme.metadata.name === removeThemeName)?.spec.displayName ??
                removeThemeName}
            </span>{" "}
            {tr("is deleted from the themes folder. You can import it again later.")}
          </p>
        }
      />

      <PresetDialog
        open={presetEditor !== null}
        field={presetEditor ?? "annotations"}
        onClose={() => setPresetEditor(null)}
      />
    </Modal>
  );
}
