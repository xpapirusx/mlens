import { ShieldCheck } from "lucide-react";
import { DetailSection } from "./DetailSections";
import { podSecurity, SecurityFactChips } from "../../lib/pod-security";

type AnyObject = any;

/**
 * Pod security context in the overview: pod-level settings first, then every
 * container that declares its own. Facts are short tone-coloured chips, so the
 * section stays a summary — the YAML tab remains the exact source of truth.
 */
export function PodSecuritySection({ pod }: { pod: AnyObject }) {
  const posture = podSecurity(pod);
  const containers = posture.containers.filter((container) => container.configured);
  const total = posture.podFacts.length + containers.length;

  return (
    <DetailSection
      title="Security context"
      icon={<ShieldCheck />}
      count={total || undefined}
      defaultOpen={false}
    >
      {total === 0 ? (
        <div className="text-[calc(12px*var(--font-scale))] text-theme-text-tertiary">
          No securityContext on the pod or its containers; the runtime and image defaults apply.
        </div>
      ) : (
        <div className="space-y-2">
          {posture.podFacts.length > 0 ? (
            <div className="card-inner">
              <div className="mb-1 text-[calc(12px*var(--font-scale))] font-medium text-theme-text-primary">Pod</div>
              <SecurityFactChips facts={posture.podFacts} />
            </div>
          ) : null}
          {containers.map((container) => (
            <div key={`${container.init ? "init-" : ""}${container.name}`} className="card-inner">
              <div className="mb-1 flex items-center gap-1.5">
                <span className="break-all text-[calc(12px*var(--font-scale))] font-medium text-theme-text-primary">
                  {container.name}
                </span>
                {container.init ? <span className="badge-sm status-warning">init</span> : null}
              </div>
              <SecurityFactChips facts={container.facts} />
            </div>
          ))}
        </div>
      )}
    </DetailSection>
  );
}
