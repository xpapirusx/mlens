import { X } from "lucide-react";
import { useSessionStore } from "../../stores/session-store";
import { cn } from "../../lib/cn";
import { EditorTabs } from "./EditorTabs";
import { tr } from "../../lib/i18n";

/**
 * Classic layout: one browser-like strip above the table toolbar holding the
 * open resource tabs. It stays mounted when the details pane is minimized or
 * has no tabs, so the application grid never jumps.
 *
 * Split panes keep their tabs; clicking a pane number switches which pane's tab
 * strip is shown. The pane itself stays focused by clicking its content too.
 */
export function ResourceTabsBar({
  clusterId,
  position = "top",
}: {
  clusterId: string;
  /** Classic-down puts the same strip below the table, above the dock. */
  position?: "top" | "bottom";
}) {
  const editor = useSessionStore((state) => state.sessions[clusterId]?.editor ?? null);
  const setActivePane = useSessionStore((state) => state.setActivePane);
  const closePaneTab = useSessionStore((state) => state.closePaneTab);

  const panes = editor?.panes.filter((pane) => pane.tabs.length > 0) ?? [];
  const active =
    panes.find((pane) => pane.id === editor?.activePaneId) ?? panes[0] ?? null;
  const allTabs = panes.flatMap((pane) => pane.tabs.map((tab) => ({ paneId: pane.id, tab })));

  const closeAll = () => {
    for (const { paneId, tab } of allTabs) closePaneTab(clusterId, paneId, tab);
  };

  return (
    <div
      data-resource-tabs-bar="true"
      className={cn(
        "flex h-9 shrink-0 items-center gap-1.5 border-theme-border bg-theme-elevated px-2",
        position === "bottom" ? "border-t" : "border-b",
      )}
    >
      {panes.length > 1 ? (
        <div
          className="flex shrink-0 items-center gap-0.5 rounded border border-theme-border bg-theme-surface p-0.5"
          role="group"
          aria-label={tr("Editor panes")}
        >
          {panes.map((pane, index) => {
            const current = active?.id === pane.id;
            return (
              <button
                key={pane.id}
                type="button"
                title={tr("Show pane {index} tabs", { index: index + 1 })}
                aria-label={tr("Show pane {index} tabs", { index: index + 1 })}
                aria-pressed={current}
                onClick={() => setActivePane(clusterId, pane.id)}
                className={cn(
                  "flex h-5 min-w-5 items-center justify-center rounded px-1 font-mono text-[length:var(--type-meta)] tabular-nums transition-colors focus-ring",
                  current
                    ? "selection selection-text"
                    : "text-theme-text-tertiary hover:bg-overlay-hover hover:text-theme-text-primary",
                )}
              >
                {index + 1}
              </button>
            );
          })}
        </div>
      ) : null}
      {active ? (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className="min-w-0 flex-1">
            <EditorTabs clusterId={clusterId} pane={active} variant="global" />
          </div>
          {allTabs.length > 0 ? (
            <button
              type="button"
              title={tr("Close all resource tabs")}
              aria-label={tr("Close all resource tabs")}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-status-error-bg hover:text-status-error focus-ring"
              onClick={closeAll}
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      ) : (
        <span className="select-none text-[length:var(--type-meta)] text-theme-text-disabled">
          {tr("No open resources")}
        </span>
      )}
    </div>
  );
}
