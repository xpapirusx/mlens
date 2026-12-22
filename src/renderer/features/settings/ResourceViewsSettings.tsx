import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { AppSettings, DetailSectionPrefs } from "@shared/types";
import {
  DEFAULT_DETAIL_SECTION_ORDER,
  HIDEABLE_DETAIL_TABS,
  type DetailSectionId,
  type HideableDetailTab,
} from "@shared/detail-views";
import { Button } from "../../design-system/components/Button";
import { Card, Field, Select, Switch } from "../../design-system/components/Form";
import { cn } from "../../lib/cn";
import { tr } from "../../lib/i18n";

const SECTION_LABELS: Record<DetailSectionId, string> = {
  metadata: "Metadata",
  labels: "Labels",
  annotations: "Annotations",
  "owner-chain": "Owner chain",
  specification: "Specification",
  status: "Status",
};

const TAB_LABELS: Record<HideableDetailTab, string> = {
  events: "Events",
  related: "Related",
  map: "Map",
  logs: "Logs",
  metrics: "Metrics",
  yaml: "YAML",
  files: "Files",
};

const shownSectionLabel = (id: DetailSectionId) => tr(SECTION_LABELS[id]);
const shownTabLabel = (id: HideableDetailTab) => (id === "yaml" ? "YAML" : tr(TAB_LABELS[id]));

/** Built-in kinds with a known apiVersion|kind key; `*` is the fallback. */
const KIND_OPTIONS: Array<{ key: string; label: string }> = [
  { key: "v1|Pod", label: "Pod" },
  { key: "apps/v1|Deployment", label: "Deployment" },
  { key: "apps/v1|StatefulSet", label: "StatefulSet" },
  { key: "apps/v1|DaemonSet", label: "DaemonSet" },
  { key: "apps/v1|ReplicaSet", label: "ReplicaSet" },
  { key: "batch/v1|Job", label: "Job" },
  { key: "batch/v1|CronJob", label: "CronJob" },
  { key: "v1|Service", label: "Service" },
  { key: "networking.k8s.io/v1|Ingress", label: "Ingress" },
  { key: "networking.k8s.io/v1|NetworkPolicy", label: "NetworkPolicy" },
  { key: "v1|ConfigMap", label: "ConfigMap" },
  { key: "v1|Secret", label: "Secret" },
  { key: "v1|Node", label: "Node" },
  { key: "v1|Namespace", label: "Namespace" },
  { key: "v1|Event", label: "Event" },
  { key: "v1|ServiceAccount", label: "ServiceAccount" },
  { key: "v1|PersistentVolumeClaim", label: "PersistentVolumeClaim" },
  { key: "v1|PersistentVolume", label: "PersistentVolume" },
  { key: "storage.k8s.io/v1|StorageClass", label: "StorageClass" },
  { key: "apiextensions.k8s.io/v1|CustomResourceDefinition", label: "CustomResourceDefinition" },
  { key: "autoscaling/v2|HorizontalPodAutoscaler", label: "HorizontalPodAutoscaler" },
  { key: "rbac.authorization.k8s.io/v1|Role", label: "Role" },
  { key: "rbac.authorization.k8s.io/v1|ClusterRole", label: "ClusterRole" },
  { key: "rbac.authorization.k8s.io/v1|RoleBinding", label: "RoleBinding" },
  { key: "rbac.authorization.k8s.io/v1|ClusterRoleBinding", label: "ClusterRoleBinding" },
  { key: "helm.sh/v1|HelmRelease", label: "Helm release" },
  { key: "*", label: "Other / custom resources" },
];

interface SectionInfo {
  id: string;
  label: string;
}

function cleanPrefs(prefs: DetailSectionPrefs): DetailSectionPrefs | null {
  const next: DetailSectionPrefs = {};
  if (prefs.order?.length) next.order = prefs.order;
  if (prefs.hidden?.length) next.hidden = prefs.hidden;
  if (prefs.open && Object.keys(prefs.open).length > 0) next.open = prefs.open;
  return Object.keys(next).length > 0 ? next : null;
}

function SectionPrefsEditor({
  heading,
  hint,
  sections,
  prefs,
  emptyHint,
  onChange,
}: {
  heading: string;
  hint: string;
  sections: SectionInfo[];
  prefs: DetailSectionPrefs;
  emptyHint?: string;
  onChange: (next: DetailSectionPrefs) => void;
}) {
  const labels = new Map(sections.map((section) => [section.id, section.label]));
  // Keep saved ids that are not in the catalog so a hidden/ordered section
  // does not silently disappear from the editor.
  const ids = [
    ...new Set([
      ...(prefs.order ?? []),
      ...sections.map((section) => section.id),
      ...(prefs.hidden ?? []),
      ...Object.keys(prefs.open ?? {}),
    ]),
  ];
  const hidden = new Set(prefs.hidden ?? []);
  const open = prefs.open ?? {};

  const move = (id: string, delta: number) => {
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    const next = [...ids];
    [next[from], next[to]] = [next[to], next[from]];
    onChange({ ...prefs, order: next });
  };

  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({ ...prefs, hidden: [...next] });
  };

  const setOpen = (id: string, value: string) => {
    const next = { ...open };
    if (value === "open" || value === "closed") next[id] = value;
    else delete next[id];
    onChange({ ...prefs, open: next });
  };

  return (
    <div>
      <div className="mb-2">
        <div className="text-[length:var(--type-label)] font-medium text-theme-text-primary">{heading}</div>
        <div className="text-[length:var(--type-meta)] text-theme-text-tertiary">{hint}</div>
      </div>
      {ids.length === 0 ? (
        <div className="rounded-md border border-dashed border-theme-border px-3 py-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {emptyHint ?? "No sections."}
        </div>
      ) : (
        <div className="divide-y divide-theme-border-subtle rounded-md border border-theme-border">
          {ids.map((id, index) => (
            <div key={id} className="flex flex-wrap items-center gap-2 px-2.5 py-2">
              <span
                className={cn(
                  "min-w-0 flex-1 text-[length:var(--type-body)]",
                  hidden.has(id) ? "text-theme-text-disabled" : "text-theme-text-primary",
                )}
              >
                {labels.get(id) ?? id}
              </span>
              <Button
                size="xs"
                variant="ghost"
                disabled={index === 0}
                aria-label={`Move ${labels.get(id) ?? id} up`}
                title={`Move ${labels.get(id) ?? id} up`}
                onClick={() => move(id, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={index === ids.length - 1}
                aria-label={`Move ${labels.get(id) ?? id} down`}
                title={`Move ${labels.get(id) ?? id} down`}
                onClick={() => move(id, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
              <div className="flex items-center gap-1.5 text-[length:var(--type-meta)] text-theme-text-secondary">
                <Switch checked={!hidden.has(id)} onChange={() => toggle(id)} label={`Show ${labels.get(id) ?? id}`} />
                {tr("Show")}
              </div>
              <Select
                value={open[id] ?? "default"}
                onChange={(event) => setOpen(id, event.target.value)}
                disabled={hidden.has(id)}
                className="w-32"
                aria-label={`${labels.get(id) ?? id} default state`}
              >
                <option value="default">{tr("As now")}</option>
                <option value="open">{tr("Expanded")}</option>
                <option value="closed">{tr("Collapsed")}</option>
              </Select>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Per-kind layout for the Details and Overview panes: section order, hidden
 * sections, default expanded/collapsed state and hidden tabs. Defaults are
 * "as now": missing entries leave the component's own layout untouched.
 */
export function ResourceViewsSettings({
  settings,
  updateSettings,
}: {
  settings: AppSettings | null;
  updateSettings: (patch: Partial<AppSettings>) => Promise<unknown> | void;
}) {
  const [selected, setSelected] = useState("v1|Pod");

  const extraKinds = [
    ...new Set([
      ...Object.keys(settings?.detailSectionPrefs ?? {}),
      ...Object.keys(settings?.overviewSectionPrefs ?? {}),
      ...Object.keys(settings?.overviewSectionCatalog ?? {}),
      ...Object.keys(settings?.detailTabPrefs ?? {}),
    ]),
  ].filter((key) => !KIND_OPTIONS.some((option) => option.key === key));
  const kinds = [...KIND_OPTIONS, ...extraKinds.map((key) => ({ key, label: key }))];

  const detailPrefs = settings?.detailSectionPrefs?.[selected] ?? {};
  const overviewPrefs = settings?.overviewSectionPrefs?.[selected] ?? {};
  const hiddenTabs = new Set(settings?.detailTabPrefs?.[selected] ?? []);

  const detailSections: SectionInfo[] = DEFAULT_DETAIL_SECTION_ORDER.map((id) => ({
    id,
    label: shownSectionLabel(id),
  }));
  // `*` is the fallback for every unlisted kind: show the union of what has
  // been discovered so a single profile can hide/order common blocks.
  const overviewCatalog = settings?.overviewSectionCatalog ?? {};
  const overviewSections: SectionInfo[] =
    selected === "*"
      ? [...new Map(Object.values(overviewCatalog).flat().map((section) => [section.id, section])).values()]
      : (overviewCatalog[selected] ?? []).map((section) => ({
          id: section.id,
          label: section.label,
        }));

  const saveSectionPrefs = (
    map: "detailSectionPrefs" | "overviewSectionPrefs",
    next: DetailSectionPrefs,
  ) => {
    const current = map === "detailSectionPrefs" ? settings?.detailSectionPrefs : settings?.overviewSectionPrefs;
    const updated = { ...(current ?? {}) };
    const cleaned = cleanPrefs(next);
    if (cleaned) updated[selected] = cleaned;
    else delete updated[selected];
    if (map === "detailSectionPrefs") void updateSettings({ detailSectionPrefs: updated });
    else void updateSettings({ overviewSectionPrefs: updated });
  };

  const toggleTab = (id: HideableDetailTab) => {
    const map = { ...(settings?.detailTabPrefs ?? {}) };
    const next = new Set(hiddenTabs);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (next.size > 0) map[selected] = [...next];
    else delete map[selected];
    void updateSettings({ detailTabPrefs: map });
  };

  const reset = () => {
    const detail = { ...(settings?.detailSectionPrefs ?? {}) };
    const overview = { ...(settings?.overviewSectionPrefs ?? {}) };
    const tabs = { ...(settings?.detailTabPrefs ?? {}) };
    delete detail[selected];
    delete overview[selected];
    delete tabs[selected];
    void updateSettings({
      detailSectionPrefs: detail,
      overviewSectionPrefs: overview,
      detailTabPrefs: tabs,
    });
  };

  return (
    <Card>
      <Field
        label={tr("Resource kind")}
        hint={tr("Layout for the Details and Overview panes. Values apply to every cluster; use Other / custom resources as the fallback for kinds without their own entry.")}
      >
        <Select value={selected} onChange={(event) => setSelected(event.target.value)} className="w-72">
          {kinds.map((kind) => (
            <option key={kind.key} value={kind.key}>
              {kind.label}
            </option>
          ))}
        </Select>
      </Field>

      <div className="flex items-center justify-between gap-2 border-t border-theme-border px-4 py-2">
        <span className="text-[length:var(--type-meta)] text-theme-text-tertiary">
          {tr("Sections and tabs are stored per kind; empty values keep the current layout.")}
        </span>
        <Button size="xs" variant="ghost" onClick={reset}>
          {tr("Reset this kind")}
        </Button>
      </div>

      <div className="border-t border-theme-border px-4 py-3">
        <SectionPrefsEditor
          heading={tr("Details sections")}
          hint={tr("Order, visibility and the state used when the resource opens.")}
          sections={detailSections}
          prefs={detailPrefs}
          onChange={(next) => saveSectionPrefs("detailSectionPrefs", next)}
        />
      </div>

      <div className="border-t border-theme-border px-4 py-3">
        <SectionPrefsEditor
          heading={tr("Overview sections")}
          hint={tr("Order, visibility and the initial state of the kind's Overview blocks.")}
          sections={overviewSections}
          prefs={overviewPrefs}
          emptyHint={tr("Open a resource of this kind once — mLens records its Overview sections here.")}
          onChange={(next) => saveSectionPrefs("overviewSectionPrefs", next)}
        />
      </div>

      <div className="border-t border-theme-border px-4 py-3">
        <div className="text-[length:var(--type-label)] font-medium text-theme-text-primary">{tr("Tabs")}</div>
        <div className="mb-2 text-[length:var(--type-meta)] text-theme-text-tertiary">
          {tr("Hide tabs for this kind. Existing rules for empty Events/Related and the global Map/Files settings still apply.")}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
          {HIDEABLE_DETAIL_TABS.map((id) => (
            <div
              key={id}
              className="flex items-center justify-between gap-2 text-[length:var(--type-body)] text-theme-text-secondary"
            >
              {shownTabLabel(id)}
              <Switch
                checked={!hiddenTabs.has(id)}
                onChange={() => toggleTab(id)}
                label={tr("Show {tab} tab", { tab: shownTabLabel(id) })}
              />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
