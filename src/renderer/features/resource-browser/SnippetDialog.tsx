import { useEffect, useMemo, useState } from "react";
import { stringify } from "yaml";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

type SnippetId = "Deployment" | "Service" | "Ingress" | "ConfigMap" | "Secret" | "CronJob" | "Namespace";

const SNIPPETS: Array<{ id: SnippetId; label: string; hint: string }> = [
  { id: "Deployment", label: "Deployment", hint: "ReplicaSet with one container" },
  { id: "Service", label: "Service", hint: "ClusterIP on port 80" },
  { id: "Ingress", label: "Ingress", hint: "HTTP rule to a Service" },
  { id: "ConfigMap", label: "ConfigMap", hint: "Plain key/value data" },
  { id: "Secret", label: "Secret", hint: "stringData, Opaque" },
  { id: "CronJob", label: "CronJob", hint: "Run a container on a schedule" },
  { id: "Namespace", label: "Namespace", hint: "Empty namespace" },
];

const NAME_RE = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;

function meta(name: string, namespace: string) {
  return {
    name,
    ...(namespace.trim() ? { namespace: namespace.trim() } : {}),
    labels: { app: name },
  };
}

function buildSnippet(
  id: SnippetId,
  name: string,
  namespace: string,
  image: string,
  port: string,
): string {
  const containerPort = Number(port) || 80;
  const podSpec = {
    containers: [
      {
        name,
        image,
        ports: [{ containerPort }],
        resources: {
          requests: { cpu: "50m", memory: "64Mi" },
          limits: { cpu: "250m", memory: "256Mi" },
        },
      },
    ],
  };
  const template = {
    metadata: { labels: { app: name } },
    spec: podSpec,
  };
  let document: Record<string, unknown>;
  switch (id) {
    case "Deployment":
      document = {
        apiVersion: "apps/v1",
        kind: "Deployment",
        metadata: meta(name, namespace),
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: name } },
          template,
        },
      };
      break;
    case "Service":
      document = {
        apiVersion: "v1",
        kind: "Service",
        metadata: meta(name, namespace),
        spec: {
          type: "ClusterIP",
          selector: { app: name },
          ports: [{ name: "http", port: containerPort, targetPort: containerPort, protocol: "TCP" }],
        },
      };
      break;
    case "Ingress":
      document = {
        apiVersion: "networking.k8s.io/v1",
        kind: "Ingress",
        metadata: meta(name, namespace),
        spec: {
          rules: [
            {
              host: `${name}.example.com`,
              http: {
                paths: [
                  {
                    path: "/",
                    pathType: "Prefix",
                    backend: { service: { name, port: { number: containerPort } } },
                  },
                ],
              },
            },
          ],
        },
      };
      break;
    case "ConfigMap":
      document = {
        apiVersion: "v1",
        kind: "ConfigMap",
        metadata: meta(name, namespace),
        data: { key: "value" },
      };
      break;
    case "Secret":
      document = {
        apiVersion: "v1",
        kind: "Secret",
        metadata: meta(name, namespace),
        type: "Opaque",
        stringData: { key: "value" },
      };
      break;
    case "CronJob":
      document = {
        apiVersion: "batch/v1",
        kind: "CronJob",
        metadata: meta(name, namespace),
        spec: {
          schedule: "*/5 * * * *",
          concurrencyPolicy: "Forbid",
          jobTemplate: { spec: { template: { ...template, spec: { ...podSpec, restartPolicy: "OnFailure" } } } },
        },
      };
      break;
    case "Namespace":
      document = {
        apiVersion: "v1",
        kind: "Namespace",
        metadata: { name, labels: { app: name } },
      };
      break;
  }
  return stringify(document, { lineWidth: 0 });
}

/**
 * Small manifest library for the Create menu. The preview is the exact payload
 * handed to the YAML editor, so the user can adjust it there before applying.
 */
export function SnippetDialog({
  open,
  onClose,
  defaultNamespace,
  onOpenYaml,
}: {
  open: boolean;
  onClose: () => void;
  defaultNamespace: string;
  onOpenYaml: (yaml: string) => void;
}) {
  const [selected, setSelected] = useState<SnippetId>("Deployment");
  const [name, setName] = useState("example");
  const [namespace, setNamespace] = useState(defaultNamespace);
  const [image, setImage] = useState("nginx:1.27");
  const [port, setPort] = useState("80");

  useEffect(() => {
    if (!open) return;
    setName("example");
    setNamespace(defaultNamespace);
    setImage("nginx:1.27");
    setPort("80");
  }, [defaultNamespace, open]);

  const usesNamespace = selected !== "Namespace";
  const usesImage = selected === "Deployment" || selected === "CronJob";
  const usesPort = selected === "Deployment" || selected === "Service" || selected === "Ingress";
  const validName = NAME_RE.test(name.trim());
  const validNamespace = !usesNamespace || !namespace.trim() || NAME_RE.test(namespace.trim());
  const yaml = useMemo(
    () => buildSnippet(selected, name.trim() || "example", namespace, image.trim() || "nginx:1.27", port),
    [image, name, namespace, port, selected],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr("Create from snippet")}
      subtitle={tr("Pick a template, adjust the basics, then open it in the YAML editor.")}
      width={760}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!validName || !validNamespace}
            onClick={() => {
              onOpenYaml(yaml);
              onClose();
            }}
          >
            Open in YAML editor
          </Button>
        </>
      }
    >
      <div className="grid min-h-0 grid-cols-[180px_minmax(0,1fr)] gap-4">
        <div className="space-y-1">
          {SNIPPETS.map((snippet) => (
            <button
              key={snippet.id}
              type="button"
              className={cn(
                "w-full rounded-md px-2.5 py-1.5 text-left transition-colors",
                selected === snippet.id
                  ? "bg-skyhook-500/15 text-accent-text"
                  : "text-theme-text-secondary hover:bg-theme-hover hover:text-theme-text-primary",
              )}
              onClick={() => setSelected(snippet.id)}
            >
              <div className="text-[length:var(--type-body)] font-medium">{snippet.label}</div>
              <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">{snippet.hint}</div>
            </button>
          ))}
        </div>

        <div className="min-w-0 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                {tr("Name")}
              </span>
              <input
                value={name}
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
                className={cn(
                  "h-8 w-full rounded-md border bg-theme-base px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:border-skyhook-500",
                  validName ? "border-theme-border" : "border-status-error-border",
                )}
              />
            </label>
            {usesNamespace ? (
              <label className="block">
                <span className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                  {tr("Namespace")}
                </span>
                <input
                  value={namespace}
                  spellCheck={false}
                  onChange={(event) => setNamespace(event.target.value)}
                  className={cn(
                    "h-8 w-full rounded-md border bg-theme-base px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:border-skyhook-500",
                    validNamespace ? "border-theme-border" : "border-status-error-border",
                  )}
                />
              </label>
            ) : null}
            {usesImage ? (
              <label className="block">
                <span className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                  {tr("Image")}
                </span>
                <input
                  value={image}
                  spellCheck={false}
                  onChange={(event) => setImage(event.target.value)}
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-base px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:border-skyhook-500"
                />
              </label>
            ) : null}
            {usesPort ? (
              <label className="block">
                <span className="mb-1 block text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                  {tr("Port")}
                </span>
                <input
                  value={port}
                  inputMode="numeric"
                  onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, ""))}
                  className="h-8 w-full rounded-md border border-theme-border bg-theme-base px-2 font-mono text-[length:var(--type-meta)] text-theme-text-primary focus:outline-none focus:border-skyhook-500"
                />
              </label>
            ) : null}
          </div>

          <div>
            <div className="mb-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
              {tr("Preview")}
            </div>
            <pre className="max-h-64 overflow-auto rounded-md border border-theme-border bg-theme-base p-2 font-mono text-[length:var(--type-meta)] leading-relaxed text-theme-text-primary">
              {yaml}
            </pre>
          </div>
        </div>
      </div>
    </Modal>
  );
}
