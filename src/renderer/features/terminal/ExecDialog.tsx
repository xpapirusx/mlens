import { useEffect, useState } from "react";
import type { PodContainerInfo } from "@shared/types";
import { Check, Copy, SquareTerminal } from "lucide-react";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { Spinner } from "../../design-system/components/Spinner";
import { api, call, errorText } from "../../lib/api";
import { DEFAULT_POD_COMMAND } from "../../lib/command-line";
import { useCatalogStore } from "../../stores/catalog-store";
import { useSessionStore } from "../../stores/session-store";
import { toast } from "../../design-system/components/Toast";
import { copyText } from "../../lib/clipboard";
import { tr } from "../../lib/i18n";

const SHELLS = ["/bin/sh", "/bin/bash", "/bin/ash", "/bin/zsh", "/bin/fish", "sh", "bash", "powershell", "cmd"];

function shellArg(value: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Exec is a dialog rather than an immediate terminal: the first container is a
 * default, and the command is pre-filled with the bash → ash → sh chain — the
 * user may pick another container or command (busybox images, bash-only images,
 * Windows pods, …) before opening the dock. The command field takes arguments
 * (`sh -c "…"`), just like `kubectl exec`.
 */
export function ExecDialog({
  open,
  onClose,
  clusterId,
  namespace,
  pod,
  mode = "exec",
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  namespace: string;
  pod: string;
  /** Attach to the running process instead of starting a shell. */
  mode?: "exec" | "attach";
}) {
  const openTerminal = useSessionStore((state) => state.openTerminal);
  const cluster = useCatalogStore((state) => state.clusters.find((entry) => entry.id === clusterId));
  const isAttach = mode === "attach";
  const [containers, setContainers] = useState<PodContainerInfo[]>([]);
  const [container, setContainer] = useState("");
  const [shell, setShell] = useState(DEFAULT_POD_COMMAND);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    setLoading(true);
    setError(null);
    setContainers([]);
    setContainer("");
    setShell(DEFAULT_POD_COMMAND);
    setCopied(false);
    call(api.pods.containers(clusterId, namespace, pod))
      .then((list) => {
        if (disposed) return;
        setContainers(list);
        setContainer(list[0]?.name ?? "");
      })
      .catch((loadError) => {
        if (!disposed) setError(errorText(loadError));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [open, clusterId, namespace, pod]);

  const start = () => {
    if (!container) {
      toast.error("Choose a container");
      return;
    }
    openTerminal(clusterId, {
      type: "pod",
      clusterId,
      namespace,
      pod,
      container,
      ...(isAttach
        ? { mode: "attach" as const }
        : {
            // The field may carry arguments (`sh -c "…"`); argv is parsed when
            // the terminal starts so a pasted kubectl-style command works.
            shell: shell.trim() || DEFAULT_POD_COMMAND,
          }),
    });
    onClose();
  };

  // Kubectl equivalent for people who want to run one command locally and
  // capture its output. The context is pinned; the default shell probe is
  // omitted so the template ends at `--` and can be extended by hand.
  const context = cluster?.context ?? cluster?.name ?? clusterId;
  const customCommand = shell.trim() !== DEFAULT_POD_COMMAND ? shell.trim() : "";
  const kubectlCommand = isAttach
    ? [
        "kubectl",
        `--context=${shellArg(context)}`,
        "-n",
        shellArg(namespace),
        "attach",
        "-it",
        shellArg(pod),
        ...(container ? ["-c", shellArg(container)] : []),
      ].join(" ")
    : [
        "kubectl",
        `--context=${shellArg(context)}`,
        "-n",
        shellArg(namespace),
        "exec",
        shellArg(pod),
        ...(container ? ["-c", shellArg(container)] : []),
        "--",
        ...(customCommand ? [customCommand] : []),
      ].join(" ");

  const copyKubectl = async () => {
    try {
      copyText(kubectlCommand, "kubectl command copied");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not access the clipboard");
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={720}
      title={isAttach ? tr("Attach to pod") : tr("Exec into pod")}
      subtitle={`${namespace}/${pod}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button variant="secondary" disabled={loading || Boolean(error)} onClick={() => void copyKubectl()}>
            {copied ? <Check className="h-3.5 w-3.5 text-status-success" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? tr("Copied") : tr("Copy kubectl")}
          </Button>
          <Button variant="primary" disabled={loading || Boolean(error) || !container} onClick={start}>
            <SquareTerminal className="h-3.5 w-3.5" />
            {isAttach ? tr("Attach") : tr("Open terminal")}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="flex h-24 items-center justify-center">
          <Spinner label={tr("Reading containers…")} />
        </div>
      ) : error ? (
        <div className="rounded-md border border-status-error-border bg-status-error-bg p-2 text-[length:var(--type-meta)] text-status-error">
          {error}
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
            {tr("Container")}
            <select
              value={container}
              onChange={(event) => setContainer(event.target.value)}
              className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            >
              {containers.length === 0 ? <option value="">{tr("No containers")}</option> : null}
              {containers.map((entry) => (
                <option key={entry.name} value={entry.name}>
                  {entry.name}
                  {entry.init ? " (init)" : entry.ephemeral ? " (ephemeral)" : ""}
                  {entry.image ? ` — ${entry.image}` : ""}
                </option>
              ))}
            </select>
          </label>
          {isAttach ? (
            <p className="rounded-md border border-theme-border bg-theme-elevated px-2.5 py-2 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {tr("Attaches to the running process in the selected container; no new process is started. Use")} <span className="font-mono">{tr("Exec")}</span> {tr("if you need a shell.")}
            </p>
          ) : (
            <label className="block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
              {tr("Command")}
              <input
                value={shell}
                list="mlens-exec-shells"
                onChange={(event) => setShell(event.target.value)}
                spellCheck={false}
                className="mt-1 h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-sm text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                placeholder={DEFAULT_POD_COMMAND}
              />
              <datalist id="mlens-exec-shells">
                {SHELLS.map((entry) => (
                  <option key={entry} value={entry} />
                ))}
              </datalist>
              <span className="mt-1 block text-[length:var(--type-meta)] font-normal text-theme-text-tertiary">
                {tr("Arguments are supported, e.g. sh -c \"clear; (bash || ash || sh)\" or powershell for Windows pods.")}
              </span>
            </label>
          )}
          <p className="text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
            {isAttach
              ? tr("The attach stream runs through the Kubernetes WebSocket in the bottom dock — no kubectl, no local binary.")
              : tr("The command runs through the Kubernetes exec WebSocket in the bottom dock — no kubectl, no local binary.")}
          </p>
          <div className="overflow-hidden rounded-lg border border-theme-border bg-theme-elevated">
            <div className="border-b border-theme-border px-2.5 py-1.5 text-[length:var(--type-meta)] font-medium uppercase tracking-wider text-theme-text-tertiary">
              {tr("kubectl equivalent")}
            </div>
            <pre className="select-text overflow-x-auto whitespace-pre-wrap break-words px-2.5 py-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary">
              {kubectlCommand}
            </pre>
            <div className="border-t border-theme-border px-2.5 py-1.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
              {isAttach
                ? tr("Copies an attach command with --context pinned to this cluster.")
                : tr("Copies a command with --context pinned to this cluster. Paste it into an external terminal and append your command after --.")}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
