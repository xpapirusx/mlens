import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResourceInfo, ClusterId } from "@shared/types";
import type { ClusterConnection } from "../../src/main/kubernetes/session";

vi.mock("../../src/main/kubernetes/http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/main/kubernetes/http")>();
  return { ...actual, kubeRequest: vi.fn() };
});

import { KubeApiError, kubeRequest } from "../../src/main/kubernetes/http";
import { MetricsHistoryStore } from "../../src/main/kubernetes/metrics-history";

const CLUSTER = "cluster-1" as ClusterId;
const POD_METRICS = {
  group: "metrics.k8s.io",
  version: "v1beta1",
  apiVersion: "metrics.k8s.io/v1beta1",
  kind: "PodMetrics",
  plural: "pods",
  namespaced: true,
} as ApiResourceInfo;
const NODE_METRICS = {
  group: "metrics.k8s.io",
  version: "v1beta1",
  apiVersion: "metrics.k8s.io/v1beta1",
  kind: "NodeMetrics",
  plural: "nodes",
  namespaced: false,
} as ApiResourceInfo;

const podItem = (name: string, namespace: string, containers: Array<[string, string, string]>) => ({
  metadata: { name, namespace },
  containers: containers.map(([container, cpu, memory]) => ({
    name: container,
    usage: { cpu, memory },
  })),
});

const connection = (resources: ApiResourceInfo[]): ClusterConnection =>
  ({ kc: {}, discovery: { get: async () => resources } } as unknown as ClusterConnection);

const request = vi.mocked(kubeRequest as unknown as (...args: unknown[]) => Promise<unknown>);

const podHistory = () => ({
  clusterId: CLUSTER,
  kind: "Pod" as const,
  namespace: "default",
  name: "web-1",
});

beforeEach(() => {
  request.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MetricsHistoryStore — snapshots", () => {
  it("reads pod series sorted by container and parses CPU/memory quantities", async () => {
    request.mockImplementation(async (_kc, path) => {
      if (path === "/apis/metrics.k8s.io/v1beta1/pods") {
        return {
          items: [
            podItem("web-1", "default", [
              ["sidecar", "250m", "128Mi"],
              ["app", "1", "1.5Gi"],
            ]),
          ],
        };
      }
      throw new Error(`unexpected path ${path}`);
    });

    const store = new MetricsHistoryStore((id) =>
      id === CLUSTER ? connection([POD_METRICS]) : connection([]),
    );
    const history = await store.history(podHistory());

    expect(history).toMatchObject({
      kind: "Pod",
      name: "web-1",
      namespace: "default",
      intervalSeconds: 30,
      capacity: 120,
    });
    expect(history.collectionError).toBeUndefined();
    expect(history.series.map((series) => series.name)).toEqual(["app", "sidecar"]);
    expect(history.series[0].dataPoints[0]).toMatchObject({ cpu: 1000, memory: 1.5 * 1024 ** 3 });
    expect(history.series[1].dataPoints[0]).toMatchObject({ cpu: 250, memory: 128 * 1024 ** 2 });
  });

  it("reads a node series", async () => {
    request.mockImplementation(async (_kc, path) => {
      if (path === "/apis/metrics.k8s.io/v1beta1/pods") return { items: [] };
      if (path === "/apis/metrics.k8s.io/v1beta1/nodes") {
        return { items: [{ metadata: { name: "node-1" }, usage: { cpu: "2", memory: "4Gi" } }] };
      }
      throw new Error(`unexpected path ${path}`);
    });

    const store = new MetricsHistoryStore(() => connection([POD_METRICS, NODE_METRICS]));
    const history = await store.history({ clusterId: CLUSTER, kind: "Node", name: "node-1" });
    expect(history.series).toHaveLength(1);
    expect(history.series[0]).toMatchObject({ name: "node-1" });
    expect(history.series[0].dataPoints[0]).toMatchObject({ cpu: 2000, memory: 4 * 1024 ** 3 });
  });

  it("reports metrics.k8s.io as unavailable instead of inventing samples", async () => {
    const store = new MetricsHistoryStore(() => connection([]));
    const history = await store.history(podHistory());
    expect(history.unavailable).toBe(true);
    expect(history.series).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });

  it("returns no series for a pod that has not been sampled yet", async () => {
    request.mockImplementation(async () => ({ items: [] }));
    const store = new MetricsHistoryStore(() => connection([POD_METRICS]));
    const history = await store.history(podHistory());
    expect(history.series).toEqual([]);
    expect(history.unavailable).toBeUndefined();
  });

  it("aggregates node usage into one cluster series", async () => {
    request.mockImplementation(async (_kc, path) => {
      if (path === "/apis/metrics.k8s.io/v1beta1/nodes") {
        return {
          items: [
            { metadata: { name: "node-1" }, usage: { cpu: "2", memory: "4Gi" } },
            { metadata: { name: "node-2" }, usage: { cpu: "500m", memory: "1Gi" } },
          ],
        };
      }
      throw new Error(`unexpected path ${path}`);
    });
    const store = new MetricsHistoryStore(() => connection([NODE_METRICS]));
    const history = await store.clusterHistory({ clusterId: CLUSTER });
    expect(history.points).toHaveLength(1);
    expect(history.points[0]).toMatchObject({ cpu: 2500, memory: 5 * 1024 ** 3 });
    expect(history.intervalSeconds).toBe(30);
    expect(history.capacity).toBe(120);
  });

  it("reports cluster usage as unavailable without metrics.k8s.io", async () => {
    const store = new MetricsHistoryStore(() => connection([]));
    const history = await store.clusterHistory({ clusterId: CLUSTER });
    expect(history.unavailable).toBe(true);
    expect(history.points).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });
});

describe("MetricsHistoryStore — RBAC fallback and failures", () => {
  it("falls back to namespace-scoped pod listing on 403 and stops retrying cluster-wide", async () => {
    vi.useFakeTimers();
    const paths: string[] = [];
    request.mockImplementation(async (_kc, path) => {
      paths.push(String(path));
      if (path === "/apis/metrics.k8s.io/v1beta1/pods") {
        throw new KubeApiError("Access denied by RBAC: forbidden", 403, "Forbidden");
      }
      if (path === "/apis/metrics.k8s.io/v1beta1/namespaces/default/pods") {
        return { items: [podItem("web-1", "default", [["app", "100m", "64Mi"]])] };
      }
      throw new Error(`unexpected path ${path}`);
    });

    const store = new MetricsHistoryStore(() => connection([POD_METRICS]));
    const first = await store.history(podHistory());
    expect(first.series).toHaveLength(1);
    expect(paths).toEqual([
      "/apis/metrics.k8s.io/v1beta1/pods",
      "/apis/metrics.k8s.io/v1beta1/namespaces/default/pods",
    ]);

    await vi.advanceTimersByTimeAsync(26_000);
    await store.history(podHistory());
    expect(paths.filter((path) => path === "/apis/metrics.k8s.io/v1beta1/pods")).toHaveLength(1);
    expect(
      paths.filter((path) => path === "/apis/metrics.k8s.io/v1beta1/namespaces/default/pods"),
    ).toHaveLength(2);
    store.stop(CLUSTER);
  });

  it("keeps already collected samples when a later collection fails", async () => {
    vi.useFakeTimers();
    request.mockImplementation(async () => ({
      items: [podItem("web-1", "default", [["app", "100m", "64Mi"]])],
    }));
    const store = new MetricsHistoryStore(() => connection([POD_METRICS]));
    const first = await store.history(podHistory());
    expect(first.series[0].dataPoints).toHaveLength(1);

    request.mockImplementation(async () => {
      throw new Error("metrics-server went away");
    });
    await vi.advanceTimersByTimeAsync(31_000);

    const later = await store.history(podHistory());
    expect(later.series[0].dataPoints).toHaveLength(1);
    expect(later.collectionError).toContain("metrics-server went away");
    store.stop(CLUSTER);
  });
});

describe("MetricsHistoryStore — request validation", () => {
  const store = new MetricsHistoryStore(() => connection([POD_METRICS]));

  it("rejects kinds without metrics", async () => {
    await expect(
      store.history({ clusterId: CLUSTER, kind: "Deployment" as never, name: "web" }),
    ).rejects.toThrow(/only for Pods and Nodes/);
  });

  it("requires a name and a pod namespace", async () => {
    await expect(store.history({ clusterId: CLUSTER, kind: "Pod", name: "  " })).rejects.toThrow(
      /name is required/,
    );
    await expect(store.history({ clusterId: CLUSTER, kind: "Pod", name: "web-1" })).rejects.toThrow(
      /namespace is required/,
    );
  });
});
