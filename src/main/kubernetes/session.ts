import type { KubeConfig } from "@kubernetes/client-node";
import type { ApiResourceInfo, ResourceDiscoveryResult } from "@shared/types";
import { DiscoveryService } from "./discovery";

export class ResourceCatalog {
  private readonly byKind = new Map<string, ApiResourceInfo>();

  constructor(private readonly discovery: DiscoveryService) {}

  async refresh(force = false, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    const result = await this.discovery.getDetailed(force, signal);
    this.byKind.clear();
    for (const resource of result.resources) {
      this.byKind.set(`${resource.apiVersion}|${resource.kind}`, resource);
      this.byKind.set(`${resource.apiVersion}|${resource.kind.toLowerCase()}`, resource);
    }
    return result;
  }

  async get(apiVersion: string, kind: string): Promise<ApiResourceInfo> {
    if (this.byKind.size === 0) await this.refresh();
    const found = this.byKind.get(`${apiVersion}|${kind}`) ?? this.byKind.get(`${apiVersion}|${kind.toLowerCase()}`);
    if (!found) {
      // Discovery may be stale (a CRD was just installed): retry once.
      await this.refresh(true);
      const retried =
        this.byKind.get(`${apiVersion}|${kind}`) ?? this.byKind.get(`${apiVersion}|${kind.toLowerCase()}`);
      if (retried) return retried;
      throw new Error(`Resource ${apiVersion}/${kind} is not served by this cluster.`);
    }
    return found;
  }
}

export interface ClusterSessionInit {
  id: string;
  kubeConfig: KubeConfig;
}

export class ClusterConnection {
  readonly discovery: DiscoveryService;
  readonly catalog: ResourceCatalog;
  version = "unknown";
  gitVersion = "";
  latencyMs = 0;

  constructor(readonly id: string, readonly kc: KubeConfig) {
    this.discovery = new DiscoveryService(kc);
    this.catalog = new ResourceCatalog(this.discovery);
  }
}
