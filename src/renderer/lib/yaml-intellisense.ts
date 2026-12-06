import type * as Monaco from "monaco-editor";

type MonacoLike = Pick<typeof Monaco, "languages">;

/**
 * A pragmatic YAML completion provider. Monaco's stock YAML mode is token
 * based (no language server), so this adds the fields that matter in a
 * Kubernetes manifest plus the keys the current document already uses at the
 * same path. It is not a full OpenAPI/CRD schema service yet.
 */
const KEY_SCHEMA: Record<string, string[]> = {
  "": [
    "apiVersion",
    "kind",
    "metadata",
    "spec",
    "status",
    "data",
    "binaryData",
    "stringData",
    "type",
    "rules",
    "subjects",
    "roleRef",
  ],
  metadata: [
    "name",
    "generateName",
    "namespace",
    "labels",
    "annotations",
    "ownerReferences",
    "finalizers",
    "creationTimestamp",
  ],
  "metadata.labels": [],
  "metadata.annotations": [],
  spec: [
    "replicas",
    "selector",
    "template",
    "containers",
    "initContainers",
    "volumes",
    "serviceName",
    "ports",
    "type",
    "clusterIP",
    "externalIPs",
    "loadBalancerIP",
    "sessionAffinity",
    "ingressClassName",
    "rules",
    "tls",
    "defaultBackend",
    "schedule",
    "jobTemplate",
    "suspend",
    "concurrencyPolicy",
    "backoffLimit",
    "completions",
    "parallelism",
    "completionMode",
    "nodeSelector",
    "tolerations",
    "affinity",
    "securityContext",
    "serviceAccountName",
    "restartPolicy",
    "dnsPolicy",
    "hostNetwork",
    "strategy",
    "minReadySeconds",
    "revisionHistoryLimit",
    "storageClassName",
    "accessModes",
    "resources",
    "volumeName",
    "claimRef",
    "provisioner",
    "parameters",
    "reclaimPolicy",
    "volumeBindingMode",
    "allowVolumeExpansion",
    "scaleTargetRef",
    "minReplicas",
    "maxReplicas",
    "metrics",
    "behavior",
  ],
  "spec.selector": ["matchLabels", "matchExpressions"],
  "spec.template": ["metadata", "spec"],
  "spec.template.spec": [
    "containers",
    "initContainers",
    "volumes",
    "serviceAccountName",
    "nodeSelector",
    "tolerations",
    "affinity",
    "securityContext",
    "restartPolicy",
    "dnsPolicy",
    "hostNetwork",
    "terminationGracePeriodSeconds",
  ],
  "spec.template.spec.containers": [
    "name",
    "image",
    "imagePullPolicy",
    "command",
    "args",
    "ports",
    "env",
    "envFrom",
    "resources",
    "volumeMounts",
    "livenessProbe",
    "readinessProbe",
    "startupProbe",
    "securityContext",
    "workingDir",
    "stdin",
    "tty",
  ],
  "spec.template.spec.initContainers": [
    "name",
    "image",
    "imagePullPolicy",
    "command",
    "args",
    "env",
    "envFrom",
    "resources",
    "volumeMounts",
    "securityContext",
  ],
  "spec.template.spec.containers.ports": [
    "name",
    "containerPort",
    "hostPort",
    "hostIP",
    "protocol",
  ],
  "spec.template.spec.containers.env": ["name", "value", "valueFrom"],
  "spec.template.spec.containers.envFrom": ["prefix", "configMapRef", "secretRef"],
  "spec.template.spec.containers.resources": ["requests", "limits", "claims"],
  "spec.template.spec.containers.volumeMounts": [
    "name",
    "mountPath",
    "subPath",
    "readOnly",
    "mountPropagation",
  ],
  "spec.template.spec.volumes": [
    "name",
    "configMap",
    "secret",
    "persistentVolumeClaim",
    "emptyDir",
    "hostPath",
    "projected",
    "downwardAPI",
    "nfs",
    "csi",
  ],
  "spec.containers": ["name", "image", "imagePullPolicy", "command", "args", "ports", "env", "resources", "volumeMounts"],
  "spec.containers.ports": ["name", "containerPort", "hostPort", "protocol"],
  "spec.containers.env": ["name", "value", "valueFrom"],
  "spec.ports": ["name", "port", "targetPort", "protocol", "nodePort", "appProtocol"],
  "spec.rules": ["host", "http"],
  "spec.rules.http": ["paths"],
  "spec.rules.http.paths": ["path", "pathType", "backend"],
  "spec.rules.http.paths.backend": ["service", "resource"],
  "spec.tls": ["hosts", "secretName"],
  "spec.jobTemplate": ["metadata", "spec"],
  "spec.jobTemplate.spec": ["template", "backoffLimit", "completions", "parallelism", "ttlSecondsAfterFinished"],
  "spec.jobTemplate.spec.template": ["metadata", "spec"],
  "spec.jobTemplate.spec.template.spec": [
    "containers",
    "initContainers",
    "volumes",
    "restartPolicy",
    "serviceAccountName",
  ],
  status: [
    "phase",
    "conditions",
    "replicas",
    "readyReplicas",
    "availableReplicas",
    "updatedReplicas",
    "podIP",
    "podIPs",
    "hostIP",
    "nodeName",
    "startTime",
    "loadBalancer",
  ],
};

const VALUE_SCHEMA: Record<string, string[]> = {
  apiVersion: [
    "v1",
    "apps/v1",
    "batch/v1",
    "networking.k8s.io/v1",
    "rbac.authorization.k8s.io/v1",
    "autoscaling/v2",
    "storage.k8s.io/v1",
    "policy/v1",
    "apiextensions.k8s.io/v1",
  ],
  kind: [
    "Pod",
    "Deployment",
    "StatefulSet",
    "DaemonSet",
    "ReplicaSet",
    "Job",
    "CronJob",
    "Service",
    "Ingress",
    "ConfigMap",
    "Secret",
    "Namespace",
    "Node",
    "PersistentVolumeClaim",
    "PersistentVolume",
    "HorizontalPodAutoscaler",
    "ServiceAccount",
    "Role",
    "RoleBinding",
  ],
  protocol: ["TCP", "UDP", "SCTP"],
  imagePullPolicy: ["Always", "IfNotPresent", "Never"],
  restartPolicy: ["Always", "OnFailure", "Never"],
  dnsPolicy: ["ClusterFirst", "ClusterFirstWithHostNet", "Default", "None"],
  sessionAffinity: ["None", "ClientIP"],
  concurrencyPolicy: ["Allow", "Forbid", "Replace"],
  accessModes: ["ReadWriteOnce", "ReadOnlyMany", "ReadWriteMany", "ReadWriteOncePod"],
  type: ["ClusterIP", "NodePort", "LoadBalancer", "ExternalName", "Opaque", "kubernetes.io/tls", "kubernetes.io/dockerconfigjson"],
  pathType: ["Prefix", "Exact", "ImplementationSpecific"],
};

interface Frame {
  indent: number;
  key: string;
}

/** Parent path from the keys above `lineNumber` whose indentation is lower. */
function parentPath(model: Monaco.editor.ITextModel, lineNumber: number, indent: number): string {
  const frames: Frame[] = [];
  const start = Math.max(1, lineNumber - 300);
  for (let line = start; line < lineNumber; line += 1) {
    const text = model.getLineContent(line);
    const match = text.match(/^(\s*)(-\s+)?([A-Za-z0-9_./-]+)\s*:/);
    if (!match) continue;
    const keyIndent = match[1].length + (match[2]?.length ?? 0);
    if (keyIndent >= indent) continue;
    while (frames.length > 0 && frames[frames.length - 1].indent >= keyIndent) frames.pop();
    frames.push({ indent: keyIndent, key: match[3] });
  }
  return frames.map((frame) => frame.key).join(".");
}

/** Every key already present under a path, so newly typed keys complete too. */
function keysByPath(model: Monaco.editor.ITextModel): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  const frames: Frame[] = [];
  const lineCount = model.getLineCount();
  for (let line = 1; line <= lineCount; line += 1) {
    const text = model.getLineContent(line);
    const match = text.match(/^(\s*)(-\s+)?([A-Za-z0-9_./-]+)\s*:/);
    if (!match) continue;
    const keyIndent = match[1].length + (match[2]?.length ?? 0);
    while (frames.length > 0 && frames[frames.length - 1].indent >= keyIndent) frames.pop();
    const parent = frames.map((frame) => frame.key).join(".");
    const keys = result.get(parent) ?? new Set<string>();
    keys.add(match[3]);
    result.set(parent, keys);
    frames.push({ indent: keyIndent, key: match[3] });
  }
  return result;
}

/** The most specific schema path that is a prefix of the current path. */
function schemaPath(path: string): string | undefined {
  if (path in KEY_SCHEMA) return path;
  // A sequence item adds exactly one segment (`containers.name`); deeper
  // segments are user data (label keys, annotations), where schema keys would
  // be misleading. Document keys still complete those maps.
  let best: string | undefined;
  for (const candidate of Object.keys(KEY_SCHEMA)) {
    if (!candidate || !path.startsWith(`${candidate}.`)) continue;
    const rest = path.slice(candidate.length + 1);
    if (rest.includes(".")) continue;
    if (!best || candidate.length > best.length) best = candidate;
  }
  return best;
}

export function registerYamlIntellisense(monaco: MonacoLike): Monaco.IDisposable {
  return monaco.languages.registerCompletionItemProvider("yaml", {
    triggerCharacters: [":", " ", "-"],
    provideCompletionItems(model, position) {
      const line = model.getLineContent(position.lineNumber);
      const before = line.slice(0, Math.max(0, position.column - 1));
      if (/^\s*#/.test(before)) return { suggestions: [] };

      // Value position: `key: v|` — offer enum values, not keys.
      const valueMatch = before.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_./-]+)\s*:\s+(\S*)$/);
      if (valueMatch) {
        const values = VALUE_SCHEMA[valueMatch[2]];
        if (!values) return { suggestions: [] };
        const wordStart = position.column - valueMatch[3].length;
        return {
          suggestions: values.map((value) => ({
            label: value,
            kind: monaco.languages.CompletionItemKind.Value,
            insertText: value,
            range: {
              startLineNumber: position.lineNumber,
              startColumn: wordStart,
              endLineNumber: position.lineNumber,
              endColumn: position.column,
            },
            detail: "Kubernetes value",
          })),
        };
      }

      // Key position: blank line, after `- `, or a partially typed key.
      const keyMatch = before.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_./-]*)$/);
      if (!keyMatch) return { suggestions: [] };
      const indent = keyMatch[1].length;
      const typed = keyMatch[2];
      const wordStart = position.column - typed.length;
      const path = parentPath(model, position.lineNumber, indent);
      const schemaKeys = KEY_SCHEMA[schemaPath(path) ?? ""] ?? [];
      const documentKeys = keysByPath(model).get(path) ?? new Set<string>();
      const keys = [...new Set([...schemaKeys, ...documentKeys])].filter(
        (key) => !typed || key.startsWith(typed),
      );

      return {
        suggestions: keys.map((key) => ({
          label: key,
          kind: monaco.languages.CompletionItemKind.Property,
          insertText: `${key}: `,
          range: {
            startLineNumber: position.lineNumber,
            startColumn: wordStart,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          },
          detail: documentKeys.has(key) ? "Used in this document" : "Kubernetes",
          sortText: `${documentKeys.has(key) ? "0" : "1"}${key}`,
        })),
      };
    },
  });
}
