import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FileCode, Plus, Trash2 } from "lucide-react";
import { stringify } from "yaml";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { InlineError } from "../../design-system/components/EmptyState";
import { api, call, errorText } from "../../lib/api";
import { toast } from "../../design-system/components/Toast";
import { tr } from "../../lib/i18n";

type CreateKindId =
  | "Deployment"
  | "Service"
  | "ConfigMap"
  | "Secret"
  | "Job"
  | "CronJob"
  | "PersistentVolumeClaim"
  | "Namespace";

interface KindDef {
  id: CreateKindId;
  label: string;
  apiVersion: string;
  namespaced: boolean;
}

const KINDS: KindDef[] = [
  { id: "Deployment", label: "Deployment", apiVersion: "apps/v1", namespaced: true },
  { id: "Service", label: "Service", apiVersion: "v1", namespaced: true },
  { id: "ConfigMap", label: "ConfigMap", apiVersion: "v1", namespaced: true },
  { id: "Secret", label: "Secret", apiVersion: "v1", namespaced: true },
  { id: "Job", label: "Job", apiVersion: "batch/v1", namespaced: true },
  { id: "CronJob", label: "CronJob", apiVersion: "batch/v1", namespaced: true },
  { id: "PersistentVolumeClaim", label: "PersistentVolumeClaim", apiVersion: "v1", namespaced: true },
  { id: "Namespace", label: "Namespace", apiVersion: "v1", namespaced: false },
];

const KIND_BY_ID = new Map(KINDS.map((kind) => [kind.id, kind]));
const KIND_BY_RESOURCE: Record<string, CreateKindId> = {
  Deployment: "Deployment",
  Service: "Service",
  ConfigMap: "ConfigMap",
  Secret: "Secret",
  Job: "Job",
  CronJob: "CronJob",
  PersistentVolumeClaim: "PersistentVolumeClaim",
  Namespace: "Namespace",
};

interface Row {
  key: string;
  value: string;
}

interface PortRow {
  name: string;
  port: string;
  targetPort: string;
  protocol: string;
}

const DNS_NAME = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const NAMESPACE_NAME = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function kvObject(rows: Row[]): Record<string, string> {
  return Object.fromEntries(
    rows
      .map((row) => [row.key.trim(), row.value] as const)
      .filter(([key]) => key.length > 0),
  );
}

function validPort(value: string): boolean {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port <= 65535;
}

function labelsFrom(rows: Row[]): Record<string, string> | undefined {
  const labels = kvObject(rows);
  return Object.keys(labels).length > 0 ? labels : undefined;
}

const SECRET_KEYS: Record<string, string[]> = {
  Opaque: [],
  "kubernetes.io/tls": ["tls.crt", "tls.key"],
  "kubernetes.io/basic-auth": ["username", "password"],
  "kubernetes.io/ssh-auth": ["ssh-privatekey"],
  "kubernetes.io/dockerconfigjson": [".dockerconfigjson"],
};

/**
 * Guided create for the common kinds (Headlamp-style forms without its MUI
 * stack). Everything is rendered into an ordinary manifest and sent through the
 * same create-only apply path as the YAML dock, so the API server remains the
 * validator and no new mutation contract is introduced.
 */
export function GuidedCreateDialog({
  open,
  onClose,
  clusterId,
  defaultNamespace,
  initialKind,
  onOpenYaml,
}: {
  open: boolean;
  onClose: () => void;
  clusterId: string;
  defaultNamespace: string;
  initialKind?: string;
  onOpenYaml: (yaml: string) => void;
}) {
  const [kindId, setKindId] = useState<CreateKindId>("Deployment");
  const [name, setName] = useState("");
  const [namespace, setNamespace] = useState(defaultNamespace || "default");
  const [labels, setLabels] = useState<Row[]>([{ key: "", value: "" }]);
  const [data, setData] = useState<Row[]>([{ key: "", value: "" }]);
  const [secretType, setSecretType] = useState("Opaque");
  const [serviceType, setServiceType] = useState("ClusterIP");
  const [selector, setSelector] = useState<Row[]>([{ key: "app", value: "" }]);
  const [ports, setPorts] = useState<PortRow[]>([{ name: "http", port: "80", targetPort: "80", protocol: "TCP" }]);
  const [image, setImage] = useState("");
  const [replicas, setReplicas] = useState("1");
  const [containerPort, setContainerPort] = useState("80");
  const [command, setCommand] = useState("");
  const [schedule, setSchedule] = useState("*/5 * * * *");
  const [concurrencyPolicy, setConcurrencyPolicy] = useState("Allow");
  const [suspend, setSuspend] = useState(false);
  const [restartPolicy, setRestartPolicy] = useState("Never");
  const [backoffLimit, setBackoffLimit] = useState("3");
  const [storageClass, setStorageClass] = useState("");
  const [size, setSize] = useState("1Gi");
  const [accessMode, setAccessMode] = useState("ReadWriteOnce");
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const target = initialKind ? KIND_BY_RESOURCE[initialKind] : undefined;
    setKindId(target ?? "Deployment");
    setName("");
    setNamespace(defaultNamespace || "default");
    setLabels([{ key: "", value: "" }]);
    setData([{ key: "", value: "" }]);
    setSecretType("Opaque");
    setServiceType("ClusterIP");
    setSelector([{ key: "app", value: "" }]);
    setPorts([{ name: "http", port: "80", targetPort: "80", protocol: "TCP" }]);
    setImage("");
    setReplicas("1");
    setContainerPort("80");
    setCommand("");
    setSchedule("*/5 * * * *");
    setConcurrencyPolicy("Allow");
    setSuspend(false);
    setRestartPolicy("Never");
    setBackoffLimit("3");
    setStorageClass("");
    setSize("1Gi");
    setAccessMode("ReadWriteOnce");
    setPreview(false);
    setError(null);
    setBusy(false);
  }, [open, defaultNamespace, initialKind]);

  const kind = KIND_BY_ID.get(kindId)!;
  const isWorkload = kindId === "Deployment" || kindId === "Job" || kindId === "CronJob";

  const issues = useMemo(() => {
    const result: string[] = [];
    if (!name.trim()) result.push("Name is required");
    else if (name.length > 253 || !DNS_NAME.test(name.trim())) {
      result.push("Name must be a lowercase DNS name (letters, digits, - and .)");
    }
    if (kind.namespaced) {
      if (!namespace.trim()) result.push("Namespace is required");
      else if (!NAMESPACE_NAME.test(namespace.trim()) || namespace.length > 63) {
        result.push("Namespace must be a lowercase DNS label");
      }
    }
    if (isWorkload && !image.trim()) result.push("Container image is required");
    if (kindId === "Deployment" && containerPort && !validPort(containerPort)) {
      result.push("Container port must be 1–65535");
    }
    if (kindId === "Service" && !ports.some((port) => validPort(port.port))) {
      result.push("A valid service port is required");
    }
    if (kindId === "Service") {
      for (const [index, port] of ports.entries()) {
        if (port.port && !validPort(port.port)) result.push(`Port ${index + 1} must be 1–65535`);
      }
    }
    if (kindId === "CronJob" && !schedule.trim()) result.push("Schedule is required");
    if (kindId === "PersistentVolumeClaim" && !size.trim()) result.push("Storage size is required");
    return result;
  }, [name, namespace, kind.namespaced, isWorkload, image, kindId, containerPort, ports, schedule, size]);

  const manifest = useMemo(() => {
    const base: Record<string, unknown> = {
      apiVersion: kind.apiVersion,
      kind: kind.id,
      metadata: {
        name: name.trim(),
        ...(kind.namespaced ? { namespace: namespace.trim() } : {}),
        ...(labelsFrom(labels) ? { labels: labelsFrom(labels) } : {}),
      },
    };
    const workloadLabels = { app: name.trim(), ...(labelsFrom(labels) ?? {}) };
    const container = {
      name: name.trim() || "app",
      image: image.trim(),
      ...(Number(containerPort) > 0 ? { ports: [{ containerPort: Number(containerPort) }] } : {}),
      ...(command.trim() ? { command: ["sh", "-c", command.trim()] } : {}),
    };
    const podSpec = {
      containers: [container],
      ...(kindId === "Job" || kindId === "CronJob" ? { restartPolicy } : {}),
    };
    const template = {
      metadata: kindId === "Namespace" ? undefined : { labels: workloadLabels },
      spec: podSpec,
    };

    switch (kind.id) {
      case "Namespace":
        return base;
      case "ConfigMap":
        return { ...base, data: kvObject(data) };
      case "Secret":
        return {
          ...base,
          type: secretType,
          ...(Object.keys(kvObject(data)).length > 0 ? { stringData: kvObject(data) } : {}),
        };
      case "Service": {
        const serviceSelector = Object.fromEntries(
          selector
            .map((row) => [row.key.trim(), row.value.trim() || name.trim()] as const)
            .filter(([key]) => key.length > 0),
        );
        return {
          ...base,
          spec: {
            type: serviceType,
            ...(Object.keys(serviceSelector).length > 0 ? { selector: serviceSelector } : {}),
            ports: ports
              .filter((port) => validPort(port.port))
              .map((port) => ({
                ...(port.name.trim() ? { name: port.name.trim() } : {}),
                port: Number(port.port),
                ...(port.targetPort.trim()
                  ? {
                      targetPort: /^\d+$/.test(port.targetPort.trim())
                        ? Number(port.targetPort)
                        : port.targetPort.trim(),
                    }
                  : {}),
                protocol: port.protocol,
              })),
          },
        };
      }
      case "Deployment":
        return {
          ...base,
          spec: {
            replicas: Math.max(0, Number(replicas) || 1),
            selector: { matchLabels: { app: name.trim() } },
            template,
          },
        };
      case "Job":
        return {
          ...base,
          spec: {
            backoffLimit: Math.max(0, Number(backoffLimit) || 0),
            template,
          },
        };
      case "CronJob":
        return {
          ...base,
          spec: {
            schedule: schedule.trim(),
            concurrencyPolicy,
            suspend,
            jobTemplate: {
              spec: {
                backoffLimit: Math.max(0, Number(backoffLimit) || 0),
                template,
              },
            },
          },
        };
      case "PersistentVolumeClaim":
        return {
          ...base,
          spec: {
            accessModes: [accessMode],
            ...(storageClass.trim() ? { storageClassName: storageClass.trim() } : {}),
            resources: { requests: { storage: size.trim() } },
          },
        };
      default:
        return base;
    }
  }, [
    kind,
    name,
    namespace,
    labels,
    data,
    secretType,
    serviceType,
    selector,
    ports,
    image,
    replicas,
    containerPort,
    command,
    schedule,
    concurrencyPolicy,
    suspend,
    restartPolicy,
    backoffLimit,
    storageClass,
    size,
    accessMode,
  ]);

  const yaml = useMemo(() => stringify(manifest, { lineWidth: 0 }), [manifest]);
  const canCreate = issues.length === 0 && !busy;

  const create = async () => {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    try {
      const results = await call(api.resources.apply({ clusterId, yaml, createOnly: true }));
      toast.success(
        "Created",
        results.map((entry) => `${entry.kind}/${entry.name}`).join(", ") || "Resource created",
      );
      window.dispatchEvent(new CustomEvent("mlens:resources-applied"));
      onClose();
    } catch (createError) {
      setError(errorText(createError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={700}
      title={tr("Create resource")}
      subtitle={tr("Guided form · creates only; the YAML editor stays available for anything not covered here.")}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenYaml(yaml)}>
            <FileCode className="h-3.5 w-3.5" />
            YAML editor
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!canCreate} onClick={() => void create()}>
            {busy ? "Creating…" : "Create"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind">
            <select
              value={kindId}
              onChange={(event) => setKindId(event.target.value as CreateKindId)}
              className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-[length:var(--type-chrome)] text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            >
              {KINDS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name" hint="Lowercase DNS name; the server validates the final object.">
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              spellCheck={false}
              placeholder={tr("my-resource")}
              className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            />
          </Field>
        </div>

        {kind.namespaced ? (
          <Field label="Namespace">
            <input
              value={namespace}
              onChange={(event) => setNamespace(event.target.value)}
              spellCheck={false}
              placeholder={tr("default")}
              className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
            />
          </Field>
        ) : null}

        {kindId === "ConfigMap" ? (
          <KeyValueEditor label="Data" rows={data} onChange={setData} addLabel="Add key" />
        ) : null}

        {kindId === "Secret" ? (
          <>
            <Field label="Type" hint="Values are written as stringData; no base64 step.">
              <select
                value={secretType}
                onChange={(event) => {
                  const next = event.target.value;
                  setSecretType(next);
                  if (data.every((row) => !row.key && !row.value)) {
                    setData(
                      (SECRET_KEYS[next] ?? []).map((key) => ({ key, value: "" })),
                    );
                  }
                }}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              >
                {Object.keys(SECRET_KEYS).map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </Field>
            <KeyValueEditor label="Data" rows={data} onChange={setData} addLabel="Add key" />
          </>
        ) : null}

        {kindId === "Service" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">
                <select
                  value={serviceType}
                  onChange={(event) => setServiceType(event.target.value)}
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                >
                  <option value="ClusterIP">{tr("ClusterIP")}</option>
                  <option value="NodePort">{tr("NodePort")}</option>
                  <option value="LoadBalancer">{tr("LoadBalancer")}</option>
                </select>
              </Field>
            </div>
            <KeyValueEditor
              label="Selector"
              hint="An empty value falls back to the resource name."
              rows={selector}
              onChange={setSelector}
              addLabel="Add selector"
            />
            <PortsEditor rows={ports} onChange={setPorts} />
          </>
        ) : null}

        {isWorkload ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Container image" hint="For example nginx:1.27 or registry/app:tag.">
              <input
                value={image}
                onChange={(event) => setImage(event.target.value)}
                spellCheck={false}
                placeholder={tr("nginx:1.27")}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
            <Field label="Container command" hint="Optional; runs as sh -c <command>.">
              <input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                spellCheck={false}
                placeholder={tr("/docker-entrypoint.sh nginx -g 'daemon off;'")}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
          </div>
        ) : null}

        {kindId === "Deployment" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Replicas">
              <input
                type="number"
                min={0}
                value={replicas}
                onChange={(event) => setReplicas(event.target.value)}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
            <Field label="Container port" hint="Optional; 1–65535.">
              <input
                type="number"
                min={1}
                max={65535}
                value={containerPort}
                onChange={(event) => setContainerPort(event.target.value)}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
          </div>
        ) : null}

        {kindId === "Job" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Restart policy">
              <select
                value={restartPolicy}
                onChange={(event) => setRestartPolicy(event.target.value)}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              >
                <option value="Never">{tr("Never")}</option>
                <option value="OnFailure">{tr("OnFailure")}</option>
              </select>
            </Field>
            <Field label="Backoff limit">
              <input
                type="number"
                min={0}
                value={backoffLimit}
                onChange={(event) => setBackoffLimit(event.target.value)}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
          </div>
        ) : null}

        {kindId === "CronJob" ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Schedule" hint="Cron or @hourly/@daily.">
                <input
                  value={schedule}
                  onChange={(event) => setSchedule(event.target.value)}
                  spellCheck={false}
                  placeholder="*/5 * * * *"
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                />
              </Field>
              <Field label="Concurrency">
                <select
                  value={concurrencyPolicy}
                  onChange={(event) => setConcurrencyPolicy(event.target.value)}
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                >
                  <option value="Allow">{tr("Allow")}</option>
                  <option value="Forbid">{tr("Forbid")}</option>
                  <option value="Replace">{tr("Replace")}</option>
                </select>
              </Field>
              <Field label="Backoff limit">
                <input
                  type="number"
                  min={0}
                  value={backoffLimit}
                  onChange={(event) => setBackoffLimit(event.target.value)}
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
                />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary">
              <input
                type="checkbox"
                checked={suspend}
                onChange={(event) => setSuspend(event.target.checked)}
                className="h-3.5 w-3.5 rounded border-theme-border accent-skyhook-500"
              />
              {tr("Suspend this CronJob after creation")}
            </label>
          </>
        ) : null}

        {kindId === "PersistentVolumeClaim" ? (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Size" hint="Kubernetes quantity, e.g. 1Gi.">
              <input
                value={size}
                onChange={(event) => setSize(event.target.value)}
                spellCheck={false}
                placeholder={tr("1Gi")}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
            <Field label="Access mode">
              <select
                value={accessMode}
                onChange={(event) => setAccessMode(event.target.value)}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 text-xs text-theme-text-primary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              >
                <option value="ReadWriteOnce">{tr("ReadWriteOnce")}</option>
                <option value="ReadOnlyMany">{tr("ReadOnlyMany")}</option>
                <option value="ReadWriteMany">{tr("ReadWriteMany")}</option>
                <option value="ReadWriteOncePod">{tr("ReadWriteOncePod")}</option>
              </select>
            </Field>
            <Field label="Storage class" hint="Empty uses the cluster default.">
              <input
                value={storageClass}
                onChange={(event) => setStorageClass(event.target.value)}
                spellCheck={false}
                placeholder={tr("standard")}
                className="h-8 w-full rounded-md border border-theme-border bg-theme-elevated px-2 font-mono text-xs text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-2 focus:ring-skyhook-500/60"
              />
            </Field>
          </div>
        ) : null}

        <KeyValueEditor label="Labels" rows={labels} onChange={setLabels} addLabel="Add label" />

        {issues.length > 0 ? (
          <ul className="space-y-0.5 rounded-md border border-theme-border bg-theme-elevated/50 px-2.5 py-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        ) : null}

        <div>
          <button
            type="button"
            onClick={() => setPreview((value) => !value)}
            className="text-[length:var(--type-meta)] font-medium uppercase tracking-wide text-theme-text-tertiary hover:text-theme-text-primary"
          >
            {preview ? "Hide" : "Show"} {tr("YAML")}
          </button>
          {preview ? (
            <pre className="mt-1 max-h-56 overflow-auto rounded-md border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)] leading-relaxed text-theme-text-secondary">
              {yaml}
            </pre>
          ) : null}
        </div>

        {error ? <InlineError title={tr("Create failed")} message={error} /> : null}
      </div>
    </Modal>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-[length:var(--type-meta)] font-medium text-theme-text-secondary">
      {label}
      <div className="mt-1">{children}</div>
      {hint ? (
        <span className="mt-0.5 block text-[length:var(--type-meta)] font-normal text-theme-text-tertiary">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

function KeyValueEditor({
  label,
  hint,
  rows,
  onChange,
  addLabel,
}: {
  label: string;
  hint?: string;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  addLabel: string;
}) {
  const update = (index: number, patch: Partial<Row>) => {
    onChange(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">{label}</span>
        <button
          type="button"
          onClick={() => onChange([...rows, { key: "", value: "" }])}
          className="flex items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
        >
          <Plus className="h-3 w-3" />
          {addLabel}
        </button>
      </div>
      {hint ? (
        <span className="mt-0.5 block text-[length:var(--type-meta)] text-theme-text-tertiary">{hint}</span>
      ) : null}
      <div className="mt-1 space-y-1.5">
        {rows.map((row, index) => (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_24px] items-center gap-1.5">
            <input
              value={row.key}
              onChange={(event) => update(index, { key: event.target.value })}
              placeholder={tr("key")}
              spellCheck={false}
              className="h-7 min-w-0 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            />
            <input
              value={row.value}
              onChange={(event) => update(index, { value: event.target.value })}
              placeholder={tr("value")}
              spellCheck={false}
              className="h-7 min-w-0 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            />
            <button
              type="button"
              aria-label={`Remove ${label} entry`}
              onClick={() => onChange(rows.filter((_, position) => position !== index))}
              className="flex h-7 w-6 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function PortsEditor({ rows, onChange }: { rows: PortRow[]; onChange: (rows: PortRow[]) => void }) {
  const update = (index: number, patch: Partial<PortRow>) => {
    onChange(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[length:var(--type-meta)] font-medium text-theme-text-secondary">{tr("Ports")}</span>
        <button
          type="button"
          onClick={() =>
            onChange([...rows, { name: "", port: "80", targetPort: "80", protocol: "TCP" }])
          }
          className="flex items-center gap-1 text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
        >
          <Plus className="h-3 w-3" />
          {tr("Add port")}
        </button>
      </div>
      <div className="mt-1 space-y-1.5">
        {rows.map((row, index) => (
          <div
            key={index}
            className="grid grid-cols-[minmax(0,1fr)_80px_90px_80px_24px] items-center gap-1.5"
          >
            <input
              value={row.name}
              onChange={(event) => update(index, { name: event.target.value })}
              placeholder={tr("name")}
              spellCheck={false}
              className="h-7 min-w-0 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            />
            <input
              type="number"
              min={1}
              max={65535}
              value={row.port}
              onChange={(event) => update(index, { port: event.target.value })}
              placeholder={tr("port")}
              className="h-7 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            />
            <input
              value={row.targetPort}
              onChange={(event) => update(index, { targetPort: event.target.value })}
              placeholder={tr("target")}
              spellCheck={false}
              className="h-7 rounded border border-theme-border bg-theme-elevated px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary placeholder:text-theme-text-tertiary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            />
            <select
              value={row.protocol}
              onChange={(event) => update(index, { protocol: event.target.value })}
              className="h-7 rounded border border-theme-border bg-theme-elevated px-1 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:ring-1 focus:ring-skyhook-500/60"
            >
              <option value="TCP">{tr("TCP")}</option>
              <option value="UDP">{tr("UDP")}</option>
            </select>
            <button
              type="button"
              aria-label={tr("Remove port")}
              onClick={() => onChange(rows.filter((_, position) => position !== index))}
              className="flex h-7 w-6 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-status-error"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
