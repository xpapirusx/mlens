/**
 * Shared built-in API group/kinds classification. Used by live discovery in
 * main and by the seeded Kubernetes 1.32 catalog in the renderer so both paths
 * put a kind in the same sidebar group.
 */

export const BUILTIN_GROUPS = new Set([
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
  "VolumeAttributesClass",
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
  "MutatingAdmissionPolicy",
  "MutatingAdmissionPolicyBinding",
  "CertificateSigningRequest",
  "FlowSchema",
  "PriorityLevelConfiguration",
  "StorageVersion",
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
