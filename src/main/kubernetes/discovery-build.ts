import type { ApiResourceInfo, PrinterColumn } from "@shared/types";

/**
 * Pure mapping from Kubernetes discovery payloads to the resource catalog.
 * Pulled out of `DiscoveryService` so the filtering/identity rules — which are
 * easy to break and hard to observe in a live cluster — are directly testable.
 */

export interface RawApiResource {
  name: string;
  singularName?: string;
  namespaced: boolean;
  kind: string;
  verbs: string[];
  shortNames?: string[];
  categories?: string[];
}

export interface RawApiResourceList {
  groupVersion: string;
  resources: RawApiResource[];
}

export interface RawCrd {
  metadata: { name: string };
  spec: {
    group: string;
    names: { plural: string; singular?: string; kind: string; shortNames?: string[]; categories?: string[] };
    scope: "Namespaced" | "Cluster";
    versions: Array<{
      name: string;
      served: boolean;
      storage: boolean;
      additionalPrinterColumns?: PrinterColumn[];
    }>;
  };
}

const BUILTIN_GROUPS = new Set([
  "",
  "apps",
  "batch",
  "autoscaling",
  "policy",
  "networking.k8s.io",
  "rbac.authorization.k8s.io",
  "storage.k8s.io",
  "apiextensions.k8s.io",
  "apiregistration.k8s.io",
  "coordination.k8s.io",
  "discovery.k8s.io",
  "events.k8s.io",
  "flowcontrol.apiserver.k8s.io",
  "node.k8s.io",
  "scheduling.k8s.io",
  "certificates.k8s.io",
  "admissionregistration.k8s.io",
  "authentication.k8s.io",
  "authorization.k8s.io",
  "resource.k8s.io",
  "internal.apiserver.k8s.io",
  "storagemigration.k8s.io",
  "metrics.k8s.io",
  "custom.metrics.k8s.io",
  "external.metrics.k8s.io",
]);

const WORKLOAD_KINDS = new Set([
  "Pod",
  "Deployment",
  "StatefulSet",
  "DaemonSet",
  "ReplicaSet",
  "ReplicationController",
  "ControllerRevision",
  "Job",
  "CronJob",
]);

const NETWORK_KINDS = new Set([
  "Service",
  "Ingress",
  "IngressClass",
  "NetworkPolicy",
  "Endpoints",
  "EndpointSlice",
  "Gateway",
  "HTTPRoute",
  "GRPCRoute",
  "TCPRoute",
  "UDPRoute",
  "TLSRoute",
]);

const CONFIG_KINDS = new Set(["ConfigMap", "Secret", "LimitRange", "ResourceQuota", "PodTemplate"]);

const STORAGE_KINDS = new Set([
  "PersistentVolume",
  "PersistentVolumeClaim",
  "StorageClass",
  "CSIDriver",
  "CSINode",
  "VolumeAttachment",
  "CSIStorageCapacity",
]);

const ACCESS_KINDS = new Set([
  "ServiceAccount",
  "Role",
  "RoleBinding",
  "ClusterRole",
  "ClusterRoleBinding",
]);

const CLUSTER_KINDS = new Set([
  "Node",
  "Namespace",
  "Event",
  "ComponentStatus",
  "CustomResourceDefinition",
  "APIService",
  "Lease",
  "RuntimeClass",
  "PriorityClass",
  "MutatingWebhookConfiguration",
  "ValidatingWebhookConfiguration",
  "ValidatingAdmissionPolicy",
  "ValidatingAdmissionPolicyBinding",
  "CertificateSigningRequest",
  "FlowSchema",
  "PriorityLevelConfiguration",
]);

const SCALING_KINDS = new Set([
  "HorizontalPodAutoscaler",
  "PodDisruptionBudget",
  "VerticalPodAutoscaler",
]);

export function categorizeResource(kind: string, isCrd: boolean, group: string): string {
  if (isCrd) return `custom:${group || "core"}`;
  if (WORKLOAD_KINDS.has(kind)) return "workloads";
  if (NETWORK_KINDS.has(kind)) return "networking";
  if (CONFIG_KINDS.has(kind)) return "config";
  if (STORAGE_KINDS.has(kind)) return "storage";
  if (ACCESS_KINDS.has(kind)) return "access-control";
  if (CLUSTER_KINDS.has(kind)) return "cluster";
  if (SCALING_KINDS.has(kind)) return "scaling";
  return "other";
}

/**
 * Build the catalog from `/api/v1`, every discovered group and the CRD list.
 * Subresources, read-only resources and `*List` pseudo-kinds are ignored; the
 * first entry for a `group/kind` wins, like the live discovery loop did.
 */
export function buildDiscoveredResources(
  core: RawApiResourceList,
  groupLists: RawApiResourceList[],
  crds: RawCrd[],
): ApiResourceInfo[] {
  const crdIndex = new Map<string, RawCrd>();
  for (const crd of crds) {
    crdIndex.set(`${crd.spec.group}/${crd.spec.names.plural}`, crd);
  }

  const resources: ApiResourceInfo[] = [];
  const seen = new Set<string>();

  const add = (groupVersion: string, entry: RawApiResource) => {
    if (entry.name.includes("/")) return; // subresource
    if (!entry.verbs?.includes("list")) return;
    if (entry.kind.endsWith("List")) return;
    const group = groupVersion.includes("/") ? groupVersion.split("/")[0] : "";
    const version = groupVersion.includes("/") ? groupVersion.split("/")[1] : groupVersion;
    const key = `${group}/${entry.kind}`;
    if (seen.has(key)) return;
    seen.add(key);

    const crd = crdIndex.get(`${group}/${entry.name}`);
    const isCrd = crd !== undefined || !BUILTIN_GROUPS.has(group);
    const crdVersion = crd?.spec.versions.find((candidate) => candidate.name === version);
    const printerColumns = (crdVersion?.additionalPrinterColumns ?? [])
      .filter((column) => (column.priority ?? 0) === 0 || Boolean(column.jsonPath))
      .map((column) => ({
        name: column.name,
        type: column.type,
        jsonPath: column.jsonPath,
        description: column.description,
        priority: column.priority,
        format: column.format,
      }));

    resources.push({
      group,
      version,
      apiVersion: groupVersion,
      kind: entry.kind,
      plural: entry.name,
      singular: entry.singularName || entry.kind.toLowerCase(),
      namespaced: entry.namespaced,
      verbs: entry.verbs,
      shortNames: entry.shortNames ?? crd?.spec.names.shortNames ?? [],
      categories: entry.categories ?? [],
      isCrd,
      crdName: crd?.metadata.name,
      printerColumns,
      iconKey: entry.kind.toLowerCase(),
      catalogGroup: categorizeResource(entry.kind, isCrd, group),
    });
  };

  for (const entry of core.resources ?? []) add(core.groupVersion || "v1", entry);
  for (const list of groupLists) {
    for (const entry of list.resources ?? []) add(list.groupVersion, entry);
  }

  resources.sort((a, b) => {
    if (a.catalogGroup !== b.catalogGroup) return a.catalogGroup.localeCompare(b.catalogGroup);
    return a.kind.localeCompare(b.kind);
  });
  return resources;
}
