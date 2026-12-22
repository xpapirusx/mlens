import {
  Boxes,
  Braces,
  Cpu,
  HardDrive,
  Network,
  Package,
  Puzzle,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import type { ApiResourceInfo } from "@shared/types";

export interface CategoryMeta {
  id: string;
  title: string;
  icon: LucideIcon;
  order: number;
}

/** Top-level order of the Freelens sidebar (overview omitted). */
export const CATEGORIES: CategoryMeta[] = [
  { id: "nodes", title: "Nodes", icon: Cpu, order: 10 },
  { id: "workloads", title: "Workloads", icon: Boxes, order: 20 },
  { id: "config", title: "Config", icon: SlidersHorizontal, order: 30 },
  { id: "network", title: "Network", icon: Network, order: 40 },
  { id: "storage", title: "Storage", icon: HardDrive, order: 50 },
  { id: "access-control", title: "Access", icon: ShieldCheck, order: 55 },
  { id: "control", title: "Cluster", icon: Server, order: 60 },
  { id: "helm", title: "Helm", icon: Package, order: 70 },
];

/**
 * Helm releases are not API resources — the browser reads them from the
 * `owner=helm` secrets. The sidebar still shows them as a normal group, so
 * this synthetic entry is injected into the group build (and excluded from
 * `remainingItemCount` counts, which would query a kind that does not exist).
 */
export const HELM_RELEASES_RESOURCE: ApiResourceInfo = {
  group: "helm.sh",
  version: "v1",
  apiVersion: "helm.sh/v1",
  kind: "HelmRelease",
  plural: "helmreleases",
  singular: "helmrelease",
  namespaced: true,
  verbs: ["list"],
  shortNames: ["helm"],
  categories: [],
  isCrd: false,
  printerColumns: [],
  iconKey: "Package",
  catalogGroup: "helm",
};

const HIDDEN_KINDS = new Set([
  "PodMetrics",
  "NodeMetrics",
  "ComponentStatus",
  "TokenReview",
  "SubjectAccessReview",
  "SelfSubjectAccessReview",
  "SelfSubjectRulesReview",
  "LocalSubjectAccessReview",
  "SelfSubjectReview",
]);

const WORKLOAD_KINDS = new Set([
  "Pod",
  "Deployment",
  "DaemonSet",
  "StatefulSet",
  "ReplicaSet",
  "ReplicationController",
  "Job",
  "CronJob",
]);

/**
 * Popular CRD stacks get a first-class sidebar placement instead of being
 * buried in Custom Resources: networking controllers in Network, policy and
 * scan reports in Access, Velero backups in Storage.
 */
function integrationCategory(group: string | undefined): string | null {
  const value = group ?? "";
  if (
    value === "networking.istio.io" ||
    value === "security.istio.io" ||
    value.endsWith(".istio.io") ||
    value === "traefik.io" ||
    value === "traefik.containo.us" ||
    value === "projectcontour.io" ||
    value === "knative.dev" ||
    value.endsWith(".knative.dev")
  ) {
    return "network";
  }
  if (
    value === "kyverno.io" ||
    value === "wgpolicyk8s.io" ||
    value.endsWith(".kyverno.io") ||
    value === "aquasecurity.github.io"
  ) {
    return "access-control";
  }
  if (value === "velero.io") return "storage";
  return null;
}

/** Configuration and autoscaling kinds — the Config group. */
const CONFIG_KINDS = new Set([
  "ConfigMap",
  "Secret",
  "HorizontalPodAutoscaler",
  "VerticalPodAutoscaler",
  "PodDisruptionBudget",
  "PodTemplate",
]);

/**
 * Cluster machinery that Config used to absorb: coordination leases, the
 * aggregated API surface, admission webhooks/policies, quotas and request
 * defaults. Split out so Config stays about workload configuration.
 */
const CONTROL_KINDS = new Set([
  "Lease",
  "APIService",
  "ControllerRevision",
  "PriorityClass",
  "PriorityLevelConfiguration",
  "RuntimeClass",
  "FlowSchema",
  "ResourceQuota",
  "LimitRange",
  "MutatingWebhookConfiguration",
  "ValidatingWebhookConfiguration",
  "ValidatingAdmissionPolicy",
  "ValidatingAdmissionPolicyBinding",
  "MutatingAdmissionPolicy",
  "MutatingAdmissionPolicyBinding",
]);

const NETWORK_KINDS = new Set([
  "Service",
  "EndpointSlice",
  "Endpoints",
  "Ingress",
  "IngressClass",
  "NetworkPolicy",
]);

const STORAGE_KINDS = new Set([
  "PersistentVolumeClaim",
  "PersistentVolume",
  "StorageClass",
  "CSIDriver",
  "CSINode",
  "VolumeAttachment",
  "CSIStorageCapacity",
]);

const ACCESS_KINDS = new Set([
  "ServiceAccount",
  "ClusterRole",
  "Role",
  "ClusterRoleBinding",
  "RoleBinding",
  "CertificateSigningRequest",
]);

const KIND_ORDER: Record<string, number> = {
  Pod: 20,
  Deployment: 30,
  DaemonSet: 40,
  StatefulSet: 50,
  ReplicaSet: 60,
  ReplicationController: 61,
  Job: 70,
  CronJob: 80,

  // Config
  ConfigMap: 10,
  Secret: 20,
  HorizontalPodAutoscaler: 30,
  VerticalPodAutoscaler: 31,
  PodDisruptionBudget: 40,
  PodTemplate: 45,
  PriorityClass: 50,
  PriorityLevelConfiguration: 55,
  RuntimeClass: 60,

  // Control / Cluster machinery
  Namespace: 1,
  Event: 2,
  ResourceQuota: 10,
  LimitRange: 20,
  Lease: 30,
  APIService: 40,
  FlowSchema: 50,
  MutatingWebhookConfiguration: 60,
  ValidatingWebhookConfiguration: 61,
  MutatingAdmissionPolicy: 70,
  MutatingAdmissionPolicyBinding: 71,
  ValidatingAdmissionPolicy: 80,
  ValidatingAdmissionPolicyBinding: 81,
  ControllerRevision: 90,

  Service: 10,
  EndpointSlice: 20,
  Endpoints: 21,
  Ingress: 30,
  IngressClass: 31,
  NetworkPolicy: 40,

  PersistentVolumeClaim: 10,
  PersistentVolume: 20,
  StorageClass: 30,
  CSIDriver: 40,
  CSINode: 50,
  VolumeAttachment: 60,
  CSIStorageCapacity: 70,

  ServiceAccount: 10,
  ClusterRole: 20,
  Role: 30,
  ClusterRoleBinding: 40,
  RoleBinding: 50,
  CertificateSigningRequest: 60,
};

export function formatGroupName(group: string): string {
  const known: Record<string, string> = {
    "argoproj.io": "Argo",
    "fluxcd.io": "Flux",
    "helm.toolkit.fluxcd.io": "Flux / Helm",
    "kustomize.toolkit.fluxcd.io": "Flux / Kustomize",
    "source.toolkit.fluxcd.io": "Flux / Sources",
    "cert-manager.io": "cert-manager",
    "acme.cert-manager.io": "ACME (cert-manager)",
    "gateway.networking.k8s.io": "Gateway API",
    "networking.istio.io": "Istio",
    "security.istio.io": "Istio Security",
    "monitoring.coreos.com": "Prometheus",
    "velero.io": "Velero",
    "snapshot.storage.k8s.io": "Volume Snapshots",
    "keda.sh": "KEDA",
    "kyverno.io": "Kyverno",
    "crossplane.io": "Crossplane",
    "cluster.x-k8s.io": "Cluster API",
    "ray.io": "Ray",
    "kueue.x-k8s.io": "Kueue",
    "cilium.io": "Cilium",
    "opentelemetry.io": "OpenTelemetry",
  };
  if (known[group]) return known[group];
  const base = group.replace(/\.(io|com|org|dev|sh)$/, "");
  return base
    .split(".")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export interface ResourceGroup {
  id: string;
  title: string;
  icon: LucideIcon;
  order: number;
  resources: ApiResourceInfo[];
  children?: ResourceGroup[];
  /** A single top-level resource rendered as a direct clickable row (Nodes). */
  standalone?: boolean;
  total: number;
}

export function isListable(resource: ApiResourceInfo): boolean {
  if (!resource.verbs.includes("list")) return false;
  if (HIDDEN_KINDS.has(resource.kind)) return false;
  if (resource.group === "events.k8s.io" && resource.kind === "Event") return false;
  return true;
}

function kindOrder(kind: string): number {
  return KIND_ORDER[kind] ?? 500;
}

function sortResources(resources: ApiResourceInfo[]): ApiResourceInfo[] {
  return [...resources].sort((a, b) => {
    const order = kindOrder(a.kind) - kindOrder(b.kind);
    if (order !== 0) return order;
    return a.kind.localeCompare(b.kind);
  });
}

function orderResources(resources: ApiResourceInfo[], order?: string[]): ApiResourceInfo[] {
  const sorted = sortResources(resources);
  if (!order?.length) return sorted;
  const rank = new Map(order.map((key, index) => [key, index]));
  return sorted.sort((left, right) => {
    const leftRank = rank.get(catalogKindKey(left));
    const rightRank = rank.get(catalogKindKey(right));
    if (leftRank === undefined && rightRank === undefined) return 0;
    if (leftRank === undefined) return 1;
    if (rightRank === undefined) return -1;
    return leftRank - rightRank;
  });
}

function makeGroup(meta: CategoryMeta): ResourceGroup {
  return { id: meta.id, title: meta.title, icon: meta.icon, order: meta.order, resources: [], total: 0 };
}

export function buildResourceGroups(resources: ApiResourceInfo[]): ResourceGroup[] {
  const byId = new Map<string, ResourceGroup>();
  for (const meta of CATEGORIES) {
    if (meta.id !== "nodes") {
      byId.set(meta.id, makeGroup(meta));
    }
  }

  const customGroups = new Map<string, ResourceGroup>();
  let node: ApiResourceInfo | undefined;
  let crd: ApiResourceInfo | undefined;

  for (const resource of resources) {
    if (!isListable(resource)) continue;
    const kind = resource.kind;

    if (kind === "Node" && !resource.isCrd) { node = resource; continue; }
    if (kind === "Namespace" && !resource.isCrd) {
      byId.get("control")!.resources.push(resource);
      continue;
    }
    if (kind === "Event" && resource.apiVersion === "v1" && !resource.isCrd) {
      byId.get("control")!.resources.push(resource);
      continue;
    }
    if (kind === "CustomResourceDefinition" && !resource.isCrd) { crd = resource; continue; }

    if (resource.isCrd) {
      const integration = integrationCategory(resource.group);
      if (integration) {
        byId.get(integration)!.resources.push(resource);
        continue;
      }
      const groupName = resource.group || "core";
      const id = `custom:${groupName}`;
      if (!customGroups.has(id)) {
        customGroups.set(id, {
          id,
          title: formatGroupName(groupName),
          icon: Puzzle,
          order: 0,
          resources: [],
          total: 0,
        });
      }
      customGroups.get(id)!.resources.push(resource);
      continue;
    }

    const catalogGroup =
      resource.catalogGroup === "cluster" || resource.catalogGroup === "control"
        ? "control"
        : resource.catalogGroup === "networking"
          ? "network"
          : resource.catalogGroup;
    const meta = CATEGORIES.find((category) => category.id === catalogGroup) ??
      CATEGORIES.find((category) => category.id === "config")!;
    const id = WORKLOAD_KINDS.has(kind)
      ? "workloads"
      : CONFIG_KINDS.has(kind)
        ? "config"
        : CONTROL_KINDS.has(kind)
          ? "control"
          : NETWORK_KINDS.has(kind)
            ? "network"
            : STORAGE_KINDS.has(kind)
              ? "storage"
              : ACCESS_KINDS.has(kind)
                ? "access-control"
                : meta.id === "nodes"
                  ? "config"
                  : meta.id;
    if (!byId.has(id)) byId.set(id, makeGroup(CATEGORIES.find((entry) => entry.id === id) ?? CATEGORIES[0]));
    byId.get(id)!.resources.push(resource);
  }

  const result: ResourceGroup[] = [];

  if (node) {
    result.push({
      id: "nodes",
      title: "Nodes",
      icon: Cpu,
      order: 10,
      resources: [node],
      standalone: true,
      total: 1,
    });
  }

  // The Helm group carries the synthetic release resource (see above); it has
  // to be in place before groups are collected below.
  byId.get("helm")?.resources.push(HELM_RELEASES_RESOURCE);

  for (const meta of CATEGORIES) {
    if (meta.id === "nodes") continue;
    const group = byId.get(meta.id);
    if (!group || group.resources.length === 0) continue;
    group.resources = sortResources(group.resources);
    group.total = group.resources.length;
    result.push(group);
  }

  const children = [...customGroups.values()]
    .map((group) => ({
      ...group,
      resources: sortResources(group.resources),
      total: group.resources.length,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));

  if (crd) {
    children.unshift({
      id: "custom:definitions",
      title: "Definition",
      icon: Braces,
      order: 0,
      resources: [crd],
      total: 1,
    });
  }

  if (children.length > 0) {
    result.push({
      id: "custom",
      title: "CRD",
      icon: Puzzle,
      order: 90,
      resources: [],
      children,
      total: children.reduce((sum, group) => sum + group.total, 0),
    });
  }

  return result.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function siblingResources(
  groups: ResourceGroup[],
  selected: { apiVersion: string; kind: string } | null,
): ApiResourceInfo[] {
  if (!selected) return [];
  const matches = (resources: ApiResourceInfo[]) =>
    resources.some(
      (resource) => resource.apiVersion === selected.apiVersion && resource.kind === selected.kind,
    );

  for (const group of groups) {
    if (group.children) {
      const child = group.children.find((entry) => matches(entry.resources));
      if (child) return child.resources;
      if (matches(group.resources)) return group.resources;
      continue;
    }
    if (matches(group.resources)) return group.resources;
  }
  return [];
}

export function findResource(
  resources: ApiResourceInfo[],
  selected: { apiVersion: string; kind: string } | null,
): ApiResourceInfo | undefined {
  if (!selected) return undefined;
  return resources.find(
    (resource) => resource.apiVersion === selected.apiVersion && resource.kind === selected.kind,
  );
}

/**
 * Applies a saved sidebar order while keeping categories the user has never
 * seen (one added by an update) at their default position instead of dropping
 * them after everything they saved. Ids that no longer exist are ignored.
 */
export function mergeGroupOrder(baseIds: string[], saved: string[]): string[] {
  // The saved order is the user's drag order — it must lead, minus ids that no
  // longer exist (a removed category).
  const result = saved.filter((id) => baseIds.includes(id));
  for (const id of baseIds.filter((entry) => !result.includes(entry))) {
    const canonical = baseIds.indexOf(id);
    let insertAt = 0;
    for (let index = canonical - 1; index >= 0; index -= 1) {
      const position = result.indexOf(baseIds[index]);
      if (position >= 0) {
        insertAt = position + 1;
        break;
      }
    }
    result.splice(insertAt, 0, id);
  }
  return result;
}

/** Case-insensitive substring or subsequence ("dp" → "deployment"). */
function fuzzyMatch(needle: string, haystack: string): boolean {
  const term = needle.toLowerCase();
  const value = haystack.toLowerCase();
  if (!term) return true;
  if (value.includes(term)) return true;
  if (term.length < 2) return false;
  const compactTerm = term.replace(/[^a-z0-9]/g, "");
  const compactValue = value.replace(/[^a-z0-9]/g, "");
  if (compactTerm && compactValue.includes(compactTerm)) return true;
  // Subsequence fallback for abbreviated searches ("rs" → "replicasets").
  let index = 0;
  for (const char of compactValue || value) {
    if (char === (compactTerm || term)[index]) index += 1;
    if (index === (compactTerm || term).length) return true;
  }
  return false;
}

/** True when a catalog kind matches the sidebar search (fuzzy). */
export function resourceMatchesSearch(resource: ApiResourceInfo, search: string): boolean {
  const term = search.trim();
  if (!term) return true;
  return (
    fuzzyMatch(term, resource.kind) ||
    fuzzyMatch(term, resource.plural) ||
    fuzzyMatch(term, resource.singular ?? "") ||
    fuzzyMatch(term, resource.apiVersion) ||
    resource.shortNames.some((name) => fuzzyMatch(term, name))
  );
}

export interface CatalogSearchResult {
  groups: ResourceGroup[];
  /** `apiVersion|kind` keys that matched; the sidebar dims everything else. */
  matches: Set<string>;
}

/**
 * Search keeps the context around a hit: a matching group/folder stays visible
 * with **all** of its kinds, matches are recorded for highlighting, and the rest
 * are rendered dimmed. Folders without a hit are dropped so the Custom Resources
 * tree does not dump 100+ unrelated API groups into the result.
 */
export function filterGroups(groups: ResourceGroup[], search: string): CatalogSearchResult {
  const term = search.trim();
  if (!term) return { groups, matches: new Set() };
  const matches = new Set<string>();
  const keyOf = (resource: ApiResourceInfo) => `${resource.apiVersion}|${resource.kind}`;
  const result: ResourceGroup[] = [];

  for (const group of groups) {
    const groupTitleMatch = fuzzyMatch(term, group.title);
    const topHits = group.resources.filter((resource) => resourceMatchesSearch(resource, term));
    let children = group.children;
    let childHit = false;

    if (group.children) {
      children = group.children.flatMap((child) => {
        const childTitleMatch = fuzzyMatch(term, child.title);
        const hits = child.resources.filter((resource) => resourceMatchesSearch(resource, term));
        if (!childTitleMatch && hits.length === 0) return [];
        childHit = true;
        // Title match highlights the whole folder; otherwise only the hits.
        for (const resource of childTitleMatch ? child.resources : hits) matches.add(keyOf(resource));
        return [{ ...child, resources: child.resources, total: child.resources.length }];
      });
    }

    const groupMatch = groupTitleMatch || topHits.length > 0 || childHit;
    if (!groupMatch) continue;
    for (const resource of groupTitleMatch ? group.resources : topHits) matches.add(keyOf(resource));
    const resources = group.resources;
    result.push({
      ...group,
      resources,
      children,
      total:
        resources.length +
        (children?.reduce((sum, child) => sum + child.resources.length, 0) ?? 0),
    });
  }

  return { groups: result, matches };
}

/** Drag payload for moving a kind or a CRD folder into another group. */
export const CATALOG_MOVE_MIME = "application/x-mlens-catalog-move";

export const catalogKindKey = (resource: { apiVersion: string; kind: string }): string =>
  `kind:${resource.apiVersion}|${resource.kind}`;

export const catalogGroupKey = (groupId: string): string => `group:${groupId}`;

function cloneCatalogGroup(group: ResourceGroup): ResourceGroup {
  return {
    ...group,
    resources: [...group.resources],
    children: group.children?.map(cloneCatalogGroup),
  };
}

function categoryGroup(id: string): ResourceGroup {
  const meta = CATEGORIES.find((entry) => entry.id === id);
  return {
    id,
    title: meta?.title ?? id,
    icon: meta?.icon ?? Puzzle,
    order: meta?.order ?? 500,
    resources: [],
    total: 0,
  };
}

/** Apply `catalogMoves` (kind/folder → group) and `catalogKindOrder` to the built tree. */
export function applyCatalogMoves(
  groups: ResourceGroup[],
  moves: Record<string, string>,
  kindOrder: Record<string, string[]> = {},
): ResourceGroup[] {
  if (Object.keys(moves).length === 0 && Object.keys(kindOrder).length === 0) return groups;
  const clones = groups.map(cloneCatalogGroup);
  const movedKinds: Array<{ resource: ApiResourceInfo; target: string }> = [];
  const movedChildren: Array<{ group: ResourceGroup; target: string }> = [];

  const takeKinds = (list: ApiResourceInfo[]) =>
    list.filter((resource) => {
      const target = moves[catalogKindKey(resource)];
      if (!target) return true;
      movedKinds.push({ resource, target });
      return false;
    });

  for (const group of clones) {
    group.resources = takeKinds(group.resources);
    if (group.children) {
      for (const child of group.children) {
        const groupTarget = moves[catalogGroupKey(child.id)];
        if (groupTarget) {
          movedChildren.push({ group: child, target: groupTarget });
          continue;
        }
        child.resources = takeKinds(child.resources);
      }
      group.children = group.children
        .filter((child) => !moves[catalogGroupKey(child.id)] && child.resources.length > 0)
        .map((child) => ({ ...child, total: child.resources.length }));
    }
  }

  const ensureTarget = (id: string): ResourceGroup => {
    const findGroup = (groupId: string): ResourceGroup | undefined => {
      for (const group of clones) {
        if (group.id === groupId) return group;
        const child = group.children?.find((entry) => entry.id === groupId);
        if (child) return child;
      }
      return undefined;
    };
    const existing = findGroup(id);
    if (existing) return existing;
    if (id.startsWith("custom:")) {
      // A folder moved into an API-group folder that does not exist yet (or a
      // kind dropped into a not-yet-created Custom Resources subgroup).
      let parent = clones.find((group) => group.id === "custom");
      if (!parent) {
        parent = {
          id: "custom",
          title: "CRD",
          icon: Puzzle,
          order: 90,
          resources: [],
          children: [],
          total: 0,
        };
        clones.push(parent);
      }
      const created: ResourceGroup = {
        id,
        title:
          id === "custom:definitions"
            ? "Definition"
            : formatGroupName(id.slice("custom:".length)),
        icon: Puzzle,
        order: 0,
        resources: [],
        total: 0,
      };
      parent.children = [...(parent.children ?? []), created];
      return created;
    }
    const created = categoryGroup(id);
    clones.push(created);
    return created;
  };

  for (const { resource, target } of movedKinds) {
    const group = ensureTarget(target);
    // A CR returning to Custom Resources goes back into its API-group folder,
    // not as a loose row at the top.
    if (target === "custom" && resource.isCrd) {
      const childId = `custom:${resource.group || "core"}`;
      let child = group.children?.find((entry) => entry.id === childId);
      if (!child) {
        child = {
          id: childId,
          title: formatGroupName(resource.group || "core"),
          icon: Puzzle,
          order: 0,
          resources: [],
          total: 0,
        };
        group.children = [...(group.children ?? []), child];
      }
      if (
        !child.resources.some(
          (entry) => entry.apiVersion === resource.apiVersion && entry.kind === resource.kind,
        )
      ) {
        child.resources.push(resource);
      }
    } else if (
      !group.resources.some(
        (entry) => entry.apiVersion === resource.apiVersion && entry.kind === resource.kind,
      )
    ) {
      group.resources.push(resource);
    }
  }
  for (const { group: child, target } of movedChildren) {
    const group = ensureTarget(target);
    const children = [...(group.children ?? []), child];
    group.children = children.filter(
      (entry, index) => children.findIndex((candidate) => candidate.id === entry.id) === index,
    );
  }

  for (const group of clones) {
    group.resources = orderResources(group.resources, kindOrder[group.id]);
    if (group.children) {
      group.children = group.children
        .map((child) => ({
          ...child,
          resources: orderResources(child.resources, kindOrder[child.id]),
          total: child.resources.length,
        }))
        .sort((a, b) => {
          if (a.id === "custom:definitions") return -1;
          if (b.id === "custom:definitions") return 1;
          return a.title.localeCompare(b.title);
        });
    }
    group.total =
      group.resources.length +
      (group.children?.reduce((sum, child) => sum + child.resources.length, 0) ?? 0);
  }
  return clones.filter(
    (group) => group.resources.length > 0 || (group.children?.length ?? 0) > 0,
  );
}

/** Drop hidden kinds/groups from the tree (the customize dialog restores them). */
export function filterCatalogItems(
  groups: ResourceGroup[],
  hidden: string[],
): ResourceGroup[] {
  if (hidden.length === 0) return groups;
  const hiddenSet = new Set(hidden);
  const visibleResources = (list: ApiResourceInfo[]) =>
    list.filter((resource) => !hiddenSet.has(catalogKindKey(resource)));

  return groups
    .filter((group) => !hiddenSet.has(catalogGroupKey(group.id)))
    .map((group) => {
      const children = group.children
        ?.filter((child) => !hiddenSet.has(catalogGroupKey(child.id)))
        .map((child) => {
          const resources = visibleResources(child.resources);
          return { ...child, resources, total: resources.length };
        })
        .filter((child) => child.resources.length > 0);
      const resources = visibleResources(group.resources);
      return {
        ...group,
        resources,
        children,
        total:
          resources.length +
          (children?.reduce((sum, child) => sum + child.resources.length, 0) ?? 0),
      };
    })
    .filter(
      (group) => group.resources.length > 0 || (group.children?.length ?? 0) > 0,
    );
}
