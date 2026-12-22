import type { DetailSectionPrefs, KubeObject } from "@shared/types";
import { ArrowUp, ChevronRight, Database, ExternalLink, FileSliders, Tags, X } from "lucide-react";
import { useState } from "react";
import { formatTimestamp } from "../../lib/format";
import { getKindIcon } from "../../lib/icons";
import { CopyIconButton, DetailSection, DetailSectionPrefsContext, Property, PropertyList, AgeProperty, YamlValue } from "./DetailSections";
import { cn } from "../../lib/cn";
import { toneClass, type Tone } from "../../lib/status";
import { Spinner } from "../../design-system/components/Spinner";
import { Button } from "../../design-system/components/Button";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { toast } from "../../design-system/components/Toast";
import { api, call, errorText } from "../../lib/api";
import { LabelsAnnotationsDialog } from "./LabelsAnnotationsDialog";
import { useOwnerChain } from "./useDetailsData";
import { tr } from "../../lib/i18n";

type Navigate = (kind: string, name: string, namespace?: string, apiVersion?: string) => void;

/** Cluster-scoped built-ins: never open them under a namespace. */
const CLUSTER_SCOPED = new Set([
  "Node",
  "PersistentVolume",
  "StorageClass",
  "ClusterRole",
  "ClusterRoleBinding",
  "Namespace",
  "CustomResourceDefinition",
  "APIService",
  "PriorityClass",
  "CSIDriver",
  "CSINode",
  "VolumeAttachment",
  "RuntimeClass",
]);

/** Field name → the kind its string/object value points at. */
const REF_KINDS: Record<string, string> = {
  volumeName: "PersistentVolume",
  claimName: "PersistentVolumeClaim",
  storageClassName: "StorageClass",
  serviceAccountName: "ServiceAccount",
  serviceAccount: "ServiceAccount",
  serviceName: "Service",
  nodeName: "Node",
  secretName: "Secret",
  configMapName: "ConfigMap",
  secret: "Secret",
  configMap: "ConfigMap",
  imagePullSecrets: "Secret",
  targetKind: "",
};

interface RefTarget {
  kind: string;
  name: string;
  namespace?: string;
  apiVersion?: string;
}

/**
 * Recognises the reference shapes Kubernetes uses: `{kind,name,namespace}`,
 * `{name}` under a known field, and plain strings like `volumeName: my-pv`.
 */
function refTarget(key: string, value: unknown, parentNamespace?: string): RefTarget | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const name =
      typeof record.name === "string"
        ? record.name
        : typeof record.secretName === "string"
          ? record.secretName
          : typeof record.configMapName === "string"
            ? record.configMapName
            : undefined;
    if (typeof record.kind === "string" && name) {
      return {
        kind: record.kind,
        name,
        namespace: typeof record.namespace === "string" ? record.namespace : parentNamespace,
        apiVersion: typeof record.apiVersion === "string" ? record.apiVersion : undefined,
      };
    }
    const kind = REF_KINDS[key];
    if (kind && name) {
      return { kind, name, namespace: CLUSTER_SCOPED.has(kind) ? undefined : parentNamespace };
    }
    return null;
  }
  if (typeof value === "string") {
    const kind = REF_KINDS[key];
    if (kind && value && value !== "null" && !value.startsWith("<")) {
      return { kind, name: value, namespace: CLUSTER_SCOPED.has(kind) ? undefined : parentNamespace };
    }
  }
  return null;
}

function RefLink({ target, onNavigate, children }: { target: RefTarget; onNavigate?: Navigate; children: React.ReactNode }) {
  if (!onNavigate) return <>{children}</>;
  return (
    <button
      type="button"
      className="inline-flex max-w-full items-center gap-1 truncate text-accent-text hover:underline"
      title={`Open ${target.kind}/${target.name}`}
      onClick={() => onNavigate(target.kind, target.name, target.namespace, target.apiVersion)}
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
    </button>
  );
}

export function DetailsTab({
  object,
  clusterId,
  onNavigate,
  onMetadataChanged,
  sectionPrefs,
}: {
  object: KubeObject;
  clusterId?: string;
  onNavigate?: Navigate;
  /** Called after labels/annotations were written, so the drawer can refetch. */
  onMetadataChanged?: () => void;
  /** Per-kind section order/hide/default state from Settings → Resource views. */
  sectionPrefs?: DetailSectionPrefs | null;
}) {
  const metadata = object.metadata ?? {};
  const labels = metadata.labels ?? {};
  const annotations = metadata.annotations ?? {};
  const managedFields = ((metadata.managedFields ?? []) as Array<{
    manager?: unknown;
    operation?: unknown;
    subresource?: unknown;
    time?: unknown;
  }>).filter(
    (entry): entry is { manager: string; operation: string; subresource?: string; time?: string } =>
      typeof entry.manager === "string" &&
      entry.manager.length > 0 &&
      typeof entry.operation === "string" &&
      entry.operation.length > 0,
  );
  const ResourceIcon = getKindIcon(object.kind);
  const [metaOpen, setMetaOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    field: "labels" | "annotations";
    key: string;
    value: string;
  } | null>(null);
  const [removing, setRemoving] = useState(false);
  const { levels, loading } = useOwnerChain(clusterId ?? "", object, Boolean(clusterId));

  // Labels and annotations share one list style; labels read inline as
  // `key=value`, annotations put the (often long) value on its own line.
  const labelEntries = Object.entries(labels).sort(([left], [right]) => left.localeCompare(right));
  const annotationEntries = Object.entries(annotations).sort(([left], [right]) => left.localeCompare(right));

  const removeMetadata = async () => {
    if (!removeTarget || !clusterId) return;
    setRemoving(true);
    try {
      await call(
        api.resources.patch({
          clusterId,
          apiVersion: object.apiVersion,
          kind: object.kind,
          namespace: metadata.namespace,
          name: metadata.name,
          patch: { metadata: { [removeTarget.field]: { [removeTarget.key]: null } } },
        }),
      );
      toast.success(
        removeTarget.field === "labels" ? "Label removed" : "Annotation removed",
        `${removeTarget.key} · ${metadata.name}`,
      );
      setRemoveTarget(null);
      onMetadataChanged?.();
    } catch (error) {
      toast.error("Remove failed", errorText(error));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <DetailSectionPrefsContext.Provider value={sectionPrefs ?? null}>
      <div className="flex flex-col gap-4 p-3">
        <DetailSection id="metadata" title={tr("Metadata")} icon={<FileSliders />}>
        <PropertyList>
          <Property label="Name" value={metadata.name} copyable mono />
          <Property
            label="Namespace"
            value={
              metadata.namespace ? (
                <RefLink
                  target={{ kind: "Namespace", name: metadata.namespace, apiVersion: "v1" }}
                  onNavigate={onNavigate}
                >
                  <span className="font-mono">{metadata.namespace}</span>
                </RefLink>
              ) : (
                "cluster-scoped"
              )
            }
            copyValue={metadata.namespace ?? undefined}
          />
          <Property label="Kind" value={object.kind} />
          <Property label="API version" value={object.apiVersion} mono />
          <Property label="UID" value={metadata.uid} copyable mono />
          <Property label="Created" value={formatTimestamp(metadata.creationTimestamp)} />
          <AgeProperty timestamp={metadata.creationTimestamp} toggleable />
          <Property label="Resource version" value={metadata.resourceVersion} mono copyable />
          <Property label="Generation" value={metadata.generation ?? "–"} />
          {metadata.ownerReferences?.length ? (
            <Property
              label="Controlled By"
              value={
                <span className="flex min-w-0 flex-col gap-0.5">
                  {metadata.ownerReferences.map((ref) => (
                    <RefLink
                      key={`${ref.apiVersion}|${ref.kind}|${ref.name}`}
                      target={{
                        kind: ref.kind,
                        name: ref.name,
                        namespace: CLUSTER_SCOPED.has(ref.kind) ? undefined : metadata.namespace,
                        apiVersion: ref.apiVersion,
                      }}
                      onNavigate={onNavigate}
                    >
                      <span className="font-mono">
                        {ref.kind}/{ref.name}
                      </span>
                    </RefLink>
                  ))}
                </span>
              }
            />
          ) : null}
          {managedFields.length > 0 ? (
            <Property
              label="Managed Fields"
              value={
                <span className="flex max-h-40 min-w-0 flex-col gap-0.5 overflow-y-auto pr-1">
                  {managedFields.map((entry, index) => (
                    <span
                      key={`${entry.manager}|${entry.operation}|${entry.subresource ?? ""}|${index}`}
                      className="min-w-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-secondary"
                      title={entry.time ? formatTimestamp(entry.time) : undefined}
                    >
                      {entry.manager}: {entry.operation}
                      {entry.subresource ? ` (${entry.subresource})` : ""}
                    </span>
                  ))}
                </span>
              }
            />
          ) : null}
          {metadata.deletionTimestamp ? (
            <Property
              label="Deleting since"
              value={formatTimestamp(metadata.deletionTimestamp)}
              className="[&>span:last-child]:text-status-error"
            />
          ) : null}
          {metadata.finalizers?.length ? (
            <Property
              label="Finalizers"
              value={
                <span className="flex flex-wrap gap-1">
                  {metadata.finalizers.map((finalizer) => (
                    <span key={finalizer} className="badge-sm status-neutral font-mono">
                      {finalizer}
                    </span>
                  ))}
                </span>
              }
            />
          ) : null}
        </PropertyList>
      </DetailSection>



      <DetailSection
        id="labels"
        title={tr("Labels")}
        icon={<Tags />}
        count={Object.keys(labels).length}
        defaultOpen={false}
        actions={
          <Button size="xs" variant="ghost" onClick={() => setMetaOpen(true)}>
            Edit
          </Button>
        }
      >
        <MetadataList
          kind="label"
          entries={labelEntries}
          onRemove={(key, value) => setRemoveTarget({ field: "labels", key, value })}
        />
      </DetailSection>

      <DetailSection
        id="annotations"
        title={tr("Annotations")}
        icon={<FileSliders />}
        count={Object.keys(annotations).length}
        defaultOpen={false}
        actions={
          <Button size="xs" variant="ghost" onClick={() => setMetaOpen(true)}>
            Edit
          </Button>
        }
      >
        <MetadataList
          kind="annotation"
          entries={annotationEntries}
          onRemove={(key, value) => setRemoveTarget({ field: "annotations", key, value })}
        />
      </DetailSection>
      <DetailSection id="owner-chain" title={tr("Owner chain")} icon={<Database />} defaultOpen={Boolean(metadata.ownerReferences?.length)}>
        {!metadata.ownerReferences?.length ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No owner references.")}</div>
        ) : loading && levels.length === 0 ? (
          <div className="py-1">
            <Spinner label="Resolving owner chain…" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="@container">
              <div className="mb-1.5 text-[length:var(--type-chrome)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                {tr("This resource")}
              </div>
              <div className="group flex items-center gap-2 overflow-hidden rounded-md border border-theme-border px-2 py-1.5">
                <ResourceIcon className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                <span
                  className="w-28 shrink-0 truncate text-[length:var(--type-ui)] text-theme-text-tertiary"
                  title={object.kind}
                >
                  {object.kind}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--type-body)] text-theme-text-primary">
                  {metadata.name}
                </span>
                <CopyIconButton text={metadata.name} label="Copy resource name" />
                <span className="shrink-0 text-[length:var(--type-meta)] text-theme-text-disabled">{tr("current")}</span>
              </div>
            </div>
            {levels.map((level, levelIndex) => (
              <div key={levelIndex} className="@container">
                <div className="mb-1.5 flex items-center gap-1.5 text-[length:var(--type-chrome)] font-semibold uppercase tracking-wide text-theme-text-tertiary">
                  <ArrowUp className="h-3 w-3" />
                  {tr("owned by")}
                </div>
                <div className="divide-y divide-theme-border-subtle overflow-hidden rounded-md border border-theme-border">
                  {level.map((entry) => {
                    const Icon = getKindIcon(entry.kind);
                    return (
                      <div
                        key={`${entry.apiVersion}|${entry.kind}|${entry.namespace ?? ""}|${entry.name}`}
                        className="group flex items-center gap-2 px-2 py-1.5 transition-colors hover:bg-theme-hover/100"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                        <span
                          className="w-28 shrink-0 truncate text-[length:var(--type-ui)] text-theme-text-tertiary"
                          title={entry.kind}
                        >
                          {entry.kind}
                        </span>
                        {entry.note ? (
                          <span
                            className="min-w-0 flex-1 truncate font-mono text-theme-text-tertiary"
                            title={entry.note}
                          >
                            {entry.name}
                          </span>
                        ) : (
                          <span className="min-w-0 flex-1">
                            <RefLink
                              target={{
                                kind: entry.kind,
                                name: entry.name,
                                namespace: entry.namespace,
                                apiVersion: entry.apiVersion,
                              }}
                              onNavigate={onNavigate}
                            >
                              <span className="truncate font-mono text-theme-text-primary">{entry.name}</span>
                            </RefLink>
                          </span>
                        )}
                        <CopyIconButton text={entry.name} label="Copy owner name" />
                        {entry.namespace && entry.namespace !== metadata.namespace ? (
                          <span
                            className="hidden max-w-[8rem] shrink-0 truncate text-[length:var(--type-meta)] text-theme-text-disabled @[440px]:block"
                            title={entry.namespace}
                          >
                            {entry.namespace}
                          </span>
                        ) : null}
                        {entry.status ? (
                          <span className={cn("badge-sm shrink-0", toneClass(entry.status.tone as Tone))}>
                            {entry.status.text}
                          </span>
                        ) : null}
                        {entry.note ? (
                          <span
                            className="ml-auto shrink-0 text-[length:var(--type-meta)] text-theme-text-disabled"
                            title={entry.note}
                          >
                            {entry.note === "Owner no longer exists" ? "gone" : "unreadable"}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {levels.length === 0 && !loading ? (
              <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
                {tr("The chain stops here — the owners could not be read.")}
              </div>
            ) : null}
          </div>
        )}
      </DetailSection>
      <DetailSection id="specification" title={tr("Specification")} icon={<Database />} defaultOpen>
        {object.spec ? (
          <StructuredFields value={object.spec as Record<string, unknown>} namespace={metadata.namespace} onNavigate={onNavigate} />
        ) : (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("This resource has no spec.")}</div>
        )}
      </DetailSection>

      <DetailSection id="status" title={tr("Status")} icon={<Database />} defaultOpen>
        {object.status ? (
          <StructuredFields value={object.status as Record<string, unknown>} namespace={metadata.namespace} onNavigate={onNavigate} />
        ) : (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("This resource has no status.")}</div>
        )}
      </DetailSection>

      <LabelsAnnotationsDialog
        open={metaOpen}
        onClose={() => setMetaOpen(false)}
        clusterId={clusterId ?? ""}
        object={
          clusterId && metadata.name
            ? {
                apiVersion: object.apiVersion,
                kind: object.kind,
                namespace: metadata.namespace,
                name: metadata.name,
                labels,
                annotations,
              }
            : null
        }
        onSaved={onMetadataChanged}
      />

      <ConfirmActionDialog
        open={removeTarget !== null}
        onClose={() => {
          if (!removing) setRemoveTarget(null);
        }}
        onConfirm={() => void removeMetadata()}
        title={
          removeTarget?.field === "labels"
            ? tr("Remove label?")
            : tr("Remove annotation?")
        }
        confirmLabel={removeTarget?.field === "labels" ? "Remove label" : "Remove annotation"}
        danger
        busy={removing}
        description={
          removeTarget ? (
            <>
              <p>
                Remove <span className="font-mono text-theme-text-primary">{removeTarget.key}</span> from{" "}
                <span className="font-medium text-theme-text-primary">
                  {object.kind}/{metadata.name}
                </span>
                {metadata.namespace ? ` in ${metadata.namespace}` : ""}?
              </p>
              <p className="mt-2 rounded border border-theme-border bg-theme-elevated px-2 py-1 font-mono text-[length:var(--type-meta)] break-all text-theme-text-secondary">
                {removeTarget.key}={removeTarget.value}
              </p>
              <p className="mt-2 text-[length:var(--type-chrome)] text-theme-text-tertiary">
                A merge patch sets this key to null; every other label/annotation stays untouched.
              </p>
            </>
          ) : null
        }
      />
      </div>
    </DetailSectionPrefsContext.Provider>
  );
}

/**
 * One list style for both metadata blocks: hairline-separated rows, monospace
 * key/value and a remove button. Labels keep `key=value` on one line; the
 * annotation value starts on the next line so long URLs, JSON and certificates
 * stay readable without changing the row chrome.
 */
function MetadataList({
  kind,
  entries,
  onRemove,
}: {
  kind: "label" | "annotation";
  entries: Array<[string, string]>;
  onRemove: (key: string, value: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <span className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
        {kind === "label" ? "No labels." : "No annotations."}
      </span>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-theme-border">
      {entries.map(([key, value], index) => (
        <div
          key={key}
          className={cn(
            "group flex items-start gap-2 px-2 py-1.5 transition-colors hover:bg-theme-hover/100",
            index > 0 && "border-t border-theme-border-subtle",
          )}
        >
          <div className="min-w-0 flex-1">
            {kind === "label" ? (
              <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5 font-mono text-[length:var(--type-meta)] leading-5">
                <span className="min-w-0 break-all text-theme-text-tertiary">{key}</span>
                <span className="shrink-0 text-theme-text-disabled">=</span>
                <span className="min-w-0 break-all text-theme-text-primary">{value === "" ? '""' : value}</span>
              </div>
            ) : (
              <>
                <div className="break-all font-mono text-[length:var(--type-meta)] leading-4 text-theme-text-tertiary">
                  {key}
                </div>
                <div className="mt-0.5 whitespace-pre-wrap break-all font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-primary">
                  {value === "" ? '""' : value}
                </div>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <CopyIconButton text={`${key}=${value}`} label={`Copy ${kind} key and value`} />
            <button
              type="button"
              title={`Remove ${kind} ${key}`}
              aria-label={`Remove ${kind} ${key}`}
              onClick={() => onRemove(key, value)}
              className="shrink-0 rounded p-0.5 text-theme-text-tertiary opacity-0 transition-opacity hover:bg-status-error-bg hover:text-status-error focus-visible:opacity-100 group-hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function StructuredFields({
  value,
  namespace,
  onNavigate,
}: {
  value: Record<string, unknown>;
  namespace?: string;
  onNavigate?: Navigate;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const entries = Object.entries(value ?? {}).sort(([left], [right]) =>
    left.localeCompare(right, undefined, { numeric: true }),
  );
  if (entries.length === 0) {
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">{tr("No fields.")}</div>;
  }

  const display = (key: string, entry: unknown) => {
    const target = refTarget(key, entry, namespace);
    if (target && typeof entry === "string") {
      return (
        <RefLink target={target} onNavigate={onNavigate}>
          <span className="font-mono">{entry}</span>
        </RefLink>
      );
    }
    if (entry === null || entry === undefined) return "null";
    if (typeof entry === "boolean") {
      return <span className={entry ? "badge-sm status-healthy" : "badge-sm status-unknown"}>{String(entry)}</span>;
    }
    return String(entry);
  };

  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="@container divide-y divide-theme-border-subtle overflow-hidden rounded-md border border-theme-border">
      {entries.map(([key, entry]) => {
        const isArray = Array.isArray(entry);
        // Arrays of pure references (imagePullSecrets, secrets, …) become links.
        const refItems =
          isArray && entry.length > 0 && (entry as unknown[]).every((item) => refTarget(key, item, namespace))
            ? (entry as unknown[])
            : null;
        const singleRef = !isArray ? refTarget(key, entry, namespace) : null;
        const open = expanded.has(key);
        const count = isArray ? entry.length : Object.keys(entry as object).length;
        const valueMono =
          typeof entry === "string" && /^[a-z0-9./:_-]+$/i.test(entry) && entry.length < 80;

        if (!isArray && !singleRef && !refItems && (entry === null || typeof entry !== "object")) {
          return (
            <div
              key={key}
              className="group flex items-start gap-3 px-2 py-1.5 text-[length:var(--type-body)] transition-colors hover:bg-theme-hover/100"
            >
              <span
                className="w-40 shrink-0 truncate font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-tertiary"
                title={key}
              >
                {key}
              </span>
              <span className="flex min-w-0 flex-1 items-baseline gap-1">
                <span
                  className={cn(
                    "min-w-0 break-words text-[length:var(--type-body)] leading-5 text-theme-text-primary",
                    valueMono && "font-mono",
                  )}
                >
                  {display(key, entry)}
                </span>
                {typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean" ? (
                  <CopyIconButton text={String(entry)} label={`Copy ${key}`} />
                ) : null}
              </span>
            </div>
          );
        }

        if (singleRef) {
          return (
            <div
              key={key}
              className="group flex items-start gap-3 px-2 py-1.5 text-[length:var(--type-body)] transition-colors hover:bg-theme-hover/100"
            >
              <span
                className="w-40 shrink-0 truncate font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-tertiary"
                title={key}
              >
                {key}
              </span>
              <span className="flex min-w-0 flex-1 items-baseline gap-1">
                <RefLink target={singleRef} onNavigate={onNavigate}>
                  <span className="font-mono">
                    {singleRef.kind}/{singleRef.name}
                    {singleRef.namespace ? ` · ${singleRef.namespace}` : ""}
                  </span>
                </RefLink>
                <CopyIconButton text={singleRef.name} label={`Copy ${key}`} />
              </span>
            </div>
          );
        }

        if (refItems) {
          return (
            <div key={key}>
              <div className="flex items-center gap-3 px-2 py-1.5 text-[length:var(--type-body)]">
                <span
                  className="w-40 shrink-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
                  title={key}
                >
                  {key}
                </span>
                <span className="text-[length:var(--type-meta)] text-theme-text-disabled">{refItems.length} {tr("items")}</span>
              </div>
              {refItems.map((item, index) => {
                const target = refTarget(key, item, namespace)!;
                const Icon = getKindIcon(target.kind);
                return (
                  <div
                    key={`${key}-${index}`}
                    className="group flex items-center gap-2 border-t border-theme-border-subtle py-1 pl-6 pr-2 text-[length:var(--type-meta)] transition-colors hover:bg-theme-hover/100"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-theme-text-tertiary" />
                    <span className="w-28 shrink-0 truncate text-theme-text-tertiary" title={target.kind}>
                      {target.kind}
                    </span>
                    <span className="min-w-0 flex-1">
                      <RefLink target={target} onNavigate={onNavigate}>
                        <span className="truncate font-mono">{target.name}</span>
                      </RefLink>
                    </span>
                    <CopyIconButton text={target.name} label={`Copy ${key} item`} />
                    {target.namespace ? (
                      <span className="hidden max-w-[8rem] shrink-0 truncate text-theme-text-disabled @[440px]:block">
                        {target.namespace}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        }

        return (
          <div key={key}>
            <button
              type="button"
              className="group flex w-full items-start gap-3 px-2 py-1.5 text-left text-[length:var(--type-body)] transition-colors hover:bg-theme-hover/100"
              onClick={() => toggle(key)}
              aria-expanded={open}
            >
              <span
                className="w-40 shrink-0 truncate font-mono text-[length:var(--type-meta)] text-theme-text-tertiary"
                title={key}
              >
                {key}
              </span>
              <span className="flex flex-1 items-center gap-1 text-[length:var(--type-meta)] text-theme-text-disabled">
                <ChevronRight
                  className={cn("h-3 w-3 shrink-0 text-theme-text-tertiary collapse-chevron", open && "rotate-90")}
                />
                {isArray ? `${count} item${count === 1 ? "" : "s"}` : `${count} field${count === 1 ? "" : "s"}`}
              </span>
            </button>
            {open ? (
              <div className="border-t border-theme-border-subtle px-2 py-2">
                <div className="card-inner">
                  <YamlValue value={entry} />
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}