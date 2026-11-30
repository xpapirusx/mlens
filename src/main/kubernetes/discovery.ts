import type { KubeConfig } from "@kubernetes/client-node";
import type { ApiResourceInfo, DiscoveryPhase, ResourceDiscoveryResult } from "@shared/types";
import { kubeRequest } from "./http";
import { buildDiscoveredResources, type RawApiResourceList, type RawCrd } from "./discovery-build";
import { mapWithConcurrency } from "./concurrency";

interface RawApiGroup {
  name: string;
  versions: Array<{ groupVersion: string; version: string }>;
  preferredVersion?: { groupVersion: string; version: string };
}

interface RawApiGroupList {
  groups: RawApiGroup[];
}

interface RawCrdList {
  items: RawCrd[];
}

/**
 * Core + built-in/aggregated groups, resolved before the CRD-served groups.
 * Kept between the two discovery phases so `full` does not repeat the requests.
 */
interface BaseDiscovery {
  at: number;
  core: RawApiResourceList;
  crds: RawCrd[];
  builtinLists: RawApiResourceList[];
  /** Groups served by a CRD: fetched only in the `full` phase. */
  crdGroups: RawApiGroup[];
  warnings: string[];
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class DiscoveryService {
  private cache: ResourceDiscoveryResult | null = null;
  private cachedAt = 0;
  private baseCache: BaseDiscovery | null = null;
  /** Bumped by a forced refresh; stale in-flight work never overwrites caches. */
  private epoch = 0;
  private baseInflight: { epoch: number; promise: Promise<BaseDiscovery> } | null = null;
  private fullInflight: { epoch: number; promise: Promise<ResourceDiscoveryResult> } | null = null;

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
   *
   * `phase: "base"` returns core/built-in resources only (no CRD group lists),
   * so the standard catalog paints before a 100+ group CRD inventory. The
   * subsequent `"full"` call reuses that base and fetches only the CRD groups.
   */
  async getDetailed(
    force = false,
    signal?: AbortSignal,
    phase: DiscoveryPhase = "full",
  ): Promise<ResourceDiscoveryResult> {
    if (phase === "base") return this.getBaseDetailed(force, signal);
    return this.getFullDetailed(force, signal);
  }

  private reset(): void {
    this.epoch += 1;
    this.cache = null;
    this.cachedAt = 0;
    this.baseCache = null;
    this.baseInflight = null;
    this.fullInflight = null;
  }

  private cacheFresh(at: number): boolean {
    return Date.now() - at < this.ttlMs;
  }

  private async getBaseDetailed(force: boolean, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    // `getBase(force)` resets the shared caches/epoch when forced.
    const base = await this.getBase(force, signal);
    return { resources: this.buildBase(base), warnings: [...base.warnings] };
  }

  private async getFullDetailed(force: boolean, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    if (force) this.reset();
    if (!force && this.cache && this.cacheFresh(this.cachedAt)) return this.cache;

    const epoch = this.epoch;
    const base = await this.getBase(false, signal);
    // A forced refresh landed while the base was loading: retry against the
    // newer epoch instead of caching a mixed generation.
    if (epoch !== this.epoch) return this.getFullDetailed(false, signal);

    if (this.fullInflight?.epoch === this.epoch) return this.fullInflight.promise;

    let promise: Promise<ResourceDiscoveryResult>;
    promise = this.fetchFull(base, signal)
      .then((result) => {
        if (epoch === this.epoch) {
          this.cache = result;
          this.cachedAt = Date.now();
        }
        return result;
      })
      .finally(() => {
        if (this.fullInflight?.promise === promise) this.fullInflight = null;
      });
    this.fullInflight = { epoch, promise };
    return promise;
  }

  private async getBase(force: boolean, signal?: AbortSignal): Promise<BaseDiscovery> {
    if (force) this.reset();
    if (!force && this.baseCache && this.cacheFresh(this.baseCache.at)) return this.baseCache;

    const epoch = this.epoch;
    if (this.baseInflight?.epoch === epoch) return this.baseInflight.promise;

    let promise: Promise<BaseDiscovery>;
    promise = this.fetchBase(signal)
      .then((base) => {
        if (epoch === this.epoch) this.baseCache = base;
        return base;
      })
      .finally(() => {
        if (this.baseInflight?.promise === promise) this.baseInflight = null;
      });
    this.baseInflight = { epoch, promise };
    return promise;
  }

  private buildBase(base: BaseDiscovery): ApiResourceInfo[] {
    return buildDiscoveredResources(
      { groupVersion: base.core.groupVersion || "v1", resources: base.core.resources ?? [] },
      base.builtinLists,
      base.crds,
    );
  }

  private async fetchBase(signal?: AbortSignal): Promise<BaseDiscovery> {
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

    const crdGroupNames = new Set((crds.items ?? []).map((crd) => crd.spec.group));
    const allGroups = groups.groups ?? [];
    const builtinGroups = allGroups.filter((group) => !crdGroupNames.has(group.name));
    const crdGroups = allGroups.filter((group) => crdGroupNames.has(group.name));
    // Built-in and aggregated API groups are fetched first: the standard
    // catalog (Pods, Deployments, Nodes, metrics, …) is usable before any CRD
    // group is enumerated. The CRD list itself is one small request.
    const builtinLists = await this.fetchGroupLists(builtinGroups, signal, warn);

    return {
      at: Date.now(),
      core,
      crds: crds.items ?? [],
      builtinLists,
      crdGroups,
      warnings,
    };
  }

  private async fetchFull(base: BaseDiscovery, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    const warnings = [...base.warnings];
    const warn = (message: string) => {
      if (!warnings.includes(message)) warnings.push(message);
    };
    const crdLists = await this.fetchGroupLists(base.crdGroups, signal, warn);
    return {
      resources: buildDiscoveredResources(
        { groupVersion: base.core.groupVersion || "v1", resources: base.core.resources ?? [] },
        [...base.builtinLists, ...crdLists],
        base.crds,
      ),
      warnings,
    };
  }

  private async fetchGroupLists(
    groups: RawApiGroup[],
    signal: AbortSignal | undefined,
    warn: (message: string) => void,
  ): Promise<RawApiResourceList[]> {
    // Bounded fan-out: clusters with 40–60 API groups used to fire that many
    // requests at once, each with its own connection setup.
    const results = await mapWithConcurrency(groups, 6, async (group) => {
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

    const lists: RawApiResourceList[] = [];
    for (const result of results) {
      if (result.warning) warn(result.warning);
      if (result.list) lists.push(result.list);
    }
    return lists;
  }
}
