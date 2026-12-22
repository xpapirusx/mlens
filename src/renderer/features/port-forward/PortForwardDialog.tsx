import { useEffect, useMemo, useState } from "react";
import type { PodContainerInfo, PortForwardInfo } from "@shared/types";
import { Plug, Shuffle, Trash2, ExternalLink } from "lucide-react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { EmptyState, InlineError } from "../../design-system/components/EmptyState";
import { Spinner } from "../../design-system/components/Spinner";
import { formatRelativeTime } from "../../lib/format";
import { api, call, errorText } from "../../lib/api";
import { useCatalogStore } from "../../stores/catalog-store";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

interface PortOption {
  key: string;
  container: string;
  name?: string;
  port: number;
  protocol: string;
}

/** Every declared container port of the pod, with its container for the picker. */
function buildPortOptions(containers: PodContainerInfo[]): PortOption[] {
  const options: PortOption[] = [];
  for (const container of containers) {
    for (const port of container.ports) {
      options.push({
        key: `${container.name}\x00${port.containerPort}\x00${port.protocol ?? "TCP"}`,
        container: container.name,
        name: port.name,
        port: port.containerPort,
        protocol: port.protocol ?? "TCP",
      });
    }
  }
  return options;
}

function portOptionLabel(option: PortOption): string {
  return `${option.container} · ${option.name ? `${option.name} · ` : ""}${option.port}/${option.protocol}`;
}

export function StartPortForwardDialog({
  open,
  onClose,
  clusterId,
  namespace,
  pod,
  service,
  defaultRemotePort,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  namespace: string;
  pod: string;
  /** Service target; the main process retargets a new pod after a restart. */
  service?: string;
  defaultRemotePort?: number;
  onStarted?: () => void;
}) {
  const [remotePort, setRemotePort] = useState(String(defaultRemotePort ?? 8080));
  const [localPort, setLocalPort] = useState("0");
  const [portKey, setPortKey] = useState("");
  const [containers, setContainers] = useState<PodContainerInfo[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  // Derived from settings: the checkbox is the persisted preference itself.
  const openBrowser = settings?.portForwardOpenBrowser ?? true;
  const portOptions = useMemo(() => buildPortOptions(containers), [containers]);

  const suggestLocalPort = async () => {
    setSuggesting(true);
    try {
      const port = await api.portForward.suggest();
      // Do not overwrite a port the user already typed while the request ran.
      setLocalPort((current) => (current === "0" ? String(port) : current));
    } catch {
      // Keeping 0 is fine: main picks a free port when the forward starts.
    } finally {
      setSuggesting(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setRemotePort(String(defaultRemotePort ?? 8080));
    setLocalPort("0");
    setPortKey("");
    setContainers([]);
    void suggestLocalPort();
    let disposed = false;
    void api.pods
      .containers(clusterId, namespace, pod)
      .then((list) => {
        if (disposed) return;
        setContainers(list);
        const options = buildPortOptions(list);
        const match = options.find((option) => option.port === defaultRemotePort);
        if (match) setPortKey(match.key);
      })
      .catch(() => {
        // The pod may be gone; the numeric field still accepts any port.
      });
    return () => {
      disposed = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clusterId, namespace, pod, defaultRemotePort]);

  const start = async () => {
    const remote = Number(remotePort);
    const local = Number(localPort);
    if (!Number.isInteger(remote) || remote <= 0 || remote > 65535) {
      toast.error(tr("Invalid remote port"));
      return;
    }
    if (!Number.isInteger(local) || local < 0 || local > 65535) {
      toast.error(tr("Invalid local port"));
      return;
    }
    setBusy(true);
    try {
      const info = await call(
        api.portForward.start({
          clusterId,
          namespace,
          pod,
          ...(service ? { service } : {}),
          remotePort: remote,
          localPort: local || undefined,
        }),
      );
      const url = `http://127.0.0.1:${info.localPort}`;
      toast.success(
        tr("Port forward started"),
        `${url} → ${service ? `service/${service}` : pod}:${remote}`,
        { label: "Open", onClick: () => void api.app.openExternal(url) },
      );
      if (openBrowser) void api.app.openExternal(url);
      onStarted?.();
      onClose();
    } catch (error) {
      toast.error(tr("Could not start port forward"), errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={460}
      title={tr("Port forward")}
      subtitle={service ? `service/${service} · ${namespace}` : `${namespace}/${pod}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void start()}>
            {tr("Start forwarding")}
          </Button>
        </>
      }
    >
      {portOptions.length >= 2 ? (
        <label className="mb-3 block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
          {tr("Container port")}
          <select
            value={portKey}
            onChange={(event) => {
              const key = event.target.value;
              setPortKey(key);
              const option = portOptions.find((candidate) => candidate.key === key);
              if (option) setRemotePort(String(option.port));
            }}
            className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-sm text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
          >
            <option value="">{tr("Custom port")}</option>
            {portOptions.map((option) => (
              <option key={option.key} value={option.key}>
                {portOptionLabel(option)}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[length:var(--type-meta)] font-normal text-theme-text-tertiary">
            {tr("{ports} declared ports across {containers} containers", {
              ports: portOptions.length,
              containers: containers.filter((container) => container.ports.length > 0).length,
            })}
          </span>
        </label>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
          {tr("Local port")}
          <div className="mt-1 flex gap-1.5">
            <input
              type="number"
              min={0}
              max={65535}
              value={localPort}
              onChange={(event) => setLocalPort(event.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-sm text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            />
            <button
              type="button"
              title={tr("Suggest another random free port")}
              aria-label={tr("Suggest another random free port")}
              disabled={suggesting}
              onClick={() => {
                setLocalPort("0");
                void suggestLocalPort();
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-theme-border text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-50"
            >
              <Shuffle className={`h-3.5 w-3.5 ${suggesting ? "animate-pulse" : ""}`} />
            </button>
          </div>
          <span className="mt-1 block text-[length:var(--type-meta)] font-normal text-theme-text-tertiary">
            {tr("A free random port is suggested; 0 lets the OS pick one")}
          </span>
        </label>
        <label className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
          {tr("Pod port")}
          <input
            type="number"
            min={1}
            max={65535}
            value={remotePort}
            onChange={(event) => {
              setRemotePort(event.target.value);
              setPortKey("");
            }}
            className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-sm text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
          />
        </label>
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary">
        <input
          type="checkbox"
          checked={openBrowser}
          onChange={(event) => {
            void updateSettings({ portForwardOpenBrowser: event.target.checked });
          }}
          className="h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
        />
        <span>{tr("Open in browser after starting")}</span>
      </label>
      <p className="mt-2 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
        {tr("mLens opens a loopback listener on 127.0.0.1 and tunnels it through the Kubernetes port-forward WebSocket. No kubectl process is started. The forward stays active until you stop it in the Port forwards panel.")}
      </p>
    </Modal>
  );
}

export function PortForwardsPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [forwards, setForwards] = useState<PortForwardInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const allClusters = useCatalogStore((state) => state.allClusters);
  const clusterLabel = (id: string) =>
    allClusters.find((cluster) => cluster.id === id)?.name ?? id.split("::").pop() ?? id;

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const load = async () => {
      try {
        const next = await call(api.portForward.list());
        if (!disposed) {
          setForwards(next);
          setError(null);
        }
      } catch (loadError) {
        if (!disposed) setError(errorText(loadError));
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    setLoading(true);
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [open, nonce]);

  const stop = async (id: string) => {
    try {
      await call(api.portForward.stop(id));
      setForwards((current) => current.filter((entry) => entry.id !== id));
      toast.success("Port forward stopped");
    } catch (error) {
      toast.error("Could not stop port forward", errorText(error));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={720}
      title={tr("Port forwards")}
      subtitle={tr("Loopback listeners tunnelled to pods in connected clusters")}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
            Refreshes every 3 seconds.
          </span>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {error ? (
        <div className="mb-3">
          <InlineError
            title={tr("Could not read active port forwards")}
            message={error}
            action={
              <Button size="sm" variant="secondary" onClick={() => setNonce((value) => value + 1)}>
                Retry
              </Button>
            }
          />
        </div>
      ) : null}
      {loading && forwards.length === 0 ? (
        <div className="flex h-32 items-center justify-center">
          <Spinner label="Reading active forwards…" />
        </div>
      ) : forwards.length === 0 ? (
        error ? null : (
          <EmptyState
            icon={<Plug />}
            title={tr("No active port forwards")}
            description="Open a Pod or Service, switch to Overview, and use the Ports section (or the Plug button in the details header) to forward a port."
          />
        )
      ) : (
        <div className="overflow-hidden rounded-lg border border-theme-border">
          <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_84px_36px] gap-2 border-b border-theme-border bg-theme-base px-3 py-1.5 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-tertiary">
            <span>Cluster</span>
            <span>Target</span>
            <span>Local</span>
            <span>Remote</span>
            <span>Started</span>
            <span />
          </div>
          {forwards.map((entry) => (
            <div
              key={entry.id}
              className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_84px_36px] items-center gap-2 border-b-subtle px-3 py-1.5 last:border-0"
            >
              <span
                className="truncate text-[length:var(--type-meta)] text-theme-text-secondary"
                title={entry.clusterId}
              >
                {clusterLabel(entry.clusterId)}
              </span>
              <div className="min-w-0">
                <div className="truncate font-mono text-[length:var(--type-meta)] text-theme-text-primary">
                  {entry.service ? `service/${entry.service}` : entry.pod}
                </div>
                <div className="truncate text-[length:var(--type-meta)] text-theme-text-tertiary">
                  {entry.service ? `${entry.pod} · ${entry.namespace}` : entry.namespace}
                </div>
              </div>
              <button
                type="button"
                title={tr("Open in browser")}
                className="flex items-center gap-1 font-mono text-[length:var(--type-meta)] text-accent-text hover:underline"
                onClick={() => void api.app.openExternal(`http://127.0.0.1:${entry.localPort}`)}
              >
                :{entry.localPort}
                <ExternalLink className="h-2.5 w-2.5" />
              </button>
              <span className="font-mono text-[length:var(--type-meta)] text-theme-text-secondary">{entry.remotePort}</span>
              <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
                {formatRelativeTime(new Date(entry.startedAt).toISOString())}
              </span>
              <button
                type="button"
                title={tr("Stop forward")}
                aria-label={`Stop port forward to ${entry.pod}`}
                className="rounded p-1 text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
                onClick={() => void stop(entry.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
