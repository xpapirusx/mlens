import { useEffect, useState } from "react";
import { FileArchive, LoaderCircle, Package, Upload } from "lucide-react";
import type { HelmCliInfo } from "@shared/types";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { Field, Switch, TextInput } from "../../design-system/components/Form";
import { api, call, errorText } from "../../lib/api";
import { useCatalogStore } from "../../stores/catalog-store";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

/**
 * Upgrade/reinstall from a local chart archive. Helm's own template engine
 * renders the chart; the dialog only collects the archive, values and the
 * server-side flag and shows the CLI output.
 */
export function HelmUpgradeDialog({
  open,
  onClose,
  clusterId,
  namespace,
  name,
  values,
  onUpgraded,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  namespace: string;
  name: string;
  /** Stored values of the current release, used as the starting point. */
  values: string;
  onUpgraded?: () => void;
}) {
  const settings = useCatalogStore((state) => state.settings);
  const [chartPath, setChartPath] = useState("");
  const [draft, setDraft] = useState("");
  const [serverSide, setServerSide] = useState(settings?.helmServerSide ?? false);
  const [cli, setCli] = useState<HelmCliInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setChartPath("");
    setDraft(values);
    setServerSide(settings?.helmServerSide ?? false);
    setOutput("");
    setError(null);
  }, [open, values, settings?.helmServerSide]);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    setChecking(true);
    call(api.helm.cli())
      .then((info) => {
        if (!disposed) setCli(info);
      })
      .catch((reason: unknown) => {
        if (!disposed) setCli({ available: false, error: errorText(reason) });
      })
      .finally(() => {
        if (!disposed) setChecking(false);
      });
    return () => {
      disposed = true;
    };
  }, [open]);

  const pickChart = async () => {
    try {
      const picked = await api.helm.pickChart();
      if (picked) setChartPath(picked);
    } catch (reason) {
      toast.error("Could not choose a chart", errorText(reason));
    }
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    setOutput("");
    try {
      const result = await call(
        api.helm.upgrade({
          clusterId,
          namespace,
          name,
          chartPath,
          values: draft,
          serverSide,
        }),
      );
      setOutput(result.output);
      if (!result.ok) {
        setError("Helm rejected the upgrade — see its output below.");
        return;
      }
      toast.success("Chart upgraded", `${namespace}/${name}`);
      onUpgraded?.();
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const canRun = Boolean(chartPath.trim()) && cli?.available === true && !busy;

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={780}
      title={`Upgrade / reinstall · ${name}`}
      subtitle={`${namespace} · helm upgrade --install`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void run()} disabled={!canRun}>
            {busy ? (
              <>
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                Running…
              </>
            ) : (
              "Upgrade release"
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-1">
        {checking ? (
          <div className="px-4 py-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Looking for the Helm CLI…")}
          </div>
        ) : cli && !cli.available ? (
          <div className="mx-4 my-2 rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-meta)] text-status-warning">
            {tr("Helm CLI not found")}{cli.error ? `: ${cli.error}` : "."} {tr("Set its path in Settings → Helm.")}
          </div>
        ) : (
          <div className="px-4 pt-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Using")} {cli?.version || "Helm"} {tr("at")} {cli?.path || "helm"}.
          </div>
        )}

        <Field
          label="Chart archive"
          hint="A .tgz/.tar.gz chart. The same chart can be reinstalled; --install creates the release if it is missing."
        >
          <div className="flex items-center gap-2">
            <TextInput
              value={chartPath}
              placeholder={tr("/path/to/chart-1.2.3.tgz")}
              spellCheck={false}
              onChange={(event) => setChartPath(event.target.value)}
              className="w-96 font-mono"
            />
            <Button size="sm" variant="secondary" onClick={() => void pickChart()}>
              <Upload className="h-3.5 w-3.5" />
              {tr("Choose…")}
            </Button>
          </div>
        </Field>

        <Field
          label="Server-side apply"
          hint="Pass Helm's --server-side. The default comes from Settings → Helm."
        >
          <Switch checked={serverSide} onChange={setServerSide} />
        </Field>

        <div className="px-4 py-1">
          <label className="mb-1 block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
            {tr("Values (YAML)")}
          </label>
          <textarea
            value={draft}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            rows={14}
            className="w-full rounded-lg border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
          />
          <p className="mt-1 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {tr("Prefilled with the current release values. Empty means")} <span className="font-mono">{tr("--reuse-values")}</span>.
          </p>
        </div>

        {error ? (
          <div className="mx-4 my-2 rounded-lg border border-status-error-border bg-status-error-bg px-3 py-2 text-[length:var(--type-meta)] text-status-error">
            {error}
          </div>
        ) : null}
        {output ? (
          <pre className="mx-4 mb-3 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)] leading-4 text-theme-text-secondary">
            {output}
          </pre>
        ) : null}
        <div className="flex items-center gap-2 px-4 pb-3 text-[length:var(--type-meta)] text-theme-text-disabled">
          <Package className="h-3 w-3" />
          {tr("The release history is updated by Helm in the cluster; reopen the release to see the new revision.")}
          <FileArchive className="ml-auto h-3 w-3" />
        </div>
      </div>
    </Modal>
  );
}
