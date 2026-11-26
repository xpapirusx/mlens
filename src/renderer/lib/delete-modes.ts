import type { KubeObject } from "@shared/types";
import { isBuiltinApiVersion } from "./status";

export type DeleteMode = "delete" | "force_delete" | "force_finalize";

function podDeleteModes(pod: KubeObject): DeleteMode[] {
  const terminating = Boolean(pod.metadata?.deletionTimestamp);
  const finalizers = pod.metadata?.finalizers?.length ?? 0;
  const phase = String(pod.status?.phase ?? "");
  const terminal = phase === "Succeeded" || phase === "Failed" || phase === "Unknown";
  const grace = Number((pod.spec as Record<string, unknown> | undefined)?.terminationGracePeriodSeconds ?? 30);

  if (!terminating) {
    // A finished pod has nothing to force; a normal delete is enough.
    if (terminal) return ["delete"];
    return grace > 0 ? ["force_delete", "delete"] : ["delete"];
  }

  // A terminating pod with finalizers is stuck until they are cleared; a
  // grace-period delete cannot help. This mirrors Freelens' Force Finalize.
  if (finalizers > 0) return ["force_finalize"];
  if (terminal) return ["delete"];

  const statuses = (pod.status?.containerStatuses ?? []) as Array<Record<string, unknown>>;
  const active = statuses.some((status) => {
    const state = status.state as Record<string, unknown> | undefined;
    return Boolean(state?.running || state?.waiting);
  });
  return active || phase === "Running" ? ["force_delete"] : ["delete"];
}

/**
 * Delete actions offered for one resource, following Freelens:
 * - generic resources get Force Finalize only while terminating with
 *   finalizers; a normal Delete otherwise;
 * - Pods additionally offer Force Delete (grace period 0) while running and
 *   not already terminating.
 */
export function deleteModesFor(object: KubeObject, kind: string): DeleteMode[] {
  if (kind === "Pod" && isBuiltinApiVersion(object.apiVersion)) return podDeleteModes(object);
  const terminating = Boolean(object.metadata?.deletionTimestamp);
  const hasFinalizers = (object.metadata?.finalizers?.length ?? 0) > 0;
  if (terminating) return hasFinalizers ? ["force_finalize"] : ["delete"];
  return ["delete"];
}
