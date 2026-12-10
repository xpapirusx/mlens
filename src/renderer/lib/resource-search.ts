import type { KubeObject } from "@shared/types";
import { isBuiltinApiVersion } from "./status";

/** What the table search box matches. */
export type ResourceSearchField = "general" | "name" | "labels" | "annotations";

type Matcher = (text: string) => boolean;

function compile(pattern: string, useRegex: boolean): Matcher {
  if (!pattern) return () => true;
  if (useRegex) {
    try {
      const regex = new RegExp(pattern, "i");
      return (text) => regex.test(text);
    } catch {
      // The input already shows the regex error ring; fall back to the plain
      // substring so the table still gives feedback while the pattern is fixed.
    }
  }
  const needle = pattern.toLowerCase();
  return (text) => text.toLowerCase().includes(needle);
}

/**
 * `key`, `key=value`, `key: value` or `=value` — the first `=` (or a colon
 * followed by whitespace) separates the key pattern from the value pattern. An
 * empty side matches every key/value.
 */
export function parseMetadataSearch(term: string): { key: string; value: string | null } {
  const trimmed = term.trim();
  const equals = trimmed.indexOf("=");
  const colon = /:\s/.exec(trimmed);
  const equalsAt = equals === -1 ? Number.POSITIVE_INFINITY : equals;
  const colonAt = colon ? colon.index : Number.POSITIVE_INFINITY;
  if (equalsAt === Number.POSITIVE_INFINITY && colonAt === Number.POSITIVE_INFINITY) {
    return { key: trimmed, value: null };
  }
  if (colonAt < equalsAt) {
    return { key: trimmed.slice(0, colonAt), value: trimmed.slice(colonAt + 1).trimStart() };
  }
  return { key: trimmed.slice(0, equals), value: trimmed.slice(equals + 1) };
}

function selectorTexts(selector: any): Array<string | number | undefined> {
  if (!selector || typeof selector !== "object") return [];
  const texts: Array<string | number | undefined> = [];
  for (const [key, value] of Object.entries(selector.matchLabels ?? {})) {
    texts.push(`${key}=${value}`);
  }
  for (const expression of selector.matchExpressions ?? []) {
    texts.push(expression?.key, ...(expression?.values ?? []));
  }
  return texts;
}

function conditionTexts(conditions: any): Array<string | number | undefined> {
  if (!Array.isArray(conditions)) return [];
  return conditions.flatMap((condition) => [condition?.type, condition?.reason, condition?.message]);
}

/**
 * Extra fields Freelens searches for each built-in kind, on top of the shared
 * name / namespace / UID / labels. A CRD that reuses a built-in kind name is
 * intentionally excluded (`isBuiltinApiVersion`) and keeps the shared fields.
 */
function kindSearchTexts(
  object: KubeObject,
  context?: { apiVersion: string; kind: string },
): Array<string | number | undefined> {
  // Kubernetes list/watch items often omit `apiVersion`/`kind`; the browser
  // knows the selected kind, so the extras must key off that context.
  const apiVersion = context?.apiVersion ?? object.apiVersion;
  const objectKind = context?.kind ?? object.kind;
  if (!isBuiltinApiVersion(apiVersion)) return [];
  const spec = (object.spec ?? {}) as any;
  const status = (object.status ?? {}) as any;
  const root = object as any;

  switch (objectKind) {
    case "Pod":
      return [
        spec.nodeName,
        spec.serviceAccountName,
        status.podIP,
        status.hostIP,
        status.phase,
        status.reason,
        status.message,
        status.qosClass,
        ...(status.containerStatuses ?? []).flatMap((container: any) => [
          container?.name,
          container?.state?.waiting?.reason,
          container?.state?.terminated?.reason,
          container?.lastState?.terminated?.reason,
        ]),
        ...(status.conditions ?? []).flatMap((condition: any) => [
          condition?.type,
          condition?.reason,
          condition?.message,
        ]),
        ...(spec.containers ?? []).flatMap((container: any) =>
          (container?.ports ?? []).flatMap((port: any) => [
            port?.name,
            port?.containerPort,
            port?.protocol,
          ]),
        ),
      ];
    case "Deployment":
    case "StatefulSet":
    case "DaemonSet":
    case "ReplicaSet":
    case "ReplicationController":
    case "Job":
      return [
        ...selectorTexts(spec.selector),
        ...conditionTexts(status.conditions),
        spec.serviceName,
        spec.completions,
        spec.parallelism,
      ];
    case "CronJob":
      return [spec.schedule, spec.timeZone, ...conditionTexts(status.conditions)];
    case "Service":
      return [
        spec.clusterIP,
        spec.loadBalancerIP,
        spec.type,
        ...(spec.externalIPs ?? []),
        ...(status.loadBalancer?.ingress ?? []).flatMap((entry: any) => [entry?.ip, entry?.hostname]),
        ...(spec.selector
          ? Object.entries(spec.selector).map(([key, value]) => `${key}=${value}`)
          : []),
        ...(spec.ports ?? []).flatMap((port: any) => [
          port?.name,
          port?.port,
          port?.targetPort,
          port?.nodePort,
          port?.protocol,
        ]),
      ];
    case "Ingress":
      return [
        spec.ingressClassName,
        ...(spec.tls ?? []).flatMap((tls: any) => tls?.hosts ?? []),
        ...(spec.rules ?? []).flatMap((rule: any) => [
          rule?.host,
          ...(rule?.http?.paths ?? []).flatMap((path: any) => [
            path?.path,
            path?.pathType,
            path?.backend?.service?.name,
            path?.backend?.service?.port?.number,
            path?.backend?.service?.port?.name,
            path?.backend?.resource?.name,
          ]),
        ]),
      ];
    case "IngressClass":
      return [spec.controller];
    case "ConfigMap":
      return [...Object.keys(root.data ?? {}), ...Object.keys(root.binaryData ?? {})];
    case "Secret":
      return [root.type, ...Object.keys(root.data ?? {}), ...Object.keys(root.stringData ?? {})];
    case "PersistentVolumeClaim":
      return [
        spec.storageClassName,
        spec.volumeName,
        status.phase,
        ...conditionTexts(status.conditions),
      ];
    case "PersistentVolume":
      return [
        spec.storageClassName,
        spec.claimRef?.name,
        spec.claimRef?.namespace,
        status.phase,
      ];
    case "StorageClass":
      return [root.provisioner, root.reclaimPolicy, ...Object.values(root.parameters ?? {})];
    case "Node":
      return [
        ...(status.addresses ?? []).flatMap((address: any) => [address?.type, address?.address]),
        status.nodeInfo?.kubeletVersion,
        status.nodeInfo?.kernelVersion,
        status.nodeInfo?.osImage,
        status.nodeInfo?.containerRuntimeVersion,
        status.capacity?.cpu,
        status.capacity?.memory,
        status.capacity?.pods,
        ...conditionTexts(status.conditions),
      ];
    case "Namespace":
      return [status.phase];
    case "Event":
      return [
        root.reason,
        root.message,
        root.type,
        root.source?.component,
        root.source?.host,
        root.involvedObject?.kind,
        root.involvedObject?.namespace,
        root.involvedObject?.name,
        root.reportingComponent,
      ];
    case "HorizontalPodAutoscaler":
      return [
        spec.scaleTargetRef?.kind,
        spec.scaleTargetRef?.name,
        spec.minReplicas,
        spec.maxReplicas,
        ...conditionTexts(status.conditions),
        ...(status.currentMetrics ?? []).flatMap((metric: any) => [
          metric?.type,
          metric?.resource?.name,
          metric?.resource?.current?.averageUtilization,
        ]),
      ];
    case "PodDisruptionBudget":
      return [
        ...selectorTexts(spec.selector),
        spec.minAvailable,
        spec.maxUnavailable,
        status.currentHealthy,
        status.desiredHealthy,
      ];
    case "ServiceAccount":
      return [
        ...(root.secrets ?? []).map((secret: any) => secret?.name),
        ...(root.imagePullSecrets ?? []).map((secret: any) => secret?.name),
      ];
    case "Role":
    case "ClusterRole":
      return (root.rules ?? []).flatMap((rule: any) => [
        ...(rule?.verbs ?? []),
        ...(rule?.resources ?? []),
        ...(rule?.apiGroups ?? []),
        ...(rule?.resourceNames ?? []),
        ...(rule?.nonResourceURLs ?? []),
      ]);
    case "RoleBinding":
    case "ClusterRoleBinding":
      return [
        root.roleRef?.kind,
        root.roleRef?.name,
        ...(root.subjects ?? []).flatMap((subject: any) => [
          subject?.kind,
          subject?.name,
          subject?.namespace,
        ]),
      ];
    case "CustomResourceDefinition":
      return [
        spec.group,
        spec.scope,
        spec.names?.kind,
        spec.names?.plural,
        spec.names?.singular,
        ...(spec.names?.shortNames ?? []),
        ...(spec.versions ?? []).map((version: any) => version?.name),
        ...(spec.versions ?? []).flatMap((version: any) =>
          (version?.additionalPrinterColumns ?? []).map((column: any) => column?.name),
        ),
        ...conditionTexts(status.conditions),
      ];
    case "Lease":
      return [spec.holderIdentity];
    case "NetworkPolicy":
      return [
        ...selectorTexts(spec.podSelector),
        ...(spec.ingress ?? []).flatMap((rule: any) =>
          (rule?.ports ?? []).flatMap((port: any) => [port?.port, port?.protocol]),
        ),
        ...(spec.egress ?? []).flatMap((rule: any) =>
          (rule?.ports ?? []).flatMap((port: any) => [port?.port, port?.protocol]),
        ),
      ];
    case "ResourceQuota":
      return Object.keys(spec.hard ?? {});
    case "LimitRange":
      return (spec.limits ?? []).map((limit: any) => limit?.type);
    case "PriorityClass":
      return [root.value, root.globalDefault, root.description];
    case "RuntimeClass":
      return [root.handler];
    case "CertificateSigningRequest":
      return [spec.signerName, spec.username, spec.request];
    default:
      return [];
  }
}

/** True when the regex toggle is on but a key or value pattern does not compile. */
export function searchPatternError(
  term: string,
  field: ResourceSearchField,
  useRegex: boolean,
): boolean {
  const trimmed = term.trim();
  if (!trimmed || !useRegex) return false;
  const wholeTerm = field === "general" || field === "name";
  const { key, value } = wholeTerm ? { key: trimmed, value: null } : parseMetadataSearch(trimmed);
  try {
    if (key) new RegExp(key);
    if (value) new RegExp(value);
    return false;
  } catch {
    return true;
  }
}

/**
 * Compile the search term once per filter pass. `general` searches name,
 * namespace, UID, labels (`key=value`) and the kind-specific fields Freelens
 * exposes (Pod node/IP/ports/status, Service selector/ports, Node addresses,
 * Event message, …). `labels`/`annotations` search metadata keys and, when the
 * term contains `=`, the matching values too.
 */
export function createResourceSearchMatcher(
  term: string,
  field: ResourceSearchField,
  useRegex: boolean,
  /** The table's selected kind; list items may omit kind/apiVersion. */
  context?: { apiVersion: string; kind: string },
): ((object: KubeObject) => boolean) | null {
  const trimmed = term.trim();
  if (!trimmed) return null;
  if (field === "name") {
    const nameMatches = compile(trimmed, useRegex);
    return (object) => nameMatches(String(object.metadata?.name ?? ""));
  }
  if (field === "general") {
    const matches = compile(trimmed, useRegex);
    return (object) => {
      const metadata = object.metadata ?? ({} as KubeObject["metadata"]);
      if (matches(String(metadata.name ?? ""))) return true;
      if (matches(String(metadata.namespace ?? ""))) return true;
      if (matches(String(metadata.uid ?? ""))) return true;
      for (const [key, value] of Object.entries(metadata.labels ?? {})) {
        if (matches(`${key}=${value}`)) return true;
      }
      for (const text of kindSearchTexts(object, context)) {
        if (text === undefined || text === null || text === "") continue;
        if (matches(String(text))) return true;
      }
      return false;
    };
  }

  const { key, value } = parseMetadataSearch(trimmed);

  // A regex without a separator can span the whole pair: `salt.*gamma` finds
  // `salt.mms.ru/deploy-group=gamma`. Plain substrings without `=`/`:` stay
  // key-only, so a value word does not pull in unrelated resources.
  if (value === null && useRegex) {
    const pairMatches = compile(trimmed, true);
    return (object) => {
      const metadata = field === "labels" ? object.metadata?.labels : object.metadata?.annotations;
      if (!metadata) return false;
      for (const [entryKey, entryValue] of Object.entries(metadata)) {
        if (
          pairMatches(entryKey) ||
          pairMatches(`${entryKey}=${entryValue}`) ||
          pairMatches(`${entryKey}: ${entryValue}`)
        ) {
          return true;
        }
      }
      return false;
    };
  }

  const keyMatches = compile(key, useRegex);
  const valueMatches = value === null ? null : compile(value, useRegex);
  return (object) => {
    const metadata = field === "labels" ? object.metadata?.labels : object.metadata?.annotations;
    if (!metadata) return false;
    for (const [entryKey, entryValue] of Object.entries(metadata)) {
      if (!keyMatches(entryKey)) continue;
      if (valueMatches && !valueMatches(String(entryValue))) continue;
      return true;
    }
    return false;
  };
}
