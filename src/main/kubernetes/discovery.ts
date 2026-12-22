import type { KubeConfig } from "@kubernetes/client-node";
import type {
  ApiResourceInfo,
  DiscoveryPhase,
  DiscoveryProgress,
  ResourceDiscoveryResult,
} from "@shared/types";
import { kubeRequest } from "./http";
import { buildDiscoveredResources, type RawApiResourceList, type RawCrd } from "./discovery-build";
import { mapWithConcurrency } from "./concurrency";
import { BUILTIN_GROUPS } from "@shared/resource-categories";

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

interface CrdInventory {
  crds: RawCrd[];
  warning?: string;
}

/**
 * Core + built-in/aggregated groups, resolved before the CRD-served groups.
 * Kept between the two discovery phases so `full` does not repeat the requests.
 * The CRD inventory request starts with the base phase but is awaited only by
 * `full`: its response can be tens of megabytes and must not delay the
 * built-in catalog.
 */
interface BaseDiscovery {
  at: number;
  core: RawApiResourceList;
  crds: Promise<CrdInventory>;
  builtinLists: RawApiResourceList[];
  /** Every group from `/apis`, used by `full` to find the CRD-served ones. */
  groups: RawApiGroup[];
  warnings: string[];
}

/** Group list fan-out during discovery (the request governor also caps it). */
const DISCOVERY_CONCURRENCY = 16;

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
  /** Owned by ClusterManager: streams phase progress to the renderer. */
  onProgress?: (progress: Omit<DiscoveryProgress, "clusterId">) => void;
  private progressAt = 0;

  constructor(
    private readonly kc: KubeConfig,
    private readonly ttlMs = 5 * 60_000,
  ) {}

  private emitProgress(
    phase: DiscoveryPhase,
    done: number,
    total: number,
    force = false,
  ): void {
    if (!this.onProgress) return;
    const now = Date.now();
    // Coalesce huge CRD inventories: at most one update per ~80ms, while phase
    // boundaries and the final count are always delivered.
    if (!force && done > 0 && done < total && now - this.progressAt < 80) return;
    this.progressAt = now;
    this.onProgress({ phase, done: Math.max(0, done), total: Math.max(0, total) });
  }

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
      [],
    );
  }

  private async fetchBase(signal?: AbortSignal): Promise<BaseDiscovery> {
    const warnings: string[] = [];
    const warn = (message: string) => {
      if (!warnings.includes(message)) warnings.push(message);
    };

    // The CRD inventory can be 10+ MB; start it now but do not await it here.
    // The built-in catalog must paint as soon as /api/v1, /apis and the
    // built-in group lists answer.
    const crds: Promise<CrdInventory> = kubeRequest<RawCrdList>(
      this.kc,
      "/apis/apiextensions.k8s.io/v1/customresourcedefinitions",
      { signal, kind: "discovery" },
    )
      .then((list) => ({ crds: list.items ?? [] }))
      .catch((error) => {
        if (!signal?.aborted) console.warn("[discovery] CRD inventory failed", error);
        return {
          crds: [] as RawCrd[],
          warning: `CustomResourceDefinitions: ${describeError(error)}`,
        };
      });

    const [core, groups] = await Promise.all([
      kubeRequest<RawApiResourceList>(this.kc, "/api/v1", { signal, kind: "discovery" }),
      kubeRequest<RawApiGroupList>(this.kc, "/apis", { signal, kind: "discovery" }).catch((error) => {
        if (signal?.aborted) throw error;
        console.warn("[discovery] /apis failed", error);
        warn(`API group list (/apis): ${describeError(error)}`);
        return { groups: [] } as RawApiGroupList;
      }),
    ]);

    const allGroups = groups.groups ?? [];
    // Built-in and aggregated API groups are known by name and do not need the
    // CRD inventory: fetch them right away for the standard catalog.
    const builtinGroups = allGroups.filter((group) => BUILTIN_GROUPS.has(group.name));
    const builtinTasks = this.groupTasks(builtinGroups, warn);
    // One unit for `/api/v1` + `/apis`, one per built-in group version.
    const baseTotal = 1 + builtinTasks.length;
    this.emitProgress("base", 1, baseTotal, true);
    let builtinDone = 0;
    const builtinLists = await this.fetchGroupTasks(builtinTasks, signal, warn, () => {
      builtinDone += 1;
      this.emitProgress("base", 1 + builtinDone, baseTotal);
    });
    this.emitProgress("base", baseTotal, baseTotal, true);

    return {
      at: Date.now(),
      core,
      crds,
      builtinLists,
      groups: allGroups,
      warnings,
    };
  }

  private async fetchFull(base: BaseDiscovery, signal?: AbortSignal): Promise<ResourceDiscoveryResult> {
    const warnings = [...base.warnings];
    const warn = (message: string) => {
      if (!warnings.includes(message)) warnings.push(message);
    };
    const inventory = await base.crds;
    if (inventory.warning) warn(inventory.warning);
    const crdGroupNames = new Set(inventory.crds.map((crd) => crd.spec.group));
    // A group outside the built-in list that is not backed by a CRD is an
    // aggregated API managed elsewhere: fetch it in the full phase too.
    const extraBuiltinGroups = base.groups.filter(
      (group) => !BUILTIN_GROUPS.has(group.name) && !crdGroupNames.has(group.name),
    );
    const crdGroups = base.groups.filter((group) => crdGroupNames.has(group.name));
    const extraTasks = this.groupTasks(extraBuiltinGroups, warn);
    const crdTasks = this.groupTasks(crdGroups, warn);
    const fullTotal = extraTasks.length + crdTasks.length;
    let fullDone = 0;
    this.emitProgress("full", 0, fullTotal, true);
    const advance = () => {
      fullDone += 1;
      this.emitProgress("full", fullDone, fullTotal);
    };
    const [extraBuiltinLists, crdLists] = await Promise.all([
      this.fetchGroupTasks(extraTasks, signal, warn, advance),
      this.fetchGroupTasks(crdTasks, signal, warn, advance),
    ]);
    if (fullTotal > 0) this.emitProgress("full", fullTotal, fullTotal, true);
    return {
      resources: buildDiscoveredResources(
        { groupVersion: base.core.groupVersion || "v1", resources: base.core.resources ?? [] },
        [...base.builtinLists, ...extraBuiltinLists, ...crdLists],
        inventory.crds,
      ),
      warnings,
    };
  }

  /**
   * A kind can live only in a non-preferred version of a group (CAPI-style
   * groups often serve v1 plus v1beta1/v1alpha1 with different CRDs), so list
   * every served version. Preferred first: buildDiscoveredResources keeps the
   * first entry per group/kind, so a kind served in several versions keeps the
   * preferred apiVersion.
   */
  private groupTasks(
    groups: RawApiGroup[],
    warn: (message: string) => void,
  ): Array<{ groupName: string; groupVersion: string }> {
    const tasks: Array<{ groupName: string; groupVersion: string }> = [];
    for (const group of groups) {
      const preferred = group.preferredVersion?.groupVersion;
      const ordered: string[] = [];
      if (preferred) ordered.push(preferred);
      for (const version of group.versions ?? []) {
        if (!ordered.includes(version.groupVersion)) ordered.push(version.groupVersion);
      }
      if (ordered.length === 0) {
        warn(`${group.name}: no served API version`);
        continue;
      }
      for (const groupVersion of ordered) tasks.push({ groupName: group.name, groupVersion });
    }
    return tasks;
  }

  private async fetchGroupTasks(
    tasks: Array<{ groupName: string; groupVersion: string }>,
    signal: AbortSignal | undefined,
    warn: (message: string) => void,
    onTaskDone?: () => void,
  ): Promise<RawApiResourceList[]> {
    const results = await mapWithConcurrency(tasks, DISCOVERY_CONCURRENCY, async (task) => {
      try {
        return {
          list: await kubeRequest<RawApiResourceList>(this.kc, `/apis/${task.groupVersion}`, { signal, kind: "discovery" }),
        };
      } catch (error) {
        if (signal?.aborted) throw error;
        console.warn("[discovery] group version failed", task.groupVersion, error);
        return { list: null, warning: `${task.groupVersion}: ${describeError(error)}` };
      } finally {
        onTaskDone?.();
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
