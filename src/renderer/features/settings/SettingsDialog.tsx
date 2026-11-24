import { useEffect, useState } from "react";
import {
  Blocks,
  Columns3,
  FileCode,
  FolderTree,
  Moon,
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
} from "lucide-react";
import type { ClusterColorRule, LogThemeMode, TerminalThemeMode } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { useCatalogStore } from "../../stores/catalog-store";
import { useChromeSessions, useSessionStore } from "../../stores/session-store";
import { useAppInfo } from "../../lib/use-app-info";
import { basename } from "../../lib/format";
import { TERMINAL_FONTS, UI_FONTS } from "../../lib/fonts";
import { CLUSTER_COLOR_PALETTE } from "../../lib/cluster-color";
import { cn } from "../../lib/cn";
import { openCluster, disconnectCluster } from "../../lib/cluster-actions";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { PresetDialog } from "../resource-browser/PresetDialog";
import { toast } from "../../design-system/components/Toast";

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
  | "kubeconfig"
  | "colors"
  | "about";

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

  if (!settings) return null;

  return (
    <Modal
      open={open}
      onClose={() => openSettings(false)}
      width={900}
      title="Settings"
      subtitle="Preferences are stored locally in the mLens data directory."
      bodyClassName="flex min-h-[520px] flex-1 overflow-hidden p-0"
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto"
            disabled={resetting}
            onClick={() => setResetOpen(true)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to defaults
          </Button>
          <Button variant="secondary" onClick={() => openSettings(false)}>
            Close
          </Button>
        </>
      }
    >
      <nav className="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-theme-border bg-theme-base/40 p-2">
        {SETTINGS_PAGES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setPage(entry.id)}
            className={cn(
              "flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[calc(12px*var(--font-scale))] transition-colors",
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
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-2xl space-y-4">
        {page === "appearance" ? (
          <Card>
          <div className="space-y-3 px-4 py-3">
            <div>
              <div className="text-[calc(12px*var(--font-scale))] font-medium text-theme-text-primary">Color theme</div>
              <div className="mt-0.5 max-w-md text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">
                The default theme follows the mode below; GitHub Light and White are always light; all other themes are dark.
              </div>
            </div>
            <div className="grid w-full grid-cols-4 gap-2">
              {(
                [
                  { value: "radar", label: "Default" },
                  { value: "dracula", label: "Dracula" },
                  { value: "freelens", label: "Teal" },
                  { value: "proton", label: "Proton" },
                  { value: "synthwave", label: "Synthwave '84" },
                  { value: "islands", label: "Dark Islands" },
                  { value: "github", label: "GitHub" },
                  { value: "github-light", label: "GitHub Light" },
                  { value: "white", label: "White" },
                  { value: "night-owl", label: "Night Owl" },
                  { value: "material", label: "Material" },
                  { value: "one-dark-pro", label: "One Dark Pro" },
                  { value: "one-dark", label: "One Dark" },
                  { value: "catppuccin", label: "Catppuccin" },
                  { value: "jellybeans", label: "Jellybeans" },
                  { value: "adwaita", label: "Adwaita" },
                  { value: "copilot", label: "Copilot" },
                  { value: "min", label: "Min" },
                  { value: "aura", label: "Aura" },
                  { value: "slack", label: "Slack" },
                  { value: "bluloco", label: "Bluloco Dark" },
                  { value: "om", label: "Om Theme" },
                  { value: "vim", label: "Vim" },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  title={option.label}
                  onClick={() =>
                    void updateSettings({
                      colorTheme: option.value,
                      ...(option.value === "radar"
                        ? {}
                        : {
                            theme: (option.value === "github-light" || option.value === "white"
                              ? "light"
                              : "dark") as "light" | "dark",
                          }),
                    })
                  }
                  className={cn(
                    "flex h-8 w-full min-w-0 items-center justify-center rounded-lg border px-2 text-xs transition-colors",
                    (settings.colorTheme ?? "radar") === option.value
                      ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                  )}
                >
                  <span className="truncate">{option.label}</span>
                </button>
              ))}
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
                  onClick={() => void updateSettings({ theme: option.value, colorTheme: "radar" })}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs transition-colors",
                    settings.theme === option.value
                      ? "border-skyhook-500/60 bg-skyhook-500/10 text-accent-text"
                      : "border-theme-border bg-theme-surface text-theme-text-secondary hover:bg-theme-hover",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {option.label}
                </button>
              );
            })}
          </div>
          <Field label="Font size" hint="Scales every font (interface, terminal, YAML editor) without changing layout density.">
            <input
              type="number"
              min={0.5}
              max={2}
              step={0.05}
              value={settings.fontScale}
              onChange={(event) =>
                void updateSettings({ fontScale: Math.min(2, Math.max(0.5, Number(event.target.value) || 1)) })
              }
              className="h-8 w-20 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none"
            />
          </Field>
          <Field label="UI font" hint="Ubuntu and DM Sans are bundled; Noto, DejaVu, Liberation and FreeSans use the fonts shipped with Ubuntu 24; System UI uses the operating system font.">
            <select
              value={settings.uiFontFamily ?? "DM Sans"}
              onChange={(event) => void updateSettings({ uiFontFamily: event.target.value })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {UI_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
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
            <select
              value={settings.timeZone ?? "local"}
              onChange={(event) => void updateSettings({ timeZone: event.target.value as "local" | "utc" })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              <option value="local">Local time</option>
              <option value="utc">UTC</option>
            </select>
          </Field>
        </Card>
        ) : null}

        {page === "hotbar" ? (
          <Card>
          <Field label="Hotbar icon size" hint="Cluster tile size on the left rail; the lettering and status dot scale with it.">
            <select
              value={settings.hotbarIconSize ?? 40}
              onChange={(event) => void updateSettings({ hotbarIconSize: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[24, 28, 32, 36, 40, 44, 48, 56, 64].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Hotbar width"
            hint="Width of the left rail (30–160px). Drag its right edge to resize live; double-click the handle to return to 75px. Below 60px the page picker folds into one button and tiles keep fewer initials (3 → 2 → 1). The catalog tabs above move with the rail."
          >
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={30}
                max={160}
                step={1}
                value={settings.hotbarWidth ?? 75}
                onChange={(event) =>
                  void updateSettings({
                    hotbarWidth: Math.min(160, Math.max(30, Math.round(Number(event.target.value) || 75))),
                  })
                }
                className="h-8 w-20 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none"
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
            <select
              value={settings.hotbarSlotsPerPage ?? 10}
              onChange={(event) => void updateSettings({ hotbarSlotsPerPage: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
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
                          className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-red-500"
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
          </Card>
        ) : null}

        {page === "data" ? (
          <Card>
          <Field label="Auto-refresh interval" hint="Lists, counts and the details drawer poll at this cadence. Watch streams keep rows live between polls.">
            <select
              value={settings.refreshIntervalSeconds}
              onChange={(event) => void updateSettings({ refreshIntervalSeconds: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            >
              <option value={0}>Manual only</option>
              <option value={10}>Every 10 seconds</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every minute</option>
              <option value={120}>Every 2 minutes</option>
            </select>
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
            <select
              value={settings.tableRowHeight}
              onChange={(event) => void updateSettings({ tableRowHeight: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              <option value={24}>Ultra compact · 24px</option>
              <option value={28}>Dense · 28px</option>
              <option value={32}>Compact · 32px</option>
              <option value={36}>Normal · 36px</option>
              <option value={40}>Relaxed · 40px</option>
              <option value={44}>Comfortable · 44px</option>
              <option value={48}>Roomy · 48px</option>
              <option value={52}>Large · 52px</option>
            </select>
          </Field>
          <Field
            label="Table toolbar font size"
            hint="Scales the row above the table: All namespaces, search, kind name, Live/poll status, filters and buttons. The global Font size multiplier still applies."
          >
            <select
              value={settings.tableToolbarFontSize ?? 14}
              onChange={(event) => void updateSettings({ tableToolbarFontSize: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Table text size"
            hint="Row and column header text inside resource tables only. The global Font size multiplier still applies."
          >
            <select
              value={settings.tableTextSize ?? 14}
              onChange={(event) => void updateSettings({ tableTextSize: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[11, 12, 13, 14, 15, 16, 18, 20].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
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
              <Button variant="secondary" size="sm" onClick={() => setPresetEditor("annotations")}>
                <Tags className="h-3.5 w-3.5" />
                Edit {Object.keys(settings.annotationPresets ?? {}).length}
              </Button>
            </Field>
            <Field
              label="Saved labels"
              hint="Reused by the Labels action in the resource selection bar. Pastes key=value lines or a YAML labels: block."
            >
              <Button variant="secondary" size="sm" onClick={() => setPresetEditor("labels")}>
                <Tags className="h-3.5 w-3.5" />
                Edit {Object.keys(settings.labelPresets ?? {}).length}
              </Button>
            </Field>
          </Card>
        ) : null}

        {page === "editor" ? (
          <Card>
          <Field label="Font family">
            <select
              value={settings.editorFontFamily ?? "DM Mono"}
              onChange={(event) => void updateSettings({ editorFontFamily: event.target.value })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {TERMINAL_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Font size" hint="Base size for YAML/Monaco; the global Font size multiplier still applies.">
            <input
              type="number"
              min={8}
              max={24}
              value={settings.editorFontSize ?? 12}
              onChange={(event) =>
                void updateSettings({
                  editorFontSize: Math.min(24, Math.max(8, Number(event.target.value) || 12)),
                })
              }
              className="h-8 w-20 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none"
            />
          </Field>
          <Field label="Tab size">
            <select
              value={settings.editorTabSize ?? 2}
              onChange={(event) => void updateSettings({ editorTabSize: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[1, 2, 4, 8].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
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
            <input
              type="number"
              min={9}
              max={22}
              value={settings.terminalFontSize}
              onChange={(event) =>
                void updateSettings({ terminalFontSize: Math.min(22, Math.max(9, Number(event.target.value) || 13)) })
              }
              className="h-8 w-20 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none"
            />
          </Field>
          <Field label="Font family">
            <select
              value={settings.terminalFontFamily}
              onChange={(event) => void updateSettings({ terminalFontFamily: event.target.value })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {TERMINAL_FONTS.map((font) => (
                <option key={font.value} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Theme"
            hint="Match app theme uses the white terminal on light themes; Dark or Light forces one palette."
          >
            <select
              value={settings.terminalTheme ?? "match"}
              onChange={(event) =>
                void updateSettings({ terminalTheme: event.target.value as TerminalThemeMode })
              }
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              <option value="match">Match app theme</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </Field>
          <Field
            label="Log viewer theme"
            hint="Match app theme makes Pod logs light on light themes; Dark or Light forces the console palette. Also available from the theme menu in the log toolbar."
          >
            <select
              value={settings.logTheme ?? "match"}
              onChange={(event) => void updateSettings({ logTheme: event.target.value as LogThemeMode })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              <option value="match">Match app theme</option>
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </Field>
          <Field
            label="Dock menu font size"
            hint="Scales the terminal dock's tab strip, plus/menu and window buttons. The terminal text itself keeps its own Font size."
          >
            <select
              value={settings.dockFontSize ?? 13}
              onChange={(event) => void updateSettings({ dockFontSize: Number(event.target.value) })}
              className="h-8 rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none"
            >
              {[11, 12, 13, 14, 15, 16].map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Edit YAML in the bottom dock"
            hint="Open the resource YAML editor beside the terminals instead of the right panel, so the table stays visible. On by default."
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
                for (const id of Object.keys(store.sessions)) store.setDock(id, { height: 340, open: false });
              }}
            >
              <PanelBottom className="h-3.5 w-3.5" />
              Reset dock height
            </Button>
          </div>
          <Field label="Shell path" hint="Local terminal binary. Empty uses $SHELL (zsh/bash/sh on macOS and Linux).">
            <input
              type="text"
              value={settings.defaultShell ?? ""}
              placeholder="/bin/zsh"
              spellCheck={false}
              onChange={(event) => void updateSettings({ defaultShell: event.target.value })}
              className="h-8 w-48 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none"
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
              <div className="px-4 py-3 text-xs text-theme-text-tertiary">No contexts discovered yet.</div>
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
                  {source.error ? "invalid" : `${source.contextCount} contexts`}
                </span>
                <button
                  type="button"
                  className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-red-500"
                  title="Remove source"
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
            {colorRules.map((rule, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  value={rule.pattern}
                  placeholder="e.g. *prod* or ^msk-"
                  spellCheck={false}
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
                  className="h-7 min-w-0 flex-1 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-disabled focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                />
                <input
                  type="color"
                  value={rule.color}
                  title="Rule colour"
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
                  className="shrink-0 rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-red-500"
                  title="Remove rule"
                  onClick={() => {
                    const next = colorRules.filter((_, position) => position !== index);
                    setColorRules(next);
                    persistColorRules(next);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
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
          <Card>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-xs">
            <span className="text-theme-text-tertiary">mLens</span>
            <span className="font-mono text-theme-text-primary">{info?.version ?? "0.1.0"}</span>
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

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-theme-border overflow-hidden rounded-xl border border-theme-border bg-theme-surface">
      {children}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[calc(12px*var(--font-scale))] font-medium text-theme-text-primary">{label}</div>
        {hint ? <div className="mt-0.5 max-w-md text-[calc(10px*var(--font-scale))] leading-relaxed text-theme-text-tertiary">{hint}</div> : null}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 rounded-full transition-colors",
        checked ? "bg-skyhook-500" : "bg-theme-active",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all",
          checked ? "left-[18px]" : "left-0.5",
        )}
      />
    </button>
  );
}
