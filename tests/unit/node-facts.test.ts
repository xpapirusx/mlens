import { describe, expect, it } from "vitest";
import { nodeConditionSummary, nodeRoles, nodeTaints } from "../../src/renderer/lib/columns";

describe("nodeRoles", () => {
  it("reads the node-role labels", () => {
    expect(
      nodeRoles({
        metadata: {
          labels: {
            "kubernetes.io/hostname": "worker-1",
            "node-role.kubernetes.io/control-plane": "",
            "node-role.kubernetes.io/worker": "",
          },
        },
      }),
    ).toEqual(["control-plane", "worker"]);
  });

  it("ignores the empty role suffix and non-role labels", () => {
    expect(
      nodeRoles({
        metadata: {
          labels: {
            "node-role.kubernetes.io/": "x",
            "topology.kubernetes.io/zone": "eu-1",
          },
        },
      }),
    ).toEqual([]);
  });

  it("returns no roles for a node without labels", () => {
    expect(nodeRoles({ metadata: {} })).toEqual([]);
    expect(nodeRoles({})).toEqual([]);
  });
});

describe("nodeTaints", () => {
  it("renders key=value:effect and key:effect, keeping the parts for the list", () => {
    expect(
      nodeTaints({
        spec: {
          taints: [
            { key: "dedicated", value: "gpu", effect: "NoSchedule" },
            { key: "node.kubernetes.io/unreachable", effect: "NoExecute" },
          ],
        },
      }),
    ).toEqual([
      {
        text: "dedicated=gpu:NoSchedule",
        effect: "NoSchedule",
        key: "dedicated",
        value: "gpu",
        timeAdded: undefined,
      },
      {
        text: "node.kubernetes.io/unreachable:NoExecute",
        effect: "NoExecute",
        key: "node.kubernetes.io/unreachable",
        value: undefined,
        timeAdded: undefined,
      },
    ]);
  });

  it("defaults a missing effect to All and returns an empty list", () => {
    expect(nodeTaints({ spec: { taints: [{ key: "maintenance" }] } })).toEqual([
      { text: "maintenance:All", effect: "All", key: "maintenance", value: undefined, timeAdded: undefined },
    ]);
    expect(nodeTaints({})).toEqual([]);
  });

  it("carries timeAdded through for the Overview list", () => {
    expect(
      nodeTaints({ spec: { taints: [{ key: "a", effect: "NoSchedule", timeAdded: "2026-12-01T00:00:00Z" }] } }),
    ).toEqual([
      {
        text: "a:NoSchedule",
        effect: "NoSchedule",
        key: "a",
        value: undefined,
        timeAdded: "2026-12-01T00:00:00Z",
      },
    ]);
  });
});

describe("nodeConditionSummary", () => {
  it("is healthy only when Ready is True and no pressure is reported", () => {
    expect(
      nodeConditionSummary({
        status: {
          conditions: [
            { type: "Ready", status: "True" },
            { type: "DiskPressure", status: "False" },
            { type: "MemoryPressure", status: "False" },
            { type: "NetworkUnavailable", status: "False" },
          ],
        },
      }),
    ).toEqual({ healthy: true, problems: [], text: "Healthy" });
  });

  it("treats a cordoned node as healthy; the status badge shows the cordon", () => {
    const summary = nodeConditionSummary({
      spec: { unschedulable: true },
      status: { conditions: [{ type: "Ready", status: "True" }] },
    });
    expect(summary.healthy).toBe(true);
    expect(summary.text).toBe("Healthy");
  });

  it("reports an unready node with its message", () => {
    const summary = nodeConditionSummary({
      status: {
        conditions: [{ type: "Ready", status: "False", message: "kubelet stopped posting status" }],
      },
    });
    expect(summary.healthy).toBe(false);
    expect(summary.problems).toEqual(["Node is NotReady: kubelet stopped posting status"]);
    expect(summary.text).toContain("Node is NotReady");
  });

  it("reports each active pressure condition once", () => {
    const summary = nodeConditionSummary({
      status: {
        conditions: [
          { type: "Ready", status: "True" },
          { type: "DiskPressure", status: "True", message: "disk almost full" },
          { type: "MemoryPressure", status: "True" },
          { type: "PIDPressure", status: "False" },
        ],
      },
    });
    expect(summary.healthy).toBe(false);
    expect(summary.problems).toEqual(["Disk pressure: disk almost full", "Memory pressure"]);
  });

  it("falls back to the readiness word when nothing else explains the state", () => {
    const summary = nodeConditionSummary({ status: { conditions: [] } });
    expect(summary.healthy).toBe(false);
    expect(summary.problems).toEqual([]);
    expect(summary.text).toBe("Unknown");
  });
});
