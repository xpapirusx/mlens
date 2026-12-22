import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Blocks,
  Command,
  Download,
  Keyboard,
  Loader2,
  Minimize2,
  Moon,
  RefreshCw,
  Search,
  Server,
  Settings,
  SquareTerminal,
  Sun,
  X,
} from "lucide-react";
import { useCatalogStore } from "../stores/catalog-store";
import { useSessionStore } from "../stores/session-store";
import { getKindIcon, kindLabel } from "../lib/icons";
import { openCluster, disconnectCluster } from "../lib/cluster-actions";
import { api, call } from "../lib/api";
import { cn } from "../lib/cn";
import { useModalLayer } from "../lib/overlay";
import { SHORTCUTS, shortcutText } from "../lib/shortcuts";
import { themeToggle, useEffectiveDark } from "../lib/theme";
import { bestFuzzyMatch, type FuzzyMatch } from "../lib/fuzzy";
import type { ApiResourceInfo } from "@shared/types";
import { tr } from "../lib/i18n";

// Stable fallback: selector results must keep their identity (React #185).
const EMPTY_RESOURCES: ApiResourceInfo[] = [];

/**
 * Curated kinds for the palette's live name search. A query must not fan out
 * to all 150+ kinds, so the footer names this as "common kinds" rather than
 * implying a whole-cluster inventory. `Go to <kind>` still covers every kind.
 */
const LIVE_SEARCH_KINDS = [
  "Pod",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "Job",
  "CronJob",
  "Service",
  "Ingress",
  "ConfigMap",
  "Secret",
  "PersistentVolumeClaim",
  "PersistentVolume",
  "StorageClass",
  "ServiceAccount",
  "Namespace",
  "Node",
];

interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  icon: ReactNode;
  hint?: string;
  /** Extra searchable text (cluster name/context) for fuzzy matching. */
  keywords?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  activeClusterId,
  onOpenShortcuts,
}: {
  open: boolean;
  onClose: () => void;
  activeClusterId: string | null;
  onOpenShortcuts: () => void;
}) {
  const clusters = useCatalogStore((state) => state.clusters);
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const openSettings = useCatalogStore((state) => state.openSettings);
  const importViaDialog = useCatalogStore((state) => state.importViaDialog);
  const loadCatalog = useCatalogStore((state) => state.loadCatalog);
  const openCatalog = useCatalogStore((state) => state.openCatalog);
  // A14: only the kind list — palette opens don't need the whole session.
  const resources =
    useSessionStore((state) => (activeClusterId ? state.sessions[activeClusterId]?.resources : undefined)) ??
    EMPTY_RESOURCES;
  const selectKind = useSessionStore((state) => state.selectKind);
  const openTerminal = useSessionStore((state) => state.openTerminal);
  const closeDetails = useSessionStore((state) => state.closeDetails);
  const openDetails = useSessionStore((state) => state.openDetails);
  const editorMinimized = useSessionStore((state) =>
    activeClusterId ? (state.sessions[activeClusterId]?.editor.minimized ?? false) : false,
  );

  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [resourceHits, setResourceHits] = useState<PaletteCommand[]>([]);
  const [searchingResources, setSearchingResources] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const effectiveDark = useEffectiveDark(settings);
  const nextTheme = themeToggle(settings, effectiveDark);
  useModalLayer(open, dialogRef, onClose);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const output: PaletteCommand[] = [];

    for (const cluster of clusters) {
      const connected = useSessionStore.getState().sessions[cluster.id]?.status === "connected";
      const keywords = `${cluster.name} ${cluster.context} ${cluster.kubeconfigPath} ${cluster.server}`;
      output.push({
        id: `cluster-open-${cluster.id}`,
        label: connected
          ? tr("Open cluster: {name}", { name: cluster.name })
          : tr("Connect cluster: {name}", { name: cluster.name }),
        group: tr("Clusters"),
        hint: cluster.context,
        keywords,
        icon: <Server className="h-3.5 w-3.5" />,
        run: () => void openCluster(cluster.id),
      });
      if (connected) {
        output.push({
          id: `cluster-disconnect-${cluster.id}`,
          label: tr("Disconnect cluster: {name}", { name: cluster.name }),
          group: tr("Clusters"),
          keywords,
          icon: <Server className="h-3.5 w-3.5" />,
          run: () => void disconnectCluster(cluster.id),
        });
      }
    }

    if (activeClusterId) {
      for (const resource of resources) {
        const Icon = getKindIcon(resource.kind, resource.group);
        output.push({
          id: `kind-${resource.apiVersion}-${resource.kind}`,
          label: tr("Go to {kind}", { kind: kindLabel(resource.kind, resource.plural) }),
          group: tr("Resources"),
          hint: resource.apiVersion,
          icon: <Icon className="h-3.5 w-3.5" />,
          run: () => selectKind(activeClusterId, { apiVersion: resource.apiVersion, kind: resource.kind }),
        });
      }

      output.push({
        id: "open-terminal",
        label: tr("New local terminal"),
        group: tr("Actions"),
        icon: <SquareTerminal className="h-3.5 w-3.5" />,
        run: () => openTerminal(activeClusterId, { type: "local" }),
      });
      output.push({
        id: "close-details",
        label: tr("Close active resource tab"),
        group: tr("Actions"),
        icon: <X className="h-3.5 w-3.5" />,
        run: () => closeDetails(activeClusterId),
      });
      output.push({
        id: "toggle-editor-area",
        label: editorMinimized ? tr("Restore editor area") : tr("Minimize editor area"),
        group: tr("Actions"),
        hint: shortcutText(SHORTCUTS.editorArea),
        icon: <Minimize2 className="h-3.5 w-3.5" />,
        run: () => useSessionStore.getState().toggleDetails(activeClusterId),
      });
    }

    output.push(
      {
        id: "catalog",
        label: tr("Open cluster catalog"),
        group: tr("Navigation"),
        hint: shortcutText(SHORTCUTS.newCluster),
        icon: <Blocks className="h-3.5 w-3.5" />,
        run: () => openCatalog(),
      },
      {
        id: "shortcuts",
        label: tr("Keyboard shortcuts"),
        group: tr("Navigation"),
        hint: "?",
        icon: <Keyboard className="h-3.5 w-3.5" />,
        run: () => onOpenShortcuts(),
      },
      {
        id: "settings",
        label: tr("Open settings"),
        group: tr("Navigation"),
        hint: shortcutText(SHORTCUTS.settings),
        icon: <Settings className="h-3.5 w-3.5" />,
        run: () => openSettings(true),
      },
      {
        id: "import",
        label: tr("Import kubeconfig"),
        group: tr("Actions"),
        icon: <Download className="h-3.5 w-3.5" />,
        run: () => void importViaDialog(),
      },
      {
        id: "refresh-catalog",
        label: tr("Refresh cluster catalog"),
        group: tr("Actions"),
        icon: <RefreshCw className="h-3.5 w-3.5" />,
        run: () => void loadCatalog(),
      },
      {
        id: "toggle-theme",
        label: tr(nextTheme.label),
        group: tr("Appearance"),
        icon: effectiveDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />,
        run: () => {
          if (!settings) return;
          void updateSettings({ colorTheme: "radar", theme: nextTheme.mode });
        },
      },
    );

    return output;
  }, [
    clusters,
    activeClusterId,
    editorMinimized,
    resources,
    selectKind,
    openTerminal,
    closeDetails,
    openCatalog,
    openSettings,
    importViaDialog,
    loadCatalog,
    settings,
    updateSettings,
    onOpenShortcuts,
    effectiveDark,
    nextTheme.label,
    nextTheme.mode,
  ]);

  const filtered = useMemo(() => {
    const term = query.trim();
    if (!term) return commands.slice(0, 200);

    // Cluster names are fuzzy-matched so `mskprod`, `msk prod` or a context
    // fragment finds the cluster even when it is not a literal substring.
    const clusterMatches = commands
      .filter((command) => command.group === "Clusters")
      .map((command) => ({
        command,
        match: bestFuzzyMatch(
          [command.label, command.keywords ?? "", command.hint ?? ""],
          term,
        ),
      }))
      .filter((entry): entry is { command: PaletteCommand; match: FuzzyMatch } => entry.match !== null)
      .sort((left, right) => right.match.score - left.match.score)
      .map((entry) => entry.command);

    const needle = term.toLowerCase();
    const otherMatches = commands.filter(
      (command) =>
        command.group !== "Clusters" &&
        `${command.label} ${command.group} ${command.hint ?? ""}`.toLowerCase().includes(needle),
    );

    return [...resourceHits, ...clusterMatches, ...otherMatches].slice(0, 200);
  }, [commands, query, resourceHits]);

  // Global resource search: fan out to a curated set of kinds while the query
  // is being typed. Results are capped and debounced so this never becomes a
  // background poll.
  useEffect(() => {
    if (!open || !activeClusterId || !resources.length) {
      setResourceHits([]);
      setSearchingResources(false);
      return;
    }
    const term = query.trim().toLowerCase();
    if (term.length < 2) {
      setResourceHits([]);
      setSearchingResources(false);
      return;
    }
    let disposed = false;
    const kindNames = LIVE_SEARCH_KINDS;
    const kinds = kindNames
      .map((kind) => resources.find((entry) => entry.kind === kind && entry.verbs.includes("list")))
      .filter((entry): entry is (typeof resources)[number] => Boolean(entry));
    setSearchingResources(true);
    const timer = window.setTimeout(async () => {
      const settled = await Promise.allSettled(
        kinds.map((entry) =>
          call(
            api.resources.list({
              clusterId: activeClusterId,
              apiVersion: entry.apiVersion,
              kind: entry.kind,
              limit: 200,
            }),
          ),
        ),
      );
      if (disposed) return;
      const hits: PaletteCommand[] = [];
      settled.forEach((result, kindIndex) => {
        if (result.status !== "fulfilled") return;
        const entry = kinds[kindIndex];
        const Icon = getKindIcon(entry.kind, entry.group);
        for (const object of result.value.items) {
          const name = object.metadata?.name ?? "";
          if (!name.toLowerCase().includes(term)) continue;
          hits.push({
            id: `object-${entry.apiVersion}-${entry.kind}-${object.metadata?.namespace ?? ""}-${object.metadata?.uid ?? name}`,
            label: name,
            group: `Resources · ${kindLabel(entry.kind, entry.plural)}`,
            hint: object.metadata?.namespace ?? entry.apiVersion,
            icon: <Icon className="h-3.5 w-3.5" />,
            run: () =>
              openDetails(activeClusterId, {
                clusterId: activeClusterId,
                apiVersion: entry.apiVersion,
                kind: entry.kind,
                namespace: object.metadata?.namespace,
                name,
              }),
          });
          if (hits.length >= 60) break;
        }
      });
      setResourceHits(hits.slice(0, 60));
      setSearchingResources(false);
    }, 300);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [open, query, activeClusterId, resources, openDetails]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  useEffect(() => {
    const element = listRef.current?.querySelector<HTMLElement>(`[data-command-index="${index}"]`);
    element?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open) return null;

  const run = (command: PaletteCommand) => {
    onClose();
    window.setTimeout(() => command.run(), 0);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[var(--z-palette)] flex items-start justify-center bg-black/35 px-6 pt-[12vh]"
      onPointerDown={onClose}
    >
      <div
        ref={dialogRef}
        className="dialog flex max-h-[62vh] w-full max-w-xl flex-col overflow-hidden outline-none"
        onPointerDown={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={tr("Command palette")}
        tabIndex={-1}
      >
        <div className="flex items-center gap-2 border-b border-theme-border px-3">
          <Search className="h-4 w-4 shrink-0 text-theme-text-tertiary" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-autocomplete="list"
            aria-activedescendant={filtered[index] ? `command-option-${index}` : undefined}
            aria-label={tr("Search commands, clusters and resources")}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((value) => Math.min(filtered.length - 1, value + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((value) => Math.max(0, value - 1));
              } else if (event.key === "Home") {
                event.preventDefault();
                setIndex(0);
              } else if (event.key === "End") {
                event.preventDefault();
                setIndex(Math.max(0, filtered.length - 1));
              } else if (event.key === "Enter") {
                const command = filtered[index];
                if (command) run(command);
              }
            }}
            placeholder={tr("Search clusters, resources and actions…")}
            className="h-11 flex-1 bg-transparent text-sm text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none"
          />
          <span className="kbd" aria-hidden="true">{tr("Esc")}</span>
        </div>

        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label={tr("Commands")}
          className="min-h-0 flex-1 overflow-y-auto p-1"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-theme-text-tertiary">{tr("No matching commands.")}</div>
          ) : (
            filtered.map((command, commandIndex) => {
              const showGroup = commandIndex === 0 || filtered[commandIndex - 1].group !== command.group;
              return (
                <div key={command.id} role="presentation">
                  {showGroup ? (
                    <div className="px-2 pb-0.5 pt-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-disabled">
                      {command.group}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    id={`command-option-${commandIndex}`}
                    role="option"
                    aria-selected={commandIndex === index}
                    data-command-index={commandIndex}
                    onMouseEnter={() => setIndex(commandIndex)}
                    onClick={() => run(command)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[length:var(--type-chrome)] focus-ring",
                      commandIndex === index
                        ? "selection-strong text-theme-text-primary"
                        : "text-theme-text-secondary",
                    )}
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center text-theme-text-tertiary [&>svg]:h-3.5 [&>svg]:w-3.5">
                      {command.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{command.label}</span>
                    {command.hint ? (
                      <span className="max-w-[12rem] truncate font-mono text-[length:var(--type-meta)] text-theme-text-disabled">
                        {command.hint}
                      </span>
                    ) : null}
                    {commandIndex === index ? <span className="kbd">↵</span> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex h-7 shrink-0 items-center gap-2 border-t border-theme-border px-3 text-[length:var(--type-meta)] text-theme-text-disabled">
          <Command className="h-2.5 w-2.5" />
          <span>{filtered.length} {tr("results")}</span>
          {searchingResources ? (
            <span className="flex items-center gap-1 text-theme-text-tertiary">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              {tr("searching resources…")}
            </span>
          ) : query.trim().length >= 2 ? (
            <span>
              {resourceHits.length} {tr("live names ·")} {LIVE_SEARCH_KINDS.length} {tr("common kinds")}
            </span>
          ) : (
            <span>{tr("type 2+ letters to search live names (")}{LIVE_SEARCH_KINDS.length} {tr("common kinds)")}</span>
          )}
          <span className="ml-auto">{tr("↑ ↓ navigate · ↵ run · Esc close")}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
