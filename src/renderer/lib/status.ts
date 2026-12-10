export type Tone = "success" | "warning" | "error" | "info" | "neutral" | "unknown" | "violet" | "orange";

export interface ResourceStatus {
  text: string;
  tone: Tone;
  detail?: string;
}

type AnyObject = any;

const TONE_TO_STATUS_CLASS: Record<Tone, string> = {
  success: "status-healthy",
  warning: "status-degraded",
  error: "status-unhealthy",
  info: "status-neutral",
  neutral: "status-unknown",
  unknown: "status-unknown",
  violet: "status-violet",
  orange: "status-orange",
};

export function toneClass(tone: Tone): string {
  return TONE_TO_STATUS_CLASS[tone] ?? "status-unknown";
}

export function toneTextClass(tone: Tone): string {
  switch (tone) {
    case "success":
      return "status-text-healthy";
    case "warning":
      return "status-text-warning";
    case "error":
      return "status-text-error";
    case "info":
      return "status-text-info";
    case "violet":
      return "status-text-violet";
    case "orange":
      return "status-text-orange";
    default:
      return "text-theme-text-tertiary";
  }
}

/** Filled dot for table cells and legends, paired with the text tone. */
export function toneDotClass(tone: Tone): string {
  switch (tone) {
    case "success":
      return "bg-status-success-fill";
    case "warning":
      return "bg-status-warning-fill";
    case "error":
      return "bg-status-error-fill";
    case "info":
      return "bg-status-info-fill";
    case "violet":
      return "bg-status-violet";
    case "orange":
      return "bg-status-orange";
    default:
      return "bg-theme-text-disabled";
  }
}

/**
 * Graduated risk vocabulary (critical → high → medium → low → info →
 * unknown). The ramp composes the
 * existing tones — it deliberately adds no new colours: critical is red,
 * high is the alert orange, medium is amber, low/info are calm blue and
 * unknown is neutral. Reach for it when a measurement has more than two
 * meaningful steps (TLS certificate expiry, policy findings); a plain
 * Kubernetes status keeps using `resourceStatus` + `Tone`.
 */
export type Severity = "critical" | "high" | "medium" | "low" | "info" | "unknown";

const SEVERITY_TONES: Record<Severity, Tone> = {
  critical: "error",
  high: "orange",
  medium: "warning",
  low: "info",
  info: "info",
  unknown: "neutral",
};

/** The tone a severity renders in (text, badge, dot and chart fill). */
export function severityTone(severity: Severity): Tone {
  return SEVERITY_TONES[severity] ?? "neutral";
}

/** The status classes for a severity (badge and text-tone variants). */
export function severityClass(severity: Severity): string {
  return toneClass(severityTone(severity));
}

/**
 * Days until a TLS certificate expires → severity. Expired or ≤7 days is
 * critical (red), ≤30 high (orange), <90 medium (amber); a certificate with
 * three months or more left carries no warning at all.
 */
export function certExpirySeverity(days: number): Severity {
  if (days < 0 || days <= 7) return "critical";
  if (days <= 30) return "high";
  if (days < 90) return "medium";
  return "unknown";
}

function conditions(object: AnyObject): Array<Record<string, any>> {
  return Array.isArray(object.status?.conditions) ? object.status.conditions : [];
}

/**
 * Groups served by Kubernetes itself. A CRD may reuse a built-in kind name
 * (`Node`, `Service`, `Event`, …) in its own group; its objects do not have the
 * built-in status shape, so dispatching on the bare kind would label them
 * "Unknown". The API group, not the kind, decides which mapping applies.
 */
const BUILTIN_API_GROUPS = new Set([
  "",
  "apps",
  "batch",
  "autoscaling",
  "policy",
  "networking.k8s.io",
  "rbac.authorization.k8s.io",
  "storage.k8s.io",
  "apiextensions.k8s.io",
  "apiregistration.k8s.io",
  "coordination.k8s.io",
  "discovery.k8s.io",
  "events.k8s.io",
  "flowcontrol.apiserver.k8s.io",
  "node.k8s.io",
  "scheduling.k8s.io",
  "certificates.k8s.io",
  "admissionregistration.k8s.io",
  "authentication.k8s.io",
  "authorization.k8s.io",
  "resource.k8s.io",
  "internal.apiserver.k8s.io",
  "storagemigration.k8s.io",
  "metrics.k8s.io",
  "custom.metrics.k8s.io",
  "external.metrics.k8s.io",
]);

export function isBuiltinApiVersion(apiVersion?: string): boolean {
  // Partial objects (owner refs, synthetic rows) carry no apiVersion; keep the
  // kind-based behaviour rather than silently hiding a real status.
  if (!apiVersion) return true;
  const group = apiVersion.includes("/") ? apiVersion.slice(0, apiVersion.indexOf("/")) : "";
  return BUILTIN_API_GROUPS.has(group);
}

function usesBuiltinStatus(object: AnyObject): boolean {
  const apiVersion = typeof object?.apiVersion === "string" ? object.apiVersion : "";
  return isBuiltinApiVersion(apiVersion);
}

function condition(object: AnyObject, type: string): Record<string, any> | undefined {
  return conditions(object).find((entry) => entry.type === type);
}

/** Container states that always mean trouble, whatever the pod phase is. */
const FAILING_WAITING = new Set([
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "ErrImagePull",
  "ErrImageNeverPull",
  "InvalidImageName",
  "CreateContainerConfigError",
  "CreateContainerError",
  "RunContainerError",
]);

const FAILING_TERMINATED = new Set(["OOMKilled", "Error", "ContainerCannotRun"]);

export function podStatus(pod: AnyObject): ResourceStatus {
  // Radar: deletion wins over everything, then a broken container, then phase.
  if (pod.metadata?.deletionTimestamp) return { text: "Terminating", tone: "warning" };

  const initStatuses = (pod.status?.initContainerStatuses ?? []) as Array<Record<string, any>>;
  const appStatuses = (pod.status?.containerStatuses ?? []) as Array<Record<string, any>>;
  const ephemeralStatuses = (pod.status?.ephemeralContainerStatuses ?? []) as Array<Record<string, any>>;
  // Init/app containers define the phase and readiness; an ephemeral debug
  // container is only interesting when it actually fails, so keep it out of the
  // generic waiting checks below.
  const statuses = [...initStatuses, ...appStatuses];

  const failing = [...statuses, ...ephemeralStatuses].find((container) => {
    const waiting = container.state?.waiting?.reason;
    const terminated = container.state?.terminated?.reason;
    return (
      (waiting && FAILING_WAITING.has(waiting)) ||
      (terminated && FAILING_TERMINATED.has(terminated))
    );
  });

  if (failing) {
    const waiting = failing.state?.waiting?.reason;
    const terminated = failing.state?.terminated?.reason;
    return {
      text: waiting ?? terminated ?? "Error",
      tone: "error",
      detail: failing.state?.waiting?.message ?? failing.state?.terminated?.message ?? failing.name,
    };
  }

  const phase = pod.status?.phase ?? "Unknown";
  const reason = typeof pod.status?.reason === "string" ? pod.status.reason : undefined;
  const message = typeof pod.status?.message === "string" ? pod.status.message : undefined;

  if (phase === "Succeeded") return { text: "Completed", tone: "info" };
  if (phase === "Failed") {
    return {
      text: reason === "Evicted" ? "Evicted" : "Failed",
      tone: "error",
      detail: reason && reason !== "Failed" ? `${reason}${message ? ` · ${message}` : ""}` : message,
    };
  }

  if (phase === "Unknown") {
    // NodeLost / NodeShutdown / eviction in progress. Radar keeps these amber.
    return { text: reason ?? "Unknown", tone: "warning", detail: message };
  }

  if (phase === "Pending") {
    // The exact blocker is more useful than a generic "Pending".
    const waiting = statuses.map((container) => container.state?.waiting).find((state) => state?.reason);
    if (waiting?.reason) {
      return { text: waiting.reason, tone: "warning", detail: waiting.message };
    }
    const scheduling = condition(pod, "PodScheduled");
    if (scheduling?.status === "False") {
      return { text: "Scheduling", tone: "warning", detail: scheduling.reason ?? scheduling.message };
    }
    return { text: "Pending", tone: "warning", detail: message };
  }

  // The phase can already be "Running" while app containers are still in
  // PodInitializing/ContainerCreating (sidecars, slow init containers). The
  // container's waiting reason is the truth; never call that "Running".
  const waiting = statuses
    .map((container) => container.state?.waiting)
    .find((state) => state?.reason);
  if (waiting?.reason) {
    return { text: waiting.reason, tone: "warning", detail: waiting.message };
  }
  const initRunning = initStatuses.find((container) => container.state?.running);
  if (initRunning) {
    const name = initRunning.name ? `Init container ${initRunning.name}` : undefined;
    return { text: "PodInitializing", tone: "warning", detail: name };
  }

  const total = pod.spec?.containers?.length ?? appStatuses.length;
  const ready = appStatuses.filter((container) => container.ready).length;
  if (total > 0 && ready < total) return { text: `Running (${ready}/${total})`, tone: "warning" };
  return { text: "Running", tone: "success" };
}

export function workloadStatus(object: AnyObject): ResourceStatus {
  const desired = object.spec?.replicas ?? 0;
  const ready = object.status?.readyReplicas ?? 0;
  const available = object.status?.availableReplicas ?? ready;
  const updated = object.status?.updatedReplicas ?? ready;
  const generation = object.metadata?.generation;
  const observed = object.status?.observedGeneration;
  const failure = condition(object, "ReplicaFailure");
  const progressing = condition(object, "Progressing");
  const counts = `${ready}/${desired} ready · ${updated}/${desired} updated`;

  if (failure?.status === "True") {
    return { text: "Failed", tone: "error", detail: failure.reason ?? failure.message };
  }
  // A stalled rollout (ProgressDeadlineExceeded) is a failure, not "Updating".
  if (progressing?.status === "False") {
    return { text: progressing.reason ?? "Failed", tone: "error", detail: progressing.message };
  }
  if (desired === 0) return { text: "Scaled to 0", tone: "neutral" };

  // Radar's yellow "Updating": the controller has not caught up, or replicas
  // are still being replaced/started.
  const controllerStale = generation !== undefined && observed !== undefined && observed < generation;
  if (controllerStale) return { text: "Updating", tone: "warning", detail: counts };
  if (ready === 0) return { text: "Not ready", tone: "error", detail: counts };
  if (updated < desired || ready < desired || available < desired) {
    return { text: "Updating", tone: "warning", detail: counts };
  }
  return { text: "Running", tone: "success", detail: counts };
}

export function daemonSetStatus(object: AnyObject): ResourceStatus {
  const desired = object.status?.desiredNumberScheduled ?? 0;
  const ready = object.status?.numberReady ?? 0;
  const updated = object.status?.updatedNumberScheduled ?? ready;
  const unavailable = object.status?.numberUnavailable ?? 0;
  const generation = object.metadata?.generation;
  const observed = object.status?.observedGeneration;
  const counts = `${ready}/${desired} ready · ${updated}/${desired} updated`;

  if (desired === 0) return { text: "No nodes", tone: "neutral" };
  const controllerStale = generation !== undefined && observed !== undefined && observed < generation;
  if (controllerStale) return { text: "Updating", tone: "warning", detail: counts };
  if (ready === 0) return { text: "Not ready", tone: "error", detail: counts };
  if (unavailable > 0 || updated < desired || ready < desired) {
    return { text: "Updating", tone: "warning", detail: counts };
  }
  return { text: "Running", tone: "success", detail: counts };
}

export function jobStatus(object: AnyObject): ResourceStatus {
  const failed = object.status?.failed ?? 0;
  const succeeded = object.status?.succeeded ?? 0;
  const active = object.status?.active ?? 0;
  const failedCondition = condition(object, "Failed");
  if (failedCondition?.status === "True") {
    return { text: "Failed", tone: "error", detail: failedCondition.reason };
  }
  if (succeeded > 0) return { text: "Completed", tone: "success" };
  if (active > 0) return { text: "Running", tone: "info" };
  if (failed > 0) return { text: `${failed} failed`, tone: "error" };
  return { text: "Pending", tone: "neutral" };
}

export function cronJobStatus(object: AnyObject): ResourceStatus {
  if (object.spec?.suspend) return { text: "Suspended", tone: "warning" };
  const active = object.status?.active?.length ?? 0;
  if (active > 0) return { text: `${active} active`, tone: "info" };
  return { text: "Ready", tone: "success" };
}

export function nodeStatus(node: AnyObject): ResourceStatus {
  const ready = condition(node, "Ready");
  if (node.spec?.unschedulable) {
    return {
      text: "Scheduling disabled",
      tone: "warning",
      detail: `spec.unschedulable is true — no new pods are scheduled here.${
        ready?.reason ? ` Ready: ${ready.reason}.` : ""
      }`,
    };
  }
  if (ready?.status === "True") return { text: "Ready", tone: "success" };
  if (ready?.status === "False") return { text: "NotReady", tone: "error", detail: ready.reason ?? ready.message };
  return { text: "Unknown", tone: "warning", detail: ready?.reason ?? ready?.message };
}

export function pvcStatus(pvc: AnyObject): ResourceStatus {
  const phase = pvc.status?.phase ?? "Pending";
  if (phase === "Bound") return { text: "Bound", tone: "success" };
  if (phase === "Lost") return { text: "Lost", tone: "error" };
  return { text: phase, tone: "warning" };
}

export function pvStatus(pv: AnyObject): ResourceStatus {
  const phase = pv.status?.phase ?? "Pending";
  if (phase === "Bound" || phase === "Available") return { text: phase, tone: "success" };
  if (phase === "Failed") return { text: phase, tone: "error" };
  return { text: phase, tone: "warning" };
}

export function serviceStatus(service: AnyObject): ResourceStatus {
  // Radar shows the type itself as the status: LoadBalancer/NodePort are the
  // notable ones, ClusterIP the default. Endpoints carry the health signal.
  const type = service.spec?.type ?? "ClusterIP";
  if (type === "LoadBalancer" || type === "NodePort") return { text: type, tone: "violet" };
  if (type === "ExternalName") return { text: "ExternalName", tone: "info" };
  return { text: type, tone: "info" };
}

/** Radar's `getCRDStatus`: termination beats names, names beat establishment. */
export function crdStatus(crd: AnyObject): ResourceStatus {
  const conditions = (crd.status?.conditions ?? []) as Array<Record<string, any>>;
  const isTrue = (type: string) => conditions.find((entry) => entry.type === type)?.status === "True";
  const reasonOf = (type: string) => conditions.find((entry) => entry.type === type)?.reason;
  if (crd.metadata?.deletionTimestamp || isTrue("Terminating")) {
    return { text: "Terminating", tone: "warning" };
  }
  if (conditions.find((entry) => entry.type === "NamesAccepted")?.status === "False") {
    return { text: reasonOf("NamesAccepted") ?? "Names not accepted", tone: "error" };
  }
  const established = conditions.find((entry) => entry.type === "Established");
  if (established?.status === "False") {
    return { text: established.reason ?? "Not established", tone: "error" };
  }
  if (established?.status === "True") return { text: "Established", tone: "success" };
  return { text: "Unknown", tone: "neutral" };
}

export function ingressStatus(ingress: AnyObject): ResourceStatus {
  const lb = ingress.status?.loadBalancer?.ingress ?? [];
  if (lb.length > 0) return { text: "Ready", tone: "success" };
  return { text: "Pending", tone: "warning" };
}

export function hpaStatus(hpa: AnyObject): ResourceStatus {
  const current = hpa.status?.currentReplicas ?? 0;
  const desired = hpa.status?.desiredReplicas ?? 0;
  const able = condition(hpa, "AbleToScale");
  if (able?.status === "False") return { text: "Scaling issue", tone: "error", detail: able.reason };
  if (current < desired) return { text: `Scaling ${current}→${desired}`, tone: "info" };
  return { text: `${current} / ${desired}`, tone: "success" };
}

export function pdbStatus(pdb: AnyObject): ResourceStatus {
  const allowed = pdb.status?.disruptionsAllowed ?? 0;
  if (allowed === 0) return { text: "No disruptions allowed", tone: "warning" };
  return { text: `${allowed} disruptions allowed`, tone: "success" };
}

export function eventStatus(event: AnyObject): ResourceStatus {
  return event.type === "Warning" ? { text: "Warning", tone: "warning" } : { text: "Normal", tone: "info" };
}

/** Four-colour status language for generic resources and CRD conditions. */
const ERROR_STATUS_TEXT =
  /(error|failed|failure|fatal|panic|invalid|unhealthy|unavailable|notready|not-ready|not\s+ready|not\s+available|crashloop|imagepull|errimagepull|oomkilled|evicted|forbidden|denied|timeout|timed\s+out|rejected|lost|degraded|warning|warn)/i;
const PROGRESS_STATUS_TEXT =
  /(pending|creating|provisioning|preparing|initializing|initialising|starting|terminating|deleting|reconciling|updating|upgrading|progressing|inprogress|in-progress|waiting|scheduling|restarting|rolling|scaling|syncing|processing|queued|suspended|paused|draining)/i;
const SUCCESS_STATUS_TEXT =
  /(ready|running|active|available|healthy|bound|succeeded|successful|success|complete|completed|established|normal|enabled|synced|registered)/i;

/**
 * Classify an arbitrary status word/reason/message into the four UI colours.
 * Explicit failure words win over "ready"-like substrings (`NotReady`,
 * `Unavailable`), progress words come next, and anything unknown is grey.
 */
export function classifyStatusText(text?: string): Tone | null {
  if (!text) return null;
  if (ERROR_STATUS_TEXT.test(text)) return "error";
  if (PROGRESS_STATUS_TEXT.test(text)) return "warning";
  if (SUCCESS_STATUS_TEXT.test(text)) return "success";
  return null;
}

/**
 * Status for the supported CRD stacks that do not expose a Ready condition:
 * reports/policies/backups carry their verdict in summary/phase fields.
 * Returns null for everything else so the generic mapping stays in charge.
 */
function integrationStatus(object: AnyObject): ResourceStatus | null {
  const apiVersion = String(object.apiVersion ?? "");
  const group = apiVersion.includes("/") ? apiVersion.split("/")[0] : "";
  const kind = String(object.kind ?? "");

  if (group === "aquasecurity.github.io") {
    const summary = (object.report?.summary ?? {}) as Record<string, unknown>;
    const critical = Number(summary.CRITICAL ?? 0);
    const high = Number(summary.HIGH ?? 0);
    const medium = Number(summary.MEDIUM ?? 0);
    const low = Number(summary.LOW ?? 0);
    const total = critical + high + medium + low + Number(summary.UNKNOWN ?? 0);
    if (kind === "SbomReport" || kind === "ClusterSbomReport") {
      return { text: "SBOM", tone: "info" };
    }
    if (total === 0) {
      const checks = Array.isArray(object.report?.checks) ? object.report.checks : [];
      const failed = checks.filter((check: AnyObject) => check.success === false).length;
      if (failed > 0) return { text: `${failed} failed`, tone: "error" };
      return { text: checks.length ? "Passed" : "No findings", tone: "success" };
    }
    const text = `${critical}C · ${high}H`;
    return {
      text,
      tone: critical > 0 || high > 0 ? "error" : medium > 0 ? "warning" : "info",
      detail: `${critical} critical, ${high} high, ${medium} medium, ${low} low`,
    };
  }

  if (group === "kyverno.io" || group === "wgpolicyk8s.io") {
    const summary = (object.status?.summary ?? object.summary ?? {}) as Record<string, unknown>;
    const fail = Number(summary.fail ?? 0);
    const error = Number(summary.error ?? 0);
    const warn = Number(summary.warn ?? 0);
    const pass = Number(summary.pass ?? 0);
    if (fail || error || warn || pass) {
      const text = [fail ? `${fail} fail` : "", warn ? `${warn} warn` : "", error ? `${error} error` : ""]
        .filter(Boolean)
        .join(" · ");
      return {
        text: text || `${pass} pass`,
        tone: fail || error ? "error" : warn ? "warning" : "success",
      };
    }
    if (kind === "Policy" || kind === "ClusterPolicy") {
      // Let the generic condition mapping report a failing/not-ready policy;
      // the rule count is only the fallback when the controller writes none.
      if (Array.isArray(object.status?.conditions) && object.status.conditions.length > 0) return null;
      const rules = Array.isArray(object.spec?.rules) ? object.spec.rules.length : 0;
      return { text: rules ? `${rules} rule${rules === 1 ? "" : "s"}` : "No rules", tone: rules ? "success" : "neutral" };
    }
  }

  if (group === "projectcontour.io") {
    const current = String(object.status?.currentStatus ?? "");
    if (current) {
      return {
        text: current,
        tone: /valid|success/i.test(current) ? "success" : /invalid|error/i.test(current) ? "error" : "warning",
        detail: typeof object.status?.description === "string" ? object.status.description : undefined,
      };
    }
  }

  if (group === "velero.io") {
    const phase = String(object.status?.phase ?? "");
    if (phase) {
      const tone =
        /completed/i.test(phase)
          ? "success"
          : /failed|partiallyfailed/i.test(phase)
            ? "error"
            : /inprogress|new/i.test(phase)
              ? "warning"
              : "neutral";
      const errors = Number(object.status?.errors ?? 0);
      const warnings = Number(object.status?.warnings ?? 0);
      return {
        text: phase,
        tone,
        detail: errors || warnings ? `${errors} errors · ${warnings} warnings` : undefined,
      };
    }
    if (kind === "Schedule") {
      return object.spec?.paused
        ? { text: "Paused", tone: "warning" }
        : { text: "Scheduled", tone: "success" };
    }
  }

  return null;
}

/** Generic fallback used for CRDs and kinds without a dedicated mapping. */
export function genericStatus(object: AnyObject): ResourceStatus {
  if (object.metadata?.deletionTimestamp) return { text: "Terminating", tone: "warning" };

  const integrated = integrationStatus(object);
  if (integrated) return integrated;

  const all = conditions(object);

  // A condition that is True and explicitly negative is real trouble.
  const failing = all.find(
    (entry) =>
      entry.status === "True" &&
      classifyStatusText(`${entry.type ?? ""} ${entry.reason ?? ""} ${entry.message ?? ""}`) === "error",
  );
  if (failing) {
    return {
      text: failing.reason ?? failing.type ?? "Error",
      tone: "error",
      detail: failing.message,
    };
  }

  // Ready/Available/Healthy style conditions carry the primary signal.
  const ready = all.find((entry) =>
    ["Ready", "Available", "Healthy", "Established", "Synced"].includes(String(entry.type ?? "")),
  );
  if (ready) {
    if (ready.status === "True") {
      return { text: ready.type, tone: "success", detail: ready.message };
    }
    if (ready.status === "False") {
      // "Available: False" is not automatically an error: controllers use it
      // while a host is preparing/creating. Only explicit failure words are red.
      const tone = classifyStatusText(`${ready.reason ?? ""} ${ready.message ?? ""}`);
      return {
        text: ready.reason ?? `Not ${ready.type}`,
        tone: tone === "error" || tone === "warning" ? tone : "neutral",
        detail: ready.message,
      };
    }
    return { text: ready.reason ?? ready.type, tone: "neutral", detail: ready.message };
  }

  // Other conditions: report the first explicit failure/progress signal, but
  // never turn a negative condition that is False (`Warning: False`) into red.
  for (const entry of all) {
    const state = String(entry.status ?? "");
    const negativeType = /pressure|unavailable|failure|degraded|unhealthy|error|warning/i.test(
      String(entry.type ?? ""),
    );
    const tone =
      state === "True"
        ? classifyStatusText(`${entry.type ?? ""} ${entry.reason ?? ""} ${entry.message ?? ""}`)
        : state === "False" && !negativeType
          ? classifyStatusText(`${entry.reason ?? ""} ${entry.message ?? ""}`)
          : null;
    if (tone === "error" || tone === "warning") {
      return { text: entry.reason ?? entry.type ?? "-", tone, detail: entry.message };
    }
  }

  const phase = object.status?.phase;
  if (typeof phase === "string" && phase) {
    return { text: phase, tone: classifyStatusText(phase) ?? "neutral" };
  }

  const replicas = object.status;
  if (replicas && typeof replicas.readyReplicas === "number" && typeof replicas.replicas === "number") {
    const readyCount = replicas.readyReplicas;
    const desired = replicas.replicas;
    const text = `${readyCount}/${desired} Ready`;
    if (desired === 0) return { text, tone: "neutral" };
    if (readyCount === desired) return { text, tone: "success" };
    // No explicit failure: 0/N usually means creating/rolling out, not broken.
    return { text, tone: "warning" };
  }

  if (typeof object.status?.ready === "boolean") {
    return object.status.ready
      ? { text: "Ready", tone: "success" }
      : { text: "Not ready", tone: "warning" };
  }

  const state = object.status?.state ?? object.status?.status;
  if (typeof state === "string" && state) {
    return { text: state, tone: classifyStatusText(state) ?? "neutral" };
  }

  return { text: "—", tone: "neutral" };
}

export function resourceStatus(object: AnyObject, kind?: string): ResourceStatus {
  // Custom resources reuse built-in kind names (MetalMonk's `Node`), but their
  // status is their own schema: never read it with a built-in mapping.
  if (!usesBuiltinStatus(object)) return genericStatus(object);
  const key = (kind ?? object.kind ?? "").toLowerCase();
  switch (key) {
    case "pod":
    case "pods":
      return podStatus(object);
    case "deployment":
    case "deployments":
    case "statefulset":
    case "statefulsets":
    case "replicaset":
    case "replicasets":
    case "replicationcontroller":
      return workloadStatus(object);
    case "daemonset":
    case "daemonsets":
      return daemonSetStatus(object);
    case "job":
    case "jobs":
      return jobStatus(object);
    case "cronjob":
    case "cronjobs":
      return cronJobStatus(object);
    case "node":
    case "nodes":
      return nodeStatus(object);
    case "persistentvolumeclaim":
    case "persistentvolumeclaims":
      return pvcStatus(object);
    case "persistentvolume":
    case "persistentvolumes":
      return pvStatus(object);
    case "service":
    case "services":
      return serviceStatus(object);
    case "ingress":
    case "ingresses":
      return ingressStatus(object);
    case "horizontalpodautoscaler":
      return hpaStatus(object);
    case "poddisruptionbudget":
      return pdbStatus(object);
    case "event":
    case "events":
      return eventStatus(object);
    case "customresourcedefinition":
    case "customresourcedefinitions":
      return crdStatus(object);
    default:
      return genericStatus(object);
  }
}

/** Four-colour tone for one condition card, aware of reason/message. */
export function conditionToneFor(condition: Record<string, any>): Tone {
  const state = String(condition.status ?? "Unknown");
  const type = String(condition.type ?? "");
  const negativeType = /pressure|unavailable|failure|degraded|unhealthy|error|warning/i.test(type);
  if (negativeType) {
    if (state === "True") return "error";
    if (state === "False") return "success";
    return "neutral";
  }
  if (state === "True") {
    return classifyStatusText(`${type} ${condition.reason ?? ""} ${condition.message ?? ""}`) === "error"
      ? "error"
      : "success";
  }
  if (state === "False") {
    const tone = classifyStatusText(`${condition.reason ?? ""} ${condition.message ?? ""}`);
    if (tone === "error") return "error";
    if (tone === "warning") return "warning";
    return "neutral";
  }
  return "neutral";
}

/**
 * Status parsing is repeated by the table filter, the sort key and the status
 * cell for every row. Watch updates replace only changed objects (P2), so a
 * WeakMap keyed by the object reference reuses the result for everything that
 * did not change, without keeping any object alive.
 */
const statusCache = new WeakMap<object, { kind: string; status: ResourceStatus }>();

export function cachedResourceStatus(object: AnyObject, kind?: string): ResourceStatus {
  if (!object || typeof object !== "object") return resourceStatus(object, kind);
  const cacheKey = kind ?? object.kind ?? "";
  const cached = statusCache.get(object);
  if (cached && cached.kind === cacheKey) return cached.status;
  const status = resourceStatus(object, kind);
  statusCache.set(object, { kind: cacheKey, status });
  return status;
}
