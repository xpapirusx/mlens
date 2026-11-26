import { useEffect, useState } from "react";
import {
  Blocks,
  Columns3,
  FileCode,
  FolderTree,
  Globe2,
  Moon,
  Package,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelLeftClose,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  SquareTerminal,
  Star,
  Sun,
  Tags,
  Trash2,
  Upload,
  ShieldCheck,
} from "lucide-react";
import type { ClusterColorRule, HelmCliInfo, LogThemeMode, TerminalThemeMode } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { SearchInput } from "../../design-system/components/SearchInput";
import { Card, Field, NumberInput, Select, Switch, TextInput } from "../../design-system/components/Form";
import { useCatalogStore } from "../../stores/catalog-store";
import { useChromeSessions, useSessionStore } from "../../stores/session-store";
import { useAppInfo } from "../../lib/use-app-info";
import { basename } from "../../lib/format";
import { TERMINAL_FONTS, UI_FONTS } from "../../lib/fonts";
import { CLUSTER_COLOR_PALETTE, clusterColorRuleMatches } from "../../lib/cluster-color";
import { cn } from "../../lib/cn";
import { openCluster, disconnectCluster } from "../../lib/cluster-actions";
import { COLOR_THEME_OPTIONS, THEME_PREVIEWS, themeForcesMode } from "../../lib/theme";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { PresetDialog } from "../resource-browser/PresetDialog";
import { toast } from "../../design-system/components/Toast";
import { api } from "../../lib/api";
import { MyPermissionsPanel } from "./MyPermissionsPanel";

/** GNOME-style settings pages: one sidebar entry per group. */
type SettingsPage =
  | "appearance"
  | "hotbar"
  | "catalog"
  | "sidebar"
  | "data"
  | "tables"
  | "metadata"
  | "editor"
  | "terminal"
  | "clusters"
  | "permissions"
  | "proxy"
  | "helm"
  | "kubeconfig"
  | "colors"
  | "about";

/** Stable fallback: a selector must not allocate a new array each call. */
const EMPTY_NAMESPACES: string[] = [];

const SETTINGS_PAGES: Array<{ id: SettingsPage; label: string; icon: React.ReactNode }> = [
  { id: "appearance", label: "Appearance", icon: <Sun /> },
  { id: "hotbar", label: "Hotbar", icon: <PanelLeft /> },
  { id: "catalog", label: "Catalog", icon: <FolderTree /> },
  { id: "sidebar", label: "Sidebar", icon: <PanelLeftClose /> },
  { id: "data", label: "Data", icon: <RefreshCw /> },
  { id: "tables", label: "Tables", icon: <Columns3 /> },
  { id: "metadata", label: "Labels & annotations", icon: <Tags /> },
  { id: "editor", label: "Editor", icon: <FileCode /> },
  { id: "terminal", label: "Terminal", icon: <SquareTerminal /> },
  { id: "clusters", label: "Clusters", icon: <Blocks /> },
  { id: "permissions", label: "My permissions", icon: <ShieldCheck /> },
  { id: "proxy", label: "Proxy", icon: <Globe2 /> },
  { id: "helm", label: "Helm", icon: <Package /> },
  { id: "kubeconfig", label: "Kubeconfig sources", icon: <Plug /> },
  { id: "colors", label: "Cluster colors", icon: <Palette /> },
  { id: "about", label: "About", icon: <Star /> },
];

export function SettingsDialog() {
  const open = useCatalogStore((state) => state.settingsOpen);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const resetSettings = useCatalogStore((state) => state.resetSettings);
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
  const [pageSearch, setPageSearch] = useState("");
  const [helmInfo, setHelmInfo] = useState<HelmCliInfo | null>(null);
  const [helmChecking, setHelmChecking] = useState(false);

  useEffect(() => {
    if (!open) setPresetEditor(null);
  }, [open]);
  const [page, setPage] = useState<SettingsPage>("appearance");

  useEffect(() => {
    if (settings) setColorRules(settings.clusterColorRules);
  }, [settings?.clusterColorRules]);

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
      toast.error("Cannot add sync folders", error instanceof Error ? error.message : String(error));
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

  const forcedMode = themeForcesMode(settings.colorTheme);
  const namedTheme = forcedMode !== null;
  const effectiveMode = forcedMode ?? settings.theme;
  const pageTerm = pageSearch.trim().toLowerCase();
  const visiblePages = pageTerm
    ? SETTINGS_PAGES.filter((entry) => entry.label.toLowerCase().includes(pageTerm))
    : SETTINGS_PAGES;
  const pageLabel = SETTINGS_PAGES.find((entry) => entry.id === page)?.label ?? "Settings";

  return (
    <Modal
      open={open}
      onClose={() => openSettings(false)}
      width={960}
      title="Settings"
      subtitle="Preferences are stored locally in the mLens data directory."
      bodyClassName="flex min-h-[520px] flex-1 overflow-hidden p-0"
      footer={
        <Button variant="secondary" onClick={() => openSettings(false)}>
          Close
        </Button>
      }
    >
      <nav aria-label="Settings sections" className="flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-theme-border bg-theme-base/40 p-2">
        <div className="mb-1">
          <SearchInput
            value={pageSearch}
            onChange={setPageSearch}
            size="sm"
            shortcut=""
            placeholder="Filter pages…"
            aria-label="Filter settings pages"
          />
        </div>
        {visiblePages.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setPage(entry.id)}
            aria-current={page === entry.id ? "page" : undefined}
            className={cn(
              "flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[calc(12px*var(--font-scale))] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-skyhook-500/60",
              page === entry.id
                ? "bg-skyhook-500/15 font-medium text-accent-text"
                : "text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
            )}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
              {entry.icon}
            </span>
            <span className="truncate">{entry.label}</span>
          </button>
        ))}
        {visiblePages.length === 0 ? (
          <div className="px-2 py-3 text-xs text-theme-text-disabled">No matching pages.</div>
        ) : null}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-theme-border bg-theme-surface/95 px-5 py-3 backdrop-blur">
          <h2 className="text-[calc(14px*var(--font-scale))] font-semibold text-theme-text-primary">{pageLabel}</h2>
        </div>
        <div className="mx-auto max-w-[700px] space-y-4 p-5">
        {page === "appearance" ? (
          <Card>
          <div className="space-y-3 px-4 py-3">
            <div>
              <div className="text-[calc(12px*var(--font-scale))] font-medium text-theme-text-primary">Color theme</div>
              <div className="mt-0.5 max-w-md text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
                The default theme follows the mode below; some named themes are always light, the
                rest are dark. Click a theme to apply it instantly.
              </div>
            </div>
            <div className="grid w-full grid-cols-4 gap-2">
              {COLOR_THEME_OPTIONS.map((option) => {
                const preview = THEME_PREVIEWS[option.value];
                return (
                <button
                  key={option.value}
                  type="button"
                  title={option.label}
                  onClick={() => {
                    void updateSettings({ colorTheme: option.value });
                  }}
                  className={cn(
                    "flex h-8 w-full min-w-0 items-center justify-start gap-2 rounded-lg border px-2 text-xs transition-colors",
                    (settings.colorTheme ?? "radar") === option.value
                      ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                  )}
                >
                  {preview ? (
                    <span
                      aria-hidden="true"
                      className="flex h-4 w-6 shrink-0 overflow-hidden rounded-sm border border-theme-border"
                    >
                      <span style={{ width: "34%", background: preview.bg }} />
                      <span style={{ flex: 1, background: preview.surface }} />
                      <span style={{ width: 4, background: preview.accent }} />
                    </span>
                  ) : null}
                  <span className="truncate">{option.label}</span>
                </button>
                );
              })}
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
                  {option.label}
                </button>
              );
            })}
          </div>
          {namedTheme ? (
            <div className="px-4 pb-3 text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
              This named theme always uses a {forcedMode} palette. Choose <span className="font-medium text-theme-text-secondary">Default</span> to
              use Light, Dark or System.
            </div>
          ) : null}
          <Field label="Font size" hint="Scales every font (interface, terminal, YAML editor) without changing layout density.">
            <NumberInput
              value={settings.fontScale}
              min={0.5}
              max={2}
              step={0.05}
              onCommit={(value) => void updateSettings({ fontScale: value })}
            />
          </Field>
          <Field label="UI font" hint="Ubuntu and DM Sans are bundled; Noto, DejaVu, Liberation and FreeSans use the fonts shipped with Ubuntu 24; System UI uses the operating system font.">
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
            label="Corner style"
            hint="Square removes decorative rounding from panels, tables, inputs and docks; Round makes every rounded surface softer. Circular status dots, spinners and avatars keep their shape."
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
                  title={option.label}
                  aria-label={option.label}
                  aria-pressed={(settings.cornerStyle ?? "soft") === option.value}
                  onClick={() => void updateSettings({ cornerStyle: option.value })}
                  className={cn(
                    "flex h-8 flex-col items-center justify-center gap-1 rounded-md border px-2.5 text-[calc(10px*var(--font-scale))] transition-colors",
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
                  {option.label}
                </button>
              ))}
            </div>
          </Field>
          <Field
            label="Smooth mouse wheel"
            hint="Animate scrolling from a mouse wheel. Trackpads keep their native scrolling; off by default."
          >
            <Switch
              checked={settings.smoothMouseWheel ?? false}
              onChange={(checked) => void updateSettings({ smoothMouseWheel: checked })}
            />
          </Field>
          <Field
            label="Show CPU and RAM"
            hint="Display total app CPU and memory in the status bar. Sampled every 5 seconds only while enabled; off by default."
          >
            <Switch
              checked={settings.showPerformanceMetrics ?? false}
              onChange={(checked) => void updateSettings({ showPerformanceMetrics: checked })}
            />
          </Field>
          <Field label="Timezone" hint="Timestamps and Age tooltips use local time or UTC.">
            <Select
              value={settings.timeZone ?? "local"}
              onChange={(event) => void updateSettings({ timeZone: event.target.value as "local" | "utc" })}
            >
              <option value="local">Local time</option>
              <option value="utc">UTC</option>
            </Select>
          </Field>
        </Card>
        ) : null}

        {page === "hotbar" ? (
          <Card>
          <Field label="Hotbar icon size" hint="Cluster tile size on the left rail; the lettering and status dot scale with it.">
            <Select
              value={settings.hotbarIconSize ?? 40}
              onChange={(event) => void updateSettings({ hotbarIconSize: Number(event.target.value) })}
            >
              {[24, 28, 32, 36, 40, 44, 48, 56, 64].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Hotbar width"
            hint="Width of the left rail (30–160px). Drag its right edge to resize live; double-click the handle to return to 75px. Below 60px the page picker folds into one button and tiles keep fewer initials (3 → 2 → 1). The catalog tabs above move with the rail."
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
                className="h-8 rounded-md border border-theme-border bg-theme-surface px-2 text-[calc(11px*var(--font-scale))] text-theme-text-secondary hover:bg-theme-hover"
                onClick={() => void updateSettings({ hotbarWidth: 75 })}
              >
                Reset
              </button>
            </div>
          </Field>
          <Field label="Clusters per page" hint="How many hotbar slots one page holds (4–20). Extra favourites flow onto the next page.">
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
            label="Show empty slots"
            hint="Draw empty hotbar slots as dashed placeholders. Off: the plus appears only when hovering the slot."
          >
            <Switch
              checked={settings.hotbarShowEmptySlots ?? true}
              onChange={(checked) => void updateSettings({ hotbarShowEmptySlots: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "sidebar" ? (
          <Card>
            <Field label="Show system namespaces" hint="Include kube-* namespaces in the namespace picker.">
              <Switch
                checked={settings.showSystemNamespaces}
                onChange={(checked) => void updateSettings({ showSystemNamespaces: checked })}
              />
            </Field>
            <div className="space-y-1 p-4">
              <div className="text-xs font-medium text-theme-text-primary">Sidebar favorites</div>
              <div className="mb-2 mt-0.5 text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
                Pinned kinds stay at the top of every cluster sidebar.
              </div>
              {settings.favoriteKinds.length === 0 ? (
                <p className="text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
                  Pin resource kinds from the sidebar (pin icon on hover) to keep them at the top of every cluster.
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
                        <Star className="h-3.5 w-3.5 text-amber-500" />
                        <span className="min-w-0 flex-1 truncate font-mono">
                          {kind} <span className="text-[calc(10px*var(--font-scale))] text-theme-text-disabled">{apiVersion}</span>
                        </span>
                        <button
                          type="button"
                          className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                          title="Remove favorite"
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
                Reset sidebar width
              </Button>
            </div>
          </Card>
        ) : null}

        {page === "catalog" ? (
          <Card>
            <Field
              label="Collapse catalog groups by default"
              hint="Start with groups folded, and remember what you expand."
            >
              <Switch
                checked={settings.collapseCatalogGroups}
                onChange={(checked) => void updateSettings({ collapseCatalogGroups: checked })}
              />
            </Field>
            <Field
              label="Color resource icons"
              hint="Tint kind icons with their Kubernetes identity colour. Off by default: monochrome keeps the tree calm."
            >
              <Switch
                checked={settings.colorfulCatalogIcons}
                onChange={(checked) => void updateSettings({ colorfulCatalogIcons: checked })}
              />
            </Field>
          </Card>
        ) : null}

        {page === "data" ? (
          <Card>
          <Field label="Auto-refresh interval" hint="Lists, counts and the details drawer poll at this cadence. Watch streams keep rows live between polls.">
            <Select
              value={settings.refreshIntervalSeconds}
              onChange={(event) => void updateSettings({ refreshIntervalSeconds: Number(event.target.value) })}
            >
              <option value={0}>Manual only</option>
              <option value={10}>Every 10 seconds</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every minute</option>
              <option value={120}>Every 2 minutes</option>
            </Select>
          </Field>
          <Field
            label="Live watches"
            hint="Use Kubernetes watch streams for resource tables. Turn off to poll only at the interval above (lower API load, less instant updates)."
          >
            <Switch
              checked={settings.liveWatch ?? true}
              onChange={(checked) => void updateSettings({ liveWatch: checked })}
            />
          </Field>
          <Field
            label="Reduce API load"
            hint="Keep watches live, but poll the details drawer every 60s and counts, warnings and fallback lists every 5 minutes. The leaf icon in the table toolbar toggles it too."
          >
            <Switch
              checked={settings.reduceApiLoad ?? false}
              onChange={(checked) => void updateSettings({ reduceApiLoad: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "tables" ? (
          <Card>
          <Field label="Table borders" hint="Show row separators and column dividers; turn off for a borderless table.">
            <Switch
              checked={settings.tableBorders ?? true}
              onChange={(checked) => void updateSettings({ tableBorders: checked })}
            />
          </Field>
          <Field label="Table row height" hint="Compact fits more rows; comfortable matches the default density.">
            <Select
              value={settings.tableRowHeight}
              onChange={(event) => void updateSettings({ tableRowHeight: Number(event.target.value) })}
            >
              <option value={24}>Ultra compact · 24px</option>
              <option value={28}>Dense · 28px</option>
              <option value={32}>Compact · 32px</option>
              <option value={36}>Normal · 36px</option>
              <option value={40}>Relaxed · 40px</option>
              <option value={44}>Comfortable · 44px</option>
              <option value={48}>Roomy · 48px</option>
              <option value={52}>Large · 52px</option>
            </Select>
          </Field>
          <Field
            label="Table toolbar font size"
            hint="Scales the row above the table: All namespaces, search, kind name, Live/poll status, filters and buttons. The global Font size multiplier still applies."
          >
            <Select
              value={settings.tableToolbarFontSize ?? 14}
              onChange={(event) => void updateSettings({ tableToolbarFontSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Table text size"
            hint="Row and column header text inside resource tables only. The global Font size multiplier still applies."
          >
            <Select
              value={settings.tableTextSize ?? 14}
              onChange={(event) => void updateSettings({ tableTextSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Toolbar filter buttons"
            hint="Show the Filter by … shortcut buttons next to the table search. Off by default; the filter icon in each column header keeps working either way."
          >
            <Switch
              checked={settings.tableFilterButtons ?? false}
              onChange={(checked) => void updateSettings({ tableFilterButtons: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "metadata" ? (
          <Card>
            <Field
              label="Saved annotations"
              hint="Reused by the Annotate action in the resource selection bar. Paste key=value lines or a YAML annotations: block; merge patches leave every other annotation alone."
            >
              <Button
                variant="secondary"
                size="sm"
                aria-label="Edit saved annotations"
                onClick={() => setPresetEditor("annotations")}
              >
                <Tags className="h-3.5 w-3.5" />
                Edit {Object.keys(settings.annotationPresets ?? {}).length}
              </Button>
            </Field>
            <Field
              label="Saved labels"
              hint="Reused by the Labels action in the resource selection bar. Pastes key=value lines or a YAML labels: block."
            >
              <Button
                variant="secondary"
                size="sm"
                aria-label="Edit saved labels"
                onClick={() => setPresetEditor("labels")}
              >
                <Tags className="h-3.5 w-3.5" />
                Edit {Object.keys(settings.labelPresets ?? {}).length}
              </Button>
            </Field>
          </Card>
        ) : null}

        {page === "editor" ? (
          <Card>
          <Field label="Font family">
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
          <Field label="Font size" hint="Base size for YAML/Monaco; the global Font size multiplier still applies.">
            <NumberInput
              value={settings.editorFontSize ?? 12}
              min={8}
              max={24}
              step={1}
              onCommit={(value) => void updateSettings({ editorFontSize: Math.round(value) })}
            />
          </Field>
          <Field label="Tab size">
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
          <Field label="Line numbers">
            <Switch
              checked={settings.editorLineNumbers ?? true}
              onChange={(checked) => void updateSettings({ editorLineNumbers: checked })}
            />
          </Field>
          <Field label="Minimap">
            <Switch
              checked={settings.editorMinimap ?? false}
              onChange={(checked) => void updateSettings({ editorMinimap: checked })}
            />
          </Field>
        </Card>
        ) : null}

        {page === "terminal" ? (
          <Card>
          <Field label="Font size">
            <NumberInput
              value={settings.terminalFontSize}
              min={9}
              max={22}
              step={1}
              onCommit={(value) => void updateSettings({ terminalFontSize: Math.round(value) })}
            />
          </Field>
          <Field label="Font family">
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
            label="Theme"
            hint="Match app theme uses the white terminal on light themes; Dark or Light forces one palette."
          >
            <Select
              value={settings.terminalTheme ?? "match"}
              onChange={(event) =>
                void updateSettings({ terminalTheme: event.target.value as TerminalThemeMode })
              }
            >
              <option value="match">Match app theme</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </Select>
          </Field>
          <Field
            label="Log viewer theme"
            hint="Match app theme makes Pod logs light on light themes; Dark or Light forces the console palette. Also available from the theme menu in the log toolbar."
          >
            <Select
              value={settings.logTheme ?? "match"}
              onChange={(event) => void updateSettings({ logTheme: event.target.value as LogThemeMode })}
            >
              <option value="match">Match app theme</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </Select>
          </Field>
          <Field
            label="Dock menu font size"
            hint="Scales the terminal dock's tab strip, plus/menu and window buttons. The terminal text itself keeps its own Font size."
          >
            <Select
              value={settings.dockFontSize ?? 13}
              onChange={(event) => void updateSettings({ dockFontSize: Number(event.target.value) })}
            >
              {[11, 12, 13, 14, 15, 16].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Edit YAML in the bottom dock"
            hint="The header pencil opens the YAML editor in the bottom dock; the right-panel YAML tab stays available and its Edit button edits in place. On by default."
          >
            <Switch
              checked={settings.yamlInDock ?? true}
              onChange={(checked) => void updateSettings({ yamlInDock: checked })}
            />
          </Field>
          <Field
            label="Open logs in the bottom dock"
            hint="The Pod Logs action opens next to the terminals, so the table and resource details stay visible. On by default."
          >
            <Switch
              checked={settings.logsInDock ?? true}
              onChange={(checked) => void updateSettings({ logsInDock: checked })}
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
              Reset dock height
            </Button>
          </div>
          <Field label="Shell path" hint="Local terminal binary. Empty uses $SHELL (zsh/bash/sh on macOS and Linux).">
            <TextInput
              type="text"
              value={settings.defaultShell ?? ""}
              placeholder="/bin/zsh"
              spellCheck={false}
              onChange={(event) => void updateSettings({ defaultShell: event.target.value })}
              className="w-48 font-mono"
            />
          </Field>
          <Field label="Copy on select" hint="Copy a terminal selection to the clipboard as soon as it is made.">
            <Switch
              checked={settings.terminalCopyOnSelect ?? false}
              onChange={(checked) => void updateSettings({ terminalCopyOnSelect: checked })}
            />
          </Field>
          <p className="mt-1 text-[calc(10px*var(--font-scale))] text-theme-text-tertiary">
            Terminals open in the bottom dock. Local shells use node-pty; pod shells use the Kubernetes exec
            WebSocket (no kubectl required).
          </p>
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
                    {connected ? "Disconnect" : "Connect"}
                  </Button>
                </div>
              );
            })}
            {clusters.length === 0 ? (
              <div className="px-4 py-3 text-xs text-theme-text-tertiary">No clusters discovered yet.</div>
            ) : null}
          </div>
          <div className="flex items-center gap-2 px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => void importViaDialog()}>
              <Plus className="h-3.5 w-3.5" />
              Add cluster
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
            <p className="px-4 py-3 text-[calc(11px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
              Used for the Kubernetes API, log streams, exec/attach and port-forwarding. Values
              apply to new connections — reconnect an open cluster to switch proxies. The kubeconfig's
              own <span className="font-mono">proxy-url</span> stays in effect when the mode is Direct.
            </p>
            <Field
              label="Mode"
              hint="Direct ignores proxy settings; Manual uses the URL below; System resolves the OS/PAC proxy for the API server."
            >
              <Select
                value={settings.proxyMode ?? "none"}
                onChange={(event) =>
                  void updateSettings({ proxyMode: event.target.value as "none" | "manual" | "system" })
                }
              >
                <option value="none">Direct</option>
                <option value="manual">Manual</option>
                <option value="system">System</option>
              </Select>
            </Field>
            {(settings.proxyMode ?? "none") === "manual" ? (
              <Field label="Proxy URL" hint="http://, https:// or socks5://. A bare host:port defaults to http://.">
                <TextInput
                  value={settings.proxyUrl ?? ""}
                  placeholder="http://proxy.example:3128"
                  spellCheck={false}
                  onChange={(event) => void updateSettings({ proxyUrl: event.target.value })}
                  className="w-72 font-mono"
                />
              </Field>
            ) : null}
            {(settings.proxyMode ?? "none") !== "none" ? (
              <>
                <Field label="Proxy username" hint="Optional. Sent as Basic proxy authentication.">
                  <TextInput
                    value={settings.proxyUsername ?? ""}
                    autoComplete="off"
                    onChange={(event) => void updateSettings({ proxyUsername: event.target.value })}
                    className="w-56"
                  />
                </Field>
                <Field label="Proxy password" hint="Optional. Stored in settings.json (mode 0600).">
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
              label="Allow untrusted certificates"
              hint="Skip TLS verification for every API server. Prefer a correct CA; use this only for lab clusters."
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
            <p className="px-4 py-3 text-[calc(11px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
              Chart upgrade/reinstall needs the Helm CLI: mLens renders releases from Secrets without
              it, but rendering a new chart is Helm's template engine. Leave the path empty to use
              <span className="font-mono"> helm </span> from PATH.
            </p>
            <Field label="Helm binary" hint="Absolute path or a command name available on PATH.">
              <TextInput
                value={settings.helmPath ?? ""}
                placeholder="helm"
                spellCheck={false}
                onChange={(event) => void updateSettings({ helmPath: event.target.value })}
                className="w-72 font-mono"
              />
            </Field>
            <Field
              label="Server-side Helm"
              hint="Pass --server-side to helm upgrade so the cluster performs server-side apply."
            >
              <Switch
                checked={settings.helmServerSide ?? false}
                onChange={(checked) => void updateSettings({ helmServerSide: checked })}
              />
            </Field>
            <Field label="Availability" hint={helmInfo?.error ?? "Probe the configured binary with helm version --short."}>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => void checkHelm()} disabled={helmChecking}>
                  {helmChecking ? "Checking…" : "Check Helm"}
                </Button>
                {helmInfo ? (
                  <span
                    className={cn(
                      "text-[calc(11px*var(--font-scale))]",
                      helmInfo.available ? "text-status-success" : "text-status-warning",
                    )}
                  >
                    {helmInfo.available
                      ? `${helmInfo.version || "available"} · ${helmInfo.path ?? "helm"}`
                      : "Not available"}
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
                  <span className="block truncate font-mono text-[calc(10px*var(--font-scale))] text-theme-text-tertiary" title={source.path}>
                    {source.path}
                  </span>
                </span>
                <span className={cn("badge-sm", source.error ? "status-unhealthy" : "status-unknown")}>
                  {source.error ? "invalid" : `${source.contextCount} cluster${source.contextCount === 1 ? "" : "s"}`}
                </span>
                <button
                  type="button"
                  className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                  title="Remove kubeconfig source"
                  onClick={() => void removeKubeconfig(source.path)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {sources.length === 0 ? (
              <div className="px-4 py-3 text-xs text-theme-text-tertiary">No kubeconfig sources configured.</div>
            ) : null}
          </div>
          <div className="flex gap-2 px-4 py-3">
            <Button size="sm" variant="secondary" onClick={() => void importViaDialog()}>
              <Upload className="h-3.5 w-3.5" />
              Import kubeconfig
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void loadCatalog()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Rescan
            </Button>
          </div>
          <div className="border-t border-theme-border">
            <div className="flex items-center gap-2 px-4 pt-3">
              <span className="text-xs font-medium text-theme-text-primary">Sync folders</span>
              <span className="text-[calc(10px*var(--font-scale))] text-theme-text-tertiary">
                scanned every 30s and watched for changes
              </span>
              <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void addSyncFolders()}>
                <Plus className="h-3.5 w-3.5" />
                Add folder
              </Button>
            </div>
            {(settings.kubeconfigSyncPaths ?? []).length === 0 ? (
              <div className="px-4 py-3 text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">
                No sync folders. Add a directory (or a single kubeconfig file) and every usable
                kubeconfig inside it is picked up automatically.
              </div>
            ) : (
              <div className="mt-2 divide-y divide-theme-border">
                {(settings.kubeconfigSyncPaths ?? []).map((entry) => (
                  <div key={entry} className="flex items-center gap-2 px-4 py-2">
                    <FolderTree className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[calc(10px*var(--font-scale))] text-theme-text-secondary" title={entry}>
                      {entry}
                    </span>
                    <button
                      type="button"
                      className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                      title="Remove sync folder"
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
          <p className="p-4 text-[calc(11px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
            Rules are checked top to bottom against the cluster name and context.
            Patterns are regular expressions; a bare <span className="font-mono">*prod*</span>{" "}
            also works as a wildcard. A colour picked in the hotbar context menu
            overrides every rule; without a match the seeded colour is kept.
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
                      placeholder="e.g. *prod* or ^msk-"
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
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-disabled">
                      {!pattern ? (
                        <span>Enter a pattern.</span>
                      ) : matches.length > 0 ? (
                        <>
                          <span>
                            {matches.length} match{matches.length === 1 ? "" : "es"}:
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
                        <span className="text-status-warning">No cluster matches this rule.</span>
                      )}
                      {pattern && !regexValid ? (
                        <span className="text-status-warning">· wildcard/literal</span>
                      ) : null}
                    </div>
                  </div>
                  <input
                    type="color"
                    value={rule.color}
                    title="Rule colour"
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
                    title="Remove rule"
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
              <div className="text-[calc(11px*var(--font-scale))] text-theme-text-disabled">
                No rules yet.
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
              Add rule
            </Button>
            {Object.keys(settings.clusterColors).length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void updateSettings({ clusterColors: {} })}
                title="Clear colours assigned from the hotbar context menu"
              >
                Reset manual colors ({Object.keys(settings.clusterColors).length})
              </Button>
            ) : null}
          </div>
        </Card>
        ) : null}

        {page === "about" ? (
          <>
          <Card>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-xs">
            <span className="text-theme-text-tertiary">mLens</span>
            <span className="font-mono text-theme-text-primary">{info?.version ?? "—"}</span>
            <span className="text-theme-text-tertiary">Electron / Chromium</span>
            <span className="font-mono text-theme-text-primary">
              {info?.electron ?? "—"} / {info?.chrome ?? "—"}
            </span>
            <span className="text-theme-text-tertiary">Node</span>
            <span className="font-mono text-theme-text-primary">{info?.node ?? "—"}</span>
            <span className="text-theme-text-tertiary">Platform</span>
            <span className="font-mono text-theme-text-primary">
              {info?.platform ?? "—"} {info?.arch ?? ""}
            </span>
          </div>
          <p className="px-4 pb-4 text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
            Standalone Electron app with a Kubernetes resource browser, dense tables and resource details.
            mLens contains no Go backend and runs entirely on your machine.
          </p>
        </Card>
        <Card>
          <Field
            label="Reset all settings"
            hint="Theme, fonts, editor and terminal options, table density, column widths/order/sorts, sidebar/hotbar layout and other preferences return to defaults. Imported kubeconfig sources are kept."
          >
            <Button
              variant="danger"
              size="sm"
              disabled={resetting}
              onClick={() => setResetOpen(true)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to defaults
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
        title="Reset all settings to defaults?"
        confirmLabel="Reset settings"
        danger
        busy={resetting}
        description={
          <div className="space-y-2">
            <p>
              Theme, fonts, editor and terminal options, table density, column widths/order/sorts,
              sidebar/hotbar layout and other preferences return to their defaults.
            </p>
            <p>Imported kubeconfig sources are kept; everything else is reset.</p>
          </div>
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
