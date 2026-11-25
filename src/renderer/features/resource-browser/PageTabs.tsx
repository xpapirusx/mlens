import { useMemo } from "react";
import type { ApiResourceInfo } from "@shared/types";
import { ChevronDown } from "lucide-react";
import { useSessionStore } from "../../stores/session-store";
import { buildResourceGroups, siblingResources } from "../../lib/catalog";
import { getKindIcon, kindLabel } from "../../lib/icons";
import { cn } from "../../lib/cn";
import { Menu, MenuItem, MenuLabel } from "../../design-system/components/Menu";
import { Tooltip } from "../../design-system/components/Tooltip";

/**
 * Compact sibling-kind switcher for the resource toolbar. It replaces the
 * former full-width page-tab row: the current kind stays in the toolbar title,
 * and this menu exposes Pods/Deployments/StatefulSets/… for the same group.
 */
export function SiblingSwitcher({
  clusterId,
  resources,
}: {
  clusterId: string;
  resources: ApiResourceInfo[];
}) {
  const selected = useSessionStore((state) => state.sessions[clusterId]?.selectedKind ?? null);
  const selectKind = useSessionStore((state) => state.selectKind);

  const groups = useMemo(() => buildResourceGroups(resources), [resources]);
  const siblings = useMemo(() => siblingResources(groups, selected), [groups, selected]);

  if (siblings.length <= 1) return null;

  return (
    <Menu
      width={240}
      align="start"
      trigger={({ open, toggle }) => (
        <Tooltip side="bottom" content="Switch to a sibling resource kind">
          <button
            type="button"
            onClick={toggle}
            aria-label="Switch sibling resource kind"
            aria-haspopup="menu"
            aria-expanded={open}
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded text-theme-text-tertiary transition-colors hover:bg-theme-hover hover:text-theme-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-skyhook-500/60",
              open && "bg-theme-hover text-theme-text-primary",
            )}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}
    >
      {({ close }) => (
        <>
          <MenuLabel>Related kinds</MenuLabel>
          {siblings.map((resource) => {
            const active =
              selected?.apiVersion === resource.apiVersion && selected?.kind === resource.kind;
            const Icon = getKindIcon(resource.kind, resource.group);
            return (
              <MenuItem
                key={`${resource.apiVersion}/${resource.kind}`}
                icon={<Icon className="h-3.5 w-3.5" />}
                shortcut={active ? "✓" : undefined}
                onClick={() => {
                  selectKind(clusterId, { apiVersion: resource.apiVersion, kind: resource.kind });
                  close();
                }}
              >
                {kindLabel(resource.kind, resource.plural)}
              </MenuItem>
            );
          })}
        </>
      )}
    </Menu>
  );
}
