import { Command, Keyboard, Minus, Moon, Plug, Settings, Square, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useCatalogStore } from "../stores/catalog-store";
import { cn } from "../lib/cn";
import { Tooltip } from "../design-system/components/Tooltip";
import { api } from "../lib/api";
import { SHORTCUTS, shortcutText } from "../lib/shortcuts";
import { themeToggle, useEffectiveDark } from "../lib/theme";
import { tr } from "../lib/i18n";

const isMac = window.mlens.platform === "darwin";

export function TopBar({
  onOpenPalette,
  onOpenPortForwards,
  onOpenShortcuts,
}: {
  onOpenPalette: () => void;
  onOpenPortForwards: () => void;
  onOpenShortcuts: () => void;
}) {
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const [maximized, setMaximized] = useState(false);
  const effectiveDark = useEffectiveDark(settings);
  const nextTheme = themeToggle(settings, effectiveDark);

  useEffect(() => {
    void api.app.isMaximized().then(setMaximized);
    return api.app.onWindowState(setMaximized);
  }, []);

  const toggleTheme = () => {
    if (!settings) return;
    void updateSettings({ colorTheme: "radar", theme: nextTheme.mode });
  };
  const themeLabel = tr(nextTheme.label);

  return (
    <header
      className={cn(
        "app-drag relative z-40 flex h-[var(--shell-topbar-height)] shrink-0 items-center gap-1.5 border-b border-theme-border bg-theme-base",
        isMac && "pl-[84px]",
        !isMac && "pl-2",
        "pr-2",
      )}
      onDoubleClick={() => {
        if (!isMac) void api.app.maximize();
      }}
    >
      {/* Обёртка больше НЕ app-no-drag — пустое место вокруг кнопки
          теперь часть drag-региона header'а. */}
      <div className="flex min-w-0 flex-1 justify-center px-2">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label={tr("Open command palette")}
          aria-keyshortcuts="Meta+K Control+K"
          title={tr("Command palette ({shortcut})", { shortcut: shortcutText(SHORTCUTS.palette) })}
          className="app-no-drag flex h-7 w-full max-w-md items-center gap-2 rounded-lg border border-theme-border bg-theme-surface px-2.5 text-left text-[length:var(--type-meta)] text-theme-text-tertiary transition-colors hover:border-theme-border-light hover:bg-theme-elevated focus-ring"
        >
          <Command className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="flex-1 truncate">{tr("Search clusters, resources and actions…")}</span>
          <span className="kbd" aria-hidden="true">{shortcutText(SHORTCUTS.palette)}</span>
        </button>
      </div>

      <div className="app-no-drag flex shrink-0 items-center gap-0.5">
        <Tooltip content="Port forwards">
          <button
            type="button"
            className="shell-icon-button"
            onClick={onOpenPortForwards}
            title={tr("Port forwards")}
            aria-label={tr("Port forwards")}
          >
            <Plug className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip content="Keyboard shortcuts (?)">
          <button
            type="button"
            className="shell-icon-button"
            onClick={onOpenShortcuts}
            title={tr("Keyboard shortcuts (?)")}
            aria-label={tr("Keyboard shortcuts")}
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </Tooltip>
        <Tooltip content={themeLabel}>
          <button
            type="button"
            className="shell-icon-button"
            onClick={toggleTheme}
            title={themeLabel}
            aria-label={themeLabel}
          >
            {effectiveDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </Tooltip>
        <Tooltip content={tr("Settings ({shortcut})", { shortcut: shortcutText(SHORTCUTS.settings) })}>
          <button type="button" className="shell-icon-button" onClick={() => openSettings(true)} title={tr("Settings")} aria-label={tr("Settings")}>
            <Settings className="h-4 w-4" />
          </button>
        </Tooltip>

        {!isMac ? (
          <div className="ml-1 flex items-center">
            <button
              type="button"
              className="shell-icon-button h-8 w-9"
              onClick={() => void api.app.minimize()}
              aria-label={tr("Minimize window")}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="shell-icon-button h-8 w-9"
              onClick={() => void api.app.maximize()}
              aria-label={maximized ? tr("Restore window") : tr("Maximize window")}
            >
              <Square className={cn("h-3 w-3", maximized && "opacity-60")} />
            </button>
            <button
              type="button"
              className="shell-icon-button h-8 w-9 hover:bg-status-error hover:text-status-error-text"
              onClick={() => void api.app.close()}
              aria-label={tr("Close window")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}