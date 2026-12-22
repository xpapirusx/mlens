import { useEffect, useState } from "react";
import { Globe2 } from "lucide-react";
import type { ClusterProxySettings, ClusterSummary, ProxyMode } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { Field, Select, Switch, TextInput } from "../../design-system/components/Form";
import { useCatalogStore } from "../../stores/catalog-store";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

type ModeChoice = "inherit" | ProxyMode;

/**
 * Per-cluster proxy override. Fields left empty inherit the global Settings →
 * Proxy values; "Direct" disables a global proxy for this one cluster.
 */
export function ClusterProxyDialog({
  cluster,
  open,
  onClose,
}: {
  cluster: ClusterSummary | null;
  open: boolean;
  onClose: () => void;
}) {
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const current = cluster ? settings?.clusterProxies?.[cluster.id] : undefined;
  const [mode, setMode] = useState<ModeChoice>("inherit");
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [allowUntrusted, setAllowUntrusted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMode(current?.mode ?? "inherit");
    setUrl(current?.url ?? "");
    setUsername(current?.username ?? "");
    setPassword(current?.password ?? "");
    setAllowUntrusted(current?.allowUntrustedCAs ?? false);
  }, [open, cluster?.id, current?.mode, current?.url, current?.username, current?.password, current?.allowUntrustedCAs]);

  if (!cluster) return null;

  const save = async () => {
    const proxies = { ...(settings?.clusterProxies ?? {}) };
    if (mode === "inherit") {
      delete proxies[cluster.id];
    } else {
      const value: ClusterProxySettings = { mode };
      if (url.trim()) value.url = url.trim();
      if (username.trim()) value.username = username.trim();
      if (password) value.password = password;
      if (allowUntrusted) value.allowUntrustedCAs = true;
      proxies[cluster.id] = value;
    }
    try {
      await updateSettings({ clusterProxies: proxies });
      toast.success(
        mode === "inherit" ? "Using global proxy settings" : "Cluster proxy saved",
        "Reconnect the cluster to apply the new connection settings.",
      );
      onClose();
    } catch (error) {
      toast.error("Could not save cluster proxy", error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={620}
      title={`Proxy · ${cluster.name}`}
      subtitle={tr("Per-cluster override of Settings → Proxy")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-1">
        <Field
          label="Mode"
          hint="Inherit uses the global proxy; Direct disables it for this cluster; Manual uses the URL below."
        >
          <Select value={mode} onChange={(event) => setMode(event.target.value as ModeChoice)}>
            <option value="inherit">Inherit global</option>
            <option value="none">Direct</option>
            <option value="manual">Manual</option>
            <option value="system">System</option>
          </Select>
        </Field>
        {mode === "manual" ? (
          <Field label="Proxy URL" hint="http://, https:// or socks5://. Credentials may be included.">
            <TextInput
              value={url}
              placeholder={tr("http://proxy.example:3128")}
              spellCheck={false}
              onChange={(event) => setUrl(event.target.value)}
              className="w-80 font-mono"
            />
          </Field>
        ) : null}
        {mode === "manual" || mode === "system" ? (
          <>
            <Field label="Username" hint="Proxy Basic authentication; empty inherits nothing.">
              <TextInput
                value={username}
                autoComplete="off"
                onChange={(event) => setUsername(event.target.value)}
                className="w-56"
              />
            </Field>
            <Field label="Password">
              <TextInput
                type="password"
                value={password}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)}
                className="w-56"
              />
            </Field>
          </>
        ) : null}
        {mode !== "inherit" ? (
          <Field
            label="Allow untrusted certificates"
            hint="Skip TLS verification for this cluster's API server."
          >
            <Switch checked={allowUntrusted} onChange={setAllowUntrusted} />
          </Field>
        ) : null}
        <div className="flex items-start gap-2 px-4 py-3 text-[length:var(--type-meta)] text-theme-text-tertiary">
          <Globe2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Proxy credentials are stored in settings.json (mode 0600). Reconnect the cluster after
          saving so the new agent is used for REST, logs, exec and port-forwarding.
        </div>
      </div>
    </Modal>
  );
}
