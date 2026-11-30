import type { KubeConfig } from "@kubernetes/client-node";
import type { ApiResourceInfo, DiscoveryPhase, ResourceDiscoveryResult } from "@shared/types";
import { DiscoveryService } from "./discovery";

/** A kind that stayed missing after a forced discovery is not re-discovered for this long. */
const MISS_RETRY_MS = 30_000;

export class ResourceCatalog {
  private readonly byKind = new Map<string, ApiResourceInfo>();
  private readonly missedAt = new Map<string, number>();

  constructor(private readonly discovery: DiscoveryService) {}

  async refresh(
    force = false,
    signal?: AbortSignal,
    phase: DiscoveryPhase = "full",
  ): Promise<ResourceDiscoveryResult> {
    const result = await this.discovery.getDetailed(force, signal, phase);
    // The base phase deliberately omits CRD-served groups: merge it so an open
    // CRD table keeps working while the full tree is still loading. The full
    // phase replaces the index with the authoritative inventory.
    if (phase === "base") {
      for (const resource of result.resources) {
        this.byKind.set(`${resource.apiVersion}|${resource.kind}`, resource);
        this.byKind.set(`${resource.apiVersion}|${resource.kind.toLowerCase()}`, resource);
      }
      return result;
    }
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
      const missKey = `${apiVersion}|${kind}`;
      const missed = this.missedAt.get(missKey);
      if (missed !== undefined && Date.now() - missed < MISS_RETRY_MS) {
        throw new Error(`Resource ${apiVersion}/${kind} is not served by this cluster.`);
      }
      // Discovery may be stale (a CRD was just installed): retry once.
      await this.refresh(true);
      const retried =
        this.byKind.get(`${apiVersion}|${kind}`) ?? this.byKind.get(`${apiVersion}|${kind.toLowerCase()}`);
      if (retried) {
        this.missedAt.delete(missKey);
        return retried;
      }
      this.missedAt.set(missKey, Date.now());
      throw new Error(`Resource ${apiVersion}/${kind} is not served by this cluster.`);
    }
    return found;
  }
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
