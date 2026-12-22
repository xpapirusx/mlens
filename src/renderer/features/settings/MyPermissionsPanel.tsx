import { useEffect, useMemo, useState } from "react";
import { Lock, RefreshCw, ShieldCheck, TriangleExclamationPoint } from "lucide-react";
import type { RbacPolicyRule, SelfSubjectRulesResponse } from "@shared/types";
import { api, call, errorText } from "../../lib/api";
import { cn } from "../../lib/cn";
import { Button } from "../../design-system/components/Button";
import { Spinner } from "../../design-system/components/Spinner";
import { Field, Select } from "../../design-system/components/Form";
import { tr } from "../../lib/i18n";

/**
 * Settings → My permissions: asks the apiserver to evaluate the current
 * kubeconfig identity with SelfSubjectRulesReview. The result is advisory —
 * an incomplete review and wildcard grants are called out explicitly.
 */
export function MyPermissionsPanel({
  clusterId,
  namespaces,
  active,
}: {
  clusterId: string | null;
  namespaces: string[];
  active: boolean;
}) {
  const [namespace, setNamespace] = useState("");
  const [result, setResult] = useState<SelfSubjectRulesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!namespaces.length) {
      setNamespace("");
      return;
    }
    setNamespace((current) => (current && namespaces.includes(current) ? current : namespaces[0] ?? ""));
  }, [namespaces]);

  useEffect(() => {
    if (!active || !clusterId) return;
    // Wait for the namespace picker to settle: sending an empty namespace is
    // not a valid SelfSubjectRulesReview on every apiserver.
    if (namespaces.length > 0 && !namespace) return;
    let disposed = false;
    setLoading(true);
    setError(null);
    void call(api.rbac.selfRules({ clusterId, namespace: namespace || undefined }))
      .then((next) => {
        if (!disposed) setResult(next);
      })
      .catch((reason) => {
        if (!disposed) {
          setResult(null);
          setError(errorText(reason));
        }
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [active, clusterId, namespace, nonce]);

  const wildcards = useMemo(() => {
    const rules = result?.resourceRules ?? [];
    return rules.filter((rule) =>
      (rule.verbs ?? []).some((verb) => verb === "*") ||
      (rule.resources ?? []).some((resource) => resource === "*") ||
      (rule.apiGroups ?? []).some((group) => group === "*"),
    );
  }, [result]);

  if (!clusterId) {
    return (
      <div className="px-4 py-8 text-[length:var(--type-chrome)] text-theme-text-tertiary">
        {tr("Open a cluster to ask the apiserver what your identity may do.")}
      </div>
    );
  }

  return (
    <div className="space-y-3 px-4 py-3">
      <div className="border-b border-theme-border pb-3">
        <div className="flex items-center gap-2 text-[length:var(--type-ui)] font-semibold text-theme-text-primary">
          <ShieldCheck className="h-4 w-4 text-accent-text" />
          {tr("My permissions")}
        </div>
        <p className="mt-1 max-w-2xl text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
          {tr("Computed by the Kubernetes API via")} <span className="font-mono">{tr("SelfSubjectRulesReview")}</span> {tr("for the current kubeconfig identity. It shows what you can do in the selected namespace, plus rules that apply cluster-wide.")}
        </p>
      </div>

      <Field label={tr("Namespace")} hint={tr("The review is evaluated against this namespace.")}>
        <div className="flex items-center gap-2">
          <Select value={namespace} onChange={(event) => setNamespace(event.target.value)}>
            {namespaces.length === 0 ? <option value="">{tr("default")}</option> : null}
            {namespaces.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </Select>
          <Button
            size="xs"
            variant="ghost"
            disabled={loading}
            title={tr("Ask the apiserver again")}
            onClick={() => setNonce((value) => value + 1)}
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
            {tr("Refresh")}
          </Button>
        </div>
      </Field>

      {result?.incomplete ? (
        <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-meta)] leading-relaxed text-status-warning">
          {tr("The apiserver returned an incomplete rule set")}
          {result.evaluationError ? ` (${result.evaluationError})` : ""}{tr(". The list below may understate what you can do.")}
        </div>
      ) : null}

      {wildcards.length > 0 ? (
        <div className="rounded-lg border border-status-warning-border bg-status-warning-bg px-3 py-2 text-[length:var(--type-meta)] leading-relaxed text-status-warning">
          <div className="flex items-center gap-1.5 font-medium">
            <TriangleExclamationPoint className="h-3.5 w-3.5" />
            {wildcards.length} {tr("wildcard rule")}{wildcards.length === 1 ? "" : "s"}
          </div>
          <p className="mt-1">
            {tr("A")} <span className="font-mono">*</span> {tr("verb, resource or API group grants more than this screen can show. Treat the identity as highly privileged.")}
          </p>
        </div>
      ) : null}

      {loading && !result ? (
        <div className="flex items-center gap-2 px-1 py-6 text-[length:var(--type-chrome)] text-theme-text-tertiary">
          <Spinner label={tr("Querying apiserver…")} />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-status-error-border bg-status-error-bg px-3 py-2 text-[length:var(--type-meta)] text-status-error">
          {tr("Failed to load permissions:")} {error}
        </div>
      ) : result ? (
        <>
          <RuleGroup title={tr("Resource permissions")} rules={result.resourceRules} />
          <RuleGroup title={tr("Non-resource permissions")} rules={result.nonResourceRules} nonResource />
        </>
      ) : null}
    </div>
  );
}

function RuleGroup({
  title,
  rules,
  nonResource = false,
}: {
  title: string;
  rules: RbacPolicyRule[];
  nonResource?: boolean;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 text-[length:var(--type-meta)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
        <Lock className="h-3 w-3" />
        {title}
        <span className="font-mono font-normal">{rules.length}</span>
      </div>
      {rules.length === 0 ? (
        <div className="rounded-md border border-theme-border-subtle bg-theme-base px-2.5 py-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {tr("No rules returned for this scope.")}
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border border-theme-border">
          {rules.map((rule, index) => (
            <div
              key={index}
              className="flex flex-wrap items-center gap-1 border-b-subtle px-2 py-1.5 last:border-0"
            >
              {(rule.verbs ?? []).map((verb) => (
                <Badge key={`v-${verb}`} tone={verb === "*" ? "warning" : "info"}>
                  {verb}
                </Badge>
              ))}
              <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("on")}</span>
              {nonResource ? (
                (rule.nonResourceURLs ?? []).map((url) => (
                  <Badge key={`u-${url}`} tone="neutral">
                    {url}
                  </Badge>
                ))
              ) : (rule.resources ?? []).length === 0 ? (
                <span className="text-[length:var(--type-meta)] italic text-theme-text-tertiary">
                  {tr("(no resources)")}
                </span>
              ) : (
                (rule.resources ?? []).map((resource) => (
                  <Badge key={`r-${resource}`} tone={resource === "*" ? "warning" : "neutral"}>
                    {resource}
                  </Badge>
                ))
              )}
              {(rule.apiGroups ?? []).some((group) => group !== "") ? (
                <>
                  <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("in")}</span>
                  {(rule.apiGroups ?? []).map((group) => (
                    <Badge key={`g-${group}`} tone={group === "*" ? "warning" : "unknown"}>
                      {group === "" ? "core" : group}
                    </Badge>
                  ))}
                </>
              ) : null}
              {(rule.resourceNames ?? []).length > 0 ? (
                <>
                  <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">{tr("named")}</span>
                  {(rule.resourceNames ?? []).map((name) => (
                    <Badge key={`n-${name}`} tone="unknown">
                      {name}
                    </Badge>
                  ))}
                </>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "info" | "neutral" | "warning" | "unknown";
}) {
  const className =
    tone === "warning"
      ? "status-warning"
      : tone === "info"
        ? "status-info"
        : tone === "unknown"
          ? "status-unknown"
          : "status-neutral";
  return <span className={cn("badge-sm font-mono", className)}>{children}</span>;
}
