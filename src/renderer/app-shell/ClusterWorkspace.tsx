import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle, Server, ServerCrash, WifiOff } from "lucide-react";
import { useCatalogStore, useSettingsSlice } from "../stores/catalog-store";
import {
  hasEditorTab,
  useSessionStore,
} from "../stores/session-store";
import { ResourceSidebar } from "../features/navigation/ResourceSidebar";
import { EditorTray } from "../features/resource-details/ResourceTabs";
import { EditorArea } from "../features/editor/EditorArea";
import { ResourceTabsBar } from "../features/editor/ResourceTabsBar";
import { ResourceBrowser } from "../features/resource-browser/ResourceBrowser";
import { TerminalDock } from "../features/terminal/TerminalDock";
import { Button } from "../design-system/components/Button";
import { cn } from "../lib/cn";
import { copyText } from "../lib/clipboard";
import { useOnlineStatus } from "../lib/online";
import { tr } from "../lib/i18n";

const CONNECT_STEPS = [
  { key: "api", label: "Contacting the API server" },
] as const;

export function ClusterWorkspace({ clusterId, active }: { clusterId: string; active: boolean }) {
  // A14: field-level session selectors — dock/drawer/kindState writes from
  // other components no longer re-render the whole workspace subtree.
  const online = useOnlineStatus();
  const status = useSessionStore((state) => state.sessions[clusterId]?.status);
  const connectStage = useSessionStore((state) => state.sessions[clusterId]?.connectStage);
  const connectPercent = useSessionStore((state) => state.sessions[clusterId]?.connectPercent);
  const connectError = useSessionStore((state) => state.sessions[clusterId]?.error);
  const sidebarWidth = useSessionStore((state) => state.sessions[clusterId]?.sidebarWidth);
  const editorMinimized = useSessionStore(
    (state) => state.sessions[clusterId]?.editor.minimized ?? false,
  );
  const hasTabs = useSessionStore((state) => hasEditorTab(state.sessions[clusterId]));
  const initialize = useSessionStore((state) => state.initialize);
  const retryConnect = useSessionStore((state) => state.retryConnect);
  const cancelConnect = useSessionStore((state) => state.cancelConnect);
  const setSidebarWidth = useSessionStore((state) => state.setSidebarWidth);
  const settings = useSettingsSlice((current) => ({
    sidebarWidth: current?.sidebarWidth,
    sidebarCollapsed: current?.sidebarCollapsed,
    layoutStyle: current?.layoutStyle,
    sidebarPosition: current?.sidebarPosition,
  }));
  const sidebarRight = settings?.sidebarPosition === "right";
  const layoutStyle = settings?.layoutStyle ?? "classic";
  const classic = layoutStyle !== "modern";
  const classicDown = layoutStyle === "classic-down";
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const clusters = useCatalogStore((state) => state.clusters);
  const activeClusterId = useCatalogStore((state) => state.activeClusterId);
  const setActiveCluster = useCatalogStore((state) => state.setActiveCluster);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  const splitClusterId = useCatalogStore((state) => state.splitClusterId);
  const setSplitCluster = useCatalogStore((state) => state.setSplitCluster);
  const [resizing, setResizing] = useState(false);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [errorCopied, setErrorCopied] = useState(false);
  const toggleEditorExpanded = useCallback(() => setEditorExpanded((value) => !value), []);
  /** A15: the width being dragged — written to the DOM directly (no store
   *  write per pointermove), committed to the store once on pointerup. */
  const pendingWidth = useRef<number | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void initialize(clusterId);
  }, [clusterId, initialize]);

  /** Cancel is immediate: drop the session and abort main's pending request. */
  const cancelConnection = useCallback(() => {
    cancelConnect(clusterId);
    if (splitClusterId === clusterId) {
      setSplitCluster(null);
      return;
    }
    if (activeClusterId === clusterId) {
      if (splitClusterId) {
        setActiveCluster(splitClusterId);
        setSplitCluster(null);
      } else {
        openCatalog();
      }
    }
  }, [
    clusterId,
    cancelConnect,
    splitClusterId,
    activeClusterId,
    setActiveCluster,
    openCatalog,
    setSplitCluster,
  ]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const rect = frameRef.current?.getBoundingClientRect();
      const raw = sidebarRight ? (rect?.right ?? event.clientX) - event.clientX : event.clientX - (rect?.left ?? 0);
      const next = Math.min(Math.max(180, raw), 420);
      pendingWidth.current = next;
      if (sidebarRef.current) sidebarRef.current.style.width = `${next}px`;
    };
    const onUp = () => {
      setResizing(false);
      const final = pendingWidth.current;
      pendingWidth.current = null;
      if (final === null) return;
      setSidebarWidth(clusterId, final);
      void updateSettings({ sidebarWidth: final });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [resizing, clusterId, setSidebarWidth, updateSettings, sidebarRight]);

  const width = sidebarWidth ?? settings?.sidebarWidth ?? 224;
  const sidebarCollapsed = settings?.sidebarCollapsed ?? false;
  const cluster = clusters.find((entry) => entry.id === clusterId);
  const stage = connectStage ?? "api";
  const percent = Math.max(0, Math.min(100, Math.round(connectPercent ?? 5)));
  const stepIndex =
    stage === "done"
      ? CONNECT_STEPS.length
      : Math.max(0, CONNECT_STEPS.findIndex((step) => step.key === stage));

  if (!status || status === "connecting" || status === "idle") {
    return (
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-theme-base">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(74,124,201,0.12),transparent_55%)]" />
        <div className="relative flex w-full max-w-lg flex-col items-center gap-4 rounded-xl border border-theme-border bg-theme-surface p-8 shadow-theme-md">
          <div className="relative flex h-14 w-14 items-center justify-center">
            <span className="absolute -inset-1.5 rounded-full border border-skyhook-500/20" />
            <span className="absolute -inset-1.5 animate-spin rounded-full border-2 border-transparent border-t-skyhook-500" />
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-skyhook-500 text-[var(--brand-contrast)] shadow-theme-md">
              <Server className="h-5 w-5" />
            </div>
          </div>
          <div className="text-center">
            <div className="text-[length:var(--type-title)] font-semibold text-theme-text-primary">
              {tr("Connecting to")} {cluster?.name ?? "cluster"}
            </div>
            <div className="mt-0.5 font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{cluster?.context}</div>
            {cluster?.server ? (
              <div className="mt-0.5 w-full break-all text-center font-mono text-[length:var(--type-meta)] text-theme-text-disabled">
                {cluster.server}
              </div>
            ) : null}
          </div>
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-theme-elevated">
            <div
              className="h-full rounded-full bg-skyhook-500 transition-[width] duration-300 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          <div
            role="progressbar"
            aria-label={tr("Connection progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="sr-only"
          >
            {percent}%
          </div>
          <div aria-live="polite" className="w-full space-y-1.5 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {CONNECT_STEPS.map((step, index) => {
              const done = index < stepIndex;
              const current = index === stepIndex && stage !== "done";
              return (
                <div key={step.key} className="flex items-center gap-2">
                  <span className="flex h-3 w-3 shrink-0 items-center justify-center">
                    {done ? (
                      <Check aria-hidden="true" className="h-3 w-3 text-status-success" />
                    ) : current ? (
                      <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin text-skyhook-500" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-theme-text-disabled/40" />
                    )}
                  </span>
                  <span
                    className={
                      done
                        ? "text-theme-text-secondary"
                        : current
                          ? "text-theme-text-primary"
                          : "text-theme-text-disabled"
                    }
                  >
                    {step.label}
                  </span>
                  {done ? (
                    <span className="ml-auto font-mono text-[length:var(--type-meta)] text-status-success">{tr("done")}</span>
                  ) : current ? (
                    <span className="ml-auto font-mono text-[length:var(--type-meta)] text-theme-text-disabled">{tr("loading…")}</span>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="flex w-full items-center justify-between">
            <span className="font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">{percent}%</span>
            <Button variant="ghost" size="sm" onClick={cancelConnection}>
              {tr("Cancel")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (status === "error") {
    const message = connectError ?? "The connection failed before the API server answered.";
    const copyError = async () => {
      try {
        copyText(message, "Error copied");
        setErrorCopied(true);
        window.setTimeout(() => setErrorCopied(false), 1500);
      } catch {
        // Clipboard access can be denied; the text stays selectable by hand.
      }
    };
    return (
      <div className="flex flex-1 items-center justify-center bg-theme-base p-6">
        <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-theme-border bg-theme-surface shadow-theme-md">
          <div className="flex items-start gap-3 border-b border-theme-border px-5 py-4">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-status-error-border bg-status-error-bg text-status-error">
              <ServerCrash className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[length:var(--type-title)] font-semibold text-theme-text-primary">
                {tr("Could not connect to")} {cluster?.name ?? "cluster"}
              </div>
              <div className="mt-0.5 truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary">
                {cluster?.context}
                {cluster?.server ? ` · ${cluster.server}` : ""}
              </div>
            </div>
          </div>
          <div className="px-5 py-4">
            <pre className="max-h-64 select-text overflow-auto whitespace-pre-wrap break-words rounded-lg border border-theme-border bg-theme-elevated p-3 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary">
              {message}
            </pre>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-theme-border bg-theme-base/60 px-5 py-3">
            <Button variant="ghost" size="sm" onClick={() => void copyError()}>
              {errorCopied ? <Check className="h-3.5 w-3.5 text-status-success" /> : <Copy className="h-3.5 w-3.5" />}
              {errorCopied ? "Copied" : "Copy error"}
            </Button>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" onClick={cancelConnection}>
                {tr("Back to catalog")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setErrorCopied(false);
                  void retryConnect(clusterId);
                }}
              >
                {tr("Retry connection")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {!online && status === "connected" ? (
        <div
          role="status"
          className="flex shrink-0 items-center gap-2 border-b border-status-warning-border bg-status-warning-bg px-3 py-1.5 text-[length:var(--type-meta)] text-status-warning"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {tr("No network connection — showing the last data. mLens resumes automatically when the connection returns.")}
          </span>
        </div>
      ) : null}
      <div ref={frameRef} className="flex min-h-0 flex-1 overflow-hidden">
      {sidebarRight ? null : (
        <ResourceSidebar
          cluster={cluster}
          clusterId={clusterId}
          width={width}
          active={active}
          rootRef={sidebarRef}
          side="left"
        />
      )}
      {!sidebarCollapsed && !sidebarRight ? (
        <div
          role="separator"
          aria-orientation="vertical"
          className={cn("shell-resize-handle-x shrink-0", resizing && "bg-skyhook-500/50")}
          data-resizing={resizing}
          onPointerDown={(event) => {
            event.preventDefault();
            setResizing(true);
          }}
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {classic && !classicDown ? <ResourceTabsBar clusterId={clusterId} /> : null}
        <ResourceBrowser
          clusterId={clusterId}
          active={active}
          side={
            <EditorArea
              clusterId={clusterId}
              active={active}
              expanded={editorExpanded && hasTabs}
              classic={classic}
              onToggleExpanded={toggleEditorExpanded}
            />
          }
        />
        {classicDown ? <ResourceTabsBar clusterId={clusterId} position="bottom" /> : null}
        {!classic && editorMinimized && hasTabs ? <EditorTray clusterId={clusterId} /> : null}
        <TerminalDock clusterId={clusterId} active={active} />
      </div>
      {!sidebarCollapsed && sidebarRight ? (
        <div
          role="separator"
          aria-orientation="vertical"
          className={cn("shell-resize-handle-x shrink-0", resizing && "bg-skyhook-500/50")}
          data-resizing={resizing}
          onPointerDown={(event) => {
            event.preventDefault();
            setResizing(true);
          }}
        />
      ) : null}
      {sidebarRight ? (
        <ResourceSidebar
          cluster={cluster}
          clusterId={clusterId}
          width={width}
          active={active}
          rootRef={sidebarRef}
          side="right"
        />
      ) : null}
    </div>
    </div>
  );
}
