import type { KubeConfig } from "@kubernetes/client-node";
import type { ApiResourceInfo, ResourceDiscoveryResult } from "@shared/types";
import { kubeRequest } from "./http";
import { buildDiscoveredResources, type RawApiResourceList, type RawCrd } from "./discovery-build";
import { mapWithConcurrency } from "./concurrency";

interface RawApiGroupList {
  groups: Array<{
    name: string;
    versions: Array<{ groupVersion: string; version: string }>;
    preferredVersion?: { groupVersion: string; version: string };
  }>;
}

interface RawCrdList {
  items: RawCrd[];
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class DiscoveryService {
  private cache: ResourceDiscoveryResult | null = null;
  private cachedAt = 0;
  private inflight: Promise<ResourceDiscoveryResult> | null = null;

  constructor(
    private readonly kc: KubeConfig,
    private readonly ttlMs = 5 * 60_000,
  ) {}

  async get(force = false, signal?: AbortSignal): Promise<ApiResourceInfo[]> {
    const result = await this.getDetailed(force, signal);
    return result.resources;
  }

  /**
   * Full discovery result: resources plus the requests that failed while the
   * rest of the catalog was still usable. A warning means the list is partial,
   * not that the cluster is broken.
   */
  async getDetailed(force = false, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    if (!force && this.cache && Date.now() - this.cachedAt < this.ttlMs) return this.cache;
    if (this.inflight) return this.inflight;

    this.inflight = this.discover(signal)
      .then((result) => {
        this.cache = result;
        this.cachedAt = Date.now();
        return result;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  invalidate(): void {
    this.cache = null;
    this.cachedAt = 0;
  }

  private async discover(signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    const warnings: string[] = [];
    const warn = (message: string) => {
      if (!warnings.includes(message)) warnings.push(message);
    };

    const [core, groups, crds] = await Promise.all([
      kubeRequest<RawApiResourceList>(this.kc, "/api/v1", { signal }),
      kubeRequest<RawApiGroupList>(this.kc, "/apis", { signal }).catch((error) => {
        if (signal?.aborted) throw error;
        console.warn("[discovery] /apis failed", error);
        warn(`API group list (/apis): ${describeError(error)}`);
        return { groups: [] } as RawApiGroupList;
      }),
      kubeRequest<RawCrdList>(this.kc, "/apis/apiextensions.k8s.io/v1/customresourcedefinitions", { signal }).catch(
        (error) => {
          if (signal?.aborted) throw error;
          console.warn("[discovery] CRD inventory failed", error);
          warn(`CustomResourceDefinitions: ${describeError(error)}`);
          return { items: [] as RawCrd[] };
        },
      ),
    ]);

    // Bounded fan-out: clusters with 40–60 API groups used to fire that many
    // requests at once, each with its own connection setup.
    const groupResults = await mapWithConcurrency(groups.groups ?? [], 6, async (group) => {
      const preferred = group.preferredVersion ?? group.versions?.[0];
      if (!preferred) return { list: null, warning: `${group.name}: no served API version` };
      try {
        return {
          list: await kubeRequest<RawApiResourceList>(this.kc, `/apis/${preferred.groupVersion}`, { signal }),
        };
      } catch (error) {
        if (signal?.aborted) throw error;
        console.warn("[discovery] group failed", preferred.groupVersion, error);
        return { list: null, warning: `${preferred.groupVersion}: ${describeError(error)}` };
      }
    });

    const groupLists: RawApiResourceList[] = [];
    for (const result of groupResults) {
      if (result.warning) warn(result.warning);
      if (result.list) groupLists.push(result.list);
    }

    const resources = buildDiscoveredResources(
      { groupVersion: core.groupVersion || "v1", resources: core.resources ?? [] },
      groupLists,
      crds.items ?? [],
    );
    return { resources, warnings };
  }
}
