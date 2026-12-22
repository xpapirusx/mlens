import { useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns3,
  FolderOpen,
  Pin,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { ApiResourceInfo, CustomColumn } from "@shared/types";
import { Menu, MenuLabel } from "../../design-system/components/Menu";
import { Tooltip } from "../../design-system/components/Tooltip";
import { Modal } from "../../design-system/components/Modal";
import { Button } from "../../design-system/components/Button";
import { Field, Select, TextInput } from "../../design-system/components/Form";
import { cn } from "../../lib/cn";
import { namespacePickerSections } from "../../lib/namespace-picker";
import type { ColumnDef } from "../../lib/columns";
import { ToolbarResizer } from "./ToolbarResizer";
import { tr } from "../../lib/i18n";

export function NamespacePicker({
  namespaces,
  value,
  onChange,
  recent = [],
  showSystemNamespaces,
  onShowSystemNamespacesChange,
  width = 0,
  onWidthChange,
}: {
  namespaces: string[];
  value: string[];
  onChange: (namespaces: string[]) => void;
  /** Last chosen namespaces, newest first; shown in a Recent section. */
  recent?: string[];
  showSystemNamespaces: boolean;
  onShowSystemNamespacesChange: (show: boolean) => void;
  /** Chosen width in px; 0 keeps the content-sized trigger. */
  width?: number;
  onWidthChange?: (width: number) => void;
}) {
  const [search, setSearch] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = new Set(value);

  const sections = useMemo(
    () =>
      namespacePickerSections({
        namespaces,
        selected: value,
        recent,
        search,
        showSystemNamespaces,
      }),
    [namespaces, recent, search, showSystemNamespaces, value],
  );
  const { chosen, recent: recentVisible, rest, visible } = sections;
  const label =
    value.length === 0
      ? tr("All namespaces")
      : value.length === 1
        ? value[0]
        : tr("{count} namespaces", { count: value.length });

  const renderNamespace = (namespace: string) => {
    const active = selected.has(namespace);
    return (
      <button
        key={namespace}
        type="button"
        onClick={() =>
          onChange(
            active ? value.filter((entry) => entry !== namespace) : [...value, namespace],
          )
        }
        className={cn(
          "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs",
          active
            ? "selection selection-text"
            : "text-theme-text-secondary hover:bg-theme-elevated hover:text-theme-text-primary",
        )}
      >
        <input
          type="checkbox"
          checked={active}
          readOnly
          className="h-3 w-3 rounded border-theme-border accent-skyhook-500"
        />
        <span className="min-w-0 flex-1 truncate font-mono">{namespace}</span>
      </button>
    );
  };

  return (
    <Menu
      width={280}
      trigger={({ open, toggle }) => (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={tr("Namespace scope: {value}", { value: label })}
          className={cn(
            "relative flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-theme-border bg-theme-elevated px-2.5 text-[length:var(--type-body)] font-medium text-theme-text-primary transition-colors hover:bg-theme-hover focus-ring",
            width <= 0 && "max-w-[16rem]",
            open && "ring-1 ring-skyhook-500/50",
            value.length > 0 && "border-skyhook-500/40 text-accent-text",
          )}
          style={width > 0 ? { width: `${width}px` } : undefined}
          title={tr("Namespace scope")}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
          <span className="truncate">{label}</span>
          <ChevronDown className="ml-auto h-3 w-3 shrink-0 text-theme-text-tertiary" />
          {onWidthChange ? (
            <ToolbarResizer
              targetRef={triggerRef}
              min={120}
              max={420}
              onCommit={onWidthChange}
              onReset={() => onWidthChange(0)}
              label="Resize the namespace picker"
            />
          ) : null}
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="relative p-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-theme-text-tertiary" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={tr("Filter namespaces…")}
              autoFocus
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const term = search.trim().toLowerCase();
                if (!term) return;
                const exact = visible.find((namespace) => namespace.toLowerCase() === term);
                const target =
                  exact ?? visible.find((namespace) => !selected.has(namespace)) ?? visible[0];
                if (!target || selected.has(target)) return;
                onChange([...value, target]);
              }}
              className="h-7 w-full rounded-md border border-theme-border bg-theme-elevated pl-8 pr-2 text-[length:var(--type-chrome)] text-theme-text-primary focus:outline-none focus-ring"
            />
          </div>
          <button
            type="button"
            onClick={() => onChange([])}
            className={cn(
              "flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs",
              value.length === 0
                ? "selection selection-text"
                : "text-theme-text-secondary hover:bg-theme-elevated hover:text-theme-text-primary",
            )}
          >
            <span className="min-w-0 flex-1 truncate font-mono">{tr("All namespaces")}</span>
            {value.length === 0 ? <Check className="h-3 w-3 shrink-0" /> : null}
          </button>
          <div className="max-h-72 overflow-y-auto">
            {recentVisible.length > 0 ? (
              <>
                <div className="px-2 pb-0.5 pt-1 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-disabled">
                  {tr("Recent")}
                </div>
                {recentVisible.map(renderNamespace)}
                {chosen.length > 0 || rest.length > 0 ? (
                  <div className="mx-2 my-1 border-t border-theme-border" />
                ) : null}
              </>
            ) : null}
            {chosen.map(renderNamespace)}
            {chosen.length > 0 && rest.length > 0 ? (
              <div className="mx-2 my-1 border-t border-theme-border" />
            ) : null}
            {rest.map(renderNamespace)}
            {visible.length === 0 ? (
              <div className="px-2 py-2 text-xs text-theme-text-disabled">{tr("No namespaces")}</div>
            ) : null}
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-theme-border pt-1">
            <button
              type="button"
              className="rounded px-2 py-1 text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
              aria-pressed={showSystemNamespaces}
              onClick={() => onShowSystemNamespacesChange(!showSystemNamespaces)}
            >
              {showSystemNamespaces ? tr("Hide system namespaces") : tr("Show system namespaces")}
            </button>
            <button
              type="button"
              className="rounded px-2 py-1 text-[length:var(--type-meta)] font-medium text-accent-text hover:underline"
              onClick={close}
            >
              {tr("Done")}
            </button>
          </div>
        </>
      )}
    </Menu>
  );
}

export function ColumnPicker({
  columns,
  hidden,
  pinned,
  onChange,
  onMove,
  onTogglePin,
  onReset,
  resource,
  customColumns = [],
  onSaveCustomColumn,
  onRemoveCustomColumn,
}: {
  columns: ColumnDef[];
  hidden: Set<string>;
  pinned?: Set<string>;
  onChange: (hidden: string[]) => void;
  onMove: (key: string, direction: "up" | "down") => void;
  onTogglePin?: (key: string) => void;
  /** Full reset: visibility, order and pins. Falls back to showing all. */
  onReset?: () => void;
  /** Current table kind; a custom column is bound to it across clusters. */
  resource?: ApiResourceInfo;
  customColumns?: CustomColumn[];
  onSaveCustomColumn?: (draft: {
    source: "label" | "annotation";
    key: string;
    name?: string;
  }) => void;
  onRemoveCustomColumn?: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [source, setSource] = useState<"label" | "annotation">("annotation");
  const [customKey, setCustomKey] = useState("");
  const [customName, setCustomName] = useState("");
  const term = search.trim().toLowerCase();
  const visibleColumns = term
    ? columns.filter(
        (column) =>
          column.label.toLowerCase().includes(term) ||
          tr(column.label).toLowerCase().includes(term),
      )
    : columns;
  const visibleCount = columns.filter((column) => !hidden.has(column.key)).length;

  const openCustom = () => {
    setSource("annotation");
    setCustomKey("");
    setCustomName("");
    setCustomOpen(true);
  };
  const saveCustom = () => {
    if (!resource || !customKey.trim()) return;
    onSaveCustomColumn?.({
      source,
      key: customKey.trim(),
      name: customName.trim() || undefined,
    });
    setCustomOpen(false);
  };

  return (
    <>
    <Menu
      width={240}
      align="end"
      trigger={({ open, toggle }) => (
        <Tooltip
          side="bottom"
          content={
            <>
              <span className="block font-medium text-theme-text-primary">{tr("Choose columns")}</span>
              <span className="mt-0.5 block">{tr("Show, hide, pin or reorder table columns.")}</span>
            </>
          }
        >
          <button
            type="button"
            onClick={toggle}
            className={cn("shell-icon-button h-8 w-8", open && "bg-theme-hover text-theme-text-primary")}
            aria-label={tr("Choose columns")}
            aria-haspopup="menu"
            aria-expanded={open}
          >
            <Columns3 className="h-4 w-4" />
          </button>
        </Tooltip>
      )}
    >
      {({ close }) => (
        <>
          <div className="flex items-center justify-between px-2 py-1">
            <MenuLabel>
              {tr("Columns ·")} {visibleCount}/{columns.length}
            </MenuLabel>
            <button
              type="button"
              className="text-[length:var(--type-meta)] text-theme-text-tertiary hover:text-theme-text-primary"
              title={tr("Reset column visibility, order and pins")}
              onClick={() => (onReset ? onReset() : onChange([]))}
            >
              {tr("Reset")}
            </button>
          </div>
          {columns.length > 6 ? (
            <div className="relative px-1 pb-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-theme-text-tertiary" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={tr("Filter columns…")}
                aria-label={tr("Filter columns")}
                className="h-6 w-full rounded-md border border-theme-border bg-theme-elevated pl-7 pr-2 text-[length:var(--type-chrome)] text-theme-text-primary focus:outline-none focus-ring"
              />
            </div>
          ) : null}
          <div className="max-h-80 overflow-y-auto">
            {visibleColumns.map((column) => {
              const disabled = column.key === "name";
              const checked = !hidden.has(column.key);
              return (
                <div
                  key={column.key}
                  className="flex items-center gap-1 rounded px-1.5 py-1 text-xs text-theme-text-secondary hover:bg-theme-elevated"
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      const next = new Set(hidden);
                      if (checked) next.add(column.key);
                      else next.delete(column.key);
                      onChange([...next]);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left hover:text-theme-text-primary disabled:opacity-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      readOnly
                      className="h-3 w-3 rounded border-theme-border accent-skyhook-500"
                    />
                    <span className="min-w-0 flex-1 truncate">{tr(column.label)}</span>
                  </button>
                  {onTogglePin ? (
                    <button
                      type="button"
                      title={pinned?.has(column.key) ? tr("Unpin column") : tr("Pin column to the left")}
                      aria-label={pinned?.has(column.key) ? tr("Unpin column") : tr("Pin column to the left")}
                      className={cn(
                        "shrink-0 rounded p-0.5 hover:bg-theme-hover hover:text-theme-text-primary",
                        pinned?.has(column.key) ? "text-favorite" : "text-theme-text-tertiary",
                      )}
                      onClick={() => onTogglePin(column.key)}
                    >
                      <Pin className={cn("h-3 w-3", pinned?.has(column.key) && "fill-current")} />
                    </button>
                  ) : null}
                  {column.key !== "name" ? (
                    <span className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title={tr("Move column up")}
                        aria-label={tr("Move column up")}
                        className="rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
                        onClick={() => onMove(column.key, "up")}
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title={tr("Move column down")}
                        aria-label={tr("Move column down")}
                        className="rounded p-0.5 text-theme-text-tertiary hover:bg-theme-hover hover:text-theme-text-primary"
                        onClick={() => onMove(column.key, "down")}
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </span>
                  ) : null}
                </div>
              );
            })}
            {visibleColumns.length === 0 ? (
              <div className="px-2 py-3 text-xs text-theme-text-disabled">{tr("No matching columns.")}</div>
            ) : null}
          </div>
          <div className="mt-1 border-t border-theme-border pt-1">
            <button
              type="button"
              disabled={!resource}
              className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[length:var(--type-meta)] text-theme-text-secondary hover:bg-theme-elevated hover:text-theme-text-primary disabled:opacity-40"
              onClick={() => {
                close();
                openCustom();
              }}
            >
              <Columns3 className="h-3 w-3 shrink-0" />
              <span className="min-w-0 flex-1">
                {tr("Custom columns")}
                {customColumns.length > 0 ? ` · ${customColumns.length}` : ""}
              </span>
              <Plus className="h-3 w-3 shrink-0 text-theme-text-tertiary" />
            </button>
            <button
              type="button"
              className="w-full rounded px-2 py-1.5 text-left text-[length:var(--type-meta)] text-theme-text-tertiary hover:bg-theme-elevated hover:text-theme-text-primary"
              onClick={close}
            >
              {tr("Close")}
            </button>
          </div>
        </>
      )}
    </Menu>

    <Modal
      open={customOpen}
      onClose={() => setCustomOpen(false)}
      title={tr("Custom column")}
      subtitle={
        resource
          ? `${resource.apiVersion} · ${resource.kind} — shared by every cluster`
          : "Open a resource table first"
      }
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={() => setCustomOpen(false)}>
            {tr("Cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!resource || customKey.trim().length === 0}
            onClick={saveCustom}
          >
            {customColumns.some(
              (column) =>
                column.source === source && column.key === customKey.trim(),
            )
              ? "Update column"
              : "Add column"}
          </Button>
        </>
      }
    >
      {resource ? (
        <div className="space-y-1">
          <Field label="Source" hint="Where the value is read from on each object.">
            <Select
              value={source}
              onChange={(event) => setSource(event.target.value as "label" | "annotation")}
              aria-label={tr("Custom column source")}
            >
              <option value="annotation">{tr("Annotation")}</option>
              <option value="label">{tr("Label")}</option>
            </Select>
          </Field>
          <Field
            label="Key"
            hint={`metadata.${source === "label" ? "labels" : "annotations"}.<key> — empty values render as –.`}
          >
            <TextInput
              autoFocus
              value={customKey}
              onChange={(event) => setCustomKey(event.target.value)}
              placeholder={tr("minihub.mms.ru/tags")}
              aria-label={tr("Custom column key")}
              className="w-72 font-mono"
            />
          </Field>
          <Field
            label="Column name"
            hint="Optional header; defaults to the last key segment."
          >
            <TextInput
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder={tr("tags")}
              aria-label={tr("Custom column name")}
              className="w-72"
            />
          </Field>
          <p className="px-4 pb-2 pt-1 text-[length:var(--type-meta)] leading-relaxed text-theme-text-tertiary">
            {tr("The column is stored per kind (")}{resource.apiVersion} / {resource.kind}{tr(") and appears in every cluster that serves it. Sorting compares the raw values; missing labels/annotations sort as empty.")}
          </p>
          {customColumns.length > 0 ? (
            <div className="mx-4 mb-2 overflow-hidden rounded-md border border-theme-border">
              <div className="border-b border-theme-border bg-theme-elevated px-2 py-1.5 text-[length:var(--type-meta)] font-semibold uppercase tracking-wider text-theme-text-tertiary">
                {tr("Existing for this kind")}
              </div>
              {customColumns.map((column) => (
                <div
                  key={column.id}
                  className="flex items-center gap-2 border-b border-theme-border-subtle px-2 py-1.5 text-[length:var(--type-meta)] last:border-b-0"
                >
                  <span className="badge-sm status-unknown shrink-0">
                    {column.source === "label" ? tr("Label") : tr("Annotation")}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-theme-text-primary" title={column.key}>
                    {column.key}
                  </span>
                  {column.name ? (
                    <span className="shrink-0 truncate text-theme-text-tertiary">{column.name}</span>
                  ) : null}
                  <button
                    type="button"
                    title={tr("Remove custom column")}
                    aria-label={`Remove ${column.source} ${column.key}`}
                    className="shrink-0 rounded p-0.5 text-theme-text-tertiary hover:bg-status-error-bg hover:text-status-error"
                    onClick={() => onRemoveCustomColumn?.(column.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
          {tr("Open a resource table, then add a label or annotation column.")}
        </p>
      )}
    </Modal>
    </>
  );
}
