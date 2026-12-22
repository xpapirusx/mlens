import { useMemo, useState } from "react";
import type { ApiResourceInfo } from "@shared/types";
import { ChevronDown, ChevronUp, GripVertical, Pin, SlidersHorizontal } from "lucide-react";
import {
  CATALOG_MOVE_MIME,
  catalogGroupKey,
  catalogKindKey,
  type ResourceGroup,
} from "../../lib/catalog";
import { getKindIcon, kindLabel } from "../../lib/icons";
import { useCatalogStore } from "../../stores/catalog-store";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { SearchInput } from "../../design-system/components/SearchInput";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

type Row =
  | { kind: "group"; key: string; label: string; level: number; groupId: string; icon: React.ReactNode }
  | {
      kind: "resource";
      key: string;
      label: string;
      level: number;
      groupId: string;
      apiVersion: string;
      resourceKind: string;
      icon: React.ReactNode;
    };

function resourceRow(resource: ApiResourceInfo, level: number, groupId: string): Row {
  const Icon = getKindIcon(resource.kind, resource.group);
  return {
    kind: "resource",
    key: catalogKindKey(resource),
    label: resource.isCrd ? resource.kind : kindLabel(resource.kind, resource.plural),
    level,
    groupId,
    apiVersion: resource.apiVersion,
    resourceKind: resource.kind,
    icon: <Icon className="h-3.5 w-3.5" />,
  };
}

function findGroup(groups: ResourceGroup[], id: string): ResourceGroup | undefined {
  for (const group of groups) {
    if (group.id === id) return group;
    const child = group.children?.find((entry) => entry.id === id);
    if (child) return child;
  }
  return undefined;
}

function buildRows(groups: ResourceGroup[]): Row[] {  const rows: Row[] = [];
  for (const group of groups) {
    const GroupIcon = group.icon;
    rows.push({
      kind: "group",
      key: catalogGroupKey(group.id),
      label: group.title,
      level: 0,
      groupId: group.id,
      icon: <GroupIcon className="h-3.5 w-3.5" />,
    });
    for (const resource of group.resources) rows.push(resourceRow(resource, 1, group.id));
    for (const child of group.children ?? []) {
      const ChildIcon = child.icon;
      rows.push({
        kind: "group",
        key: catalogGroupKey(child.id),
        label: child.title,
        level: 1,
        groupId: child.id,
        icon: <ChildIcon className="h-3.5 w-3.5" />,
      });
      for (const resource of child.resources) rows.push(resourceRow(resource, 2, child.id));
    }
  }
  return rows;
}

/**
 * "Choose columns" for the resource catalog: untick a kind or a whole group to
 * hide it, pin a group to keep it at the top, and reset accidental moves.
 */
export function CatalogCustomizeDialog({
  open,
  onClose,
  groups,
}: {
  open: boolean;
  onClose: () => void;
  groups: ResourceGroup[];
}) {
  const settings = useCatalogStore((state) => state.settings);
  const updateSettings = useCatalogStore((state) => state.updateSettings);
  const [search, setSearch] = useState("");
  const [dragOver, setDragOver] = useState<string | null>(null);

  const hidden = settings?.hiddenCatalogItems ?? [];
  const pinned = settings?.pinnedCatalogGroups ?? [];
  const rows = useMemo(() => buildRows(groups), [groups]);
  const term = search.trim().toLowerCase();
  const visible = term ? rows.filter((row) => row.label.toLowerCase().includes(term)) : rows;

  const toggleHidden = (key: string) => {
    void updateSettings({
      hiddenCatalogItems: hidden.includes(key)
        ? hidden.filter((entry) => entry !== key)
        : [...hidden, key],
    });
  };

  const togglePin = (groupId: string) => {
    void updateSettings({
      pinnedCatalogGroups: pinned.includes(groupId)
        ? pinned.filter((entry) => entry !== groupId)
        : [...pinned, groupId],
    });
  };

  const moveItem = (raw: string, targetGroupId: string, targetLevel: number) => {
    try {
      const payload = JSON.parse(raw) as {
        type?: string;
        apiVersion?: string;
        kind?: string;
        groupId?: string;
      };
      let key: string | null = null;
      if (payload.type === "kind" && payload.apiVersion && payload.kind) {
        key = catalogKindKey({ apiVersion: payload.apiVersion, kind: payload.kind });
      } else if (payload.type === "group" && payload.groupId && targetLevel === 0) {
        // A folder only moves to a top-level group; the catalog tree has one
        // folder level, so dropping it onto another folder would nest it.
        key = catalogGroupKey(payload.groupId);
      }
      if (!key) return;
      void updateSettings({
        catalogMoves: { ...(settings?.catalogMoves ?? {}), [key]: targetGroupId },
      });
    } catch {
      // Ignore malformed drag data.
    }
  };

  /** Reorder one kind inside its folder, like the table column picker. */
  const moveKind = (row: Row, direction: -1 | 1) => {
    if (row.kind !== "resource") return;
    const group = findGroup(groups, row.groupId);
    if (!group) return;
    const keys = group.resources.map((entry) => catalogKindKey(entry));
    const index = keys.indexOf(row.key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= keys.length) return;
    [keys[index], keys[target]] = [keys[target], keys[index]];
    void updateSettings({
      catalogKindOrder: { ...(settings?.catalogKindOrder ?? {}), [row.groupId]: keys },
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={560}
      title={tr("Customize catalog")}
      subtitle={tr("Untick to hide a kind or group. Drag a kind onto any group to move it. Pinned groups stay at the top.")}
      footer={
        <div className="flex w-full items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={hidden.length === 0}
            onClick={() => void updateSettings({ hiddenCatalogItems: [] })}
          >
            Show all
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={Object.keys(settings?.catalogMoves ?? {}).length === 0}
            onClick={() => void updateSettings({ catalogMoves: {} })}
          >
            Reset moves
          </Button>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder={tr("Filter kinds and groups…")}
        size="md"
      />
      <div className="mt-2 max-h-[52vh] overflow-y-auto rounded-md border border-theme-border">
        {visible.map((row) => {
          const checked = !hidden.includes(row.key);
          const isTopGroup = row.kind === "group" && row.level === 0;
          const isDropTarget = row.kind === "group";
          const draggable = row.kind === "resource" || (row.kind === "group" && row.level > 0);
          const resourceGroup = row.kind === "resource" ? findGroup(groups, row.groupId) : undefined;
          const resourceIndex =
            resourceGroup && row.kind === "resource"
              ? resourceGroup.resources.findIndex((entry) => catalogKindKey(entry) === row.key)
              : -1;
          const canMoveUp = resourceIndex > 0;
          const canMoveDown =
            resourceGroup !== undefined &&
            resourceIndex >= 0 &&
            resourceIndex < resourceGroup.resources.length - 1;
          return (
            <div
              key={row.key}
              draggable={draggable}
              onDragStart={(event) => {
                if (!draggable) return;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(
                  CATALOG_MOVE_MIME,
                  JSON.stringify(
                    row.kind === "resource"
                      ? { type: "kind", apiVersion: row.apiVersion, kind: row.resourceKind }
                      : { type: "group", groupId: row.groupId },
                  ),
                );
              }}
              onDragEnd={() => setDragOver(null)}
              onDragOver={
                isDropTarget
                  ? (event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = "move";
                      setDragOver(row.key);
                    }
                  : undefined
              }
              onDragLeave={
                isDropTarget
                  ? () => setDragOver((current) => (current === row.key ? null : current))
                  : undefined
              }
              onDrop={
                isDropTarget
                  ? (event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setDragOver(null);
                      moveItem(event.dataTransfer.getData(CATALOG_MOVE_MIME), row.groupId, row.level);
                    }
                  : undefined
              }
              className={cn(
                "flex items-center gap-2 border-b border-theme-border-subtle px-2 py-1.5 last:border-0 hover:bg-theme-hover/75",
                draggable && "cursor-grab active:cursor-grabbing",
                dragOver === row.key && "bg-skyhook-500/10 ring-1 ring-inset ring-skyhook-500/40",
              )}
              style={{ paddingLeft: 8 + row.level * 18 }}
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[length:var(--type-chrome)] text-theme-text-secondary">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleHidden(row.key)}
                  className="h-3.5 w-3.5 shrink-0 rounded border-theme-border accent-skyhook-500"
                />
                <span className={cn("shrink-0", checked ? "text-theme-text-tertiary" : "text-theme-text-disabled")}>
                  {row.icon}
                </span>
                <span className={cn("truncate", row.kind === "group" && "font-medium text-theme-text-primary")}>
                  {row.label}
                </span>
              </label>
              {row.kind === "resource" ? (
                <>
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      moveKind(row, -1);
                    }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30"
                    title={tr("Move up inside this group")}
                    aria-label={`Move ${row.label} up`}
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      moveKind(row, 1);
                    }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary disabled:opacity-30"
                    title={tr("Move down inside this group")}
                    aria-label={`Move ${row.label} down`}
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </>
              ) : null}
              {draggable ? (
                <GripVertical className="h-3 w-3 shrink-0 cursor-grab text-theme-text-disabled" />
              ) : null}
              {isTopGroup ? (
                <button
                  type="button"
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary",
                    pinned.includes(row.groupId) && "text-favorite",
                  )}
                  title={pinned.includes(row.groupId) ? tr("Unpin group") : tr("Pin group to the top")}
                  onClick={() => togglePin(row.groupId)}
                >
                  <Pin className={cn("h-3.5 w-3.5", pinned.includes(row.groupId) && "fill-current")} />
                </button>
              ) : null}
            </div>
          );
        })}
        {visible.length === 0 ? (
          <div className="px-3 py-6 text-center text-[length:var(--type-meta)] text-theme-text-tertiary">
            Nothing matches “{search}”.
          </div>
        ) : null}
      </div>
      <p className="mt-2 flex items-start gap-1.5 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
        <SlidersHorizontal className="mt-0.5 h-3 w-3 shrink-0" />
        Drag a kind or a CRD folder onto any group here or in the sidebar to move
        it there. Use ↑/↓ to reorder kinds inside a folder (for example Istio
        CRDs into Network).
      </p>
    </Modal>
  );
}
