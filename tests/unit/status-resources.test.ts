import { describe, expect, it } from "vitest";
import {
  cachedResourceStatus,
  conditionToneFor,
  cronJobStatus,
  daemonSetStatus,
  eventStatus,
  hpaStatus,
  ingressStatus,
  isBuiltinApiVersion,
  jobStatus,
  nodeStatus,
  pdbStatus,
  podStatus,
  pvStatus,
  pvcStatus,
  resourceStatus,
  serviceStatus,
  workloadStatus,
  crdStatus,
} from "../../src/renderer/lib/status";

/**
 * These assertions follow the product rules in AGENTS.md / Radar, not the
 * current implementation:
 * - deletion wins over everything, then a broken container, then the phase;
 * - a container waiting reason beats a "Running" phase;
 * - readiness counts app containers only;
 * - a workload whose controller has not observed the latest generation is
 *   "Updating", and nothing serving is an error.
 */

const pod = (patch: Record<string, any> = {}) => ({
  apiVersion: "v1",
  kind: "Pod",
  metadata: { name: "web-1", namespace: "default" },
  spec: { containers: [{ name: "app" }] },
  status: { phase: "Running", containerStatuses: [{ name: "app", ready: true }] },
  ...patch,
});

describe("podStatus", () => {
  it("lets deletion win over a broken container", () => {
    const status = podStatus(
      pod({
        metadata: { name: "web-1", deletionTimestamp: "2026-01-01T00:00:00Z" },
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", state: { waiting: { reason: "CrashLoopBackOff" } } }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Terminating", tone: "warning" });
  });

  it("reports the container waiting reason instead of a green phase", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [
            { name: "app", state: { waiting: { reason: "CrashLoopBackOff", message: "back-off 10s" } } },
          ],
        },
      }),
    );
    expect(status).toEqual({ text: "CrashLoopBackOff", tone: "error", detail: "back-off 10s" });
  });

  it("reports a failed terminated container", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", state: { terminated: { reason: "OOMKilled" } } }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "OOMKilled", tone: "error" });
  });

  it("surfaces an init container failure", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          initContainerStatuses: [{ name: "init-db", state: { terminated: { reason: "Error" } } }],
          containerStatuses: [{ name: "app", ready: true }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Error", tone: "error", detail: "init-db" });
  });

  it("keeps a Running-phase pod in PodInitializing while a container waits", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [
            { name: "app", state: { waiting: { reason: "PodInitializing", message: "waiting for init" } } },
          ],
        },
      }),
    );
    expect(status).toEqual({ text: "PodInitializing", tone: "warning", detail: "waiting for init" });
  });

  it("keeps a Running-phase pod in PodInitializing while an init container runs", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          initContainerStatuses: [{ name: "init-db", state: { running: {} } }],
          containerStatuses: [{ name: "app", ready: false }],
        },
      }),
    );
    expect(status).toEqual({ text: "PodInitializing", tone: "warning", detail: "Init container init-db" });
  });

  it("surfaces an ephemeral container failure", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", ready: true }],
          ephemeralContainerStatuses: [
            { name: "debugger", state: { waiting: { reason: "CrashLoopBackOff", message: "debug failed" } } },
          ],
        },
      }),
    );
    expect(status).toEqual({ text: "CrashLoopBackOff", tone: "error", detail: "debug failed" });
  });

  it("does not count ephemeral containers towards app readiness", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", ready: false }],
          ephemeralContainerStatuses: [{ name: "debugger", ready: true, state: { running: {} } }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Running (0/1)", tone: "warning" });
  });

  it("stays green when an ephemeral container finished successfully", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", ready: true }],
          ephemeralContainerStatuses: [{ name: "debugger", state: { terminated: { reason: "Completed" } } }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Running", tone: "success" });
  });

  it("does not let a starting debug container downgrade a healthy pod", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          containerStatuses: [{ name: "app", ready: true }],
          ephemeralContainerStatuses: [
            { name: "debugger", state: { waiting: { reason: "ContainerCreating" } } },
          ],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Running", tone: "success" });
  });

  it("counts readiness only for app containers", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Running",
          initContainerStatuses: [{ name: "init-db", ready: true }],
          containerStatuses: [{ name: "app", ready: false }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Running (0/1)", tone: "warning" });
  });

  it("shows partial readiness for a multi-container pod", () => {
    const status = podStatus(
      pod({
        spec: { containers: [{ name: "app" }, { name: "sidecar" }] },
        status: {
          phase: "Running",
          containerStatuses: [
            { name: "app", ready: true },
            { name: "sidecar", ready: false },
          ],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Running (1/2)", tone: "warning" });
  });

  it("maps a succeeded pod to Completed", () => {
    expect(podStatus(pod({ status: { phase: "Succeeded" } }))).toMatchObject({
      text: "Completed",
      tone: "info",
    });
  });

  it("keeps the eviction reason on a failed pod", () => {
    expect(
      podStatus(pod({ status: { phase: "Failed", reason: "Evicted", message: "The node was low on resource" } })),
    ).toMatchObject({ text: "Evicted", tone: "error" });
  });

  it("explains a failed pod with a non-Failed reason", () => {
    const status = podStatus(
      pod({ status: { phase: "Failed", reason: "NodeAffinity", message: "node not found" } }),
    );
    expect(status).toMatchObject({ text: "Failed", tone: "error" });
    expect(status.detail).toContain("NodeAffinity");
    expect(status.detail).toContain("node not found");
  });

  it("names the pending blocker when the scheduler has not placed the pod", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Pending",
          conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable", message: "no nodes" }],
        },
      }),
    );
    expect(status).toMatchObject({ text: "Scheduling", tone: "warning", detail: "Unschedulable" });
  });

  it("shows the container waiting reason for a pending pod", () => {
    const status = podStatus(
      pod({
        status: {
          phase: "Pending",
          containerStatuses: [
            { name: "app", state: { waiting: { reason: "ContainerCreating", message: "pulling image" } } },
          ],
        },
      }),
    );
    expect(status).toEqual({ text: "ContainerCreating", tone: "warning", detail: "pulling image" });
  });

  it("falls back to Pending when nothing more specific is known", () => {
    expect(podStatus(pod({ status: { phase: "Pending" } }))).toMatchObject({
      text: "Pending",
      tone: "warning",
    });
  });

  it("surfaces the reason for an Unknown phase", () => {
    expect(
      podStatus(pod({ status: { phase: "Unknown", reason: "NodeLost", message: "node stopped reporting" } })),
    ).toMatchObject({ text: "NodeLost", tone: "warning" });
  });
});

describe("workloadStatus", () => {
  const deployment = (patch: Record<string, any> = {}) => ({
    apiVersion: "apps/v1",
    kind: "Deployment",
    metadata: { name: "web", generation: 2 },
    spec: { replicas: 3 },
    status: {
      observedGeneration: 2,
      readyReplicas: 3,
      availableReplicas: 3,
      updatedReplicas: 3,
    },
    ...patch,
  });

  it("is green when every replica is ready and observed", () => {
    expect(workloadStatus(deployment())).toMatchObject({ text: "Running", tone: "success" });
  });

  it("treats an unobserved generation as Updating", () => {
    expect(
      workloadStatus(deployment({ metadata: { name: "web", generation: 3 }, status: {
        observedGeneration: 2,
        readyReplicas: 3,
        availableReplicas: 3,
        updatedReplicas: 3,
      } })),
    ).toMatchObject({ text: "Updating", tone: "warning" });
  });

  it("is an error when nothing is serving", () => {
    expect(
      workloadStatus(
        deployment({ status: { observedGeneration: 2, readyReplicas: 0, updatedReplicas: 3 } }),
      ),
    ).toMatchObject({ text: "Not ready", tone: "error" });
  });

  it("is Updating while replicas are being replaced", () => {
    expect(
      workloadStatus(
        deployment({ status: { observedGeneration: 2, readyReplicas: 2, availableReplicas: 2, updatedReplicas: 3 } }),
      ),
    ).toMatchObject({ text: "Updating", tone: "warning" });
  });

  it("treats a stalled rollout as a failure", () => {
    expect(
      workloadStatus(
        deployment({
          status: {
            observedGeneration: 2,
            readyReplicas: 1,
            updatedReplicas: 1,
            conditions: [{ type: "Progressing", status: "False", reason: "ProgressDeadlineExceeded" }],
          },
        }),
      ),
    ).toMatchObject({ text: "ProgressDeadlineExceeded", tone: "error" });
  });

  it("treats ReplicaFailure as a failure", () => {
    expect(
      workloadStatus(
        deployment({
          status: {
            observedGeneration: 2,
            readyReplicas: 3,
            updatedReplicas: 3,
            conditions: [{ type: "ReplicaFailure", status: "True", reason: "FailedCreate" }],
          },
        }),
      ),
    ).toMatchObject({ text: "Failed", tone: "error", detail: "FailedCreate" });
  });

  it("shows a deliberately scaled-down workload as neutral", () => {
    expect(
      workloadStatus(deployment({ spec: { replicas: 0 }, status: { observedGeneration: 2 } })),
    ).toMatchObject({ text: "Scaled to 0", tone: "neutral" });
  });
});

describe("daemonSetStatus", () => {
  const daemonSet = (patch: Record<string, any> = {}) => ({
    apiVersion: "apps/v1",
    kind: "DaemonSet",
    metadata: { name: "agent", generation: 4 },
    status: {
      observedGeneration: 4,
      desiredNumberScheduled: 3,
      numberReady: 3,
      updatedNumberScheduled: 3,
      numberUnavailable: 0,
    },
    ...patch,
  });

  it("is green when every scheduled node has a ready pod", () => {
    expect(daemonSetStatus(daemonSet())).toMatchObject({ text: "Running", tone: "success" });
  });

  it("is an error when nothing is ready", () => {
    expect(
      daemonSetStatus(daemonSet({ status: { observedGeneration: 4, desiredNumberScheduled: 3, numberReady: 0 } })),
    ).toMatchObject({ text: "Not ready", tone: "error" });
  });

  it("is Updating while pods are unavailable", () => {
    expect(
      daemonSetStatus(
        daemonSet({
          status: {
            observedGeneration: 4,
            desiredNumberScheduled: 3,
            numberReady: 3,
            updatedNumberScheduled: 3,
            numberUnavailable: 1,
          },
        }),
      ),
    ).toMatchObject({ text: "Updating", tone: "warning" });
  });

  it("says so when no node matches the selector", () => {
    expect(
      daemonSetStatus(daemonSet({ status: { desiredNumberScheduled: 0 } })),
    ).toMatchObject({ text: "No nodes", tone: "neutral" });
  });

  it("treats an unobserved generation as Updating", () => {
    expect(
      daemonSetStatus(daemonSet({ metadata: { name: "agent", generation: 5 } })),
    ).toMatchObject({ text: "Updating", tone: "warning" });
  });
});

describe("jobStatus", () => {
  it("reports the failure condition", () => {
    expect(
      jobStatus({
        status: { failed: 3, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded" }] },
      }),
    ).toMatchObject({ text: "Failed", tone: "error", detail: "BackoffLimitExceeded" });
  });

  it("reports success before a leftover failure count", () => {
    expect(jobStatus({ status: { succeeded: 1, failed: 3 } })).toMatchObject({
      text: "Completed",
      tone: "success",
    });
  });

  it("reports an active job and a pending one", () => {
    expect(jobStatus({ status: { active: 1 } })).toMatchObject({ text: "Running", tone: "info" });
    expect(jobStatus({})).toMatchObject({ text: "Pending", tone: "neutral" });
  });

  it("counts failures when the job never started", () => {
    expect(jobStatus({ status: { failed: 2 } })).toMatchObject({ text: "2 failed", tone: "error" });
  });
});

describe("cronJobStatus", () => {
  it("shows suspension and active runs", () => {
    expect(cronJobStatus({ spec: { suspend: true }, status: { active: [{}] } })).toMatchObject({
      text: "Suspended",
      tone: "warning",
    });
    expect(cronJobStatus({ status: { active: [{}, {}] } })).toMatchObject({
      text: "2 active",
      tone: "info",
    });
    expect(cronJobStatus({})).toMatchObject({ text: "Ready", tone: "success" });
  });
});

describe("nodeStatus", () => {
  it("is Ready only with a True Ready condition", () => {
    expect(
      nodeStatus({ status: { conditions: [{ type: "Ready", status: "True" }] } }),
    ).toMatchObject({ text: "Ready", tone: "success" });
    expect(
      nodeStatus({
        status: { conditions: [{ type: "Ready", status: "False", reason: "KubeletNotReady" }] },
      }),
    ).toMatchObject({ text: "NotReady", tone: "error", detail: "KubeletNotReady" });
    expect(nodeStatus({})).toMatchObject({ text: "Unknown", tone: "warning" });
  });

  it("surfaces a cordoned node instead of calling it Ready", () => {
    const status = nodeStatus({
      spec: { unschedulable: true },
      status: { conditions: [{ type: "Ready", status: "True", reason: "KubeletReady" }] },
    });
    expect(status).toMatchObject({ text: "Scheduling disabled", tone: "warning" });
    expect(status.detail).toContain("no new pods");
    expect(status.detail).toContain("KubeletReady");
  });
});

describe("storage, service and policy statuses", () => {
  it("maps PVC and PV phases", () => {
    expect(pvcStatus({ status: { phase: "Bound" } })).toMatchObject({ text: "Bound", tone: "success" });
    expect(pvcStatus({ status: { phase: "Lost" } })).toMatchObject({ text: "Lost", tone: "error" });
    expect(pvcStatus({})).toMatchObject({ text: "Pending", tone: "warning" });
    expect(pvStatus({ status: { phase: "Available" } })).toMatchObject({ text: "Available", tone: "success" });
    expect(pvStatus({ status: { phase: "Failed" } })).toMatchObject({ text: "Failed", tone: "error" });
    expect(pvStatus({ status: { phase: "Released" } })).toMatchObject({ text: "Released", tone: "warning" });
  });

  it("shows the service type as its status", () => {
    expect(serviceStatus({ spec: { type: "LoadBalancer" } })).toMatchObject({ tone: "violet" });
    expect(serviceStatus({ spec: { type: "NodePort" } })).toMatchObject({ tone: "violet" });
    expect(serviceStatus({ spec: { type: "ExternalName" } })).toMatchObject({ text: "ExternalName", tone: "info" });
    expect(serviceStatus({})).toMatchObject({ text: "ClusterIP", tone: "info" });
  });

  it("orders CRD status: termination, then names, then establishment", () => {
    expect(
      crdStatus({ metadata: { deletionTimestamp: "2026-01-01T00:00:00Z" } }),
    ).toMatchObject({ text: "Terminating", tone: "warning" });
    expect(
      crdStatus({
        status: {
          conditions: [
            { type: "NamesAccepted", status: "False", reason: "InvalidName" },
            { type: "Established", status: "True" },
          ],
        },
      }),
    ).toMatchObject({ text: "InvalidName", tone: "error" });
    expect(
      crdStatus({
        status: { conditions: [{ type: "Established", status: "False", reason: "NotEstablished" }] },
      }),
    ).toMatchObject({ text: "NotEstablished", tone: "error" });
    expect(
      crdStatus({ status: { conditions: [{ type: "Established", status: "True" }] } }),
    ).toMatchObject({ text: "Established", tone: "success" });
    expect(crdStatus({})).toMatchObject({ text: "Unknown", tone: "neutral" });
  });

  it("maps ingress, HPA, PDB and events", () => {
    expect(
      ingressStatus({ status: { loadBalancer: { ingress: [{ ip: "1.2.3.4" }] } } }),
    ).toMatchObject({ text: "Ready", tone: "success" });
    expect(ingressStatus({})).toMatchObject({ text: "Pending", tone: "warning" });

    expect(
      hpaStatus({ status: { currentReplicas: 1, desiredReplicas: 3 } }),
    ).toMatchObject({ text: "Scaling 1→3", tone: "info" });
    expect(
      hpaStatus({ status: { currentReplicas: 2, desiredReplicas: 2 } }),
    ).toMatchObject({ text: "2 / 2", tone: "success" });
    expect(
      hpaStatus({
        status: { currentReplicas: 1, desiredReplicas: 1, conditions: [{ type: "AbleToScale", status: "False", reason: "FailedGetScale" }] },
      }),
    ).toMatchObject({ text: "Scaling issue", tone: "error", detail: "FailedGetScale" });

    expect(pdbStatus({ status: { disruptionsAllowed: 0 } })).toMatchObject({
      text: "No disruptions allowed",
      tone: "warning",
    });
    expect(pdbStatus({ status: { disruptionsAllowed: 2 } })).toMatchObject({
      text: "2 disruptions allowed",
      tone: "success",
    });

    expect(eventStatus({ type: "Warning" })).toMatchObject({ text: "Warning", tone: "warning" });
    expect(eventStatus({ type: "Normal" })).toMatchObject({ text: "Normal", tone: "info" });
  });
});

describe("resourceStatus routing", () => {
  it("recognises built-in API groups and rejects custom ones", () => {
    expect(isBuiltinApiVersion(undefined)).toBe(true);
    expect(isBuiltinApiVersion("v1")).toBe(true);
    expect(isBuiltinApiVersion("apps/v1")).toBe(true);
    expect(isBuiltinApiVersion("metrics.k8s.io/v1beta1")).toBe(true);
    expect(isBuiltinApiVersion("helm.sh/v1")).toBe(false);
    expect(isBuiltinApiVersion("example.com/v1")).toBe(false);
    expect(isBuiltinApiVersion("metalmonk.example.com/v1")).toBe(false);
  });

  it("routes built-in kinds case-insensitively", () => {
    expect(
      resourceStatus(
        {
          apiVersion: "apps/v1",
          kind: "Deployment",
          metadata: { generation: 1 },
          spec: { replicas: 2 },
          status: { observedGeneration: 1, readyReplicas: 2, availableReplicas: 2, updatedReplicas: 2 },
        },
        "Deployment",
      ),
    ).toMatchObject({ text: "Running", tone: "success" });

    expect(
      resourceStatus({ apiVersion: "v1", kind: "Pod", status: { phase: "Succeeded" } }, "pods"),
    ).toMatchObject({ text: "Completed", tone: "info" });
  });

  it("never applies a built-in status mapping to a CRD that reuses the kind", () => {
    const status = resourceStatus(
      {
        apiVersion: "example.com/v1",
        kind: "Deployment",
        spec: { replicas: 3 },
        status: { replicas: 3, readyReplicas: 1 },
      },
      "Deployment",
    );
    expect(status).toMatchObject({ text: "1/3 Ready", tone: "warning" });
  });

  it("falls back to the generic mapping for unknown kinds", () => {
    expect(
      resourceStatus({ apiVersion: "v1", kind: "ConfigMap" }),
    ).toMatchObject({ text: "—", tone: "neutral" });
  });
});

describe("conditionToneFor", () => {
  it("inverts negative conditions such as pressure", () => {
    expect(conditionToneFor({ type: "DiskPressure", status: "True" })).toBe("error");
    expect(conditionToneFor({ type: "DiskPressure", status: "False" })).toBe("success");
    expect(conditionToneFor({ type: "DiskPressure", status: "Unknown" })).toBe("neutral");
  });

  it("keeps a preparing condition amber and a broken one red", () => {
    expect(conditionToneFor({ type: "Ready", status: "False", reason: "Preparing" })).toBe("warning");
    expect(conditionToneFor({ type: "Ready", status: "False", reason: "Error" })).toBe("error");
    expect(conditionToneFor({ type: "Ready", status: "True" })).toBe("success");
    expect(conditionToneFor({ type: "Ready", status: "Unknown" })).toBe("neutral");
  });
});

describe("cachedResourceStatus", () => {
  it("reuses the result for an unchanged object and kind", () => {
    const object = { apiVersion: "v1", kind: "Pod", status: { phase: "Running" }, spec: { containers: [] } };
    const first = cachedResourceStatus(object);
    const second = cachedResourceStatus(object);
    expect(second).toBe(first);
  });

  it("recomputes for another kind or a replaced object", () => {
    const object = { apiVersion: "v1", kind: "Pod", status: { phase: "Running" } };
    const asPod = cachedResourceStatus(object);
    const asNode = cachedResourceStatus(object, "Node");
    expect(asNode).not.toBe(asPod);
    expect(asNode.text).toBe("Unknown");

    const replaced = { ...object };
    expect(cachedResourceStatus(replaced)).not.toBe(asPod);
  });
});
