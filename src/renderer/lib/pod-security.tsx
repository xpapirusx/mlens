import type { ReactNode } from "react";
import { cn } from "./cn";
import { type Tone, toneTextClass } from "./status";

type AnyObject = any;

/**
 * Pod security context, summarised for the table and expanded in the overview.
 *
 * Only values the manifest actually declares (or that are inherited from the
 * pod-level `securityContext`) are reported — the runtime and the image decide
 * everything else, so nothing here guesses whether a container runs as root
 * unless `runAsUser`/`runAsNonRoot` say so.
 */
export interface SecurityFact {
  label: string;
  tone: Tone;
}

export interface ContainerSecurity {
  name: string;
  init: boolean;
  /** Explicit container-level settings, plus inherited pod-level ones. */
  facts: SecurityFact[];
  configured: boolean;
  privileged: boolean;
  root: boolean;
  nonRoot: boolean;
  readOnlyRootFilesystem: boolean;
  allowsEscalation: boolean;
}

export interface PodSecurityPosture {
  /** Short table label (`Privileged`, `Root`, `Non-root`, …) or undefined. */
  text?: string;
  tone: Tone;
  /**
   * 0 = most exposed … 5 = explicitly hardened, 4 = nothing configured. The
   * column sorts ascending, so the first click brings privileged pods up.
   */
  exposure: number;
  configured: boolean;
  podFacts: SecurityFact[];
  containers: ContainerSecurity[];
}

const numeric = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((entry) => String(entry)) : [];

const numberList = (value: unknown): number[] =>
  Array.isArray(value) ? value.map(Number).filter((entry) => Number.isFinite(entry)) : [];

const booleanFlag = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined;

function seccompFact(type: string | undefined): SecurityFact | undefined {
  if (!type) return undefined;
  return { label: `seccomp ${type}`, tone: type === "Unconfined" ? "warning" : "success" };
}

function capabilityFact(prefix: "add" | "drop", values: string[]): SecurityFact | undefined {
  if (values.length === 0) return undefined;
  return {
    label: `${prefix} ${values.join(" ")}`,
    tone: prefix === "add" ? "warning" : "success",
  };
}

function podFacts(podContext: Record<string, any>): SecurityFact[] {
  const facts: SecurityFact[] = [];
  const runAsUser = numeric(podContext.runAsUser);
  const runAsGroup = numeric(podContext.runAsGroup);
  const fsGroup = numeric(podContext.fsGroup);
  const runAsNonRoot = booleanFlag(podContext.runAsNonRoot);

  if (runAsUser !== undefined) {
    facts.push({ label: `runAsUser ${runAsUser}`, tone: runAsUser === 0 ? "error" : "success" });
  }
  if (runAsGroup !== undefined) facts.push({ label: `runAsGroup ${runAsGroup}`, tone: "neutral" });
  if (fsGroup !== undefined) facts.push({ label: `fsGroup ${fsGroup}`, tone: "neutral" });
  if (runAsNonRoot !== undefined) {
    facts.push({
      label: runAsNonRoot ? "runAsNonRoot" : "runAsNonRoot false",
      tone: runAsNonRoot ? "success" : "warning",
    });
  }
  const seccomp = seccompFact(podContext.seccompProfile?.type);
  if (seccomp) facts.push(seccomp);
  const groups = numberList(podContext.supplementalGroups);
  if (groups.length > 0) {
    facts.push({ label: `supplementalGroups ${groups.join(",")}`, tone: "neutral" });
  }
  const sysctls = (podContext.sysctls ?? []) as Array<{ name?: string }>;
  if (sysctls.length > 0) {
    facts.push({
      label: `sysctls ${sysctls.map((entry) => entry.name ?? "?").join(" ")}`,
      tone: "warning",
    });
  }
  const seLinux = podContext.seLinuxOptions;
  if (seLinux && (seLinux.type || seLinux.level || seLinux.role || seLinux.user)) {
    facts.push({
      label: `SELinux ${seLinux.type ?? seLinux.level ?? "options"}`,
      tone: "neutral",
    });
  }
  return facts;
}

function containerSecurity(
  container: Record<string, any>,
  init: boolean,
  podContext: Record<string, any>,
): ContainerSecurity {
  const context = (container.securityContext ?? {}) as Record<string, any>;
  const podRunAsUser = numeric(podContext.runAsUser);
  const podRunAsNonRoot = booleanFlag(podContext.runAsNonRoot);
  const runAsUser = numeric(context.runAsUser);
  const runAsGroup = numeric(context.runAsGroup);
  const runAsNonRoot = booleanFlag(context.runAsNonRoot);
  const privileged = context.privileged === true;
  const readOnlyRootFilesystem = context.readOnlyRootFilesystem === true;
  const allowsEscalation = context.allowPrivilegeEscalation === true;
  const addCapabilities = stringList(context.capabilities?.add);
  const dropCapabilities = stringList(context.capabilities?.drop);
  const seccomp = seccompFact(context.seccompProfile?.type);
  const appArmor = context.appArmorProfile?.type as string | undefined;
  const procMount = typeof context.procMount === "string" ? context.procMount : undefined;

  const effectiveUser = runAsUser ?? podRunAsUser;
  const effectiveNonRoot = runAsNonRoot ?? podRunAsNonRoot;
  const root = effectiveUser === 0;
  const nonRoot =
    !root &&
    (runAsNonRoot === true ||
      effectiveNonRoot === true ||
      (effectiveUser !== undefined && effectiveUser > 0));

  const facts: SecurityFact[] = [];
  if (privileged) facts.push({ label: "privileged", tone: "error" });
  if (root) {
    facts.push({ label: "runAsUser 0", tone: "error" });
  } else if (runAsUser !== undefined) {
    facts.push({ label: `runAsUser ${runAsUser}`, tone: "success" });
  }
  if (runAsNonRoot !== undefined) {
    facts.push({
      label: runAsNonRoot ? "runAsNonRoot" : "runAsNonRoot false",
      tone: runAsNonRoot ? "success" : "warning",
    });
  }
  if (runAsGroup !== undefined) facts.push({ label: `runAsGroup ${runAsGroup}`, tone: "neutral" });
  if (readOnlyRootFilesystem) facts.push({ label: "read-only rootfs", tone: "success" });
  if (allowsEscalation) facts.push({ label: "allows escalation", tone: "warning" });
  else if (context.allowPrivilegeEscalation === false) {
    facts.push({ label: "no escalation", tone: "success" });
  }
  const add = capabilityFact("add", addCapabilities);
  if (add) facts.push(add);
  const drop = capabilityFact("drop", dropCapabilities);
  if (drop) facts.push(drop);
  if (seccomp) facts.push(seccomp);
  if (appArmor) {
    facts.push({
      label: `AppArmor ${appArmor}`,
      tone: appArmor === "Unconfined" ? "warning" : "success",
    });
  }
  if (procMount && procMount !== "Default") {
    facts.push({ label: `procMount ${procMount}`, tone: "warning" });
  }
  const seLinux = context.seLinuxOptions;
  if (seLinux && (seLinux.type || seLinux.level)) {
    facts.push({ label: `SELinux ${seLinux.type ?? seLinux.level}`, tone: "neutral" });
  }

  return {
    name: String(container.name ?? ""),
    init,
    facts,
    configured: Object.keys(context).length > 0,
    privileged,
    root,
    nonRoot,
    readOnlyRootFilesystem,
    allowsEscalation,
  };
}

function computePosture(pod: AnyObject): PodSecurityPosture {
  const context = (pod.spec?.securityContext ?? {}) as Record<string, any>;
  const initContainers = ((pod.spec?.initContainers ?? []) as Array<Record<string, any>>).map((container) =>
    containerSecurity(container, true, context),
  );
  const mainContainers = ((pod.spec?.containers ?? []) as Array<Record<string, any>>).map((container) =>
    containerSecurity(container, false, context),
  );
  const containers = [...initContainers, ...mainContainers];
  const podLevelFacts = podFacts(context);
  const configured = podLevelFacts.length > 0 || containers.some((container) => container.configured);
  const total = containers.length;

  const privileged = containers.filter((container) => container.privileged).length;
  const root = containers.filter((container) => container.root).length;
  const escalating = containers.filter((container) => container.allowsEscalation).length;
  const nonRoot = containers.filter((container) => container.nonRoot).length;
  const readOnly = containers.filter((container) => container.readOnlyRootFilesystem).length;

  let text: string | undefined;
  let tone: Tone = "neutral";
  let exposure = 4;
  if (privileged > 0) {
    text = "Privileged";
    tone = "error";
    exposure = 0;
  } else if (root > 0) {
    text = "Root";
    tone = "error";
    exposure = 1;
  } else if (escalating > 0) {
    text = "Escalation";
    tone = "warning";
    exposure = 2;
  } else if (total > 0 && nonRoot === total) {
    text = "Non-root";
    tone = "success";
    exposure = 5;
  } else if (total > 0 && readOnly === total) {
    text = "Read-only";
    tone = "success";
    exposure = 5;
  } else if (configured) {
    text = "Custom";
    tone = "neutral";
    exposure = 3;
  }

  return { text, tone, exposure, configured, podFacts: podLevelFacts, containers };
}

/**
 * Parsing runs in the sort key, the column filter and the cell; a watch update
 * replaces only changed objects (P2), so the WeakMap reuses the result for
 * every object reference that did not change.
 */
const postureCache = new WeakMap<object, PodSecurityPosture>();

export function podSecurity(pod: AnyObject): PodSecurityPosture {
  if (!pod || typeof pod !== "object") return computePosture(pod);
  const cached = postureCache.get(pod);
  if (cached) return cached;
  const posture = computePosture(pod);
  postureCache.set(pod, posture);
  return posture;
}

/** Tone-coloured chips for the overview and the table tooltip. */
export function SecurityFactChips({
  facts,
  className,
}: {
  facts: SecurityFact[];
  className?: string;
}): ReactNode {
  if (facts.length === 0) {
    return <span className="text-[calc(11px*var(--font-scale))] text-theme-text-tertiary">–</span>;
  }
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {facts.map((fact) => (
        <span
          key={fact.label}
          className={cn(
            "rounded bg-theme-elevated px-1.5 py-px font-mono text-[calc(10px*var(--font-scale))]",
            toneTextClass(fact.tone),
          )}
        >
          {fact.label}
        </span>
      ))}
    </div>
  );
}
