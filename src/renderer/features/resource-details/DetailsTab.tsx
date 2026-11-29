import type { KubeObject } from "@shared/types";
import { ArrowUp, ChevronRight, Database, ExternalLink, FileSliders, Tags, X } from "lucide-react";
import { Fragment, useState } from "react";
import { formatTimestamp } from "../../lib/format";
import { DetailSection, Property, PropertyList, AgeProperty, YamlValue } from "./DetailSections";
import { cn } from "../../lib/cn";
import { toneClass, type Tone } from "../../lib/status";
import { Spinner } from "../../design-system/components/Spinner";
import { Button } from "../../design-system/components/Button";
import { ConfirmActionDialog } from "../resource-browser/ResourceDialogs";
import { toast } from "../../design-system/components/Toast";
import { api, call, errorText } from "../../lib/api";
import { LabelsAnnotationsDialog } from "./LabelsAnnotationsDialog";
import { useOwnerChain } from "./useDetailsData";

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
}: {
  object: KubeObject;
  clusterId?: string;
  onNavigate?: Navigate;
  /** Called after labels/annotations were written, so the drawer can refetch. */
  onMetadataChanged?: () => void;
}) {
  const metadata = object.metadata ?? {};
  const labels = metadata.labels ?? {};
  const annotations = metadata.annotations ?? {};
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
    <div className="space-y-4 p-3">
      <DetailSection title="Metadata" icon={<FileSliders />}>
        <PropertyList>
          <Property label="Name" value={metadata.name} copyable mono />
          <Property label="Namespace" value={metadata.namespace ?? "cluster-scoped"} copyable />
          <Property label="Kind" value={object.kind} />
          <Property label="API version" value={object.apiVersion} mono />
          <Property label="UID" value={metadata.uid} copyable mono />
          <Property label="Created" value={formatTimestamp(metadata.creationTimestamp)} />
          <AgeProperty timestamp={metadata.creationTimestamp} />
          <Property label="Resource version" value={metadata.resourceVersion} mono copyable />
          <Property label="Generation" value={metadata.generation ?? "–"} />
          {metadata.deletionTimestamp ? (
            <Property
              label="Deleting since"
              value={formatTimestamp(metadata.deletionTimestamp)}
              className="[&>span:last-child]:text-status-error"
            />
          ) : null}
          {metadata.finalizers?.length ? (
            <Property label="Finalizers" value={metadata.finalizers.join(", ")} mono />
          ) : null}
        </PropertyList>
      </DetailSection>



      <DetailSection
        title="Labels"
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
        title="Annotations"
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
      <DetailSection title="Owner chain" icon={<Database />} defaultOpen={Boolean(metadata.ownerReferences?.length)}>
        {!metadata.ownerReferences?.length ? (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">No owner references.</div>
        ) : loading && levels.length === 0 ? (
          <div className="py-1">
            <Spinner label="Resolving owner chain…" />
          </div>
        ) : (
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            <div className="card-inner flex items-center gap-2 text-[length:var(--type-body)]">
              <span className="badge-sm status-neutral shrink-0">{object.kind}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-theme-text-primary">{metadata.name}</span>
              <span className="shrink-0 text-[length:var(--type-meta)] text-theme-text-disabled">this resource</span>
            </div>
            {levels.map((level, levelIndex) => (
              <div key={levelIndex}>
                <div className="my-0.5 flex items-center gap-1 pl-1 text-[length:var(--type-meta)] uppercase tracking-wide text-theme-text-disabled">
                  <ArrowUp className="h-3 w-3" />
                  owned by
                </div>
                <div className="space-y-1">
                  {level.map((entry) => (
                    <div
                      key={`${entry.apiVersion}|${entry.kind}|${entry.namespace ?? ""}|${entry.name}`}
                      className="card-inner flex items-center gap-2 text-[length:var(--type-body)]"
                    >
                      <span className="badge-sm status-unknown shrink-0">{entry.kind}</span>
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
                      {entry.namespace && entry.namespace !== metadata.namespace ? (
                        <span className="shrink-0 text-[length:var(--type-meta)] text-theme-text-tertiary">{entry.namespace}</span>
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
                  ))}
                </div>
              </div>
            ))}
            {levels.length === 0 && !loading ? (
              <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">
                The chain stops here — the owners could not be read.
              </div>
            ) : null}
          </div>
        )}
      </DetailSection>
      <DetailSection title="Specification" icon={<Database />} defaultOpen>
        {object.spec ? (
          <StructuredFields value={object.spec as Record<string, unknown>} namespace={metadata.namespace} onNavigate={onNavigate} />
        ) : (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">This resource has no spec.</div>
        )}
      </DetailSection>

      <DetailSection title="Status" icon={<Database />} defaultOpen>
        {object.status ? (
          <StructuredFields value={object.status as Record<string, unknown>} namespace={metadata.namespace} onNavigate={onNavigate} />
        ) : (
          <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">This resource has no status.</div>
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
            ? "Remove label?"
            : "Remove annotation?"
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
    <div className="divide-y divide-theme-border-subtle">
      {entries.map(([key, value]) => (
        <div key={key} className="group flex items-start gap-2 py-1.5 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1">
            {kind === "label" ? (
              <div className="flex items-baseline gap-1 font-mono text-[length:var(--type-meta)] leading-5">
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
          <button
            type="button"
            title={`Remove ${kind} ${key}`}
            aria-label={`Remove ${kind} ${key}`}
            onClick={() => onRemove(key, value)}
            className="mt-0.5 shrink-0 rounded p-0.5 text-theme-text-tertiary opacity-60 transition-all hover:bg-status-error-bg hover:text-status-error group-hover:opacity-100 focus-visible:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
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
    return <div className="text-[length:var(--type-chrome)] text-theme-text-tertiary">No fields.</div>;
  }

  const flat = entries.filter(([, entry]) => entry === null || typeof entry !== "object");
  const nested = entries.filter(([, entry]) => entry !== null && typeof entry === "object");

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
    <div className="space-y-3">
      {flat.length > 0 ? (
        <div className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1">
          {flat.map(([key, entry]) => {
            const valueMono =
              typeof entry === "string" && /^[a-z0-9./:_-]+$/i.test(entry) && entry.length < 80;
            return (
              <Fragment key={key}>
                <span
                  className="truncate font-mono text-[length:var(--type-meta)] leading-5 text-theme-text-tertiary"
                  title={key}
                >
                  {key}
                </span>
                <span
                  className={cn(
                    "min-w-0 break-words text-[length:var(--type-body)] leading-5 text-theme-text-primary",
                    valueMono && "font-mono",
                  )}
                >
                  {display(key, entry)}
                </span>
              </Fragment>
            );
          })}
        </div>
      ) : null}
      {nested.map(([key, entry]) => {
        const isArray = Array.isArray(entry);
        // Arrays of pure references (imagePullSecrets, secrets, …) become links.
        const refItems =
          isArray && entry.length > 0 && (entry as unknown[]).every((item) => refTarget(key, item, namespace))
            ? (entry as unknown[])
            : null;
        const singleRef = !isArray ? refTarget(key, entry, namespace) : null;
        const open = expanded.has(key);
        const count = isArray ? entry.length : Object.keys(entry as object).length;

        if (singleRef) {
          return (
            <Property
              key={key}
              label={key}
              value={
                <RefLink target={singleRef} onNavigate={onNavigate}>
                  <span className="font-mono">
                    {singleRef.kind}/{singleRef.name}
                    {singleRef.namespace ? ` · ${singleRef.namespace}` : ""}
                  </span>
                </RefLink>
              }
            />
          );
        }

        if (refItems) {
          return (
            <div key={key} className="min-w-0 overflow-hidden rounded-md border border-theme-border-subtle bg-theme-base">
              <div className="flex h-7 items-center gap-1.5 px-2">
                <span className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{key}</span>
                <span className="ml-auto text-[length:var(--type-meta)] text-theme-text-disabled">{refItems.length} items</span>
              </div>
              <div className="border-t border-theme-border-subtle">
                {refItems.map((item, index) => {
                  const target = refTarget(key, item, namespace)!;
                  return (
                    <div key={`${key}-${index}`} className="flex items-center gap-2 px-2 py-1 text-[length:var(--type-meta)]">
                      <RefLink target={target} onNavigate={onNavigate}>
                        <span className="font-mono">{target.name}</span>
                      </RefLink>
                      <span className="ml-auto text-[length:var(--type-meta)] text-theme-text-disabled">{target.kind}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        return (
          <div key={key} className="min-w-0 overflow-hidden rounded-md border border-theme-border-subtle bg-theme-base">
            <button
              type="button"
              className="flex h-7 w-full items-center gap-1.5 px-2 text-left hover:bg-theme-hover/75"
              onClick={() => toggle(key)}
              aria-expanded={open}
            >
              <ChevronRight className={cn("h-3 w-3 shrink-0 text-theme-text-tertiary collapse-chevron", open && "rotate-90")} />
              <span className="font-mono text-[length:var(--type-meta)] text-theme-text-primary">{key}</span>
              <span className="ml-auto text-[length:var(--type-meta)] text-theme-text-disabled">
                {isArray ? `${count} item${count === 1 ? "" : "s"}` : `${count} field${count === 1 ? "" : "s"}`}
              </span>
            </button>
            {open ? (
              <div className="border-t border-theme-border-subtle p-2">
                <YamlValue value={entry} />
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}