import type { ApiResourceInfo } from "./types";
import { categorizeResource } from "./resource-categories";

/**
 * Standard Kubernetes 1.32 API catalog, hard-coded so a freshly opened cluster
 * already shows its default resource groups while live discovery runs in the
 * background. It contains only default-on built-in APIs (no CRDs, no optional
 * aggregated APIs such as metrics.k8s.io or feature-gated alpha groups); the
 * first discovery response replaces it with the cluster's real inventory.
 */

/** Kubernetes version this default catalog was captured from. */
export const DEFAULT_KUBERNETES_VERSION = "1.32";

type SeedEntry = readonly [
  plural: string,
  kind: string,
  namespaced: boolean,
  shortNames?: readonly string[],
];

interface SeedGroup {
  apiVersion: string;
  entries: readonly SeedEntry[];
}

const SEED_VERBS = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"];

const SEED_GROUPS: readonly SeedGroup[] = [
  {
    apiVersion: "v1",
    entries: [
      ["componentstatuses", "ComponentStatus", false, ["cs"]],
      ["configmaps", "ConfigMap", true, ["cm"]],
      ["endpoints", "Endpoints", true, ["ep"]],
      ["events", "Event", true, ["ev"]],
      ["limitranges", "LimitRange", true, ["limits"]],
      ["namespaces", "Namespace", false, ["ns"]],
      ["nodes", "Node", false, ["no"]],
      ["persistentvolumeclaims", "PersistentVolumeClaim", true, ["pvc"]],
      ["persistentvolumes", "PersistentVolume", false, ["pv"]],
      ["pods", "Pod", true, ["po"]],
      ["podtemplates", "PodTemplate", true],
      ["replicationcontrollers", "ReplicationController", true, ["rc"]],
      ["resourcequotas", "ResourceQuota", true, ["quota"]],
      ["secrets", "Secret", true],
      ["serviceaccounts", "ServiceAccount", true, ["sa"]],
      ["services", "Service", true, ["svc"]],
    ],
  },
  {
    apiVersion: "apps/v1",
    entries: [
      ["controllerrevisions", "ControllerRevision", true],
      ["daemonsets", "DaemonSet", true, ["ds"]],
      ["deployments", "Deployment", true, ["deploy"]],
      ["replicasets", "ReplicaSet", true, ["rs"]],
      ["statefulsets", "StatefulSet", true, ["sts"]],
    ],
  },
  {
    apiVersion: "batch/v1",
    entries: [
      ["cronjobs", "CronJob", true, ["cj"]],
      ["jobs", "Job", true],
    ],
  },
  {
    apiVersion: "autoscaling/v2",
    entries: [["horizontalpodautoscalers", "HorizontalPodAutoscaler", true, ["hpa"]]],
  },
  {
    apiVersion: "policy/v1",
    entries: [["poddisruptionbudgets", "PodDisruptionBudget", true, ["pdb"]]],
  },
  {
    apiVersion: "networking.k8s.io/v1",
    entries: [
      ["ingressclasses", "IngressClass", false, ["ic"]],
      ["ingresses", "Ingress", true, ["ing"]],
      ["networkpolicies", "NetworkPolicy", true, ["netpol"]],
    ],
  },
  {
    apiVersion: "rbac.authorization.k8s.io/v1",
    entries: [
      ["clusterrolebindings", "ClusterRoleBinding", false],
      ["clusterroles", "ClusterRole", false],
      ["rolebindings", "RoleBinding", true],
      ["roles", "Role", true],
    ],
  },
  {
    apiVersion: "storage.k8s.io/v1",
    entries: [
      ["csidrivers", "CSIDriver", false],
      ["csinodes", "CSINode", false],
      ["csistoragecapacities", "CSIStorageCapacity", true],
      ["storageclasses", "StorageClass", false, ["sc"]],
      ["volumeattachments", "VolumeAttachment", false],
    ],
  },
  {
    apiVersion: "apiextensions.k8s.io/v1",
    entries: [["customresourcedefinitions", "CustomResourceDefinition", false, ["crd", "crds"]]],
  },
  {
    apiVersion: "apiregistration.k8s.io/v1",
    entries: [["apiservices", "APIService", false]],
  },
  {
    apiVersion: "coordination.k8s.io/v1",
    entries: [["leases", "Lease", true]],
  },
  {
    apiVersion: "discovery.k8s.io/v1",
    entries: [["endpointslices", "EndpointSlice", true]],
  },
  {
    apiVersion: "events.k8s.io/v1",
    entries: [["events", "Event", true, ["ev"]]],
  },
  {
    apiVersion: "flowcontrol.apiserver.k8s.io/v1",
    entries: [
      ["flowschemas", "FlowSchema", false],
      ["prioritylevelconfigurations", "PriorityLevelConfiguration", false],
    ],
  },
  {
    apiVersion: "node.k8s.io/v1",
    entries: [["runtimeclasses", "RuntimeClass", false]],
  },
  {
    apiVersion: "scheduling.k8s.io/v1",
    entries: [["priorityclasses", "PriorityClass", false, ["pc"]]],
  },
  {
    apiVersion: "certificates.k8s.io/v1",
    entries: [["certificatesigningrequests", "CertificateSigningRequest", false, ["csr"]]],
  },
  {
    apiVersion: "admissionregistration.k8s.io/v1",
    entries: [
      ["mutatingwebhookconfigurations", "MutatingWebhookConfiguration", false],
      ["validatingadmissionpolicies", "ValidatingAdmissionPolicy", false],
      ["validatingadmissionpolicybindings", "ValidatingAdmissionPolicyBinding", false],
      ["validatingwebhookconfigurations", "ValidatingWebhookConfiguration", false],
    ],
  },
  {
    apiVersion: "internal.apiserver.k8s.io/v1alpha1",
    entries: [["storageversions", "StorageVersion", false]],
  },
];

function buildDefaultResources(): ApiResourceInfo[] {
  const resources: ApiResourceInfo[] = [];
  for (const seedGroup of SEED_GROUPS) {
    const slash = seedGroup.apiVersion.indexOf("/");
    const group = slash >= 0 ? seedGroup.apiVersion.slice(0, slash) : "";
    const version = slash >= 0 ? seedGroup.apiVersion.slice(slash + 1) : seedGroup.apiVersion;
    for (const [plural, kind, namespaced, shortNames] of seedGroup.entries) {
      resources.push({
        group,
        version,
        apiVersion: seedGroup.apiVersion,
        kind,
        plural,
        singular: kind.toLowerCase(),
        namespaced,
        verbs: [...SEED_VERBS],
        shortNames: [...(shortNames ?? [])],
        categories: [],
        isCrd: false,
        printerColumns: [],
        iconKey: kind.toLowerCase(),
        catalogGroup: categorizeResource(kind, false, group),
      });
    }
  }
  resources.sort((a, b) => {
    if (a.catalogGroup !== b.catalogGroup) return a.catalogGroup.localeCompare(b.catalogGroup);
    return a.kind.localeCompare(b.kind);
  });
  return resources;
}

const DEFAULT_RESOURCES: readonly ApiResourceInfo[] = buildDefaultResources();

/** A fresh copy of the default Kubernetes 1.32 resource catalog. */
export function defaultKubernetesResources(): ApiResourceInfo[] {
  return DEFAULT_RESOURCES.map((resource) => ({
    ...resource,
    verbs: [...resource.verbs],
    shortNames: [...resource.shortNames],
    categories: [...resource.categories],
    printerColumns: resource.printerColumns.map((column) => ({ ...column })),
  }));
}
