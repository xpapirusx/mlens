import type { ResourceKey } from "@shared/types";
import { InlineError } from "../../design-system/components/EmptyState";
import { Spinner } from "../../design-system/components/Spinner";
import { cn } from "../../lib/cn";
import { LogsTab } from "../resource-details/LogsTab";
import { useResourceObject } from "../resource-details/useDetailsData";
import { tr } from "../../lib/i18n";

/**
 * Bottom-dock log viewer for one resource. The table and the right editor stay
 * visible while the stream runs next to the terminals.
 */
export function LogsDockTab({
  clusterId,
  target,
  active,
  container,
}: {
  clusterId: string;
  target: ResourceKey;
  active: boolean;
  container?: string;
}) {
  const data = useResourceObject(clusterId, target, 0, active);

  if (data.loading && !data.object) {
    return (
      <div className={cn("flex h-full items-center justify-center", !active && "hidden")}>
        <Spinner label="Reading resource…" />
      </div>
    );
  }
  if (data.error) {
    return (
      <div className={cn("p-3", !active && "hidden")}>
        <InlineError title={tr("Could not load this resource")} message={data.error} />
      </div>
    );
  }
  if (!data.object) {
    return (
      <div className={cn("flex h-full items-center justify-center text-xs text-theme-text-tertiary", !active && "hidden")}>
        No object.
      </div>
    );
  }
  return (
    <div className={cn("h-full min-h-0", !active && "hidden")}>
      <LogsTab clusterId={clusterId} object={data.object} active={active} initialContainer={container} />
    </div>
  );
}
