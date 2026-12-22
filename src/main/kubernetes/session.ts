import type { KubeConfig } from "@kubernetes/client-node";
import type { ApiResourceInfo, DiscoveryPhase, ResourceDiscoveryResult } from "@shared/types";
import { defaultKubernetesResources } from "@shared/default-resources";
import { DiscoveryService } from "./discovery";

/** A kind that stayed missing after a forced discovery is not re-discovered for this long. */
const MISS_RETRY_MS = 30_000;

export class ResourceCatalog {
  private readonly byKind = new Map<string, ApiResourceInfo>();
  private readonly missedAt = new Map<string, number>();
  /** The map holds the built-in 1.32 seed until the first discovery response. */
  private seeded = true;

  constructor(private readonly discovery: DiscoveryService) {
    this.index(defaultKubernetesResources());
  }

  private index(resources: ApiResourceInfo[]): void {
    for (const resource of resources) {
      this.byKind.set(`${resource.apiVersion}|${resource.kind}`, resource);
      this.byKind.set(`${resource.apiVersion}|${resource.kind.toLowerCase()}`, resource);
    }
  }

  async refresh(
    force = false,
    signal?: AbortSignal,
    phase: DiscoveryPhase = "full",
  ): Promise<ResourceDiscoveryResult> {
    const result = await this.discovery.getDetailed(force, signal, phase);
    // The base phase deliberately omits CRD-served groups: merge it so an open
    // CRD table keeps working while the full tree is still loading. On the
    // first response the built-in seed is replaced by the cluster's real
    // inventory; the full phase replaces the index with the authoritative one.
    if (phase === "base") {
      if (this.seeded) {
        this.byKind.clear();
        this.seeded = false;
      }
      this.index(result.resources);
      return result;
    }
    this.byKind.clear();
    this.seeded = false;
    this.index(result.resources);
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
